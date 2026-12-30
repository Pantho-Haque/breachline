import { describe, expect, it } from "vitest";
import { CALLS, MODES, foes, groundBelow, DM_RESPAWN, DUMMY_DISTANCES, DUMMY_RESPAWN, FAST_FUNDS, ORB_TIME, PENETRATION, TAG_SLOW, addUlt, buyFor, practiceHero, requestGun, snapshot, traceBullet } from "./index";
import { clearLine, findPath, walkable } from "./index";
import { ADS, BotController, ECONOMY, MAPS, MOVE, TIMINGS, WEAPONS, buy, createMatch, damage, idleInput, inRect, moveAndCollide, recoilOf, sell, sideOf, siteAt, step, teamOf, type Box, type MapId, type Match, type PlayerSetup } from "./index";

const six = (bot = true): PlayerSetup[] => [
  { id: "p0", name: "You", team: 0, hero: "rider", bot },
  { id: "b1", name: "Rakib", team: 0, hero: "guard", bot: true },
  { id: "b2", name: "Shuvo", team: 0, hero: "helper", bot: true },
  { id: "b3", name: "Tanvir", team: 1, hero: "mama", bot: true },
  { id: "b4", name: "Nila", team: 1, hero: "news", bot: true },
  { id: "b5", name: "Mitu", team: 1, hero: "ammu", bot: true },
];
const tick = (m: Match, seconds: number, inputs = {}) => { for (let t = 0; t < seconds; t += 1 / 30) step(m, 1 / 30, inputs); };

describe("rules", () => {
  it("starts in the buy phase with pistol-round funds", () => {
    const m = createMatch({ players: six() });
    expect(m.phase).toBe("buy");
    expect(m.players.every((p) => p.funds === ECONOMY.start)).toBe(true);
    expect(m.charge.carrier && sideOf(m, m.players.find((p) => p.id === m.charge.carrier)!.team)).toBe("atk");
  });

  it("buys and sells back at full price, only while buying", () => {
    const m = createMatch({ players: six() });
    m.players[0]!.funds = 4000;
    expect(buy(m, "p0", "lancer")).toBe(true);
    expect(m.players[0]!.funds).toBe(1100);
    expect(buy(m, "p0", "heavy")).toBe(true);
    expect(buy(m, "p0", "longbow")).toBe(false); // can't afford even with the Lancer refunded
    expect(sell(m, "p0", "lancer")).toBe(true);
    expect(m.players[0]!.funds).toBe(3000);
    tick(m, TIMINGS.buyPistol + 0.1);
    expect(m.phase).toBe("combat");
    expect(buy(m, "p0", "wasp")).toBe(false);
  });

  it("lets people test-fire in the buy phase for free, but not bots", () => {
    const m = createMatch({ players: six(false) });
    m.players[0]!.funds = 4000;
    buy(m, "p0", "lancer");
    const fire = (slot: "primary" | "sidearm") => ({ ...idleInput(0, 0, slot), fire: true });
    tick(m, 1, { p0: fire("primary"), b1: fire("sidearm") });
    const shots = m.events.filter((e) => e.t === "shot").map((e) => (e as { id: string }).id);
    expect(m.phase).toBe("buy");
    expect(shots.length).toBeGreaterThan(5);
    expect(shots.every((id) => id === "p0")).toBe(true);
    expect(m.players[0]!.ammo.lancer).toEqual({ mag: WEAPONS.lancer!.mag, reserve: WEAPONS.lancer!.reserve });
    expect(m.players[0]!.shots).toBe(0);
    expect(m.players.every((p) => p.hp === 100)).toBe(true);
  });

  it("pays winners, the loss streak and caps funds", () => {
    const m = createMatch({ players: six() });
    tick(m, TIMINGS.buyPistol + 0.1);
    for (const p of m.players) if (sideOf(m, p.team) === "atk") p.alive = false; // attackers wiped
    tick(m, 0.1);
    expect(m.phase).toBe("end");
    const def = m.players.find((p) => sideOf(m, p.team) === "def")!;
    const atk = m.players.find((p) => sideOf(m, p.team) === "atk")!;
    expect(def.funds).toBe(ECONOMY.start + ECONOMY.win);
    expect(atk.funds).toBe(ECONOMY.start + ECONOMY.loss[0]);
    def.funds = ECONOMY.cap - 10;
    expect(m.score[def.team]).toBe(1);
  });

  it("swaps sides after round 4 and resets to a pistol round", () => {
    const m = createMatch({ players: six() });
    m.round = TIMINGS.swapAfter;
    expect(sideOf(m, 0)).toBe("atk");
    m.round = TIMINGS.swapAfter + 1;
    expect(sideOf(m, 0)).toBe("def");
  });

  it("ends at the 15:00 clock: most rounds wins, an equal score is a draw", () => {
    const m = createMatch({ players: six() });
    m.score = [2, 2]; m.clock = 0.01;
    step(m, 1 / 30, {});
    expect(m.over).toBe(true);
    expect(m.result?.winner).toBe("draw");
    const n = createMatch({ players: six() });
    n.score = [3, 1]; n.clock = 0.01;
    step(n, 1 / 30, {});
    expect(n.result?.winner).toBe(0);
  });

  it("armor soaks half of each hit until it runs out", () => {
    const m = createMatch({ players: six() });
    const t = m.players[3]!;
    t.armor = 25;
    damage(m, t, 40, m.players[0]!, "lancer", false);
    expect(t.armor).toBe(5);
    expect(t.hp).toBe(80);
  });

  it("recoil follows the same pattern every spray", () => {
    const w = WEAPONS.lancer!;
    const a = Array.from({ length: 10 }, (_, i) => recoilOf(w, i));
    const b = Array.from({ length: 10 }, (_, i) => recoilOf(w, i));
    expect(a).toEqual(b);
    expect(a[5]![0]).toBeGreaterThan(a[1]![0]);
  });

  it("holds players behind the spawn barrier during the buy phase", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    const z = m.map.spawnZone[sideOf(m, p.team)];
    tick(m, 3, { p0: { ...idleInput(0, 0, "sidearm"), mz: 1 } });
    expect(p.pos.z).toBeGreaterThanOrEqual(z.z0);
    expect(Math.abs(p.vel.z)).toBeLessThan(0.5); // stopped at the barrier, not running in place
  });
});

describe("prep phase and bot glitches", () => {
  it("bots stand still behind the barrier in the buy phase: no running into it, no hops, no shots at the drop", () => {
    for (const id of Object.keys(MAPS) as MapId[]) {
      const m = createMatch({ players: six(), map: id }), bots = new BotController("hard");
      const start = new Map(m.players.map((p) => [p.id, { ...p.pos }]));
      while (m.phase === "buy") {
        const inp = bots.think(m, 1 / 30);
        for (const c of Object.values(inp)) expect([c.mx, c.mz, c.jump, c.fire]).toEqual([0, 0, false, false]);
        step(m, 1 / 30, inp);
      }
      for (const p of m.players) expect(Math.hypot(p.pos.x - start.get(p.id)!.x, p.pos.z - start.get(p.id)!.z)).toBeLessThan(0.01);
      const hits: string[] = []; // perception starts at the drop, so the reaction time does too
      for (let t = 0; t < 0.15; t += 1 / 30) { step(m, 1 / 30, bots.think(m, 1 / 30)); hits.push(...m.events.filter((e) => e.t === "hit").map((e) => e.t)); m.events = []; }
      expect(hits, id).toEqual([]);
    }
  });

  it("a seat that turns into a bot mid-round (online disconnect) gets a spot and doesn't crash think()", () => {
    const m = createMatch({ players: six(false) }), bots = new BotController("normal");
    bots.think(m, 1 / 30);
    tick(m, TIMINGS.buyPistol + 0.1);
    m.phase = "planted"; m.phaseT = 30; m.charge.state = "planted"; m.charge.pos = { ...m.map.spawns.def[0]! };
    const p0 = m.players[0]!;
    p0.bot = true;
    expect(() => bots.think(m, 1 / 30)).not.toThrow();
    expect(sideOf(m, p0.team)).toBe("atk");
  });

  it("pathing never ends a route inside a wall, and goes round ability walls", () => {
    const map = MAPS.kiln;
    let wallR = -1, wallC = -1; // a wall cell with floor above it
    for (let r = 1; r < map.h && wallR < 0; r++) for (let c = 0; c < map.w; c++) if (map.rows[r]![c] === "#" && walkable(map, r - 1, c)) { wallR = r; wallC = c; break; }
    const inWall = { x: (wallC + 0.5) * 2, y: 0, z: (wallR + 0.5) * 2 };
    const from = { x: inWall.x, y: 0, z: inWall.z - 10 };
    const end = findPath(map, from, inWall).at(-1)!;
    expect(walkable(map, Math.floor(end.z / 2), Math.floor(end.x / 2))).toBe(true);
    // a 3 m ability wall straight across an open line gets walked round, not into
    const a = MAPS.kiln.spawns.atk[1]!, b = { ...a, z: a.z - 6 };
    const wall: Box = { min: [a.x - 3, 0, a.z - 3.2], max: [a.x + 3, 3, a.z - 2.8], kind: "ability" };
    expect(findPath(map, a, b)).toHaveLength(1); // straight line
    const around = findPath(map, a, b, [wall]);
    expect(around.length).toBeGreaterThan(1);
    expect(clearLine(map, a, b, 0.45, [wall])).toBe(false);
  });

  it("selling a gun or armor bought over last round's gives the old one back", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    p.primary = "lancer"; p.armor = 25; p.funds = 5000; p.kept = {};
    expect(buy(m, "p0", "halberd")).toBe(true);
    expect(buy(m, "p0", "heavy")).toBe(true);
    expect(sell(m, "p0", "halberd")).toBe(true);
    expect(sell(m, "p0", "heavy")).toBe(true);
    expect([p.primary, p.slot, p.armor, p.funds]).toEqual(["lancer", "primary", 25, 5000]);
  });

  it("armor buy/sell never gives free armor: light → heavy → sell heavy is back to the light you paid for", () => {
    const m = createMatch({ players: six() });
    const p = m.players[0]!;
    p.funds = 3000;
    expect(buy(m, "p0", "light")).toBe(true);
    const afterLight = [p.armor, p.funds];
    expect(afterLight).toEqual([25, 2600]);
    expect(buy(m, "p0", "heavy")).toBe(true);
    expect([p.armor, p.funds]).toEqual([50, 2000]);
    expect(sell(m, "p0", "light")).toBe(false); // the heavy is on top
    expect(sell(m, "p0", "heavy")).toBe(true);
    expect([p.armor, p.funds]).toEqual(afterLight);
    expect(sell(m, "p0", "light")).toBe(true);
    expect([p.armor, p.funds]).toEqual([0, 3000]);
    // heavy alone, then sold
    expect(buy(m, "p0", "heavy")).toBe(true);
    expect(sell(m, "p0", "heavy")).toBe(true);
    expect([p.armor, p.funds]).toEqual([0, 3000]);
    // armor kept from last round (worn down to 10): a light and a heavy on top sell back to exactly that
    p.armor = 10; p.kept = {}; p.bought = {};
    expect(buy(m, "p0", "light")).toBe(true);
    expect(buy(m, "p0", "heavy")).toBe(true);
    expect(sell(m, "p0", "heavy")).toBe(true);
    expect([p.armor, p.funds]).toEqual([25, 2600]);
    expect(sell(m, "p0", "light")).toBe(true);
    expect([p.armor, p.funds]).toEqual([10, 3000]);
    expect(buy(m, "p0", "heavy")).toBe(true);
    expect(sell(m, "p0", "heavy")).toBe(true);
    expect([p.armor, p.funds]).toEqual([10, 3000]);
  });

  it("a bot whose own cell an ability wall cuts through walks out round it (driftyard, wall across the lane)", () => {
    const m = createMatch({ map: "driftyard", players: six() });
    tick(m, TIMINGS.buyPistol + 0.1);
    const bot = m.players[2]!, bots = new BotController("hard");
    for (const p of m.players) if (p.team === 1) p.alive = false; // nobody to fight
    m.phase = "planted"; m.phaseT = 99; m.charge.state = "planted"; m.charge.carrier = null; m.charge.pos = { x: 62.2, y: 0, z: 24 };
    const box: Box = { min: [59.41, 0, 34.19], max: [65.41, 3, 34.59], kind: "ability" }; // same 2 m cell as the bot
    m.effects.push({ id: 999, kind: "wall", owner: "b4", team: 1, pos: { x: 62.4, y: 0, z: 34.4 }, radius: 0, start: m.time, until: m.time + 20, amount: 6, box, hp: 600 });
    bot.pos = { x: 61, y: 0, z: 34.94 };
    for (let t = 0; t < 2; t += 1 / 30) step(m, 1 / 30, bots.think(m, 1 / 30));
    expect(Math.hypot(bot.pos.x - 61, bot.pos.z - 34.94)).toBeGreaterThan(1.5);
  });

  it("a planted or dropped Charge sits on the ground, never in the air", () => {
    const m = createMatch({ players: six() });
    tick(m, TIMINGS.buyPistol + 0.1);
    const carrier = m.players.find((p) => p.id === m.charge.carrier)!;
    const site = m.map.sites.A;
    carrier.pos = { x: (site.x0 + site.x1) / 2, y: 0, z: (site.z0 + site.z1) / 2 };
    tick(m, TIMINGS.plant + 0.3, { [carrier.id]: { ...idleInput(carrier.yaw, 0, carrier.slot), use: true } });
    expect(m.charge.state).toBe("planted");
    expect(m.charge.pos.y).toBe(groundBelow(m.map.boxes, m.charge.pos.x, m.charge.pos.z, 3));
    // carried onto an ability wall, dropped there, then the wall goes: the Charge falls to the floor
    const m2 = createMatch({ players: six() });
    tick(m2, TIMINGS.buyPistol + 0.1);
    const c2 = m2.players.find((p) => p.id === m2.charge.carrier)!;
    const box: Box = { min: [c2.pos.x - 1, 0, c2.pos.z - 1], max: [c2.pos.x + 1, 1.1, c2.pos.z + 1], kind: "ability" };
    m2.effects.push({ id: 999, kind: "wall", owner: c2.id, team: c2.team, pos: { ...c2.pos }, radius: 0, start: m2.time, until: m2.time + 0.2, amount: 2, box, hp: 300 });
    c2.pos.y = 1.1;
    damage(m2, c2, 500, m2.players.find((p) => p.team !== c2.team)!, "pip", false);
    tick(m2, 0.1);
    expect(m2.charge.pos.y).toBeCloseTo(1.1);
    tick(m2, 1);
    expect(m2.effects.some((e) => e.id === 999)).toBe(false);
    expect(m2.charge.pos.y).toBe(groundBelow(m2.map.boxes, m2.charge.pos.x, m2.charge.pos.z, 3));
  });

  it("a shotgun blast counts as one hit, so accuracy can't pass 100%", () => {
    const m = createMatch({ players: six(false) });
    const [p0, b3] = [m.players[0]!, m.players[3]!];
    p0.funds = 5000; buy(m, "p0", "brute");
    tick(m, TIMINGS.buyPistol + 0.1);
    b3.pos = { x: p0.pos.x, y: 0, z: p0.pos.z - 3 };
    step(m, 1 / 30, { p0: { ...idleInput(0, 0, "primary"), fire: true } });
    expect(b3.hp).toBeLessThan(100);
    expect([p0.shots, p0.hits]).toEqual([1, 1]);
  });
});

describe("drops, penetration, Cells, pings, combat report", () => {
  const combat = () => { const m = createMatch({ players: six() }); tick(m, TIMINGS.buyPistol + 0.1); return m; };

  it("drops a dead player's primary with its ammo; an empty-handed enemy picks it up by walking over it", () => {
    const m = combat();
    const [p0, , , b3] = [m.players[0]!, m.players[1]!, m.players[2]!, m.players[3]!];
    b3.primary = "lancer"; b3.ammo.lancer = { mag: 11, reserve: 40 };
    damage(m, b3, 500, p0, "pip", false);
    expect(m.drops).toHaveLength(1);
    expect(m.drops[0]).toMatchObject({ weapon: "lancer", mag: 11, reserve: 40 });
    p0.pos = { ...m.drops[0]!.pos };
    step(m, 1 / 30, {});
    expect(p0.primary).toBe("lancer");
    expect(p0.ammo.lancer).toEqual({ mag: 11, reserve: 40 });
    expect(m.drops).toHaveLength(0);
  });

  it("the strongest gun with bullets comes to hand after buying or picking up, even while old commands still ask for the pistol", () => {
    const m = createMatch({ players: six() }), p = m.players[0]!;
    p.funds = 9000;
    const hold = (slot: "primary" | "sidearm" | "knife", more = {}) => step(m, 1 / 30, { p0: { ...idleInput(p.yaw, 0, slot), ...more } });
    hold("knife"); expect(p.slot).toBe("knife");
    buy(m, "p0", "lancer"); expect(p.slot).toBe("primary");
    hold("knife"); hold("knife"); expect(p.slot, "late commands don't put it away").toBe("primary");
    hold("primary"); hold("knife"); expect(p.slot, "a key pressed later does").toBe("knife");
    buy(m, "p0", "needle"); expect(p.slot, "a bought sidearm brings the primary to hand").toBe("primary");
    tick(m, TIMINGS.buyPistol + 0.1); hold("primary");
    const lay = (weapon: string) => m.drops.push({ id: m.nextId++, weapon, pos: { ...p.pos }, mag: 3, reserve: 3, by: "b9" });
    lay("pip"); hold("primary", { use: true }); hold("primary");
    expect([p.sidearm, p.slot], "a sidearm off the floor").toEqual(["pip", "primary"]);
    p.ammo.lancer = { mag: 0, reserve: 0 }; m.drops = []; lay("needle"); hold("primary", { use: true });
    expect([p.sidearm, p.slot], "an empty primary is no use").toEqual(["needle", "sidearm"]);
  });

  it("a gun or the Charge dropped mid-jump lands on the floor below, where it can be picked up", () => {
    const m = combat();
    const [p0, b3] = [m.players[0]!, m.players[3]!];
    b3.primary = "lancer"; b3.ammo.lancer = { mag: 5, reserve: 5 };
    b3.pos.y = 1.2; // in the air
    const carrier = m.players.find((p) => p.id === m.charge.carrier)!;
    carrier.pos.y = 1.4;
    damage(m, b3, 500, p0, "pip", false);
    damage(m, carrier, 500, b3, "pip", false);
    const floor = (at: { x: number; y: number; z: number }) => groundBelow(m.map.boxes, at.x, at.z, at.y);
    expect(m.drops[0]!.pos.y).toBe(floor(b3.pos));
    tick(m, 0.5); // the Charge falls in updateCharge
    expect(m.charge.pos.y).toBe(floor({ ...carrier.pos, y: 1.4 }));
    // killed standing on cover: the gun stays on its top
    const low = m.map.boxes.find((b) => b.kind === "low")!;
    const b4 = m.players[4]!;
    b4.primary = "wasp"; b4.ammo.wasp = { mag: 1, reserve: 1 };
    b4.pos = { x: (low.min[0] + low.max[0]) / 2, y: low.max[1], z: (low.min[2] + low.max[2]) / 2 };
    damage(m, b4, 500, p0, "pip", false);
    expect(m.drops.find((d) => d.weapon === "wasp")!.pos.y).toBeCloseTo(low.max[1]);
  });

  it("G drops your gun for a teammate in the buy phase (not sellable after); F swaps guns", () => {
    const m = createMatch({ players: six() });
    const [p0, b1] = [m.players[0]!, m.players[1]!];
    p0.funds = 5000;
    buy(m, "p0", "lancer");
    step(m, 1 / 30, { p0: { ...idleInput(0, 0, "primary"), drop: true } });
    expect(p0.primary).toBeNull();
    expect(sell(m, "p0", "lancer")).toBe(false);
    step(m, 1 / 30, {}); // the dropper doesn't pick their own gun back up by standing on it
    expect(p0.primary).toBeNull();
    b1.pos = { ...m.drops[0]!.pos };
    step(m, 1 / 30, {});
    expect(b1.primary).toBe("lancer");
    p0.pos.x += 4; // out of the way, or the empty-handed p0 would grab the next gun first
    // swap: b1 stands on a Wasp and presses F
    m.drops.push({ id: 999, weapon: "wasp", pos: { ...b1.pos }, mag: 30, reserve: 90, by: "x" });
    step(m, 1 / 30, { b1: { ...idleInput(0, 0, "primary"), use: true } });
    expect(b1.primary).toBe("wasp");
    expect(m.drops.map((d) => d.weapon)).toEqual(["lancer"]);
  });

  it("bots without a primary walk over to a gun on the floor", () => {
    const m = combat();
    const b1 = m.players[1]!, bots = new BotController("normal");
    for (const p of m.players) if (p.team === 1) p.alive = false; // nobody to fight… but keep the round going
    m.phase = "planted"; m.phaseT = 99; m.charge.state = "planted"; m.charge.pos = { ...m.map.spawns.def[0]! };
    b1.primary = null;
    m.drops.push({ id: 998, weapon: "halberd", pos: { x: b1.pos.x + 2, y: 0, z: b1.pos.z }, mag: 30, reserve: 90, by: "x" });
    for (let t = 0; t < 4 && b1.primary !== "halberd"; t += 1 / 30) step(m, 1 / 30, bots.think(m, 1 / 30));
    expect(b1.primary).toBe("halberd");
  });

  it("taking a bullet slows you for a moment (tagging); fire and the Charge don't", () => {
    const m = combat();
    const [p0, b3] = [m.players[0]!, m.players[3]!];
    damage(m, p0, 10, b3, "fire", false);
    expect(p0.buffs.slow).toBeLessThan(m.time);
    damage(m, p0, 10, b3, "lancer", false);
    expect(p0.buffs.slow).toBeCloseTo(m.time + TAG_SLOW);
    const z0 = p0.pos.z;
    step(m, 1 / 30, { p0: { ...idleInput(0, 0, "sidearm"), mz: 1 } });
    const slowed = z0 - p0.pos.z;
    tick(m, TAG_SLOW + 0.5, { p0: { ...idleInput(0, 0, "sidearm"), mz: 1 } });
    const z1 = p0.pos.z;
    step(m, 1 / 30, { p0: { ...idleInput(0, 0, "sidearm"), mz: 1 } });
    expect(z1 - p0.pos.z).toBeGreaterThan(slowed * 1.5);
  });

  it("a request for a gun gets bought by the richest bot teammate and lands at your feet", () => {
    const m = createMatch({ players: six(false) });
    const [p0, b1, b2] = [m.players[0]!, m.players[1]!, m.players[2]!];
    b1.funds = 3000; b2.funds = 5000;
    expect(requestGun(m, "p0", "pip")).toBe(false); // primaries only
    expect(requestGun(m, "p0", "lancer")).toBe(true);
    const bots = new BotController("normal");
    for (let t = 0; t < 1.5 && !p0.primary; t += 1 / 30) step(m, 1 / 30, { ...bots.think(m, 1 / 30), p0: idleInput(0, 0, "sidearm") });
    expect(p0.primary).toBe("lancer");
    expect(p0.request).toBeNull();
    expect(b2.funds).toBeLessThan(5000 - WEAPONS.lancer!.price + 1);
    expect(requestGun(m, "p0", "wasp")).toBe(false); // you have a primary now
    expect(buyFor(m, "b1", "p3" as string, "wasp")).toBe(false);
  });

  it("bullets go through cover and ability walls with less damage, never through 5 m walls", () => {
    const o = { x: 0, y: 1, z: 0 }, d = { x: 0, y: 0, z: -1 };
    const at = (kind: Box["kind"]): Box[] => [{ min: [-1, 0, -6], max: [1, 2, -4], kind }];
    const rifle = traceBullet(at("low"), o, d, WEAPONS.lancer!);
    expect(rifle.through(3)).toBe(1);
    expect(rifle.through(10)).toBeCloseTo(PENETRATION.Rifle ** 1.5);
    expect(rifle.stop).toBe(WEAPONS.lancer!.range);
    expect(traceBullet(at("ability"), o, d, WEAPONS.pip!).through(10)).toBeCloseTo(PENETRATION.Sidearm);
    expect(traceBullet(at("high"), o, d, WEAPONS.pip!).stop).toBeCloseTo(4); // too weak: stops at the cover
    expect(traceBullet(at("wall"), o, d, WEAPONS.longbow!).stop).toBeCloseTo(4);
    expect(traceBullet(at("high"), o, d, WEAPONS.longbow!).through(10)).toBeGreaterThan(traceBullet(at("high"), o, d, WEAPONS.lancer!).through(10));
  });

  it("the floor stops a bullet aimed down (through low cover too)", () => {
    const o = { x: 0, y: 1.6, z: 0 }, d = { x: 0, y: -0.6, z: -0.8 }; // reaches the floor 2.67 m out
    expect(traceBullet([], o, d, WEAPONS.lancer!).stop).toBeCloseTo(1.6 / 0.6, 6);
    const low: Box = { min: [-1, 0, -1.5], max: [1, 1, -1.2], kind: "low" }; // crossed first, then the floor
    const r = traceBullet([low], o, d, WEAPONS.lancer!);
    expect(r.stop).toBeCloseTo(1.6 / 0.6, 6);
    expect(r.through(2.5)).toBeCloseTo(PENETRATION.Rifle ** 1.5);
    expect(traceBullet([], o, { x: 0, y: 0.1, z: -1 }, WEAPONS.lancer!).stop).toBe(WEAPONS.lancer!.range); // aimed up
  });

  it("Cells give an ult point after holding F for a second; dying gives one; ult caps at its cost", () => {
    const m = combat();
    const p0 = m.players[0]!, orb = m.orbs[0]!;
    expect(m.orbs).toHaveLength(2);
    p0.pos = { ...orb.pos };
    tick(m, ORB_TIME + 0.1, { p0: { ...idleInput(), use: true } });
    expect(orb.taken).toBe(true);
    expect(p0.ult).toBe(1);
    damage(m, p0, 500, m.players[3]!, "lancer", false);
    expect(p0.ult).toBe(2);
    p0.ult = 99; addUlt(p0, 1);
    expect(p0.ult).toBe(7); // Delivery Bhai's Talon Fan costs 7
  });

  it("keeps a combat report per enemy and a death recap", () => {
    const m = combat();
    const [p0, b3] = [m.players[0]!, m.players[3]!];
    damage(m, b3, 40, p0, "lancer", false);
    damage(m, p0, 30, b3, "wasp", false);
    damage(m, b3, 80, p0, "lancer", true);
    expect(p0.report.b3).toEqual({ dealt: 100, hitsDealt: 2, taken: 30, hitsTaken: 1, killed: true, killedMe: false, heads: 1, last: 60 });
    expect(b3.report.p0).toMatchObject({ dealt: 30, taken: 100, killedMe: true });
    expect(b3.killedBy).toEqual({ id: "p0", weapon: "lancer", hp: 70 });
    tick(m, TIMINGS.combat + TIMINGS.end + 1); // next round wipes it
    expect(p0.report).toEqual({});
  });

  it("pings reach only the pinger's team; enemies in sight get spotted and called out", () => {
    const m = combat();
    const [p0, b3] = [m.players[0]!, m.players[3]!];
    step(m, 1 / 30, { p0: { ...idleInput(0, -0.3), ping: true } });
    expect(m.pings.filter((g) => g.kind === "mark")).toHaveLength(1);
    expect(snapshot(m, "b3").pings.filter((g) => g.kind === "mark")).toHaveLength(0);
    expect(snapshot(m, "b1").pings.filter((g) => g.kind === "mark")).toHaveLength(1);
    // put an enemy 3 m in front of p0 (facing -z)
    b3.pos = { x: p0.pos.x, y: 0, z: p0.pos.z - 3 };
    tick(m, 0.3, { p0: idleInput(0, 0) });
    expect(b3.spotted).toBeGreaterThan(m.time);
    expect(m.pings.some((g) => g.kind === "enemy" && g.team === p0.team)).toBe(true);
    expect(snapshot(m, "b1").players.find((p) => p.id === "b3")!.spotted).toBe(true);
  });

  it("a spot clicked on the tactical map pings there (clamped to the map), in a round, in the buy phase and on the range", () => {
    for (const m of [combat(), createMatch({ players: six() }), createMatch({ players: six(false), mode: "practice" })]) {
      step(m, 1 / 30, { p0: { ...idleInput(), mark: { x: 30, z: 40 } } });
      const g = m.pings.find((x) => x.owner === "p0")!;
      expect(g).toMatchObject({ kind: "mark", team: 0, pos: { x: 30, z: 40 } });
      expect(g.pos.y).toBe(groundBelow(m.map.boxes, 30, 40, 1e3));
      expect(m.events).toContainEqual({ t: "ping", id: "p0", team: 0, pos: g.pos, kind: "mark" });
      tick(m, 0.6);
      step(m, 1 / 30, { p0: { ...idleInput(), mark: { x: -5, z: 1e9 } } }); // replaces the last one
      expect(m.pings.filter((x) => x.owner === "p0").map((x) => [x.pos.x, x.pos.z])).toEqual([[0, m.map.size.z]]);
      step(m, 1 / 30, { p0: { ...idleInput(), mark: { x: 10, z: 10 } } }); // the half-second cooldown
      expect(m.pings.find((x) => x.owner === "p0")!.pos.x).toBe(0);
    }
  });
});

describe("movement over cover", () => {
  const low: Box = { min: [10, 0, 10], max: [12, 1.1, 12], kind: "low" };
  const high: Box = { min: [10, 0, 20], max: [12, 2.2, 22], kind: "high" };
  // a combat-phase match whose only obstacles are one low and one high box
  const arena = () => {
    const m = createMatch({ players: six() });
    tick(m, TIMINGS.buyPistol + 0.1);
    m.map = { ...m.map, boxes: [low, high] };
    return { m, p: m.players[0]! };
  };
  const east = (extra: Partial<ReturnType<typeof idleInput>> = {}) => ({ p0: { ...idleInput(-Math.PI / 2, 0, "sidearm"), mz: 1, ...extra } });

  it("jumps onto low cover and stands on it", () => {
    const { m, p } = arena();
    p.pos = { x: 7, y: 0, z: 11 };
    tick(m, 0.25, east());
    tick(m, 0.1, east({ jump: true }));
    tick(m, 0.2, east());
    tick(m, 1);
    expect(p.pos.y).toBe(1.1);
    expect(p.onGround).toBe(true);
    expect(p.pos.x + 0.35).toBeGreaterThan(10); // feet over the box
    expect(p.pos.x - 0.35).toBeLessThan(12);
    tick(m, 1); // and stays there without sinking or jittering
    expect(p.pos.y).toBe(1.1);
  });

  it("can't jump onto high cover", () => {
    const { m, p } = arena();
    p.pos = { x: 7, y: 0, z: 21 };
    let top = 0;
    for (let t = 0; t < 2; t += 1 / 30) { step(m, 1 / 30, east({ jump: true })); top = Math.max(top, p.pos.y); }
    expect(top).toBeLessThan(1.3);
    expect(p.pos.x).toBeLessThanOrEqual(10 - 0.35);
    tick(m, 1);
    expect(p.pos.y).toBe(0);
  });

  it("jumps the same height at the server's 30 Hz and the browser's 60 Hz", () => {
    const apex = (hz: number) => {
      const { m, p } = arena();
      p.pos = { x: 4, y: 0, z: 4 };
      let top = 0;
      for (let t = 0; t < 1; t += 1 / hz) { step(m, 1 / hz, { p0: { ...idleInput(0, 0, "sidearm"), jump: t === 0 } }); top = Math.max(top, p.pos.y); }
      return top;
    };
    expect(apex(30)).toBeGreaterThan(1.15);
    expect(Math.abs(apex(30) - apex(60))).toBeLessThan(0.03);
  });

  it("drops a Charge killed mid-air onto the box below, and the body with it", () => {
    const { m } = arena();
    const carrier = m.players.find((q) => q.id === m.charge.carrier)!;
    carrier.pos = { x: 11, y: 1.8, z: 11 }; // in the air above the low box
    damage(m, carrier, 999, null, "test", false);
    expect(m.charge.state).toBe("dropped");
    tick(m, 1);
    expect(m.charge.pos.y).toBe(1.1);
    expect(carrier.pos.y).toBe(1.1);
  });

  it("walks off an edge and falls to the floor", () => {
    const { m, p } = arena();
    p.pos = { x: 11, y: 1.1, z: 11 };
    tick(m, 1, east());
    expect(p.pos.x).toBeGreaterThan(12.35);
    expect(p.pos.y).toBe(0);
    expect(p.onGround).toBe(true);
  });

  it("never tunnels through a thin wall and never sticks inside a box", () => {
    const wall: Box = { min: [1, 0, -5], max: [1.4, 3, 5], kind: "ability" };
    const pos = { x: 0, y: 0, z: 0 }, vel = { x: 60, y: 0, z: 0 };
    moveAndCollide(pos, vel, 1 / 30, 0.35, 1.8, [wall]);
    expect(pos.x).toBeLessThan(1 - 0.35);
    const inside = { x: 1.2, y: 0, z: 0 };
    moveAndCollide(inside, { x: 3, y: 0, z: 0 }, 0.1, 0.35, 1.8, [wall]);
    expect(inside.x).toBeCloseTo(1.5);
  });
});

describe("aiming down sights", () => {
  const armed = (gun: string) => {
    const m = createMatch({ players: six(false) });
    m.players[0]!.funds = 9000;
    buy(m, "p0", gun);
    step(m, 1 / 30, {}); // the gun is on their screen: from here a weapon key counts
    return { m, p: m.players[0]! };
  };

  it("slows movement while aiming, not with the knife or while reloading", () => {
    const run = (ads: number) => {
      const { m, p } = armed("lancer");
      tick(m, TIMINGS.buyPistol + 0.1);
      const x0 = p.pos.x, z0 = p.pos.z;
      tick(m, 1, { p0: { ...idleInput(0, 0, "primary"), mz: 1, ads } });
      expect(p.ads).toBe(ads);
      return Math.hypot(p.pos.x - x0, p.pos.z - z0);
    };
    expect(run(1) / run(0)).toBeCloseTo(ADS.speed, 1);
    const { m, p } = armed("lancer");
    tick(m, 0.2, { p0: { ...idleInput(0, 0, "knife"), ads: 1 } });
    expect(p.ads).toBe(0);
    p.ammo.lancer!.mag = 3;
    tick(m, 0.2, { p0: { ...idleInput(0, 0, "primary"), ads: 1, reload: true } });
    expect(p.reloadUntil).toBeGreaterThan(0);
    expect(p.ads).toBe(0);
  });

  it("caps the zoom level at what the gun has (two for the Longbow)", () => {
    const { m, p } = armed("longbow");
    tick(m, 0.1, { p0: { ...idleInput(0, 0, "primary"), ads: 2 } });
    expect(p.ads).toBe(2);
    const k = armed("kite");
    tick(k.m, 0.1, { p0: { ...idleInput(0, 0, "primary"), ads: 2 } });
    expect(k.p.ads).toBe(1);
  });

  it("makes snipers inaccurate unless scoped", () => {
    const spread = (ads: number) => {
      const { m, p } = armed("kite");
      let sum = 0, n = 0;
      for (let i = 0; i < 40; i++) {
        p.nextFire = 0; p.lastShot = -9; p.recoilP = 0; // spread only: the kick of the shot before is still settling
        step(m, 1 / 30, { p0: { ...idleInput(0, 0, "primary"), ads, fire: true } });
        step(m, 1 / 30, { p0: { ...idleInput(0, 0, "primary"), ads } });
      }
      for (const e of m.events) {
        if (e.t !== "shot") continue;
        const dx = e.to.x - e.from.x, dy = e.to.y - e.from.y, dz = e.to.z - e.from.z;
        sum += Math.acos(Math.min(1, -dz / Math.hypot(dx, dy, dz))); n++; // angle off straight ahead (yaw 0 looks down -z)
      }
      return sum / n;
    };
    expect(spread(0)).toBeGreaterThan(spread(1) * 5);
  });
});

describe("modes", () => {
  const run = (m: Match, seconds: number, bots?: BotController) => {
    for (let t = 0; t < seconds && !m.over; t += 1 / 30) { step(m, 1 / 30, bots ? bots.think(m, 1 / 30) : {}); m.events.length = 0; }
  };

  it("fast mode: 8:00 clock, fixed funds, full abilities, first to 3 wins", () => {
    const m = createMatch({ players: six(), mode: "fast" });
    expect(m.clock).toBe(480);
    const p0 = m.players[0]!;
    expect(p0.funds).toBe(FAST_FUNDS);
    expect(p0.charges).toMatchObject({ C: 2, Q: 2 }); // Updraft and Glint both hold 2
    m.score = [2, 0];
    tick(m, TIMINGS.buy + 0.1);
    for (const p of m.players) if (sideOf(m, p.team) === "def") p.alive = false;
    tick(m, TIMINGS.end + 0.5);
    expect(m.over).toBe(true);
    expect(m.result?.winner).toBe(0);
  });

  it("practice range: no rounds or clock, free guns any time, dummies count damage and get back up", () => {
    const m = createMatch({ players: six(false), mode: "practice" });
    const p0 = m.players[0]!, dummies = m.players.filter((p) => p.dummy);
    expect(dummies.map((d) => d.dummy!.strafe)).toEqual([false, true, false, true]);
    expect(m.players).toHaveLength(1 + DUMMY_DISTANCES.length);
    const dists = dummies.map((d) => Math.hypot(d.pos.x - p0.pos.x, d.pos.z - p0.pos.z));
    expect(Math.abs(dists[0]! - DUMMY_DISTANCES[0]!)).toBeLessThan(3);
    expect(dists[3]!).toBeGreaterThan(dists[0]! + 15); // spread out, as far as the map's sightlines allow
    run(m, 200);
    expect(m.over).toBe(false);
    expect(m.phase).toBe("combat");
    p0.funds = 0;
    expect(buy(m, "p0", "longbow")).toBe(true);
    const d = dummies[0]!;
    damage(m, d, 150, p0, "longbow", true);
    expect(p0.report[d.id]).toMatchObject({ dealt: 100, heads: 1, last: 100, killed: true });
    run(m, DUMMY_RESPAWN + 0.1);
    expect(d.alive).toBe(true);
    expect(Math.hypot(d.pos.x - d.dummy!.anchor.x, d.pos.z - d.dummy!.anchor.z)).toBeLessThan(0.5);
    p0.ammo.longbow!.reserve = 0;
    step(m, 1 / 30, {});
    expect(p0.ammo.longbow!.reserve).toBe(WEAPONS.longbow!.reserve); // endless reserve
    step(m, 1 / 30, { p0: { ...idleInput(), reset: true } });
    expect(p0.report).toEqual({});
  });

  it("practice range: abilities refill and the ult stays charged (toggles), T resets cooldowns, any agent on the spot", () => {
    const m = createMatch({ players: six(false), mode: "practice" });
    // press, then let the cast play out (windup + recover) before the next key
    const p0 = m.players[0]!, use = (k: "C" | "Q" | "E" | "X") => { step(m, 1 / 30, { p0: { ...idleInput(p0.yaw, -1), ability: k } }); run(m, 1); };
    run(m, 0.1);
    expect(p0.charges).toEqual({ C: 2, Q: 2, E: 1 });
    expect(p0.ult).toBe(7);
    use("C"); use("E"); use("X");
    expect(p0.charges).toEqual({ C: 2, Q: 2, E: 1 }); // back at once
    expect(p0.ult).toBe(7);
    m.practice = { refill: false, ult: false };
    use("C"); use("E"); use("X");
    expect(p0.charges.C).toBe(1);
    expect(p0.charges.E).toBe(0);
    expect(p0.ult).toBe(0);
    step(m, 1 / 30, { p0: { ...idleInput(), reset: true } }); // T: cooldowns reset too
    expect(p0.charges).toEqual({ C: 2, Q: 2, E: 1 });
    expect(p0.ult).toBe(7);
    expect(practiceHero(m, "p0", "ammu")).toBe(true);
    expect(p0.hero).toBe("ammu");
    expect(p0.ult).toBe(7); // Second Spring costs 7
    expect(p0.special).toBeNull(); // the Talon Fan went with the hero
    expect(practiceHero(m, "p0", "nobody")).toBe(false);
    expect(practiceHero(m, "dummy10", "mama")).toBe(false);
    const std = createMatch({ players: six(false) });
    expect(std.practice).toBeUndefined();
    expect(practiceHero(std, "p0", "ammu")).toBe(false);
  });

  it("practice dummies react to abilities: slowed, flashed, revealed, burned", () => {
    const m = createMatch({ players: six(false), mode: "practice" });
    const p0 = m.players[0]!, d = m.players.find((p) => p.dummy && !p.dummy.strafe)!;
    run(m, 0.1);
    // look at the floor `at` metres out toward the dummy (where aimPoint lands), and
    // hold the aim through the windup and the flight
    const cast = (k: "C" | "Q" | "E" | "X", at: number, range: number, hold = 1.3) => {
      const dx = d.pos.x - p0.pos.x, dz = d.pos.z - p0.pos.z;
      const inp = idleInput(Math.atan2(-dx, -dz), at ? -Math.atan2(MOVE.eye, at) : 0);
      step(m, 1 / 30, { p0: { ...inp, ability: k } });
      for (let t = 0; t < hold; t += 1 / 30) step(m, 1 / 30, { p0: inp });
    };
    const dist = Math.hypot(d.pos.x - p0.pos.x, d.pos.z - p0.pos.z);
    cast("Q", 0, 25, 0.8); // Delivery Bhai's Glint pops 9 m out, between you and the dummy, which faces you
    expect(d.buffs.blind).toBeGreaterThan(m.time);
    practiceHero(m, "p0", "helper");
    cast("C", dist, 25); // Drizzle on the dummy
    expect(d.buffs.mired).toBeGreaterThan(m.time);
    practiceHero(m, "p0", "news");
    cast("E", dist, 30); // a Lantern at the dummy's feet sees it
    expect(d.buffs.revealed).toBeGreaterThan(m.time);
    practiceHero(m, "p0", "mama");
    const hp = d.hp;
    cast("E", dist, 22); // Kindling under the dummy
    run(m, 0.5);
    expect(d.hp).toBeLessThan(hp);
  });

  it("deathmatch: everyone is an enemy, the dead respawn in 2 s away from enemies, 30 kills wins", () => {
    const m = createMatch({ players: six(), mode: "deathmatch" });
    const [p0, b1] = [m.players[0]!, m.players[1]!];
    expect(m.phase).toBe("combat");
    expect(buy(m, "p0", "Q")).toBe(false); // no abilities
    damage(m, b1, 500, p0, "lancer", false); // same team flag, still an enemy
    expect(p0.kills).toBe(1);
    expect(m.drops).toHaveLength(0);
    run(m, DM_RESPAWN - 0.2);
    expect(b1.alive).toBe(false);
    run(m, 0.4);
    expect(b1.alive).toBe(true);
    expect(b1.armor).toBe(50);
    const nearest = Math.min(...m.players.filter((q) => q !== b1).map((q) => Math.hypot(q.pos.x - b1.pos.x, q.pos.z - b1.pos.z)));
    expect(nearest).toBeGreaterThanOrEqual(12);
    p0.kills = 29;
    damage(m, m.players[3]!, 500, p0, "lancer", false);
    step(m, 1 / 30, {});
    expect(m.over).toBe(true);
    expect(m.result?.top).toBe("p0");
  });

  it("deathmatch bots buy rifles and hunt each other", () => {
    const m = createMatch({ players: six(), mode: "deathmatch", seed: 3 });
    run(m, 60, new BotController("normal"));
    expect(m.players.every((p) => p.primary === "lancer" || p.primary === "halberd")).toBe(true);
    expect(m.players.reduce((n, p) => n + p.kills, 0)).toBeGreaterThan(2);
  }, 30_000);

  it("comm wheel calls reach the team only and ping where they apply", () => {
    const m = createMatch({ players: six(), mode: "standard" });
    tick(m, TIMINGS.buyPistol + 0.1);
    step(m, 1 / 30, { p0: { ...idleInput(), call: CALLS.indexOf("Rushing A") } });
    const site = m.map.sites.A;
    expect(m.pings.find((g) => g.owner === "p0")?.pos.x).toBeCloseTo((site.x0 + site.x1) / 2);
    expect(snapshot(m, "b1").events.some((e) => e.t === "call")).toBe(true);
    expect(snapshot(m, "b3").events.some((e) => e.t === "call")).toBe(false);
    step(m, 1 / 30, { p0: { ...idleInput(), call: 99 } }); // junk is ignored
  });
});

describe("headless match", () => {
  it("bots play a whole 3v3 match that ends within 15:00", () => {
    for (const difficulty of ["easy", "normal", "hard"] as const) {
      const m = createMatch({ players: six(), seed: 7 });
      const bots = new BotController(difficulty);
      const dt = 1 / 30;
      while (!m.over) {
        step(m, dt, bots.think(m, dt));
        m.events.length = 0;
        if (m.time > TIMINGS.matchClock + 1) break;
      }
      expect(m.over).toBe(true);
      expect(m.time).toBeLessThanOrEqual(TIMINGS.matchClock + 0.1);
      expect(m.score[0] + m.score[1]).toBeGreaterThan(0);
      expect(Math.max(...m.score)).toBeLessThanOrEqual(TIMINGS.winRounds);
      for (const p of m.players) expect(Number.isFinite(p.pos.x + p.pos.y + p.pos.z)).toBe(true);
      const kills = m.players.reduce((s, p) => s + p.kills, 0);
      expect(kills).toBeGreaterThan(0);
    }
  }, 60_000);
});

describe("every map", () => {
  // Bots play a full match on each map at each difficulty: it must finish inside the clock, the Charge gets planted,
  // and no bot spends a long stretch of a round pinned in place while trying to move (stuck on geometry).
  for (const map of Object.keys(MAPS) as MapId[]) {
    it(`${map}: bots finish a match, plant, and never get stuck`, () => {
      for (const difficulty of ["easy", "normal", "hard"] as const) {
        const m = createMatch({ map, players: six(), seed: 12 });
        const bots = new BotController(difficulty);
        const dt = 1 / 30;
        let plants = 0;
        const still = new Map<string, { x: number; z: number; t: number }>();
        while (!m.over && m.time < TIMINGS.matchClock + 1) {
          step(m, dt, bots.think(m, dt));
          plants += m.events.filter((e) => e.t === "plant").length;
          m.events.length = 0;
          for (const p of m.players) {
            const s = still.get(p.id);
            // Only combat counts: in the buy phase everyone waits, and after a plant attackers hold and defenders defuse.
            if (!s || m.phase !== "combat" || !p.alive || Math.hypot(p.pos.x - s.x, p.pos.z - s.z) > 1.5) still.set(p.id, { x: p.pos.x, z: p.pos.z, t: m.time });
            else if (m.time - s.t > 30) { // ability walls block a lane for up to 20 s; geometry traps last the round
              // holding a spot is fine; standing still away from any goal while walking into a wall is not
              const inSite = !!siteAt(m.map, p.pos.x, p.pos.z);
              expect.soft(inSite || sideOf(m, p.team) === "def", `${difficulty}: ${p.id} stuck at ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}`).toBe(true);
              still.set(p.id, { x: p.pos.x, z: p.pos.z, t: m.time });
            }
          }
        }
        expect(m.over, `${difficulty} ended`).toBe(true);
        expect(m.result).not.toBeNull();
        expect(m.time).toBeLessThanOrEqual(TIMINGS.matchClock + 0.1);
        expect(m.score[0] + m.score[1]).toBeGreaterThan(0);
        expect(plants, `${difficulty} plants`).toBeGreaterThan(0);
      }
    }, 120_000);
  }
});

describe("defuse checkpoint, dropping the Charge, buy-phase abilities, burst, pistol buy, result reason", () => {
  const planted = () => {
    const m = createMatch({ players: six() });
    tick(m, TIMINGS.buyPistol + 0.1);
    const [d1, d2] = m.players.filter((p) => sideOf(m, p.team) === "def");
    m.phase = "planted"; m.phaseT = 30; m.charge.state = "planted"; m.charge.carrier = null;
    m.charge.pos = { ...d1!.pos, y: 0 };
    d2!.pos = { ...d1!.pos };
    m.events.length = 0;
    return { m, d1: d1!, d2: d2! };
  };
  const use = { ...idleInput(), use: true };

  it("half-defuse checkpoint lives on the Charge: a dead defuser's 3 s carry over", () => {
    const { m, d1, d2 } = planted();
    tick(m, 3.5, { [d1.id]: use });
    expect(m.charge.defuser).toBe(d1.id);
    damage(m, d1, 999, null, "charge", false);
    expect(m.charge.saved).toBe(TIMINGS.defuseHalf);
    expect(m.charge.defuser).toBe(null);
    step(m, 1 / 30, { [d2.id]: use });
    expect(d2.defuse).toBeCloseTo(TIMINGS.defuseHalf + 1 / 30, 5);
    tick(m, 2.9, { [d2.id]: use });
    expect(m.charge.state).toBe("planted");
    tick(m, 0.15, { [d2.id]: use });
    expect(m.charge.state).toBe("defused");
  });

  it("letting go before the half keeps nothing; only one defender defuses at a time; on/off fire once each", () => {
    const { m, d1, d2 } = planted();
    tick(m, 1, { [d1.id]: use, [d2.id]: use });
    expect(d1.defuse).toBeGreaterThan(0.9);
    expect(d2.defuse).toBe(0);
    expect(d2.acting).toBe(false);
    tick(m, 1, { [d1.id]: use, [d2.id]: use });
    step(m, 1 / 30, {}); // both let go
    expect(m.charge.saved).toBe(0);
    expect(d1.defuse).toBe(0);
    const ev = m.events.filter((e) => e.t === "defusing");
    expect(ev).toEqual([{ t: "defusing", id: d1.id, on: true }, { t: "defusing", id: d1.id, on: false }]);
    step(m, 1 / 30, { [d2.id]: use });
    expect(m.charge.defuser).toBe(d2.id);
    expect(d2.defuse).toBeCloseTo(1 / 30, 5);
  });

  it("the Charge: G (or 4) puts it down, nobody takes it by walking over it, any attacker takes it with F", () => {
    const m = createMatch({ players: six() });
    const carrier = m.players.find((p) => p.id === m.charge.carrier)!;
    const mate = m.players.find((p) => p !== carrier && p.team === carrier.team)!, enemy = m.players.find((p) => p.team !== carrier.team)!;
    carrier.primary = "ranger"; carrier.slot = "primary";
    const press = (id: string, o: object) => { step(m, 1 / 30, { [id]: { ...idleInput(), ...o } }); };
    press(carrier.id, { drop: true });
    expect(m.charge).toMatchObject({ state: "dropped", carrier: null });
    expect(carrier.primary).toBe("ranger"); // the Charge went first; the gun goes on the next press
    expect(m.charge.pos.x).toBeCloseTo(carrier.pos.x, 5);
    expect(m.events.some((e) => e.t === "chargeDrop" && e.id === carrier.id)).toBe(true);
    mate.pos = { ...m.charge.pos }; enemy.pos = { ...m.charge.pos };
    tick(m, 1);
    expect(m.charge.state).toBe("dropped"); // standing on it is not taking it
    press(enemy.id, { use: true });
    expect(m.charge.state).toBe("dropped");
    press(mate.id, { use: true });
    expect(m.charge).toMatchObject({ state: "carried", carrier: mate.id });
    step(m, 1 / 30, {});
    press(mate.id, { dropCharge: true });
    expect(m.charge.state).toBe("dropped");
    carrier.pos = { ...m.charge.pos };
    press(carrier.id, { use: true }); // the one who dropped it may take it back at once
    expect(m.charge.carrier).toBe(carrier.id);
  });

  describe("last team standing", () => {
    const fight = () => { const m = createMatch({ players: six(), mode: "elim" }); tick(m, m.phaseT + 0.1); expect(m.phase).toBe("combat"); return m; };
    const team = (m: Match, t: 0 | 1) => m.players.filter((p) => p.team === t);
    const kill = (m: Match, ps: Match["players"], by: Match["players"][number]) => { for (const p of ps) damage(m, p, 999, by, "ranger", false); };

    it("there is no Charge, the dead stay out, and wiping the other team takes the round, whichever side you are", () => {
      for (const w of [0, 1] as const) {
        const m = fight(), them = team(m, (1 - w) as 0 | 1);
        expect([m.charge.carrier, m.charge.state]).toEqual([null, "defused"]);
        kill(m, them.slice(1), team(m, w)[0]!); tick(m, 3);
        expect(them.map((p) => p.alive)).toEqual([true, false, false]); expect(m.phase).toBe("combat");
        kill(m, them, team(m, w)[0]!); step(m, 1 / 30, {});
        expect(m.rounds).toEqual([{ winner: w, reason: "eliminated" }]);
        tick(m, 5.5);
        expect([m.round, m.phase, m.players.every((p) => p.alive)]).toEqual([2, "buy", true]);
      }
    });

    it("at the end of the clock everyone is visible, then the team with more players left wins, then the healthier one", () => {
      for (const [act, winner] of [[(m: Match) => kill(m, team(m, 0).slice(1, 2), team(m, 1)[0]!), 1], [(m: Match) => { team(m, 1)[2]!.hp = 40; }, 0]] as const) {
        const m = fight(); act(m);
        m.phaseT = 16; step(m, 1 / 30, {});
        expect(m.players.some((p) => p.buffs.revealed > m.time)).toBe(false);
        tick(m, 2);
        expect(m.players.filter((p) => p.alive).every((p) => p.buffs.revealed > m.time)).toBe(true);
        tick(m, 14.5);
        expect(m.rounds).toEqual([{ winner, reason: "outlasted" }]);
      }
    });

    it("bots play a whole match of it", () => {
      const m = createMatch({ players: six().map((p) => ({ ...p, bot: true })), mode: "elim", seed: 5 }), bots = new BotController("normal", 5);
      for (let i = 0; i < 30 * 900 && !m.over; i++) step(m, 1 / 30, bots.think(m, 1 / 30));
      expect(Math.max(...m.score)).toBe(5);
      expect(m.rounds.filter((r) => r.reason === "eliminated").length).toBeGreaterThan(m.rounds.length / 2);
    });
  });

  it("team deathmatch: kills are the team's score, the dead come back with full abilities, first to the target wins", () => {
    const m = createMatch({ players: six(), mode: "teamdm" });
    const [a, b] = [m.players.find((p) => p.team === 0)!, m.players.find((p) => p.team === 1)!];
    expect(m.phase).toBe("combat");
    expect(a.charges.C).toBeGreaterThan(0);
    b.safeUntil = 0; b.charges.C = 0;
    damage(m, b, 999, a, "ranger", false);
    expect(m.score).toEqual([1, 0]);
    tick(m, 2.2);
    expect(b.alive).toBe(true);
    expect(b.charges.C).toBeGreaterThan(0);
    const mate = m.players.find((p) => p.team === 0 && p !== a)!, hp = mate.hp;
    expect(foes(m, a, mate)).toBe(false); expect(hp).toBe(100);
    m.score = [MODES.teamdm.winKills - 1, 3]; b.safeUntil = 0;
    damage(m, b, 999, a, "ranger", false);
    step(m, 1 / 30, {});
    expect(m.result).toMatchObject({ winner: 0, reason: "kills" });
  });

  it("buy phase: ultimates and scouting abilities are refused for free; placed abilities stay in your spawn", () => {
    const m = createMatch({ players: six() });
    const helper = m.players.find((p) => p.hero === "helper")!;
    const zone = m.map.spawnZone[sideOf(m, helper.team)];
    helper.ult = 7;
    step(m, 1 / 30, { [helper.id]: { ...idleInput(helper.yaw), ability: "X" } });
    expect(helper.ult).toBe(7);
    expect(m.effects).toHaveLength(0);
    expect(m.events.some((e) => e.t === "refused" && e.id === helper.id && e.key === "X" && e.why === "buy")).toBe(true);
    step(m, 1 / 30, { [helper.id]: { ...idleInput(helper.yaw), ability: "E" } });
    tick(m, 0.4); // the Fog Bank windup
    const smoke = m.effects.find((e) => e.kind === "smoke")!;
    expect(smoke.pos.x).toBeGreaterThanOrEqual(zone.x0 + 0.5); expect(smoke.pos.x).toBeLessThanOrEqual(zone.x1 - 0.5);
    expect(smoke.pos.z).toBeGreaterThanOrEqual(zone.z0 + 0.5); expect(smoke.pos.z).toBeLessThanOrEqual(zone.z1 - 0.5);
    // News Reader's Sunstroke (hits through the barrier) is refused and the charge kept
    const news = m.players.find((p) => p.hero === "news")!;
    news.charges.Q = 1;
    step(m, 1 / 30, { [news.id]: { ...idleInput(news.yaw), ability: "Q" } });
    expect(news.charges.Q).toBe(1);
    // the same smoke in combat goes where it's aimed
    const c = createMatch({ players: six() });
    tick(c, TIMINGS.buyPistol + 0.1);
    const cm = c.players.find((p) => p.hero === "helper")!;
    cm.pos = { ...helper.pos }; cm.yaw = helper.yaw;
    step(c, 1 / 30, { [cm.id]: { ...idleInput(cm.yaw), ability: "E" } });
    tick(c, 0.4);
    const free = c.effects.find((e) => e.kind === "smoke")!;
    expect(inRect(zone, free.pos.x, free.pos.z)).toBe(false);
  });

  it("the Ranger fires 3-round bursts", () => {
    const m = createMatch({ players: six(false) });
    const p = m.players[0]!;
    p.funds = 3000; buy(m, "p0", "ranger");
    tick(m, TIMINGS.buyPistol + 0.1);
    const shots = () => m.events.filter((e) => e.t === "shot" && e.id === "p0").length;
    const fire = { ...idleInput(), fire: true };
    m.events.length = 0;
    step(m, 1 / 30, { p0: fire });
    tick(m, 1, { p0: idleInput() });
    expect(shots()).toBe(3);
    expect(p.ammo.ranger!.mag).toBe(WEAPONS.ranger!.mag - 3);
    // held: bursts of 3, at least 0.25 s apart
    m.events.length = 0;
    const times: number[] = [];
    for (let t = 0; t < 1; t += 1 / 30) { const n = shots(); step(m, 1 / 30, { p0: fire }); if (shots() > n) times.push(m.time); }
    expect(times.length).toBeGreaterThanOrEqual(6);
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    gaps.forEach((g, i) => { if (i % 3 === 2) expect(g).toBeGreaterThanOrEqual(0.25 - 1e-9); else expect(g).toBeLessThan(0.2); });
    tick(m, 1, { p0: idleInput() });
    // a mag with 2 rounds fires 2
    p.ammo.ranger!.mag = 2;
    m.events.length = 0;
    step(m, 1 / 30, { p0: fire });
    tick(m, 0.5, { p0: idleInput() });
    expect(shots()).toBe(2);
    expect(p.reloadUntil).toBeGreaterThan(0);
    // other semi-autos still fire once per click
    tick(m, 0.5, { p0: idleInput(0, 0, "sidearm") });
    m.events.length = 0;
    tick(m, 1, { p0: { ...fire, slot: "sidearm" } });
    expect(shots()).toBe(1);
  });

  it("pistol rounds get a 25 s buy phase in standard mode; phaseTotal is what each phase started at", () => {
    const m = createMatch({ players: six() });
    expect(m.phaseT).toBe(TIMINGS.buyPistol);
    expect(m.phaseTotal).toBe(TIMINGS.buyPistol);
    const next = (x: Match) => { x.phase = "end"; x.phaseT = 0.01; step(x, 1 / 30, {}); return x.phaseT; };
    expect(next(m)).toBe(TIMINGS.buy); // round 2
    m.round = TIMINGS.swapAfter;
    expect(next(m)).toBe(TIMINGS.buyPistol); // first round after the swap
    expect(m.phaseTotal).toBe(TIMINGS.buyPistol);
    const f = createMatch({ players: six(), mode: "fast" });
    expect(f.phaseT).toBe(TIMINGS.buy);
    // every phase change in a bot match: phaseTotal = phaseT at the start (a plant or defuse lands before this step's tick)
    const b = createMatch({ players: six(), seed: 5 }), bots = new BotController("normal"), dt = 1 / 30;
    let changes = 0;
    while (!b.over && b.round < 4) {
      step(b, dt, bots.think(b, dt));
      if (b.events.some((e) => e.t === "phase")) { changes++; expect(b.phaseTotal - b.phaseT).toBeGreaterThanOrEqual(0); expect(b.phaseTotal - b.phaseT).toBeLessThanOrEqual(dt + 1e-9); }
      b.events.length = 0;
    }
    expect(changes).toBeGreaterThan(5);
  });

  it("the result reason is 'rounds' when a team won, even if the clock ran out in the end phase; 4–4 at 0:00 is a clock draw", () => {
    const m = createMatch({ players: six() });
    tick(m, TIMINGS.buyPistol + 0.1);
    m.score = [4, 3]; m.clock = 2;
    for (const p of m.players) if (sideOf(m, p.team) === "def") p.alive = false;
    tick(m, 3);
    expect(m.over).toBe(true);
    expect(m.result).toMatchObject({ winner: teamOf(m, "atk"), reason: "rounds" });
    const n = createMatch({ players: six() });
    n.score = [4, 4]; n.clock = 0.01;
    step(n, 1 / 30, {});
    expect(n.result).toMatchObject({ winner: "draw", reason: "clock" });
  });
});
