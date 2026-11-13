// An online match without the transport: the Match Durable Object feeds it socket messages and sends what tick()
// returns; tests drive it through a simulated network. One command per player per tick (net.ts InputQueue), bots
// for empty or disconnected seats, and each tick a diff snapshot for every connected player.
import { BotController } from "./bot";
import { step, stepPlayer, type GameEvent, type InputCommand, type Match } from "./match";
import { InputQueue, NET, diffSnapshot, type Cmd } from "./net";
import { PROTOCOL, snapshot, visibleEvents } from "./snapshot";

type Obj = Record<string, unknown>;

/** Server → client. welcome: once on connect; s: a snapshot diff (a: the last command seq applied for you). */
export type ServerMsg =
  | { t: "welcome"; you: string; mid: string; map: string; tick: number; v: number }
  | { t: "s"; a: number; d: Obj };

export class RoomCore {
  private queues = new Map<string, InputQueue>();
  private sent = new Map<string, Obj>();
  private pending: GameEvent[] = [];
  private ticks = 0;
  /** what the bots last decided (they think every other tick) */
  botInputs: Record<string, InputCommand> = {};

  /** `log`: where errors go (the rules package has no console; the Durable Object passes console.error). */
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
    return { t: "welcome", you: pid, mid: this.mid, map: this.m.map.id, tick: NET.tick, v: PROTOCOL };
  }

  /** The socket closed: a bot plays the seat until they're back. */
  disconnect(pid: string) {
    const p = this.m.players.find((x) => x.id === pid);
    if (p) p.bot = true;
    this.queues.delete(pid);
    this.sent.delete(pid);
  }

  /** Commands from a player (already validated). */
  input(pid: string, cmds: Cmd[]) { this.queues.get(pid)?.push(cmds); }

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
        while (q.length > NET.queueTarget) stepPlayer(m, p, q.next()!, NET.tick); // a backlog: drain it now
        const c = q.next();
        if (c) inputs[pid] = c; else skip.add(pid); // nothing yet: hold (never guess: the client predicted exactly its own)
      }
      step(m, NET.tick, inputs, skip);
    } catch (err) { this.log("step", err); m.events = []; }
    if (m.events.some((e) => e.t === "phase" && e.phase === "buy")) this.botInputs = {}; // last round's yaw/move mustn't leak
    this.pending.push(...m.events);
    m.events = [];
    const out = new Map<string, ServerMsg>();
    for (const [pid, q] of this.queues) {
      // a plain-data copy: the snapshot holds live references (ammo, buffs) that the next tick would change under it
      const full = JSON.parse(JSON.stringify({ ...snapshot(m, pid), events: visibleEvents(m, this.pending, pid) })) as Obj;
      out.set(pid, { t: "s", a: q.acked, d: diffSnapshot(this.sent.get(pid) ?? null, full) });
      full.events = [];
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
