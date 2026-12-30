// The online client without the transport or the screen: the browser (apps/web client/online.ts) feeds it socket
// messages and its input, tests drive it through a simulated network. It keeps a Match the renderer and HUD read
// exactly like an offline one: your player predicted (net.ts Predictor), everyone else from snapshots, drawn
// between them in the past (Interpolator), the world (effects, the Charge, drops) as the server last said.
import { createMatch, noBuffs, type Effect, type GameEvent, type InputCommand, type Match, type Player } from "./match";
import { MAPS, type Vec } from "./map";
import { Interpolator, NET, Predictor, ServerClock, patchSnapshot, type Body, type Cmd, type PredState } from "./net";
import type { ServerMsg } from "./room";

type Obj = Record<string, unknown>;
/** Your own events that prediction already made (its tracer, reload, cast): the server's copies are dropped. */
const PREDICTED = new Set<GameEvent["t"]>(["shot", "reload", "ability", "cast", "refused"]);
type Welcome = Extract<ServerMsg, { t: "welcome" }>;
type Snap = Extract<ServerMsg, { t: "s" }>;

export class ClientCore {
  readonly m: Match;
  readonly self: string;
  readonly predictor: Predictor;
  readonly clock = new ServerClock();
  readonly interp = new Interpolator();
  private mirror: Obj = {};
  private outbox: Cmd[] = [];
  /** the last commands sent, sent again with the next: a lost message costs nothing (the host skips the ones it has) */
  private repeat: Cmd[] = [];
  private sentAt = new Map<number, number>();
  /** updates received: sent back with every command, so the host knows how far behind this line is */
  got = 0;
  /** round trip (s): a command sent → its ack back, smoothed */
  rtt = 0;
  /** the last reconciliation's distance (m): how far off the prediction was */
  lastError = 0;
  private body: Body = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0 };

  /** Builds the match from the welcome and the first (full) snapshot. */
  constructor(welcome: Welcome, first: Snap, local: number) {
    patchSnapshot(this.mirror, first.d);
    const players = this.mirror.players as Obj[];
    this.self = welcome.you;
    this.m = createMatch({
      map: Object.hasOwn(MAPS, welcome.map) ? (welcome.map as keyof typeof MAPS) : undefined,
      mode: (this.mirror.mode as Match["mode"]) ?? "standard",
      players: players.map((p) => ({ id: p.id as string, name: (p.name as string) ?? "", team: p.team as 0 | 1, hero: p.hero as string, bot: !!p.bot })),
    });
    this.m.events = [];
    this.predictor = new Predictor(this.m, () => this.me);
    this.apply(first, local);
  }

  get me(): Player { return this.m.players.find((p) => p.id === this.self)!; }

  /** A snapshot diff from the server. Returns this tick's events for the screen and sound (your own shots, reloads
   *  and casts are left out: they played when you pressed). */
  receive(msg: ServerMsg, local: number): GameEvent[] {
    if (msg.t !== "s") return [];
    patchSnapshot(this.mirror, msg.d);
    return this.apply(msg, local);
  }

  private apply(msg: Snap, local: number): GameEvent[] {
    const s = this.mirror, m = this.m, t = s.time as number;
    this.got++;
    this.clock.sample(t, local);
    const sent = this.sentAt.get(msg.a);
    if (sent !== undefined) {
      const r = local - sent;
      this.rtt = this.rtt ? this.rtt + (r - this.rtt) * 0.1 : r;
      for (const k of this.sentAt.keys()) if (k <= msg.a) this.sentAt.delete(k);
    }
    // the world
    m.clock = s.clock as number; m.round = s.round as number; m.score = s.score as [number, number];
    if (m.phase !== s.phase) m.phaseTotal = (s.phaseT as number | null) ?? Infinity;
    m.phase = s.phase as Match["phase"]; m.phaseT = (s.phaseT as number | null) ?? Infinity; // no rounds: JSON has no Infinity
    m.result = (s.result as Match["result"]) ?? null; m.over = m.phase === "over";
    const c = s.charge as Obj;
    Object.assign(m.charge, { state: c.state, carrier: c.carrier, site: c.site, saved: c.saved, defuser: c.defuser });
    m.charge.pos = { x: c.x as number, y: c.y as number, z: c.z as number };
    m.effects = (s.effects as Obj[]).map(effectFrom);
    m.drops = (s.drops as Obj[]).map((d) => ({ id: d.id as number, weapon: d.weapon as string, pos: { x: d.x as number, y: d.y as number, z: d.z as number }, mag: 0, reserve: 0, by: "" }));
    m.orbs = (s.orbs as Obj[]).map((o) => ({ id: o.id as number, pos: { x: o.x as number, y: 0, z: o.z as number }, taken: false }));
    const myTeam = this.me.team;
    m.pings = (s.pings as Obj[]).map((g) => ({ id: g.id as number, owner: g.owner as string, team: myTeam, kind: g.kind as "mark" | "enemy", pos: { x: g.x as number, y: g.y as number, z: g.z as number }, until: g.until as number }));
    // the players
    const bodies = new Map<string, Body>();
    for (const q of s.players as Obj[]) {
      const p = m.players.find((x) => x.id === q.id);
      if (!p) continue;
      playerFrom(p, q, p.id === this.self ? m.time : t);
      if (p.id !== this.self) bodies.set(p.id, { x: q.x as number, y: q.y as number, z: q.z as number, yaw: q.yaw as number, pitch: q.pitch as number, vx: q.vx as number, vz: q.vz as number });
    }
    this.interp.push(t, bodies);
    // your own: back to the server's state, then the commands it hasn't applied replayed
    if (s.me) this.lastError = this.predictor.reconcile(s.me as PredState, msg.a, t);
    return ((s.events as GameEvent[] | undefined) ?? []).filter((e) => !(PREDICTED.has(e.t) && "id" in e && e.id === this.self));
  }

  /**
   * One local tick of input: predicted now (its events are returned: your shot's tracer and sound), queued to send.
   * `view` is stamped with what you're looking at, for the server's lag compensation.
   */
  command(inp: InputCommand, local: number): { cmd: Cmd; events: GameEvent[] } {
    const m = this.m;
    const cmd = this.predictor.step({ ...inp, view: this.clock.renderTime(local) });
    this.outbox.push(cmd);
    this.sentAt.set(cmd.seq, local);
    const events = m.events;
    m.events = [];
    return { cmd, events };
  }

  /** The commands to send now (a bundle every NET.bundle ticks), or null. */
  bundle(force = false): Cmd[] | null {
    if (!this.outbox.length || (!force && this.outbox.length < NET.bundle)) return null;
    const out = [...this.repeat, ...this.outbox];
    this.repeat = out.slice(-NET.repeat);
    this.outbox = [];
    return out;
  }

  /**
   * Every frame: other players where they were at the render time; your own error eased away. A remote body whose
   * sampled position jumps further than its velocity explains (a late snapshot after an extrapolation guessed wrong)
   * keeps the unexplained part as an offset that fades over ~100 ms, like your own corrections: no pops.
   */
  render(local: number, dt: number) {
    const t = this.clock.renderTime(local), b = this.body, k = Math.exp(-dt / (NET.smooth / 3)); // k: what's left of an offset after this frame
    for (const p of this.m.players) {
      if (p.id === this.self || !this.interp.sample(p.id, t, b)) continue;
      let s = this.drawn.get(p.id);
      if (!s) this.drawn.set(p.id, (s = { x: b.x, y: b.y, z: b.z, ex: 0, ey: 0, ez: 0 }));
      // nobody runs at 8 m/s: faster is the host catching up on commands that came late together (a dash or a pull is real)
      const v = Math.hypot(b.vx, b.vz), g = v > 8 && !p.buffs.dash && !p.buffs.pulled ? 8 / v : 1;
      const jx = b.x - s.x - b.vx * g * dt, jz = b.z - s.z - b.vz * g * dt, jy = b.y - s.y, slack = 3 * dt; // what velocity doesn't explain
      const j = Math.hypot(jx, jz);
      if (j > NET.snap) { s.ex = s.ey = s.ez = 0; } // a teleport: snap
      else if (j > slack) { const f = (j - slack) / j; s.ex -= jx * f; s.ez -= jz * f; }
      if (Math.abs(jy) > 0.5 && Math.abs(jy) < NET.snap) s.ey -= jy - Math.sign(jy) * 0.5;
      s.x = b.x; s.y = b.y; s.z = b.z;
      // fade the offset, but never faster than 3 m/s on top of the body's own motion (a big one fading is a lurch too)
      const e = Math.hypot(s.ex, s.ey, s.ez), cut = e > 1e-6 ? Math.min(e * (1 - k), 3 * dt) / e : 0;
      s.ex -= s.ex * cut; s.ey -= s.ey * cut; s.ez -= s.ez * cut;
      p.pos.x = b.x + s.ex; p.pos.y = b.y + s.ey; p.pos.z = b.z + s.ez; p.yaw = b.yaw; p.pitch = b.pitch; p.vel.x = b.vx; p.vel.z = b.vz;
    }
    this.predictor.smooth(dt);
  }
  private drawn = new Map<string, { x: number; y: number; z: number; ex: number; ey: number; ez: number }>();
}

const v3 = (o: unknown): Vec | undefined => (o ? { x: (o as Vec).x, y: (o as Vec).y, z: (o as Vec).z } : undefined);

/** A snapshot effect (snapshot.ts effectOf) back into the rules' shape. */
function effectFrom(e: Obj): Effect {
  return {
    id: e.id as number, kind: e.kind as Effect["kind"], owner: e.owner as string, team: e.team as 0 | 1, pos: { x: e.x as number, y: e.y as number, z: e.z as number },
    radius: e.radius as number, start: e.start as number, until: e.until as number, amount: e.amount as number,
    box: (e.box as Effect["box"]) ?? undefined, hp: (e.hp as number) ?? undefined, popAt: (e.popAt as number) ?? undefined, armAt: (e.armAt as number) ?? undefined,
    thrown: (e.thrown as number) ?? undefined, from: v3(e.from), arc: (e.arc as number) ?? undefined, via: v3(e.via), bounce: (e.bounce as boolean) ?? undefined,
    to: v3(e.to), yaw: (e.yaw as number) ?? undefined, target: (e.target as string) ?? null, done: (e.done as boolean) ?? undefined,
  };
}

/** A snapshot player onto the rules' player (positions for others come from the interpolator, yours from prediction). */
function playerFrom(p: Player, q: Obj, now: number) {
  p.team = q.team as 0 | 1; p.hero = q.hero as string; p.bot = !!q.bot; p.name = (q.name as string) ?? p.name;
  p.kills = q.k as number; p.deaths = q.d as number; p.assists = q.a as number;
  p.damage = (q.dmg as number) ?? p.damage; p.ult = (q.ult as number) ?? p.ult;
  p.spotted = q.spotted ? now + 0.5 : 0;
  if (q.funds !== undefined) { // yours: the rest is in `me` (prediction state)
    p.funds = q.funds as number;
    if (q.report) p.report = q.report as Player["report"];
    p.killedBy = (q.killedBy as Player["killedBy"]) ?? null;
    return;
  }
  p.alive = !!q.alive; p.crouching = !!q.crouching; p.slot = q.slot as Player["slot"]; p.primary = (q.primary as string) ?? null; p.sidearm = q.sidearm as string;
  p.hp = q.hp as number; p.acting = !!q.acting; p.ads = (q.ads as number) ?? 0;
  p.reloadUntil = (q.rl as number) ?? 0; p.defuse = (q.df as number) ?? 0; p.onGround = !q.air;
  const st = (q.status as Obj) ?? {}, b = p.buffs, on = (x: unknown) => (x ? now + 0.5 : 0);
  Object.assign(b, noBuffs(), {
    revealed: on(q.revealed), exposed: on(st.exposed), concussed: on(st.concussed), tethered: on(st.tethered), detained: on(st.detained),
    mired: on(st.mired), pulled: on(st.pulled), haste: on(st.haste), furnace: on(st.furnace), dash: on(st.dash), healUntil: on(st.healing),
    overshield: (st.shield as number) ?? 0, overshieldUntil: st.shield ? now + 0.5 : 0,
  });
  const c = q.cast as Obj | null;
  p.cast = c ? { key: c.key as Player["prevAbility"] & string, kind: c.kind as Effect["kind"], start: c.start as number, release: c.release as number, end: c.end as number, target: (c.target as string) ?? null, aim: { ...p.pos }, released: now >= (c.release as number) } as Player["cast"] : null;
  const sp = q.special as Obj | null;
  p.special = sp ? { kind: sp.kind as "talons" | "lance", until: sp.until as number, left: sp.left as number, next: 0 } : null;
}
