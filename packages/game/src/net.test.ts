import { describe, expect, it } from "vitest";
import { BotController } from "./bot";
import { buy, createMatch, idleInput, predictPlayer, step, type Match } from "./match";
import { InputQueue, Interpolator, NET, Predictor, diffSnapshot, patchSnapshot, predState, type Cmd } from "./net";
import { snapshot } from "./snapshot";
import { RoomCore, type ServerMsg } from "./room";
import { ClientCore } from "./client";

const six = () => createMatch({ map: "kiln", seed: 4, players: [0, 1, 2, 3, 4, 5].map((i) => ({ id: `p${i}`, name: `P${i}`, team: (i < 3 ? 0 : 1) as 0 | 1, hero: ["rider", "guard", "helper", "mama", "news", "ammu"][i]!, bot: true })) });
const cmd = (seq: number, mx = 0): Cmd => ({ ...idleInput(0, 0), mx, seq });

describe("InputQueue (server)", () => {
  it("applies one command per tick in order, ignores repeats and old ones, acks what it applied", () => {
    const q = new InputQueue();
    q.push([cmd(1, 1), cmd(2, -1)]);
    q.push([cmd(2, 0.5), cmd(1, 0.5)]); // resent / out of date
    expect(q.next()!.mx).toBe(1); expect(q.acked).toBe(1);
    expect(q.next()!.mx).toBe(-1); expect(q.acked).toBe(2);
  });

  it("starved: nothing (the player holds this tick; no guessed command the client never predicted)", () => {
    const q = new InputQueue();
    q.push([cmd(1, 1)]);
    expect(q.next()!.mx).toBe(1);
    expect(q.next()).toBeNull();
    expect(q.acked).toBe(1);
  });

  it("a flood beyond NET.queueMax is cut", () => {
    const q = new InputQueue();
    q.push(Array.from({ length: 20 }, (_, i) => cmd(i + 1)));
    expect(q.length).toBe(NET.queueMax);
    expect(q.next()!).toBeTruthy();
    expect(q.acked).toBe(20 - NET.queueMax + 1);
  });
});

describe("snapshot diffs", () => {
  it("patching every diff onto the client's copy gives exactly the full snapshot, tick after tick", () => {
    const m = six(), bots = new BotController("hard", 3);
    let sent: Record<string, unknown> | null = null;
    const mirror: Record<string, unknown> = {};
    let full = 0, diffs = 0;
    for (let i = 0; i < 300; i++) {
      step(m, NET.tick, bots.think(m, NET.tick));
      const now = JSON.parse(JSON.stringify(snapshot(m, "p0")));
      const d = diffSnapshot(sent, now);
      patchSnapshot(mirror, JSON.parse(JSON.stringify(d)));
      expect({ ...mirror, events: [] }).toEqual({ ...now, events: [] });
      full += JSON.stringify(now).length; diffs += JSON.stringify(d).length;
      sent = now; m.events = [];
    }
    expect(diffs / full, "diffs are a fraction of the full snapshots").toBeLessThan(0.35);
  });
});

describe("prediction", () => {
  it("replaying the same commands from the server's state lands exactly where the prediction did", () => {
    const m = six(), p = m.players[0]!;
    m.phase = "combat"; m.phaseT = 99;
    const server: Match = JSON.parse(JSON.stringify(m)); server.map = m.map; // the server's copy
    const pr = new Predictor(m, () => m.players[0]!);
    const cmds = Array.from({ length: 30 }, (_, i) => ({ ...idleInput(i * 0.05, 0), mz: 1, mx: i % 10 < 5 ? 1 : -1, jump: i === 12 }));
    for (const c of cmds) pr.step(c);
    for (const c of cmds.slice(0, 20)) { server.time += NET.tick; predictPlayer(server, server.players[0]!, c, NET.tick); } // the server is 10 behind
    const off = pr.reconcile(predState(server.players[0]!), 20, server.time);
    expect(off).toBeLessThan(1e-6);
    expect(pr.unacked).toBe(10);
    expect(p.pos.z).not.toBe(server.players[0]!.pos.z); // still ahead of the server: the 10 unacked are replayed
  });

  it("a gun bought on the host comes to hand and stays there, with commands for the pistol still on their way", () => {
    const m = six(), p = m.players[0]!, server: Match = JSON.parse(JSON.stringify(m)); server.map = m.map;
    const q = server.players[0]!, pr = new Predictor(m, () => m.players[0]!), sent: ReturnType<Predictor["step"]>[] = [], back: { s: ReturnType<typeof predState>; a: number }[] = [];
    let done = 0;
    for (let i = 0; i < 60; i++) { // 5 ticks each way, the buy at tick 20
      sent.push(pr.step(idleInput(0, 0, i === 18 ? "knife" : p.slot))); // the client asks for what it holds; the knife key reaches the host after the buy
      if (i === 20) { q.funds = 9000; expect(buy(server, q.id, "lancer")).toBe(true); }
      server.time += NET.tick;
      if (i >= 5) { predictPlayer(server, q, sent[i - 5]!, NET.tick); done = sent[i - 5]!.seq; }
      back.push({ s: JSON.parse(JSON.stringify(predState(q))), a: done });
      if (i >= 5) pr.reconcile(back[i - 5]!.s, back[i - 5]!.a, server.time);
      if (i >= 20) expect(q.slot).toBe("primary");
      if (i >= 26) expect(p.slot).toBe("primary");
    }
    expect(q.handed).toBe(false);
  });

  it("predicting never touches anyone else or the world (no damage, no effects)", () => {
    const m = six(), p = m.players[0]!, foe = m.players[3]!;
    m.phase = "combat"; m.phaseT = 99;
    foe.pos = { x: p.pos.x, y: 0, z: p.pos.z - 5 };
    p.primary = "ranger"; p.slot = "primary"; p.ammo.ranger = { mag: 30, reserve: 90 };
    const hp = foe.hp;
    for (let i = 0; i < 10; i++) predictPlayer(m, p, { ...idleInput(0, -0.05, "primary"), fire: true }, NET.tick);
    expect(foe.hp).toBe(hp);
    expect(m.events.some((e) => e.t === "shot")).toBe(true); // the tracer and sound still play
    expect(m.events.some((e) => e.t === "hit")).toBe(false);
  });
});

describe("lag compensation", () => {
  it("a shot is judged where the target was at the shooter's view time, not where it is now", () => {
    const m = six(), a = m.players[0]!, b = m.players[3]!;
    m.phase = "combat"; m.phaseT = 99; m.lagComp = [];
    for (const p of m.players) if (p !== a && p !== b) { p.alive = false; }
    a.pos = { x: 36, y: 0, z: 51 }; b.pos = { x: 36, y: 0, z: 41 };
    a.primary = "ranger"; a.slot = "primary"; a.ammo.ranger = { mag: 30, reserve: 90 };
    // b runs right for 0.3 s (~1.6 m: off the line a aims down)
    for (let i = 0; i < 9; i++) step(m, NET.tick, { p3: { ...idleInput(0, 0), mx: 1 } });
    const view = m.time - 0.3 + NET.tick; // a saw b back at the start
    const aim = { ...idleInput(0, Math.atan2(1.2 - 1.6, 10), "primary"), fire: true, ads: 1 };
    const hpBefore = b.hp;
    step(m, NET.tick, { p0: { ...aim, view } });
    expect(b.hp, "rewound: the shot lands").toBeLessThan(hpBefore);
    // and a target already 0.3 s past where it was isn't hit with no view time
    const m2 = six(), a2 = m2.players[0]!, b2 = m2.players[3]!;
    m2.phase = "combat"; m2.phaseT = 99; m2.lagComp = [];
    for (const p of m2.players) if (p !== a2 && p !== b2) p.alive = false;
    a2.pos = { x: 36, y: 0, z: 51 }; b2.pos = { x: 36, y: 0, z: 41 };
    a2.primary = "ranger"; a2.slot = "primary"; a2.ammo.ranger = { mag: 30, reserve: 90 };
    for (let i = 0; i < 9; i++) step(m2, NET.tick, { p3: { ...idleInput(0, 0), mx: 1 } });
    step(m2, NET.tick, { p0: aim });
    expect(b2.hp).toBe(100);
    expect(b.pos.x, "rewinding put the target back afterwards").toBeCloseTo(b2.pos.x, 5);
  });
});

describe("Interpolator", () => {
  it("between snapshots it follows the line; past the newest it extrapolates 0.1 s at most", () => {
    const it = new Interpolator(), body = (x: number, vx: number) => new Map([["b", { x, y: 0, z: 0, yaw: 0, pitch: 0, vx, vz: 0 }]]);
    it.push(1, body(0, 3)); it.push(1 + NET.tick, body(0.1, 3));
    const out = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0 };
    it.sample("b", 1 + NET.tick / 2, out); expect(out.x).toBeCloseTo(0.05, 6);
    it.sample("b", 2, out); expect(out.x).toBeCloseTo(0.1 + 3 * 0.1, 6);
  });
});

describe("what every client knows about everyone", () => {
  it("others' damage, ult points, reload, defuse and jumps reach the client (scoreboard, MVP, reload animation, checkpoint chime)", () => {
    const m = six(), room = new RoomCore(m, new BotController("normal", 1));
    m.phase = "combat"; m.phaseT = 99;
    const welcome = room.connect("p0") as Extract<ServerMsg, { t: "welcome" }>;
    const snap = () => room.tick().get("p0") as Extract<ServerMsg, { t: "s" }>;
    const c = new ClientCore(welcome, snap(), 0);
    const foe = m.players[3]!;
    foe.damage = 212.4; foe.ult = 5; foe.reloadUntil = m.time + 1.5; foe.defuse = 2.25; foe.onGround = false;
    c.receive(snap(), NET.tick);
    const seen = c.m.players.find((p) => p.id === "p3")!;
    expect(seen.damage).toBe(212);
    expect(seen.ult).toBe(5);
    expect(seen.reloadUntil).toBeGreaterThan(c.m.time);
    expect(seen.defuse).toBeCloseTo(2.25, 2);
    expect(seen.onGround, "in the air: the jump clip, no footsteps").toBe(false);
  });
});
