// The online stack end to end, without sockets: the server room (room.ts) and two clients (client.ts) talking JSON
// through a simulated connection: 75 ms each way (150 ms ping), jitter and lost packets. Down (snapshots) everything
// arrives in order and a loss is a stall (the retransmit) that holds up what is behind it; up (commands) it is gone.
import { describe, expect, it } from "vitest";
import { BotController } from "./bot";
import { ClientCore } from "./client";
import { createMatch, dirFrom, eyeOf, idleInput, type InputCommand, type Match } from "./match";
import { NET, type Cmd } from "./net";
import { RoomCore, type ServerMsg } from "./room";

/** A deterministic random source (tests repeat exactly). */
function rng(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

/** One direction of a link. In order (snapshots; `wait`): delay + jitter, in order; `loss` of packets stall for a retransmit (one RTT). */
class Link {
  private q: { at: number; data: string }[] = [];
  private lastAt = 0;
  bytes = 0; count = 0;
  constructor(private oneWay: number, private jitter: number, private loss: number, private r: () => number, private wait = true) {}
  send(now: number, data: string) {
    let at = now + this.oneWay + (this.r() * 2 - 1) * this.jitter;
    this.bytes += data.length; this.count++;
    if (this.r() < this.loss) { if (!this.wait) return; at += this.oneWay * 2; } // lost: gone, or resent a round trip later
    if (this.wait) at = Math.max(at, this.lastAt); // nothing overtakes
    this.lastAt = at;
    this.q.push({ at, data });
    this.q.sort((a, b) => a.at - b.at);
  }
  take(now: number): string[] {
    const out: string[] = [];
    while (this.q.length && this.q[0]!.at <= now) out.push(this.q.shift()!.data);
    return out;
  }
}

interface Player {
  id: string; up: Link; down: Link; core: ClientCore | null; welcome: Extract<ServerMsg, { t: "welcome" }> | null;
  acc: number; clockOff: number; input: (c: ClientCore, t: number) => InputCommand;
}

/** Runs `secs` of a match: server at 30 Hz, each client ticking at 30 Hz on its own (offset) clock, rendering at 60 fps. */
function simulate(opts: { secs: number; oneWay: number; jitter: number; loss: number; lagComp?: boolean; players: { id: string; input: Player["input"] }[]; frame?: (t: number, ps: Player[], m: Match) => void; serverTick?: (m: Match) => void }) {
  const r = rng(7);
  const m = createMatch({ map: "kiln", seed: 3, players: ["h0", "h1", "h2", "h3", "h4", "h5"].map((id, i) => ({ id, name: id, team: (i < 3 ? 0 : 1) as 0 | 1, hero: ["rider", "guard", "helper", "mama", "news", "ammu"][i]!, bot: false })) });
  m.phase = "combat"; m.phaseT = m.phaseTotal = 999; m.clock = 9999;
  // h0 in the open yard looking north; h1 ~10 m ahead (the practice range's lane)
  const h0 = m.players[0]!, h1 = m.players[3]!;
  h0.pos = { x: 36, y: 0, z: 51 }; h1.pos = { x: 37, y: 0, z: 41 };
  for (const p of m.players) { p.primary = "ranger"; p.slot = "primary"; p.ammo.ranger = { mag: 999, reserve: 999 }; }
  const room = new RoomCore(m, new BotController("normal", 1));
  if (opts.lagComp === false) m.lagComp = undefined;
  const ps: Player[] = opts.players.map((p, i) => ({ id: p.id, up: new Link(opts.oneWay, opts.jitter, opts.loss, r, false), down: new Link(opts.oneWay, opts.jitter, opts.loss, r), core: null, welcome: null, acc: 0, clockOff: 1000 + i * 37.3, input: p.input }));
  for (const p of ps) p.down.send(0, JSON.stringify(room.connect(p.id)));
  const dt = 1 / 240;
  let serverAcc = 0;
  for (let t = 0; t < opts.secs; t += dt) {
    // server
    serverAcc += dt;
    while (serverAcc >= NET.tick) {
      serverAcc -= NET.tick;
      for (const p of ps) for (const raw of p.up.take(t)) room.message(p.id, raw, t * 1000, 100);
      for (const [pid, msg] of room.tick()) ps.find((p) => p.id === pid)!.down.send(t, JSON.stringify(msg));
      opts.serverTick?.(m);
    }
    // clients
    for (const p of ps) {
      const local = t + p.clockOff;
      for (const raw of p.down.take(t)) {
        const msg = JSON.parse(raw) as ServerMsg;
        if (msg.t === "welcome") p.welcome = msg;
        else if (!p.core) p.core = new ClientCore(p.welcome!, msg, local);
        else p.core.receive(msg, local);
      }
      const c = p.core;
      if (!c) continue;
      p.acc += dt;
      while (p.acc >= NET.tick * 1.001) { // a client clock a touch slow: the server's queue must cope
        p.acc -= NET.tick * 1.001;
        c.command(p.input(c, local), local);
        const b = c.bundle();
        if (b) p.up.send(t, JSON.stringify({ t: "cmds", cmds: b, got: c.got }));
      }
    }
    if (Math.round(t / dt) % 4 === 0) { // a 60 fps frame
      for (const p of ps) p.core?.render(t + p.clockOff, 1 / 60);
      opts.frame?.(t, ps, m);
    }
  }
  return { m, ps, room };
}

const STRAFE = (c: ClientCore, t: number): InputCommand => ({ ...idleInput(0, 0, "primary"), mx: Math.sin(t * Math.PI / 0.6) >= 0 ? 1 : -1 });
const IDLE = (c: ClientCore): InputCommand => idleInput(c.me.yaw, 0, "primary");

describe("netcode over a 150 ms, jittery, lossy connection", () => {
  it("your own movement: predicted on the spot, the server agrees (corrections stay under a few cm), nothing jumps", () => {
    const errors: number[] = [], steps: number[] = [];
    let last: { x: number; z: number } | null = null;
    const RUN = (c: ClientCore, t: number): InputCommand => ({ ...idleInput(t * 0.4, 0, "primary"), mz: 1, mx: Math.sin(t * 2) > 0.7 ? 1 : 0, jump: Math.sin(t * 3) > 0.95 });
    simulate({
      secs: 8, oneWay: 0.075, jitter: 0.015, loss: 0.02, players: [{ id: "h0", input: RUN }],
      frame: (t, ps) => {
        const c = ps[0]!.core;
        if (!c || t < 1) return;
        errors.push(c.lastError);
        const me = c.me, x = me.pos.x + c.predictor.error.x, z = me.pos.z + c.predictor.error.z; // where it's drawn
        if (last) steps.push(Math.hypot(x - last.x, z - last.z));
        last = { x, z };
      },
    });
    errors.sort((a, b) => a - b);
    const p95 = errors[Math.floor(errors.length * 0.95)]!;
    expect(p95, "95th percentile correction (m): the server applies exactly the commands predicted").toBeLessThan(0.02);
    // drawn at 60 fps: never more than a run step and a bit (no snaps, no rubber-banding)
    expect(Math.max(...steps), "largest drawn step in one frame (m)").toBeLessThan((5.4 * 1.2 / 60) * 2.5);
  });

  it("other players: drawn smoothly in the past (no jumps, no freezes while they move), ~100 ms behind", () => {
    const steps: number[] = [], delays: number[] = [];
    let last: number | null = null;
    simulate({
      secs: 8, oneWay: 0.075, jitter: 0.015, loss: 0.02, players: [{ id: "h0", input: IDLE }, { id: "h3", input: STRAFE }],
      frame: (t, ps) => {
        const c = ps[0]!.core;
        if (!c || t < 1.5) return;
        const x = c.m.players.find((p) => p.id === "h3")!.pos.x;
        if (last !== null) steps.push(Math.abs(x - last));
        last = x;
        delays.push(c.clock.delay);
      },
    });
    const max = 5.4 / 60;
    expect(Math.max(...steps), "largest step drawn in a frame (m): a leap after a stall is spread out, on any seed").toBeLessThan(0.24);
    // strafing turns every 0.6 s: a few frames at the turn are slow, a freeze (several still frames in a row) never
    let still = 0, worst = 0;
    for (const s of steps) { still = s < max * 0.05 ? still + 1 : 0; worst = Math.max(worst, still); }
    expect(worst, "longest run of frozen frames").toBeLessThanOrEqual(6);
    const avg = delays.reduce((a, b) => a + b, 0) / delays.length;
    expect(avg, "interpolation delay (s)").toBeGreaterThan(0.04);
    expect(avg).toBeLessThan(0.15);
  });

  for (const lagComp of [true, false]) {
    it(`shots at what you see ${lagComp ? "hit (lag compensation)" : "miss a strafing target without lag compensation"}`, () => {
      let shots = 0, hits = 0, fireAt = 0;
      const AIM = (c: ClientCore, t: number): InputCommand => {
        const me = c.me, target = c.m.players.find((p) => p.id === "h3")!;
        const eye = eyeOf(me), chest = { x: target.pos.x, y: target.pos.y + 1.2, z: target.pos.z };
        const dx = chest.x - eye.x, dy = chest.y - eye.y, dz = chest.z - eye.z;
        const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
        const fire = t > 2 && t - fireAt > 0.45; // single aimed taps (first-shot accuracy)
        if (fire) fireAt = t;
        return { ...idleInput(yaw, pitch, "primary"), fire, ads: 1 };
      };
      const { room } = simulate({
        secs: 10, oneWay: 0.075, jitter: 0.015, loss: 0.02, lagComp, players: [{ id: "h0", input: AIM }, { id: "h3", input: STRAFE }],
        serverTick: (m) => { const h1 = m.players[3]!; h1.hp = 1000; h1.alive = true; },
      });
      for (const e of room.m.players) void e;
      // count on the server: every shot h0 fired, and the ones that landed on h3
      const m = room.m, h0 = m.players[0]!;
      shots = h0.shots; hits = h0.hits;
      expect(shots, "shots fired").toBeGreaterThan(10);
      if (lagComp) expect(hits / shots, `hit rate (${hits}/${shots})`).toBeGreaterThan(0.85);
      else expect(hits / shots, `hit rate (${hits}/${shots})`).toBeLessThan(0.6);
      void dirFrom;
    });
  }

  it("bandwidth: diffs are a fraction of full snapshots", () => {
    const { ps } = simulate({ secs: 6, oneWay: 0.03, jitter: 0.005, loss: 0, players: [{ id: "h0", input: STRAFE }, { id: "h3", input: STRAFE }] });
    const down = ps[0]!.down, perMsg = down.bytes / down.count, perSec = down.bytes / 6;
    expect(perMsg, "bytes per snapshot").toBeLessThan(1200);
    expect(perSec / 1024, "KB per second down").toBeLessThan(36);
    // up: one message per tick, the last commands repeated in it, 30 a second
    const up = ps[0]!.up;
    expect(up.count / 6).toBeLessThan(32);
    expect(up.bytes / 6 / 1024, "KB per second up").toBeLessThan(24);
  });
});
