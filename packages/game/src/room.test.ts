// The online host's front door (room.ts): every guest message is untrusted. Parsing clamps or drops it, the room rate-
// limits and size-limits each sender, and nothing a guest sends can throw, stall the room, or break the match's state.
// The diff snapshots it sends rebuild exactly the host's view.
import { describe, expect, it } from "vitest";
import { BotController, NET, RoomCore, WEAPONS, createMatch, diffSnapshot, parseCmds, parseInput, patchSnapshot, seatPlayers, snapshot, step, visibleEvents, type Match } from "./index";

const room = (seed = 2) => {
  const m = createMatch({ map: "kiln", seed, players: seatPlayers([{ pid: "g1", name: "Guest", hero: "rider", team: 0 }, { pid: "g2", name: "Two", hero: "mama", team: 1 }]) });
  return { m, r: new RoomCore(m, new BotController("normal", seed)) };
};
const cmd = (seq: number, o: Record<string, unknown> = {}) => ({ seq, mx: 0, mz: 1, yaw: 0, pitch: 0, slot: "primary", ...o });
const send = (r: RoomCore, pid: string, msg: unknown, now = 0) => r.message(pid, typeof msg === "string" ? msg : JSON.stringify(msg), now);

/** Every number in the match a guest could reach is finite and in range. */
function sane(m: Match) {
  for (const p of m.players) {
    for (const v of [p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z, p.yaw, p.pitch, p.hp, p.armor, p.funds, p.ult]) expect(Number.isFinite(v)).toBe(true);
    expect(p.hp).toBeGreaterThanOrEqual(0);
    expect(p.hp).toBeLessThanOrEqual(150);
    expect(p.funds).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(p.funds)).toBe(true);
    expect(Math.abs(p.pitch)).toBeLessThanOrEqual(1.5);
    expect(p.pos.x).toBeGreaterThanOrEqual(0); expect(p.pos.z).toBeGreaterThanOrEqual(0);
    expect(p.pos.x).toBeLessThanOrEqual(m.map.size.x); expect(p.pos.z).toBeLessThanOrEqual(m.map.size.z);
  }
}

describe("parseInput: clamps every number, whitelists every enum", () => {
  it("out-of-range and non-finite numbers are clamped or zeroed; booleans must be true, not truthy", () => {
    const c = parseInput({ mx: 9, mz: -Infinity, yaw: 1e9, pitch: NaN, ads: 7.6, jump: 1, fire: "true", crouch: true, slot: "rocket", ability: "Z", turn: 99, mark: { x: "a", z: 1e9 } })!;
    expect(c).toMatchObject({ mx: 1, mz: 0, yaw: 1e4, pitch: 0, ads: 2, jump: false, fire: false, crouch: true, slot: "primary", ability: null, turn: 3, mark: { x: 0, z: 1e4 } });
    expect(parseInput({ pitch: -5 })!.pitch).toBe(-1.45);
  });
  it("junk is null, and a prototype-polluting payload stays a plain command", () => {
    for (const x of [null, undefined, 0, "cmd", true, Symbol.iterator]) expect(parseInput(x)).toBeNull();
    const c = parseInput(JSON.parse('{"__proto__": {"fire": true}, "constructor": {"prototype": {"fire": true}}}'))!;
    expect(c.fire).toBe(false);
    expect(({} as { fire?: boolean }).fire).toBeUndefined(); // Object.prototype untouched
  });
});

describe("parseCmds: a bundle of 1 to 8 numbered commands", () => {
  it("rejects empty, oversized, unnumbered and badly numbered bundles", () => {
    expect(parseCmds([])).toBeNull();
    expect(parseCmds(Array.from({ length: 9 }, (_, i) => cmd(i + 1)))).toBeNull();
    expect(parseCmds([{ mx: 1 }])).toBeNull();
    for (const seq of [0, -1, 1.5, "2", null, NaN]) expect(parseCmds([cmd(seq as number)])).toBeNull();
    expect(parseCmds([cmd(1), null])).toBeNull();
    expect(parseCmds({ length: 1, 0: cmd(1) })).toBeNull(); // array-like isn't an array
    expect(parseCmds([cmd(1), cmd(2)])!.map((c) => c.seq)).toEqual([1, 2]);
  });
});

describe("seatPlayers", () => {
  it("fills to three a side with bots, never two of one hero on a team", () => {
    for (const seats of [[], [{ pid: "a", name: "A", hero: "rider", team: 0 as const }], [0, 1, 2].map((i) => ({ pid: `a${i}`, name: "A", hero: ["rider", "mama", "helper"][i]!, team: 1 as const }))]) {
      const ps = seatPlayers(seats);
      expect(ps).toHaveLength(6);
      for (const team of [0, 1]) {
        const on = ps.filter((p) => p.team === team);
        expect(on).toHaveLength(3);
        expect(new Set(on.map((p) => p.hero)).size).toBe(3);
      }
      expect(new Set(ps.map((p) => p.id)).size).toBe(6);
      expect(ps.filter((p) => !p.bot).map((p) => p.id)).toEqual(seats.map((s) => s.pid));
    }
  });
});

describe("RoomCore.message", () => {
  it("drops anything over 4 KB, non-strings, bad JSON and JSON that isn't an object", () => {
    const { r } = room();
    r.connect("g1");
    for (const bad of [42, null, { t: "cmds" }, "{", "null", "[]", '"cmds"', `{"t":"cmds","cmds":[${JSON.stringify(cmd(1))}],"pad":"${"x".repeat(4100)}"}`]) {
      expect(() => r.message("g1", bad as unknown, 0)).not.toThrow();
    }
    expect(r.queued("g1")).toBe(0);
    send(r, "g1", { t: "cmds", cmds: [cmd(1)] });
    expect(r.queued("g1")).toBe(1);
  });
  it("rate limit: at most hz × 2 messages a second per sender; the next second starts fresh; others aren't affected", () => {
    const { m, r } = room();
    r.connect("g1"); r.connect("g2");
    const g1 = m.players.find((p) => p.id === "g1")!, g2 = m.players.find((p) => p.id === "g2")!;
    g1.funds = g2.funds = 4000;
    for (let i = 1; i <= 40; i++) r.message("g1", "{}", 10, 20); // 40 = 20 Hz × 2: the second's whole allowance
    r.message("g1", JSON.stringify({ t: "buy", item: "wasp" }), 500, 20); // the 41st in the same second: dropped
    expect(g1.primary).toBeNull();
    r.message("g2", JSON.stringify({ t: "buy", item: "wasp" }), 500, 20); // someone else's allowance is their own
    expect(g2.primary).toBe("wasp");
    r.message("g1", JSON.stringify({ t: "buy", item: "wasp" }), 1011, 20); // a new second
    expect(g1.primary).toBe("wasp");
  });
  it("replayed or out-of-order commands are applied once, in order", () => {
    const { r } = room();
    r.connect("g1");
    send(r, "g1", { t: "cmds", cmds: [cmd(1), cmd(2)] });
    send(r, "g1", { t: "cmds", cmds: [cmd(2), cmd(1)] }, 100); // a replay
    expect(r.queued("g1")).toBe(2);
  });
  it("buy, sell and request go through the rules (phase, funds, owner); a guest can't shop for someone else", () => {
    const { m, r } = room();
    r.connect("g1");
    const g1 = m.players.find((p) => p.id === "g1")!, g2 = m.players.find((p) => p.id === "g2")!;
    expect(m.phase).toBe("buy");
    g1.funds = 4000; g2.funds = 4000;
    const f1 = g1.funds, f2 = g2.funds;
    send(r, "g1", { t: "buy", item: "wasp" });
    expect(g1.primary).toBe("wasp");
    expect(g1.funds).toBe(f1 - WEAPONS.wasp!.price);
    send(r, "g1", { t: "sell", item: "wasp" }, 50);
    expect([g1.primary, g1.funds]).toEqual([null, f1]);
    g1.funds = 100;
    send(r, "g1", { t: "buy", item: "lancer" }, 55); // can't afford it
    expect([g1.primary, g1.funds]).toEqual([null, 100]);
    g1.funds = f1;
    for (const item of [123, null, { id: "wasp" }, "__proto__", "nothing"]) send(r, "g1", { t: "buy", item }, 60);
    expect(g1.funds).toBe(f1);
    send(r, "g1", { t: "buy", item: "wasp", for: "g2" }, 70); // no gifting by message: it's for the sender
    expect(g2.funds).toBe(f2);
    expect(g2.primary).toBeNull();
    m.phase = "combat";
    const before = g1.funds;
    send(r, "g1", { t: "buy", item: "ranger" }, 80); // the shop is shut outside the buy phase
    expect([g1.funds, g1.primary]).toEqual([before, "wasp"]);
  });
  it("a message from someone not in the match changes nothing and doesn't throw", () => {
    const { m, r } = room();
    const before = JSON.stringify(snapshot(m));
    for (const msg of [{ t: "cmds", cmds: [cmd(1)] }, { t: "buy", item: "lancer" }]) send(r, "stranger", msg);
    expect(JSON.stringify(snapshot(m))).toBe(before);
    expect(r.connect("stranger")).toBeNull();
  });
});

describe("a hostile guest", () => {
  it("20 s of random garbage, floods and extreme commands mixed with play: the room never throws and the match stays sane", () => {
    const { m, r } = room(7);
    r.connect("g1"); r.connect("g2");
    let seed = 99, seq = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const junk = () => {
      const pick = Math.floor(rnd() * 10);
      const wild = () => [NaN, Infinity, -1e308, 1e308, "x", null, [], {}, true, -0][Math.floor(rnd() * 10)];
      if (pick === 0) return "\u0000".repeat(Math.floor(rnd() * 5000));
      if (pick === 1) return '{"t":"cmds","cmds":' + "[".repeat(200) + "]".repeat(200) + "}"; // deep nesting
      if (pick === 2) return { t: "cmds", cmds: [{ seq: seq++, mx: wild(), mz: wild(), yaw: wild(), pitch: wild(), ads: wild(), view: wild(), turn: wild(), mark: { x: wild(), z: wild() }, slot: wild(), ability: wild(), call: wild(), fire: true }] };
      if (pick === 3) return { t: ["buy", "sell", "request"][Math.floor(rnd() * 3)], item: Object.keys(WEAPONS)[Math.floor(rnd() * 12)] ?? "armor" };
      if (pick === 4) return { t: "cmds", cmds: [cmd(Math.floor(rnd() * 1e9))] }; // a seq leap (skips ahead)
      if (pick === 5) return { t: "cmds", cmds: Array.from({ length: 8 }, () => cmd(seq++, { fire: true, jump: true, ability: "CQEX"[Math.floor(rnd() * 4)], yaw: rnd() * 1e4, pitch: rnd() * 3 - 1.5 })) };
      if (pick === 6) return { t: rnd() > 0.5 ? "hello" : "start", cmds: [cmd(seq++)] };
      return { t: "cmds", cmds: [cmd(seq++, { mx: rnd() * 2 - 1, mz: rnd() * 2 - 1, yaw: rnd() * 6, fire: rnd() > 0.5, crouch: rnd() > 0.8 })] };
    };
    const mirror: Record<string, Record<string, unknown>> = {};
    for (let t = 0; t < 20 * 30; t++) {
      const now = t * (1000 / 30);
      for (let k = 0; k < 4; k++) expect(() => send(r, "g1", junk(), now)).not.toThrow();
      send(r, "g2", { t: "cmds", cmds: [cmd(t + 1, { yaw: t / 50 })] }, now);
      let out!: ReturnType<RoomCore["tick"]>;
      expect(() => { out = r.tick(); }).not.toThrow();
      // the honest guest's mirror, rebuilt from diffs, matches the host's own view every tick
      const msg = out.get("g2");
      if (msg?.t === "s") {
        if (!mirror.g2) mirror.g2 = {};
        patchSnapshot(mirror.g2, msg.d);
        const full = JSON.parse(JSON.stringify({ ...snapshot(m, "g2"), events: [] }));
        expect({ ...mirror.g2, events: [] }).toEqual(full);
      }
      if (t % 30 === 0) sane(m);
    }
    sane(m);
    expect(m.time).toBeGreaterThan(15); // it kept running
  });
});

describe("diff snapshots", () => {
  it("a diff patched onto the previous state gives the next, for 30 s of a bot match, including keys that vanish", () => {
    const m = createMatch({ map: "driftyard", seed: 5, players: seatPlayers([]) }), bots = new BotController("hard", 5);
    let prev: Record<string, unknown> | null = null;
    const mirror: Record<string, unknown> = {};
    for (let t = 0; t < 30 * 30; t++) {
      m.events = [];
      step(m, NET.tick, bots.think(m, NET.tick)); // the bots drive every seat
      const next = JSON.parse(JSON.stringify({ ...snapshot(m, "bot0"), events: visibleEvents(m, m.events, "bot0") }));
      patchSnapshot(mirror, diffSnapshot(prev, next));
      expect(mirror).toEqual(next);
      prev = next;
    }
  });
});

describe("a player whose line has fallen behind", () => {
  it("gets at most a second of updates, then one difference that brings them to now, with what happened meanwhile", () => {
    const { r } = room(), hello = r.connect("g1")!, mirror: Record<string, unknown> = {};
    r.connect("g2");
    let sent = 0, events = 0;
    const take = (out: ReturnType<RoomCore["tick"]>) => { const m = out.get("g1"); if (m?.t === "s") { sent++; patchSnapshot(mirror, m.d); events += (mirror.events as unknown[]).length; } return m; };
    for (let i = 0; i < NET.inFlight; i++) expect(take(r.tick())).toBeDefined();
    for (let i = 0; i < 90; i++) { // three seconds without a word from them
      if (i === 40) r.m.events.push({ t: "phase", phase: "combat" } as never);
      send(r, "g2", { t: "cmds", cmds: [cmd(i + 1)], got: i + NET.inFlight }, i * 100);
      const out = r.tick();
      expect(take(out)).toBeUndefined();
      expect(out.get("g2"), "the others don't wait").toBeDefined();
    }
    expect(sent).toBe(NET.inFlight);
    const before = events;
    send(r, "g1", { t: "cmds", cmds: [cmd(1)], got: 1e9 }, 20000); // (a silly number counts as all of them)
    expect(take(r.tick())).toBeDefined();
    expect(events - before).toBeGreaterThan(0);
    expect({ time: mirror.time, phaseT: mirror.phaseT }).toEqual({ time: snapshot(r.m, "g1").time, phaseT: snapshot(r.m, "g1").phaseT });
    expect(hello.t).toBe("welcome");
    for (let i = 0; i < NET.inFlight * 2; i++) r.tick();
    r.m.over = true;
    expect(take(r.tick()), "the result reaches them however far behind they are").toBeDefined();
  });
});

describe("a slow connection doesn't cancel what you hold", () => {
  const planting = () => {
    const { m, r } = room();
    r.connect("g1"); r.botInputs = {};
    for (const p of m.players) if (p.id !== "g1") { p.alive = p.team === 1; p.pos = { ...m.map.spawns.def[0]! }; p.bot = false; }
    m.phase = "combat"; m.phaseT = m.phaseTotal = 90;
    const me = m.players.find((p) => p.id === "g1")!, s = m.map.sites.A;
    me.pos = { x: (s.x0 + s.x1) / 2, y: 0, z: (s.z0 + s.z1) / 2 };
    m.charge = { ...m.charge, state: "carried", carrier: "g1" };
    return { m, r, me };
  };
  it("commands that arrive in clumps (120 ms gaps) still plant in one go", () => {
    const { m, r, me } = planting();
    let seq = 0, worst = 0, last = 0;
    for (let t = 0; m.phase === "combat" && t < 200; t++) {
      if (t % 4 === 0) send(r, "g1", { t: "cmds", cmds: [0, 1, 2, 3].map(() => cmd(++seq, { mz: 0, use: true })) }, t * 33); // four at once, then nothing for three ticks
      r.tick();
      worst = Math.max(worst, last - me.plant); last = me.plant;
      if (m.phase !== "combat") worst = 0;
    }
    expect(worst).toBe(0);
    expect(m.phase).toBe("planted");
  });
  it("letting go cancels at once, and so does half a second of silence", () => {
    const { r, me } = planting();
    let seq = 0;
    const go = (n: number, use: boolean | null) => { for (let i = 0; i < n; i++) { if (use !== null) send(r, "g1", { t: "cmds", cmds: [cmd(++seq, { mz: 0, use })] }, seq * 33); r.tick(); } };
    go(20, true); expect(me.plant).toBeGreaterThan(0.5);
    go(1, false); expect(me.plant).toBe(0);
    go(20, true);
    go(10, null); expect(me.plant).toBeGreaterThan(0.9); // a third of a second late: still holding
    go(10, null); expect(me.plant).toBe(0);
  });
  it("a tap inside a backlog that is drained at once still counts", () => {
    const { m, r } = planting();
    send(r, "g1", { t: "cmds", cmds: [1, 2, 3, 4, 5].map((n) => cmd(n, { mz: 0, drop: n === 2 })) });
    r.tick();
    expect(m.charge.state).toBe("dropped");
  });
});
