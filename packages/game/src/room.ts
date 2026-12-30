// An online match without the transport: the host's Web Worker (apps/web client/host.worker.ts) feeds it players' messages and sends what tick()
// returns; tests drive it through a simulated network. One command per player per tick (net.ts InputQueue), bots
// for empty or disconnected seats, and each tick a diff snapshot for every connected player.
import { BotController } from "./bot";
import { HEROES, type Team } from "./data";
import { buy, requestGun, sell, step, stepPlayer, type GameEvent, type InputCommand, type Match, type PlayerSetup } from "./match";
import { InputQueue, NET, diffSnapshot, type Cmd } from "./net";
import { PROTOCOL, snapshot, visibleEvents } from "./snapshot";

type Obj = Record<string, unknown>;

/** Server → client. welcome: once on connect; s: a snapshot diff (a: the last command seq applied for you). */
export type ServerMsg =
  | { t: "welcome"; you: string; mid: string; map: string; tick: number; v: number }
  | { t: "s"; a: number; d: Obj };

/** A human in the match, as the lobby seated them. */
export interface Seat { pid: string; name: string; hero: string; team: 0 | 1; }

const SLOTS = new Set(["primary", "sidearm", "knife"]);
const KEYS = new Set(["C", "Q", "E", "X"]);
const BOT_NAMES = ["Rakib", "Shuvo", "Tanvir", "Nila", "Mitu", "Jamal"];

/** Commands that act on the press, and so must survive a drained backlog. */
const TAPS = ["use", "ping", "drop", "dropCharge", "call", "mark"] as const;
const LET_GO = 15; // ticks (0.5 s) of silence before a held use key counts as released

/** Never trust a client message: clamp numbers, whitelist enums. */
export function parseInput(x: unknown): InputCommand | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
  return {
    mx: num(o.mx, -1, 1), mz: num(o.mz, -1, 1), yaw: num(o.yaw, -1e4, 1e4), pitch: num(o.pitch, -1.45, 1.45),
    jump: o.jump === true, crouch: o.crouch === true, walk: o.walk === true, fire: o.fire === true,
    reload: o.reload === true, use: o.use === true, ping: o.ping === true, drop: o.drop === true, dropCharge: o.dropCharge === true,
    ...(Number.isInteger(o.call) ? { call: o.call as number } : {}), // the rules ignore unknown calls
    ...(typeof o.turn === "number" && Number.isFinite(o.turn) ? { turn: Math.round(num(o.turn, 0, 3)) } : {}), // quarter turns of a Forge Wall
    ...(typeof o.view === "number" && Number.isFinite(o.view) ? { view: o.view } : {}), // the rules clamp it to the last LAG_COMP s
    ...(o.mark && typeof o.mark === "object" ? { mark: { x: num((o.mark as Record<string, unknown>).x, -1e4, 1e4), z: num((o.mark as Record<string, unknown>).z, -1e4, 1e4) } } : {}), // the rules clamp it to the map
    slot: (SLOTS.has(o.slot as string) ? o.slot : "primary") as InputCommand["slot"],
    ability: (KEYS.has(o.ability as string) ? o.ability : null) as InputCommand["ability"],
    ads: Math.round(num(o.ads, 0, 2)), // the rules cap it at the gun's zoom levels
  };
}

/** The match's six players: the seated humans, then bots for the empty seats. */
export function seatPlayers(seats: Seat[]): PlayerSetup[] {
  const players: PlayerSetup[] = seats.map((s) => ({ id: s.pid, name: s.name, team: s.team, hero: s.hero, bot: false }));
  let n = 0;
  for (const team of [0, 1] as Team[]) {
    while (players.filter((p) => p.team === team).length < 3) {
      const used = new Set(players.filter((p) => p.team === team).map((p) => p.hero));
      players.push({ id: `bot${n}`, name: BOT_NAMES[n % BOT_NAMES.length]!, team, hero: HEROES.find((h) => !used.has(h.id))!.id, bot: true });
      n++;
    }
  }
  return players;
}

/** A bundle of numbered commands, or null. At most 8 (a bundle is NET.bundle; a backlog after a stall is a few more). */
export function parseCmds(x: unknown): Cmd[] | null {
  if (!Array.isArray(x) || x.length === 0 || x.length > 8) return null;
  const out: Cmd[] = [];
  for (const c of x) {
    const cmd = parseInput(c), seq = (c as { seq?: unknown } | null)?.seq;
    if (!cmd || !Number.isInteger(seq) || (seq as number) < 1) return null;
    out.push({ ...cmd, seq: seq as number });
  }
  return out;
}

export class RoomCore {
  private queues = new Map<string, InputQueue>();
  private rate = new Map<string, { at: number; n: number }>();
  private sent = new Map<string, Obj>();
  /** how far each connection has got: updates sent, updates the player says have arrived, and the events since the last one sent */
  private flow = new Map<string, { sent: number; got: number; events: GameEvent[] }>();
  private pending: GameEvent[] = [];
  private ticks = 0;
  /** ticks in a row without a command, for each player */
  private silent = new Map<string, number>();
  /** what the bots last decided (they think every other tick) */
  botInputs: Record<string, InputCommand> = {};

  /** `log`: where errors go (the rules package has no console; the host's worker passes console.error). */
  constructor(readonly m: Match, private bots: BotController, readonly mid = "", private log: (what: string, err: unknown) => void = () => {}) {
    m.lagComp = []; // shots are judged where the shooter saw the target (match.ts rewound)
  }

  /** A player's socket opened (first time, or back after a drop): the next snapshot is a full one. */
  connect(pid: string): ServerMsg | null {
    const p = this.m.players.find((x) => x.id === pid);
    if (!p) return null;
    p.bot = false; // a bot was holding the seat: hand it back
    this.queues.set(pid, new InputQueue());
    this.sent.delete(pid);
    this.flow.set(pid, { sent: 0, got: 0, events: [] });
    return { t: "welcome", you: pid, mid: this.mid, map: this.m.map.id, tick: NET.tick, v: PROTOCOL };
  }

  /** The socket closed: a bot plays the seat until they're back. */
  disconnect(pid: string) {
    const p = this.m.players.find((x) => x.id === pid);
    if (p) p.bot = true;
    this.queues.delete(pid);
    this.silent.delete(pid);
    this.sent.delete(pid);
    this.flow.delete(pid);
  }

  /** Commands from a player (already validated). */
  input(pid: string, cmds: Cmd[]) { this.queues.get(pid)?.push(cmds); }

  /**
   * A raw message from a player's connection (never trusted): at most 4 KB and `hz` × 2 a second, then commands or a
   * shop action. Anything else is dropped. `now` in ms.
   */
  message(pid: string, data: unknown, now: number, hz = 30) {
    if (typeof data !== "string" || data.length > 4096) return;
    const r = this.rate.get(pid) ?? { at: now, n: 0 };
    if (now - r.at > 1000) { r.at = now; r.n = 0; }
    this.rate.set(pid, r);
    if (++r.n > hz * 2) return; // flooding: drop
    let msg: { t?: string; cmds?: unknown; got?: unknown; item?: unknown };
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== "object") return; // "null" parses too, and a throw here stalls the room
    const m = this.m;
    if (msg.t === "cmds") { const f = this.flow.get(pid); if (f && Number.isInteger(msg.got)) f.got = Math.max(f.got, Math.min(f.sent, msg.got as number)); const cmds = parseCmds(msg.cmds); if (cmds) this.input(pid, cmds); }
    else if (msg.t === "buy" && typeof msg.item === "string") buy(m, pid, msg.item);
    else if (msg.t === "sell" && typeof msg.item === "string") sell(m, pid, msg.item);
    else if (msg.t === "request" && typeof msg.item === "string") requestGun(m, pid, msg.item);
  }

  /** One server tick. Returns the message for each connected player. */
  tick(): Map<string, ServerMsg> {
    const m = this.m;
    // Bots decide 15 times a second; a bot bug must never stall the room (it would throw every tick)
    if (this.ticks % 2 === 0) try { this.botInputs = this.bots.think(m, NET.tick * 2); } catch (err) { this.log("bot think", err); }
    this.ticks++;
    const inputs: Record<string, InputCommand> = {};
    for (const p of m.players) if (p.bot && this.botInputs[p.id]) inputs[p.id] = this.botInputs[p.id]!;
    const skip = new Set<string>();
    try {
      for (const [pid, q] of this.queues) {
        const p = m.players.find((x) => x.id === pid);
        if (!p) continue;
        const tap: Partial<InputCommand> = {}; // presses in the drained commands: a one-tick tap of F or G still counts
        while (q.length > NET.queueTarget) { // a backlog: drain it now
          const c = q.next()!;
          for (const k of TAPS) if (c[k] !== undefined && c[k] !== false) (tap as Record<string, unknown>)[k] = c[k];
          stepPlayer(m, p, c, NET.tick);
        }
        const c = q.next(), quiet = c ? 0 : (this.silent.get(pid) ?? 0) + 1;
        this.silent.set(pid, quiet);
        if (c) inputs[pid] = { ...c, ...tap };
        else { skip.add(pid); if (quiet > LET_GO) p.prevUse = false; } // nothing yet: hold (never guess: the client predicted exactly its own)
      }
      step(m, NET.tick, inputs, skip);
    } catch (err) { this.log("step", err); m.events = []; }
    if (m.events.some((e) => e.t === "phase" && e.phase === "buy")) this.botInputs = {}; // last round's yaw/move mustn't leak
    this.pending.push(...m.events);
    m.events = [];
    const out = new Map<string, ServerMsg>();
    for (const [pid, q] of this.queues) {
      const f = this.flow.get(pid)!;
      f.events.push(...visibleEvents(m, this.pending, pid) as GameEvent[]);
      // Their line is behind (or their tab is asleep): more updates would only queue up, and each would arrive later than
      // the last. Hold them; when they catch up, one difference brings them to now. (The end of the match always goes out: nothing comes after it.)
      if (f.sent - f.got >= NET.inFlight && !m.over) { f.events.splice(0, f.events.length - 100); continue; }
      f.sent++;
      // a plain-data copy: the snapshot holds live references (ammo, buffs) that the next tick would change under it
      const full = JSON.parse(JSON.stringify({ ...snapshot(m, pid), events: f.events })) as Obj;
      out.set(pid, { t: "s", a: q.acked, d: diffSnapshot(this.sent.get(pid) ?? null, full) });
      full.events = []; f.events = [];
      this.sent.set(pid, full);
    }
    this.pending = [];
    return out;
  }

  /** The newest command from each connected player (tests, diagnostics). */
  get inputs(): Record<string, InputCommand> {
    const o: Record<string, InputCommand> = {};
    for (const [pid, q] of this.queues) if (q.latest) o[pid] = q.latest;
    return o;
  }

  /** Commands waiting for `pid` (tests, diagnostics). */
  queued(pid: string) { return this.queues.get(pid)?.length ?? 0; }
}
