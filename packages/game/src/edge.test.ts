// Edge cases of the rules: boundaries, same-tick races, hostile numbers.
import { describe, expect, it } from "vitest";
import {
  ARMOR, BotController, CELL, ECONOMY, TIMINGS, WEAPONS, addUlt, buy, createMatch, damage, heroById, idleInput, playerById,
  hitPose, recoilOf, sell, sideOf, snapshot, step, teamOf, type InputCommand, type Match, type Player, type PlayerSetup, type Side,
} from "./index";

const DT = 1 / 30;
const six = (heroes = ["rider", "guard", "helper", "mama", "news", "ammu"]): PlayerSetup[] =>
  ["a0", "a1", "a2", "d0", "d1", "d2"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: heroes[i]!, bot: false }));
const tick = (m: Match, seconds: number, inputs: Record<string, InputCommand> = {}) => { for (let t = 0; t < seconds - 1e-9; t += DT) step(m, DT, inputs); };
const toCombat = (m: Match) => { while (m.phase === "buy") step(m, DT, {}); };
const side = (m: Match, s: Side) => m.players.filter((p) => sideOf(m, p.team) === s);
const kill = (m: Match, ps: Player[]) => { for (const p of ps) damage(m, p, 999, null, "charge", false); };
/** Plays the current round out: `loser` side wiped in combat, then on to the next buy phase. Returns each team's pay. */
const loseRound = (m: Match, loser: Side): [number, number] => {
  toCombat(m);
  const before = m.players.map((p) => p.funds);
  kill(m, side(m, loser));
  step(m, DT, {});
  expect(m.phase).toBe("end");
  const pay = m.players.map((p, i) => p.funds - before[i]!);
  while (m.phase === "end") step(m, DT, {});
  return [pay[0]!, pay[3]!];
};
/** Centre of the first plantable cell of site A. */
const siteCell = (m: Match) => {
  for (let r = 0; r < m.map.rows.length; r++) {
    const c = m.map.rows[r]!.indexOf("a");
    if (c >= 0 && m.map.rows[r]![c + 1] === "a") return { x: (c + 1) * CELL, y: 0, z: (r + 0.5) * CELL };
  }
  throw new Error("no site");
};

describe("economy boundaries", () => {
  it("a buy at exactly your funds goes through and leaves 0; one credit short changes nothing", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    p.funds = WEAPONS.lancer!.price - 1;
    expect(buy(m, p.id, "lancer")).toBe(false);
    expect([p.funds, p.primary, p.bought]).toEqual([WEAPONS.lancer!.price - 1, null, {}]);
    p.funds = WEAPONS.lancer!.price;
    expect(buy(m, p.id, "lancer")).toBe(true);
    expect(p.funds).toBe(0);
    expect(buy(m, p.id, "light")).toBe(false); // 0 credits: nothing but the free Pip
    expect(p.armor).toBe(0);
  });

  it("swapping a gun bought this phase counts its refund toward the new one", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    p.funds = 3000;
    expect(buy(m, p.id, "ranger")).toBe(true); // 900 left
    expect(buy(m, p.id, "longbow")).toBe(false); // 900 + 2100 < 4600
    expect([p.funds, p.primary]).toEqual([900, "ranger"]);
    expect(buy(m, p.id, "lancer")).toBe(true); // 900 + 2100 ≥ 2900
    expect(p.funds).toBe(100);
    expect(sell(m, p.id, "ranger")).toBe(false); // already refunded
    expect(sell(m, p.id, "lancer")).toBe(true);
    expect([p.funds, p.primary]).toEqual([3000, null]);
  });

  it("nothing sells back once the buy phase is over", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    expect(buy(m, p.id, "light")).toBe(true);
    toCombat(m);
    expect(sell(m, p.id, "light")).toBe(false);
    expect([p.funds, p.armor]).toEqual([ECONOMY.start - ARMOR.light.price, ARMOR.light.value]);
  });

  it("armor: no light over a full light; heavy over last round's dented armor pays full price and sells back to the dent", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    p.funds = 2000; p.armor = 25;
    expect(buy(m, p.id, "light")).toBe(false);
    p.armor = 30; // dented heavy from last round: more than a light
    expect(buy(m, p.id, "light")).toBe(false);
    expect(buy(m, p.id, "heavy")).toBe(true);
    expect([p.funds, p.armor]).toEqual([1000, 50]);
    expect(sell(m, p.id, "heavy")).toBe(true);
    expect([p.funds, p.armor]).toEqual([2000, 30]);
  });

  it("C/Q: no buy past max charges (nothing spent); only charges bought this phase sell", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!; // Delivery Bhai: Updraft 150, max 2
    p.funds = 1000; p.charges.C = 1; // one carried over
    expect(buy(m, p.id, "C")).toBe(true);
    expect(buy(m, p.id, "C")).toBe(false);
    expect([p.charges.C, p.funds]).toEqual([2, 850]);
    expect(sell(m, p.id, "C")).toBe(true);
    expect(sell(m, p.id, "C")).toBe(false); // the carried one isn't refundable
    expect([p.charges.C, p.funds]).toEqual([1, 1000]);
  });

  it("loss bonus climbs 1700 → 2200 → 2700 and stops there, all under the 9500 cap", () => {
    const m = createMatch({ players: six() });
    const lose = teamOf(m, "def"); // team 1 defends rounds 1–4
    const paid = [1, 2, 3, 4].map(() => loseRound(m, "def")[lose]);
    // 800 +1700 +2200 +2700 = 7400; +2700 would be 10100: capped at 9500
    expect(paid).toEqual([1700, 2200, 2700, ECONOMY.cap - 7400]);
  });

  it("a win resets the loss streak: the next loss pays 1700 again", () => {
    const m = createMatch({ players: six() });
    const t = teamOf(m, "def");
    expect(loseRound(m, "def")[t]).toBe(1700);
    expect(loseRound(m, "def")[t]).toBe(2200);
    expect(loseRound(m, "atk")[t]).toBe(ECONOMY.win);
    expect(loseRound(m, "def")[t]).toBe(1700);
  });

  it("a kill at the cap pays nothing more", () => {
    const m = createMatch({ players: six() });
    toCombat(m);
    const [a, , , d] = m.players;
    a!.funds = ECONOMY.cap - 100;
    damage(m, d!, 999, a!, "lancer", false);
    expect(a!.funds).toBe(ECONOMY.cap);
  });

  it("the side swap is a pistol round: start funds, no guns or armor, no loss streak, the other team carries", () => {
    const m = createMatch({ players: six() });
    for (let r = 0; r < TIMINGS.swapAfter; r++) loseRound(m, "def");
    expect(m.round).toBe(TIMINGS.swapAfter + 1);
    expect(m.lossStreak).toEqual([0, 0]);
    expect(m.players.every((p) => p.funds === ECONOMY.start && p.armor === 0 && p.primary === null && p.sidearm === "pip")).toBe(true);
    expect(playerById(m, m.charge.carrier)!.team).toBe(1);
    expect(m.phaseT).toBe(TIMINGS.buyPistol);
  });
});

describe("round races on one tick", () => {
  const carrierOnSite = () => {
    const m = createMatch({ players: six() });
    toCombat(m);
    const p = playerById(m, m.charge.carrier)!;
    p.pos = siteCell(m);
    step(m, DT, {});
    return { m, p };
  };

  it("a plant that completes on the tick the round timer runs out counts", () => {
    const { m, p } = carrierOnSite();
    p.plant = TIMINGS.plant - DT / 2; m.phaseT = DT / 2;
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    expect(m.phase).toBe("planted");
    expect(m.rounds).toEqual([]);
  });

  it("the last attacker killed mid-plant: defenders win by elimination, the Charge drops, progress is gone", () => {
    const { m, p } = carrierOnSite();
    kill(m, side(m, "atk").filter((q) => q !== p));
    tick(m, 2, { [p.id]: { ...idleInput(), use: true } });
    expect(p.plant).toBeGreaterThan(1.9);
    kill(m, [p]);
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    expect(m.rounds.at(-1)).toEqual({ winner: teamOf(m, "def"), reason: "eliminated" });
    expect([m.charge.state, p.plant, p.acting]).toEqual(["dropped", 0, false]);
  });

  it("a last-tick kill of the last defender wins the round for the attackers, like a last-tick plant", () => {
    const m = createMatch({ players: six() });
    toCombat(m);
    const atk = side(m, "atk")[0]!;
    m.phaseT = DT / 2;
    for (const d of side(m, "def")) m.effects.push({ id: m.nextId++, kind: "fire", owner: atk.id, team: atk.team, pos: { ...d.pos }, radius: 2, start: 0, until: 99, amount: 1e5 });
    step(m, DT, {});
    expect(side(m, "def").every((d) => !d.alive)).toBe(true);
    expect(m.rounds).toEqual([{ winner: teamOf(m, "atk"), reason: "eliminated" }]);
  });

  it("a defuse that completes on the tick the Charge would go off wins; nothing explodes", () => {
    const { m, p } = carrierOnSite();
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    p.plant = TIMINGS.plant;
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    expect(m.phase).toBe("planted");
    const d = side(m, "def")[0]!;
    d.pos = { ...m.charge.pos, x: m.charge.pos.x + 0.5 };
    p.pos = { ...p.pos, x: p.pos.x - 3 };
    const use = { [d.id]: { ...idleInput(), use: true } };
    step(m, DT, use);
    expect(m.charge.defuser).toBe(d.id);
    d.defuse = TIMINGS.defuse - DT / 2; m.phaseT = DT / 2;
    m.events.length = 0;
    step(m, DT, use);
    expect(m.charge.state).toBe("defused");
    expect(m.rounds).toEqual([{ winner: d.team, reason: "defused" }]);
    expect(m.events.some((e) => e.t === "explode")).toBe(false);
    expect(d.alive).toBe(true);
  });

  it("everyone dead on one tick after the plant: the attackers win (the Charge still goes off)", () => {
    const { m, p } = carrierOnSite();
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    p.plant = TIMINGS.plant;
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    kill(m, m.players);
    step(m, DT, {});
    expect(m.rounds).toEqual([{ winner: teamOf(m, "atk"), reason: "eliminated" }]);
  });

  it("the Charge's blast hits both teams inside 8 m, pays no kill and credits nobody", () => {
    const { m, p } = carrierOnSite();
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    p.plant = TIMINGS.plant;
    step(m, DT, { [p.id]: { ...idleInput(), use: true } });
    const d = side(m, "def")[0]!;
    d.pos = { ...m.charge.pos, x: m.charge.pos.x + 2 };
    const funds = m.players.map((q) => q.funds), kills = m.players.map((q) => q.kills);
    m.phaseT = DT / 2;
    step(m, DT, {});
    expect(m.rounds.at(-1)).toEqual({ winner: teamOf(m, "atk"), reason: "detonated" });
    expect([p.alive, d.alive]).toEqual([false, false]);
    expect(m.players.map((q) => q.kills)).toEqual(kills);
    // the round's pay only: the winners' win bonus, the losers' loss bonus
    expect(m.players.map((q, i) => q.funds - funds[i]!)).toEqual(m.players.map((q) => (sideOf(m, q.team) === "atk" ? ECONOMY.win : ECONOMY.loss[0])));
  });
});

describe("match end", () => {
  it("the 15:00 clock running out mid-round ends the match on the score so far; the open round isn't scored", () => {
    const m = createMatch({ players: six() });
    toCombat(m);
    m.score = [2, 1]; m.clock = DT / 2;
    step(m, DT, {});
    expect(m.result).toEqual({ winner: 0, reason: "clock", top: undefined });
    expect(m.score).toEqual([2, 1]);
    expect(m.rounds).toEqual([]);
    const t = m.time;
    step(m, DT, {}); // over: frozen
    expect(m.time).toBe(t);
  });

  it("a team reaching 5 on the first round after the swap wins once the end phase is over", () => {
    const m = createMatch({ players: six() });
    for (let r = 0; r < TIMINGS.swapAfter; r++) loseRound(m, "def"); // team 0 attacks rounds 1–4: 4–0
    expect(m.score).toEqual([4, 0]);
    toCombat(m);
    expect(sideOf(m, 0)).toBe("def");
    kill(m, side(m, "atk"));
    step(m, DT, {});
    expect(m.score).toEqual([5, 0]);
    expect(m.over).toBe(false); // the end phase still plays
    tick(m, TIMINGS.end + DT);
    expect(m.result).toMatchObject({ winner: 0, reason: "rounds" });
    expect(m.round).toBe(5);
  });
});

describe("damage", () => {
  it("falloff starts strictly past its distance: 29.99 m full damage, 30.01 m × 0.8", () => {
    const at = (dist: number) => {
      const m = createMatch({ players: six() });
      toCombat(m);
      m.map = { ...m.map, boxes: [] }; // an open field
      const [a, , , d] = m.players;
      m.players.forEach((q, i) => { q.pos = { x: 300 + i * 10, y: 0, z: 300 }; });
      a!.pos = { x: 10, y: 0, z: 100 }; a!.yaw = 0;
      // the crouched eye (1.05 m) meets the body `front` metres before its centre
      d!.pos = { x: 10, y: 0, z: 90 };
      const front = 10 - hitPose(d!, { x: 10, y: 1.05, z: 100 }, { x: 0, y: 0, z: -1 }, 50)!.t;
      d!.pos = { x: 10, y: 0, z: 100 - (dist + front) };
      step(m, DT, { [a!.id]: { ...idleInput(0, 0, "sidearm"), crouch: true, fire: true } });
      return 100 - d!.hp;
    };
    expect(at(29.99)).toBeCloseTo(WEAPONS.pip!.damage[1], 6);
    expect(at(30.01)).toBeCloseTo(WEAPONS.pip!.damage[1] * WEAPONS.pip!.falloff[1], 6);
  });

  it("a rifle headshot kills through full heavy armor; a body shot leaves both armor and health", () => {
    const m = createMatch({ players: six() });
    const [a, , , d, e] = m.players;
    d!.armor = e!.armor = ARMOR.heavy.value;
    damage(m, d!, WEAPONS.lancer!.damage[0], a!, "lancer", true);
    expect(d!.alive).toBe(false);
    damage(m, e!, WEAPONS.lancer!.damage[1], a!, "lancer", false);
    expect([e!.armor, e!.hp]).toEqual([50 - 19.5, 100 - 19.5]);
  });

  it("armor absorbs no more than it has left; an overshield goes first, then armor halves the rest", () => {
    const m = createMatch({ players: six() });
    const [a, , , d, e] = m.players;
    d!.armor = 5;
    damage(m, d!, 40, a!, "lancer", false);
    expect([d!.armor, d!.hp]).toEqual([0, 65]);
    e!.armor = 50; e!.buffs.overshield = 50; e!.buffs.overshieldUntil = 99;
    damage(m, e!, 80, a!, "lancer", false);
    expect([e!.buffs.overshield, e!.armor, e!.hp]).toEqual([0, 35, 85]);
  });
});

describe("hostile numbers", () => {
  it("a zero, negative or NaN tick is a no-op: no NaN positions, time never runs backwards", () => {
    for (const dt of [0, -1, NaN]) {
      const m = createMatch({ players: six() });
      const [a, b] = m.players;
      b!.pos = { ...a!.pos }; // bodies on top of each other: the separation push divides by dt
      const t = m.time, clock = m.clock;
      step(m, dt, { [a!.id]: { ...idleInput(), mz: 1 } });
      expect(m.players.every((p) => [p.pos.x, p.pos.y, p.pos.z].every(Number.isFinite))).toBe(true);
      expect([m.time, m.clock]).toEqual([t, clock]);
    }
  });

  it("one huge tick keeps every number finite", () => {
    const m = createMatch({ players: six() });
    step(m, 30, Object.fromEntries(m.players.map((p) => [p.id, { ...idleInput(p.yaw), mz: 1, jump: true }])));
    for (const p of m.players) expect([p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z].every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(m.time)).toBe(true);
  });

  it("extreme but finite aim (yaw 1e4, pitch past the clamp) is clamped and deterministic", () => {
    const run = () => {
      const m = createMatch({ players: six(), seed: 7 });
      toCombat(m);
      tick(m, 1, { a0: { ...idleInput(1e4, 99, "sidearm"), fire: true, mx: 5, mz: -5 } });
      const p = m.players[0]!;
      return [p.pos, p.pitch, p.recoilP, m.rng];
    };
    const a = run();
    expect(a[1]).toBe(1.45);
    expect(run()).toEqual(a);
  });
});

describe("recoil", () => {
  it("caps at the 12th shot and starts over after a 0.35 s pause", () => {
    const w = WEAPONS.lancer!;
    expect(recoilOf(w, 40)).toEqual(recoilOf(w, 12));
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    p.funds = 3000; buy(m, p.id, "lancer");
    toCombat(m);
    m.players.slice(1).forEach((q, i) => { q.pos = { x: 300 + i * 10, y: 0, z: 300 }; }); // nobody to hit
    const fire = { [p.id]: { ...idleInput(p.yaw, 0, "primary"), fire: true } };
    tick(m, 0.5, fire);
    const first = recoilOf(w, 1); // a shot goes where the view points, then kicks it for the next one
    tick(m, 0.5, { [p.id]: idleInput(p.yaw, 0, "primary") });
    expect(p.spray).toBeGreaterThan(3);
    step(m, DT, fire);
    expect([p.spray, p.recoilP, p.recoilY]).toEqual([1, first[0], first[1]]);
  });
});

describe("abilities across rounds", () => {
  it("E is ready again next round, C/Q charges carry over (even for the dead), the ult stays capped", () => {
    const m = createMatch({ players: six() });
    const k = m.players[0]!; // Delivery Bhai
    k.charges.C = 2; k.charges.Q = 1;
    toCombat(m);
    step(m, DT, { [k.id]: { ...idleInput(), ability: "E" } });
    expect([k.charges.E, k.eReadyAt > m.time]).toEqual([0, true]);
    for (let i = 0; i < 20; i++) addUlt(k, 1);
    expect(k.ult).toBe(heroById("rider").abilities.X.cost);
    kill(m, [k]);
    loseRound(m, "atk");
    expect([k.charges.E, k.eReadyAt, k.charges.C, k.charges.Q, k.ult]).toEqual([1, 0, 2, 1, heroById("rider").abilities.X.cost]);
  });

  it("a cast still winding up when the round ends is dropped: nothing lands next round", () => {
    const m = createMatch({ players: six() });
    toCombat(m);
    const helper = m.players[2]!;
    step(m, DT, { [helper.id]: { ...idleInput(helper.yaw), ability: "E" } }); // Fog Bank, 0.35 s windup
    expect(helper.cast).not.toBe(null);
    kill(m, side(m, "def"));
    step(m, DT, {});
    expect(helper.cast).toBe(null);
    while (m.phase === "end") step(m, DT, {});
    tick(m, 1);
    expect(m.effects).toEqual([]);
  });
});

describe("Second Spring and dropped guns", () => {
  it("a revived player whose dropped sidearm an enemy took doesn't get a copy of it", () => {
    const m = createMatch({ players: six(["ammu", "rider", "guard", "mama", "news", "helper"]) });
    const [mend, x, , e] = m.players;
    expect(buy(m, x!.id, "needle")).toBe(true);
    toCombat(m);
    damage(m, x!, 999, e!, "lancer", false); // no primary: the Needle falls with the body
    expect(m.drops.map((d) => d.weapon)).toEqual(["needle"]);
    e!.pos = { ...m.drops[0]!.pos };
    step(m, DT, { [e!.id]: { ...idleInput(), use: true } }); // F: swaps the Pip for it
    expect(e!.sidearm).toBe("needle");
    mend!.pos = { ...x!.pos, z: x!.pos.z + 1 }; mend!.yaw = 0; mend!.ult = 7;
    tick(m, 2, { [mend!.id]: { ...idleInput(0), ability: "X" } });
    expect(x!.alive).toBe(true);
    const needles = m.players.filter((p) => p.sidearm === "needle").length + m.drops.filter((d) => d.weapon === "needle").length;
    expect(needles).toBe(1);
    expect(x!.sidearm).toBe("pip");
    expect(x!.ammo.pip).toEqual({ mag: WEAPONS.pip!.mag, reserve: WEAPONS.pip!.reserve });
  });

  it("a revived player gets their own dropped sidearm back off the floor", () => {
    const m = createMatch({ players: six(["ammu", "rider", "guard", "mama", "news", "helper"]) });
    const [mend, x, , e] = m.players;
    buy(m, x!.id, "needle");
    toCombat(m);
    damage(m, x!, 999, e!, "lancer", false);
    mend!.pos = { ...x!.pos, z: x!.pos.z + 1 }; mend!.yaw = 0; mend!.ult = 7;
    tick(m, 2, { [mend!.id]: { ...idleInput(0), ability: "X" } });
    expect([x!.alive, x!.sidearm, m.drops.length]).toEqual([true, "needle", 0]);
  });
});

describe("snapshot", () => {
  /** Paths of numbers JSON can't carry (NaN, ±Infinity would arrive as null). */
  const bad = (x: unknown, path = ""): string[] =>
    typeof x === "number" ? (Number.isFinite(x) ? [] : [`${path}=${x}`])
    : x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => bad(v, `${path}.${k}`)) : [];

  it("carries only finite numbers all through a bot match (no NaN or Infinity turning into null on the wire)", () => {
    const m = createMatch({ players: six().map((p) => ({ ...p, bot: true })), seed: 11 });
    const bots = new BotController("hard");
    for (let i = 0; i < 30 * 200 && !m.over; i++) {
      step(m, DT, bots.think(m, DT));
      if (i % 15 === 0) for (const viewer of [undefined, "a0", "d0"]) {
        expect(bad(snapshot(m, viewer))).toEqual([]);
      }
      m.events.length = 0;
    }
  });
});

describe("untrusted ability keys", () => {
  it("ignores a key that isn't C/Q/E/X instead of throwing out of step()", async () => {
    const { createMatch, step } = await import("./index");
    const m = createMatch({ seed: 3, players: ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: false })) });
    m.phase = "combat"; m.phaseT = 60;
    for (const key of ["Z", "", "constructor", "__proto__", "toString"]) {
      expect(() => step(m, 1 / 60, { a: { ability: key } } as never)).not.toThrow();
    }
    expect(m.players.every((p) => Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z))).toBe(true);
  });
});

describe("shots land where they look", () => {
  const field = () => {
    const m = createMatch({ players: six() });
    toCombat(m); m.map = { ...m.map, boxes: [] };
    m.players.forEach((q, i) => { q.pos = { x: 300 + i * 10, y: 0, z: 300 }; });
    const a = m.players[0]!, d = m.players[3]!;
    a.pos = { x: 10, y: 0, z: 100 }; a.yaw = 0; d.pos = { x: 10, y: 0, z: 90 };
    return { m, a, d };
  };
  const ray = (x: number, y: number) => [{ x: 10 + x, y, z: 100 }, { x: 0, y: 0, z: -1 }] as const;

  it("beside the body, over the head and between the legs miss; the body, head and legs hit", () => {
    const { d } = field();
    d.yaw = Math.PI; // facing the shooter
    const part = (x: number, y: number) => hitPose(d, ...ray(x, y), 200)?.part;
    expect([part(-0.07, 1.62), part(0, 1.2), part(-0.12, 0.5)]).toEqual([0, 1, 2]);
    for (const [x, y] of [[0.45, 1.2], [-0.45, 1.2], [0.25, 1.62], [-0.35, 1.62], [0, 1.8], [0, 0.3], [0.3, 0.5]] as const) expect(part(x, y), `${x}, ${y}`).toBeUndefined();
  });

  it("turns with the body", () => {
    const { d } = field();
    const width = () => { let n = 0; for (let x = -0.8; x < 0.8; x += 0.01) if (hitPose(d, ...ray(x, 1.38), 200)) n++; return n; };
    d.yaw = Math.PI; const front = width();
    d.yaw = Math.PI / 2; expect(width()).toBeGreaterThan(front + 5); // side on, the arms holding the gun reach out
  });

  it("what is on screen decides, and the shot starts at the drawn eye", () => {
    const { m, a, d } = field(), eye = { x: 10, y: 1.4, z: 100.2 };
    m.seen = { eye: () => eye, hit: () => null, cover: (_b, _o, _d, t) => t };
    step(m, DT, { [a.id]: { ...idleInput(0, 0, "sidearm"), fire: true } });
    const shot = m.events.find((e) => e.t === "shot")!;
    expect(shot).toMatchObject({ from: eye, hit: false });
    expect(d.hp).toBe(100);
  });

  it("tells the hurt player's body where it was struck and from where", () => {
    const { m, a, d } = field();
    step(m, DT, { [a.id]: { ...idleInput(0, -0.03, "sidearm"), fire: true } });
    const shot = m.events.find((e) => e.t === "shot")!, hit = m.events.find((e) => e.t === "hit")!;
    if (shot.t !== "shot" || hit.t !== "hit") throw new Error();
    expect(hit.id).toBe(d.id);
    expect(hit.wound!.at).toEqual(shot.to);
    expect(hit.wound!.d.z).toBeLessThan(-0.9);
  });

  it("a second shot flies where the first one's kick left the view", () => {
    const { m, a } = field(), fire = { [a.id]: { ...idleInput(0, 0, "primary"), fire: true } };
    a.primary = "lancer"; a.ammo.lancer = { mag: 25, reserve: 75 };
    const shoot = () => { m.events = []; for (let i = 0; i < 30 && !m.events.some((e) => e.t === "shot"); i++) step(m, DT, fire); };
    shoot();
    const shown = a.recoilP;
    expect(shown).toBeGreaterThan(0);
    shoot();
    const s = m.events.find((e) => e.t === "shot")!;
    if (s.t !== "shot") throw new Error();
    const pitch = Math.asin((s.to.y - s.from.y) / Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y, s.to.z - s.from.z));
    expect(Math.abs(pitch - shown)).toBeLessThan(0.006);
  });
});
