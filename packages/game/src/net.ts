// Online netcode, shared by the match in the host's tab (the server) and every player's browser (the client). The server is the authority;
// the client predicts its own player and draws everyone else slightly in the past:
//
//  - Inputs: the client runs its own player at the server's tick rate, numbers each tick's command (seq) and sends
//    them in small bundles. The server queues them per player and applies exactly one per tick, so a replay on the
//    client matches what the server did. Each snapshot acks the last seq applied.
//  - Snapshots: every tick, each player gets only what changed since the last one sent to them (WebSocket is
//    reliable and in order, so the previous one is always there to patch). Their own player rides along at full
//    precision (`me`), for reconciliation.
//  - Reconciliation: on a snapshot the client resets its player to the server's state and replays the commands the
//    server hasn't applied yet; the visible difference is smoothed out over ~100 ms instead of snapping.
//  - Interpolation: other players are drawn between the two snapshots around (server now − delay); the delay adapts
//    to the connection's jitter (one tick plus the late tail of arrivals).
//  - Lag compensation: commands carry the server time the shooter was looking at; the server rewinds the other
//    bodies there for that shooter's tick (match.ts rewound(), at most LAG_COMP).
import { predictPlayer, type InputCommand, type Match, type Player } from "./match";

/** Tick and buffer sizes. tick: the server's and the client's prediction step (s). */
export const NET = {
  tick: 1 / 30,
  /** commands per message: one, sent at once (two saved messages when a server billed them, and cost half a tick of delay) */
  bundle: 1,
  /** how many commands already sent go along again: the line they use drops what it loses instead of holding up the rest */
  repeat: 2,
  /** commands a server keeps waiting for a player at most; more and the extras are applied at once (a backlog after a
   *  stall drains in one tick instead of adding its delay to every later input) */
  queueTarget: 2,
  /** updates on the way to a player at most (1 s of them): beyond that their line is behind, and room.ts waits for it */
  inFlight: 30,
  /** a backlog this deep is cut (a client far ahead, or a flood) */
  queueMax: 12,
  /** how long a reconciliation error takes to fade out of view (s) */
  smooth: 0.1,
  /** an error this big (m) is a teleport (Tide Shift, a respawn): snap instead of sliding */
  snap: 2,
  /** interpolation delay bounds (s) */
  minDelay: 0.05,
  maxDelay: 0.25,
} as const;

/** One tick's command, numbered. */
export type Cmd = InputCommand & { seq: number };

// ---------- server: one queue per player ----------

/**
 * A player's commands waiting for their tick. One is applied per server tick. When none has arrived (a late packet)
 * the player holds still for the tick rather than repeating a guess: the server then applies exactly the commands
 * the client predicted, in order, so reconciliation replays to the same place (no correction at all).
 */
export class InputQueue {
  private q: Cmd[] = [];
  /** the highest seq applied: sent back in each snapshot */
  acked = 0;
  private seen = 0;
  /** the newest command received (diagnostics) */
  latest: InputCommand | null = null;

  push(cmds: Cmd[]) {
    for (const c of cmds) {
      if (!Number.isInteger(c.seq) || c.seq <= this.seen) continue; // old or repeated
      this.seen = c.seq;
      this.q.push(c);
      this.latest = c;
    }
    while (this.q.length > NET.queueMax) this.acked = this.q.shift()!.seq; // too far behind: skip ahead (counted as applied)
  }

  /** The next command, or null when none is waiting (the player holds this tick). */
  next(): InputCommand | null {
    const c = this.q.shift();
    if (!c) return null;
    this.acked = c.seq;
    const { seq: _s, ...cmd } = c;
    return cmd;
  }

  get length() { return this.q.length; }
}

// ---------- snapshots: only what changed ----------

type Obj = Record<string, unknown>;
const same = (a: unknown, b: unknown) => a === b || (typeof a === "object" && a !== null && typeof b === "object" && b !== null && JSON.stringify(a) === JSON.stringify(b));
/** Top-level objects diffed field by field (the rest are sent whole when anything in them changes). */
const FIELDWISE = new Set(["me", "charge"]);

/** Fields of `next` that differ from `prev` (one level deep; prev undefined: everything). */
function fields(prev: Obj | undefined, next: Obj): Obj | null {
  let out: Obj | null = null;
  for (const k in next) if (!prev || !same(prev[k], next[k])) (out ??= {})[k] = next[k];
  if (prev) for (const k in prev) if (!(k in next)) (out ??= {})[k] = null; // a field that went away
  return out;
}

/**
 * What changed from `prev` (the last snapshot this player was sent; null for their first) to `next`. Players are
 * matched by id and sent field by field; `events` are this tick's, always sent when there are any.
 */
export function diffSnapshot(prev: Obj | null, next: Obj): Obj {
  const d: Obj = {};
  for (const k in next) {
    const v = next[k];
    if (k === "events") { if ((v as unknown[]).length) d.events = v; continue; }
    if (k === "players") {
      const before = new Map(((prev?.players as Obj[] | undefined) ?? []).map((p) => [p.id as string, p]));
      const out: Obj[] = [];
      for (const p of v as Obj[]) { const f = fields(before.get(p.id as string), p); if (f) out.push({ ...f, id: p.id }); }
      if (out.length) d.players = out;
      continue;
    }
    if (FIELDWISE.has(k) && v && typeof v === "object" && prev?.[k]) { const f = fields(prev[k] as Obj, v as Obj); if (f) d[k] = f; continue; }
    if (!prev || !same(prev[k], v)) d[k] = v;
  }
  return d;
}

/** Applies a diffSnapshot() to the client's copy (in place). A field that went away reads null. */
export function patchSnapshot(mirror: Obj, d: Obj) {
  mirror.events = [];
  for (const k in d) {
    const v = d[k];
    if (k === "players") {
      const list = (mirror.players ??= []) as Obj[];
      for (const p of v as Obj[]) {
        let q = list.find((x) => x.id === p.id);
        if (!q) list.push((q = {}));
        for (const f in p) q[f] = p[f]; // a field that went away arrives as null
      }
    } else if (FIELDWISE.has(k) && mirror[k] && v && typeof v === "object") {
      const q = mirror[k] as Obj;
      for (const f in v as Obj) q[f] = (v as Obj)[f];
    } else mirror[k] = v;
  }
}

// ---------- your own player: prediction and reconciliation ----------

/** Everything predictPlayer() reads or writes on a player (sent to its owner at full precision as `me`). */
const PRED_KEYS = [
  "pos", "vel", "onGround", "crouching", "alive", "hp", "armor", "buffs", "cast", "special", "slot", "handed", "primary", "sidearm", "ammo",
  "reloadUntil", "nextFire", "spray", "lastShot", "burstLeft", "prevFire", "prevAbility", "recoilP", "recoilY", "ads", "acting",
  "charges", "ult", "eReadyAt", "dashKills", "reviveUsed", "plant", "defuse", "orbT", "prevUse",
] as const satisfies readonly (keyof Player)[];
export type PredState = Pick<Player, (typeof PRED_KEYS)[number]>;

export function predState(p: Player): PredState {
  const o = {} as Record<string, unknown>;
  for (const k of PRED_KEYS) o[k] = p[k];
  return o as PredState;
}

/** Puts a server state on a player (deep copies: later prediction mustn't write into the snapshot). */
export function applyPredState(p: Player, s: PredState) {
  for (const k of PRED_KEYS) {
    const v = s[k];
    (p as unknown as Record<string, unknown>)[k] = v !== null && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v; // plain data: a JSON copy is a deep copy
  }
}

/**
 * The client's own player: each local tick is predicted at once and kept until the server acks it. On a snapshot
 * the player is reset to the server's state and the unacked ticks are replayed; the jump this makes in what you see
 * comes back as `error`, for the renderer to fade out.
 */
export class Predictor {
  private pending: Cmd[] = [];
  private seq = 0;
  /** visual offset still to fade (m): drawn position = predicted + error */
  readonly error = { x: 0, y: 0, z: 0 };

  constructor(private m: Match, private me: () => Player) {}

  /** One local tick: number the command, predict it, keep it for replay. */
  step(inp: InputCommand): Cmd {
    const c: Cmd = { ...inp, seq: ++this.seq };
    this.pending.push(c);
    if (this.pending.length > 120) this.pending.shift(); // 4 s without an ack: the connection is gone anyway
    this.m.time += NET.tick;
    predictPlayer(this.m, this.me(), c, NET.tick);
    return c;
  }

  /** Server state `s` as of command `ack`, at server time `time`. Returns the distance the prediction was off (m). */
  reconcile(s: PredState, ack: number, time: number): number {
    const m = this.m, p = this.me();
    const bx = p.pos.x + this.error.x, by = p.pos.y + this.error.y, bz = p.pos.z + this.error.z; // where it's drawn now
    applyPredState(p, s);
    this.pending = this.pending.filter((c) => c.seq > ack);
    const events = m.events.length;
    m.time = time;
    for (const c of this.pending) { m.time += NET.tick; predictPlayer(m, p, c, NET.tick); }
    m.events.length = events; // replays already made their sounds and tracers once
    const ex = bx - p.pos.x, ey = by - p.pos.y, ez = bz - p.pos.z, off = Math.hypot(ex, ey, ez);
    if (off > NET.snap) { this.error.x = this.error.y = this.error.z = 0; } // a teleport: no sliding across the map
    else { this.error.x = ex; this.error.y = ey; this.error.z = ez; }
    return off;
  }

  /** Fades the visual error (call every frame). */
  smooth(dt: number) {
    const k = Math.exp(-dt / (NET.smooth / 3)); // ~95 % gone after NET.smooth
    this.error.x *= k; this.error.y *= k; this.error.z *= k;
  }

  get unacked() { return this.pending.length; }
  get lastSeq() { return this.seq; }
}

// ---------- the server's clock, and other players in the past ----------

/**
 * Estimates the server's clock from snapshot arrival times. The least-delayed arrival in the last few seconds gives
 * the offset; how much later the rest arrive is the jitter, which sets how far in the past to draw others.
 */
export class ServerClock {
  private samples: { at: number; o: number }[] = [];
  private best = -Infinity;
  private bestAt = 0;
  /** interpolation delay in use (s), eased toward the target */
  delay: number = NET.tick * 2;

  /** A snapshot stamped `serverTime` arrived at local time `local` (both seconds). */
  sample(serverTime: number, local: number) {
    const o = serverTime - local;
    this.samples.push({ at: local, o });
    while (this.samples.length && this.samples[0]!.at < local - 3) this.samples.shift();
    // the best (least delayed) offset; it may only drift down slowly (a clock change, a route change)
    if (o > this.best || local - this.bestAt > 3) { this.best = Math.max(...this.samples.map((s) => s.o)); this.bestAt = local; }
    const late = this.samples.map((s) => this.best - s.o).sort((a, b) => a - b);
    // the 90th percentile: covers ordinary jitter; a rare TCP retransmit stall is ridden out by extrapolating
    // (Interpolator) instead of making everyone's view a retransmit late all the time
    const jitter = late[Math.floor(late.length * 0.9)] ?? 0;
    const target = Math.min(NET.maxDelay, Math.max(NET.minDelay, NET.tick * 1.2 + jitter + 0.01));
    this.delay += (target - this.delay) * (target > this.delay ? 0.5 : 0.02); // up fast (stutter now), down slowly
  }

  /** The server's time now (s), as of the fastest route. */
  now(local: number) { return local + (Number.isFinite(this.best) ? this.best : 0); }
  /** The server time to draw other players at. */
  renderTime(local: number) { return this.now(local) - this.delay; }
}

/** A remote player's drawn state at one server time. */
export interface Body { x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vz: number }

/** Recent snapshots of the other players, sampled at any server time between them. */
export class Interpolator {
  private frames: { t: number; bodies: Map<string, Body> }[] = [];

  push(t: number, bodies: Map<string, Body>) {
    if (this.frames.length && t <= this.frames[this.frames.length - 1]!.t) return; // out of order or repeated
    this.frames.push({ t, bodies });
    while (this.frames.length > 2 && this.frames[1]!.t < t - 1) this.frames.shift();
  }

  /**
   * `id` at server time `t` into `out`: between the two snapshots around t; past the newest, carried on along its
   * velocity for up to 0.1 s (then held). False: never seen.
   */
  sample(id: string, t: number, out: Body): boolean {
    const f = this.frames;
    let i = f.length - 1;
    while (i > 0 && f[i]!.t > t) i--;
    const a = f[i]?.bodies.get(id);
    if (!a) return false;
    const nb = f[i + 1]?.bodies.get(id);
    if (nb && f[i]!.t <= t) {
      const k = (t - f[i]!.t) / (f[i + 1]!.t - f[i]!.t);
      if (Math.hypot(nb.x - a.x, nb.z - a.z) > NET.snap) { Object.assign(out, k < 0.5 ? a : nb); return true; } // a teleport
      out.x = a.x + (nb.x - a.x) * k; out.y = a.y + (nb.y - a.y) * k; out.z = a.z + (nb.z - a.z) * k;
      out.yaw = a.yaw + Math.atan2(Math.sin(nb.yaw - a.yaw), Math.cos(nb.yaw - a.yaw)) * k;
      out.pitch = a.pitch + (nb.pitch - a.pitch) * k;
      const span = f[i + 1]!.t - f[i]!.t; // the motion between the two (a turn mid-span: their own velocities disagree)
      out.vx = (nb.x - a.x) / span; out.vz = (nb.z - a.z) / span;
      return true;
    }
    const ahead = Math.min(0.1, Math.max(0, t - f[i]!.t)); // no newer snapshot: extrapolate a little
    Object.assign(out, a);
    out.x += a.vx * ahead; out.z += a.vz * ahead;
    return true;
  }

  /** The newest snapshot's time (−∞ before any). */
  get newest() { return this.frames.length ? this.frames[this.frames.length - 1]!.t : -Infinity; }
}
