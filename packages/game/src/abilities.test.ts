// The 24-ability roster: the cast timeline every ability shares (press → windup → release → recover → end), then
// one mechanic check per ability with its real numbers, flightAt, and what the snapshot carries.
import { describe, expect, it } from "vitest";
import {
  BotController, HEROES, MOVE, STOKE_RUN, SUNSTROKE, TURRET, WEAPONS, createMatch, damage, flightAt, headOf, heroById, idleInput, los, parseMap, placementOf, playerById, sideOf, snapshot, solids, step,
  type AbilityKey, type Effect, type GameEvent, type InputCommand, type Match, type Player, type Vec,
} from "./index";

// ---------- an open arena: 40 × 30 cells of 2 m, walls round the edge, features per test ----------

type Mark = [row: number, col: number, ch: string];
function arena(marks: Mark[] = []) {
  const rows = Array.from({ length: 30 }, (_, r) => Array.from({ length: 40 }, (_, c): string => (r === 0 || r === 29 || c === 0 || c === 39 ? "#" : ".")));
  for (let r = 1; r <= 2; r++) for (let c = 1; c <= 4; c++) rows[r]![c] = "D";
  for (let r = 27; r <= 28; r++) for (let c = 1; c <= 4; c++) rows[r]![c] = "T";
  for (let r = 1; r <= 2; r++) for (let c = 34; c <= 38; c++) rows[r]![c] = "a";
  for (let r = 27; r <= 28; r++) for (let c = 34; c <= 38; c++) rows[r]![c] = "b";
  for (const [r, c, ch] of marks) rows[r]![c] = ch;
  return parseMap("arena", "Arena", rows.map((r) => r.join("")).join("\n"));
}
/** Cells (r0..r1, c0..c1) filled with ch. */
const block = (r0: number, r1: number, c0: number, c1: number, ch = "#"): Mark[] => {
  const out: Mark[] = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push([r, c, ch]);
  return out;
};

const YAW = { px: -Math.PI / 2, nx: Math.PI / 2, pz: Math.PI, nz: 0 }; // facing +x, -x, +z, -z
const PARK: Vec[] = [{ x: 70, y: 0, z: 8 }, { x: 70, y: 0, z: 50 }, { x: 74, y: 0, z: 30 }];

/** Caster "c" (team 0, attackers in round 1), mate "m", foes f0..f2 parked far away; combat, full kit, no buy phase. */
function setup(hero: string, marks: Mark[] = [], mateHero = "guard") {
  const m = createMatch({ map: "kiln", seed: 1, players: [
    { id: "c", name: "C", team: 0, hero, bot: false }, { id: "m", name: "M", team: 0, hero: mateHero, bot: false },
    { id: "f0", name: "F0", team: 1, hero: "guard", bot: false }, { id: "f1", name: "F1", team: 1, hero: "guard", bot: false }, { id: "f2", name: "F2", team: 1, hero: "guard", bot: false },
  ] });
  m.map = arena(marks);
  m.phase = "combat"; m.phaseT = m.phaseTotal = 999;
  m.effects = []; m.drops = []; m.orbs = []; m.pings = []; m.events.length = 0;
  const all = m.players;
  all.forEach((p, i) => {
    p.pos = i === 0 ? { x: 21, y: 0, z: 31 } : i === 1 ? { x: 6, y: 0, z: 50 } : { ...PARK[i - 2]! };
    p.vel = { x: 0, y: 0, z: 0 }; p.yaw = 0; p.pitch = 0; p.onGround = true; p.armor = 0;
    const h = heroById(p.hero);
    p.ult = h.abilities.X.cost ?? 6; p.charges = { C: h.abilities.C.max ?? 1, Q: h.abilities.Q.max ?? 1, E: 1 };
  });
  m.charge.carrier = "m"; // keep the Charge off the caster
  const [c, mate, f0, f1, f2] = all as [Player, Player, Player, Player, Player];
  return { m, c, mate, f: [f0, f1, f2] };
}

type Inputs = Record<string, InputCommand>;
/** Steps for `secs` with per-tick inputs (a function of the tick's start time, or fixed); collects every event. */
function run(m: Match, secs: number, inputs: Inputs | ((m: Match) => Inputs) = {}, dt = 1 / 30): GameEvent[] {
  const out: GameEvent[] = [];
  for (let t = 0; t < secs - 1e-9; t += dt) {
    m.events.length = 0;
    step(m, dt, typeof inputs === "function" ? inputs(m) : inputs);
    out.push(...m.events);
  }
  m.events.length = 0;
  return out;
}
const aim = (p: Player, yaw: number, pitch = 0, more: Partial<InputCommand> = {}): InputCommand => ({ ...idleInput(yaw, pitch, p.slot), ...more });
/** Press a key for one tick (aim held), then keep the aim for `hold` seconds. */
function cast(m: Match, p: Player, key: AbilityKey, yaw: number, pitch = 0, hold = 0, more: Partial<InputCommand> = {}, others: Inputs = {}, dt = 1 / 30) {
  const ev = run(m, dt, { ...others, [p.id]: aim(p, yaw, pitch, { ...more, ability: key }) }, dt);
  return ev.concat(run(m, hold, { ...others, [p.id]: aim(p, yaw, pitch, more) }, dt));
}
const mine = (m: Match, p: Player, kind?: string) => m.effects.find((e) => e.owner === p.id && (!kind || e.kind === kind));
const hits = (ev: GameEvent[], id: string) => ev.filter((e): e is Extract<GameEvent, { t: "hit" }> => e.t === "hit" && e.id === id);
const pitchTo = (at: number) => -Math.atan2(MOVE.eye, at); // standing, looking at the floor this far out (aimPoint lands there)
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------- every ability: the shared cast timeline ----------

describe("every ability: press → windup → release → recover → end", () => {
  // a 2 m wall 3 m in front (x 16–18) and another 5 m behind (x 26–28): a Rivet fits, throws land short of the wall
  const marks = [...block(15, 15, 8, 8), ...block(15, 15, 13, 13)];
  for (const h of HEROES) for (const key of ["C", "Q", "E", "X"] as const) for (const hz of [30, 60]) {
    const ab = h.abilities[key], spec = ab.cast;
    it(`${h.name} ${key} ${ab.name} (${ab.kind}) at ${hz} Hz`, () => {
      const dt = 1 / hz;
      const { m, c, mate } = setup(h.id, marks);
      c.primary = "lancer"; c.ammo.lancer = { mag: 25, reserve: 75 }; c.slot = "primary";
      if (ab.kind === "revive") { mate.pos = { x: 19.5, y: 0, z: 31 }; damage(m, mate, 500, null, "charge", false); m.events.length = 0; }
      const before = { ult: c.ult, ...c.charges };
      const press = { ...aim(c, YAW.nx, -0.3), ability: key, mz: 1 };
      m.events.length = 0;
      step(m, dt, { c: press });
      const ev0 = [...m.events];
      const start = m.time;
      expect(ev0.find((e) => e.t === "ability"), "ability event at the press").toMatchObject({ id: "c", key, kind: ab.kind });
      if (key === "X") expect(c.ult).toBe(before.ult - (ab.cost ?? 0));
      else expect(c.charges[key]).toBe(before[key] - 1);
      expect(c.cast).toMatchObject({ key, kind: ab.kind, start, released: false });
      expect(c.cast!.release).toBeCloseTo(start + spec.windup, 9);
      expect(c.cast!.end).toBeCloseTo(start + spec.windup + spec.recover, 9);
      const pos0 = { ...c.pos };
      let released = -1, shotsWhileCasting = 0;
      const pressTime = (ab.kind === "shift" || ab.kind === "revive") ? 1 : 0;
      for (let t = 0; t < spec.windup + spec.recover + 0.5; t += dt) {
        const wasReleased = c.cast?.released ?? true;
        m.events.length = 0;
        step(m, dt, { c: { ...aim(c, YAW.nx, -0.3), fire: true, mz: 1 } }); // pushing forward, trigger held
        const rel = m.events.find((e) => e.t === "cast" && e.id === "c");
        if (rel) { expect(rel).toMatchObject({ stage: "release", key, kind: ab.kind }); released = m.time; }
        if (!wasReleased && !rel) { // still in the windup: nothing acts yet, rooted kinds hold still
          expect(m.effects.filter((e) => e.owner === "c")).toHaveLength(pressTime);
          expect(c.special).toBeNull();
          expect([c.buffs.haste, c.buffs.furnace, c.buffs.dash]).toEqual([0, 0, 0]);
          if (spec.root) expect(dist(c.pos, pos0)).toBeLessThan(1e-9);
        }
        if (c.cast && m.events.some((e) => e.t === "shot" && e.id === "c" && e.weapon !== "talons")) shotsWhileCasting++;
        if (released > 0 && m.time > released + spec.recover + 1e-6) expect(c.cast, "cast cleared after its end").toBeNull();
      }
      expect(released, "released").toBeGreaterThan(0);
      expect(Math.abs(released - (start + spec.windup))).toBeLessThanOrEqual(dt + 1e-6);
      expect(shotsWhileCasting, "no gun fire in the windup or recover").toBe(0);
      expect(c.cast).toBeNull();
    });
  }

  it("a dead or detained caster's windup is cancelled (no refund, press-time effect gone)", () => {
    const { m, c } = setup("helper");
    cast(m, c, "X", YAW.px, 0, 0.5);
    expect(mine(m, c, "shift")).toBeTruthy();
    m.events.length = 0;
    damage(m, c, 500, null, "charge", false);
    expect(m.events.find((e) => e.t === "cast")).toMatchObject({ stage: "cancel", kind: "shift" });
    expect(mine(m, c, "shift")).toBeUndefined();
    expect(c.cast).toBeNull();
    expect(c.ult).toBe(1); // spent; only the death's point back
  });

  it("refusals cost nothing: buy phase (X, Moth, Sunstroke, Lantern), no wall for a Rivet, no body for Second Spring", () => {
    const buyPhase = createMatch({ map: "kiln", seed: 1, players: [{ id: "c", name: "C", team: 0, hero: "news", bot: false }, { id: "f", name: "F", team: 1, hero: "guard", bot: false }] });
    const l = buyPhase.players[0]!;
    l.ult = 7; l.charges = { C: 2, Q: 1, E: 1 };
    for (const k of ["X", "C", "Q", "E"] as const) {
      buyPhase.events.length = 0;
      step(buyPhase, 1 / 30, { c: { ...idleInput(), ability: k } });
      step(buyPhase, 1 / 30, { c: idleInput() });
      expect(buyPhase.events.find((e) => e.t === "refused"), k).toMatchObject({ id: "c", key: k, why: "buy" });
    }
    expect([l.ult, l.charges.C, l.charges.Q, l.charges.E]).toEqual([7, 2, 1, 1]);
    const a = setup("guard");
    const ev = cast(a.m, a.c, "C", YAW.px, -0.3, 0.1); // open floor ahead
    expect(ev.find((e) => e.t === "refused")).toMatchObject({ key: "C", why: "noSurface" });
    expect(a.c.charges.C).toBe(2);
    const md = setup("ammu");
    expect(cast(md.m, md.c, "X", YAW.px, 0, 0.1).find((e) => e.t === "refused")).toMatchObject({ key: "X", why: "noTarget" });
    expect(md.c.ult).toBe(7);
  });
});

// ---------- one mechanic check per ability ----------

describe("Delivery Bhai", () => {
  it("Updraft: 9.5 m/s up lands you on 2.5 m cover a jump can't reach", () => {
    const { m, c } = setup("rider", [[15, 20, "O"]]); // x 40–42, z 30–32
    c.pos = { x: 39.5, y: 0, z: 31 };
    cast(m, c, "C", YAW.px, 0, 0.85, { mz: 1 });
    run(m, 0.5);
    expect(c.pos.y).toBeCloseTo(2.5, 5);
    expect(c.onGround).toBe(true);
    const j = setup("rider", [[15, 20, "O"]]);
    j.c.pos = { x: 39.5, y: 0, z: 31 };
    // from high cover it stops short of the 5 m walls; and no second Updraft in the air
    const hc = setup("rider", [[15, 20, "O"]]);
    hc.c.pos = { x: 41, y: 2.5, z: 31 };
    let peak = 0;
    run(hc.m, 1 / 30, { c: aim(hc.c, YAW.px, 0, { ability: "C" }) });
    run(hc.m, 1, () => { peak = Math.max(peak, hc.c.pos.y); return { c: aim(hc.c, YAW.px, 0, { ability: hc.m.time > 0.3 && hc.m.time < 0.4 ? "C" : null }) }; });
    expect(peak).toBeGreaterThan(4.5);
    expect(peak).toBeLessThanOrEqual(4.9 + 1e-6);
    expect(hc.c.charges.C).toBe(1);
    let top = 0;
    run(j.m, 1.5, () => { top = Math.max(top, j.c.pos.y); return { c: aim(j.c, YAW.px, 0, { mz: 1, jump: true }) }; });
    expect(top).toBeLessThan(1.3); // a plain jump peaks ≈ 1.24 m against the side
  });

  it("Glint: strafing bends it round a corner; it blinds whoever faces the pop, never the caster", () => {
    // wall x 32–34, z 30–34; the enemy at (36, 34.5) faces back toward the caster's side
    const marks = block(15, 16, 16, 16);
    const blindOf = (mx: number) => {
      const { m, c, f } = setup("rider", marks);
      f[0].pos = { x: 36, y: 0, z: 34.5 }; f[0].yaw = YAW.nx;
      cast(m, c, "Q", YAW.px, 0, 0.8, { mx, walk: true }, { f0: aim(f[0], YAW.nx) });
      return { blind: f[0].buffs.blind > m.time, self: c.buffs.blind > m.time };
    };
    expect(blindOf(0)).toEqual({ blind: false, self: false }); // straight: pops behind the wall
    expect(blindOf(1)).toEqual({ blind: true, self: false }); // bent right, round the corner
  });

  it("Tailwind: ≈ 7 m in 0.2 s along the move input, stopped by a box; two kills recharge it", () => {
    for (const dt of [1 / 30, 1 / 60]) {
      const { m, c } = setup("rider");
      c.pos = { x: 20, y: 0, z: 40 };
      cast(m, c, "E", YAW.px, 0, 0.8, {}, {}, dt);
      expect(c.pos.x - 20).toBeGreaterThan(6.8);
      expect(c.pos.x - 20).toBeLessThan(7.6);
      const s = setup("rider");
      s.c.pos = { x: 20, y: 0, z: 40 };
      cast(s.m, s.c, "E", YAW.px, 0, 0.8, { mx: 1 }, {}, dt); // strafing right (+z)
      expect(s.c.pos.z - 40).toBeGreaterThan(6.8);
    }
    const w = setup("rider", block(19, 21, 12, 12)); // wall x 24–26
    w.c.pos = { x: 20, y: 0, z: 40 };
    cast(w.m, w.c, "E", YAW.px, 0, 0.8);
    expect(w.c.pos.x).toBeCloseTo(24 - MOVE.radius, 2);
    const k = setup("rider");
    cast(k.m, k.c, "E", YAW.px, 0, 0.5);
    expect(k.c.charges.E).toBe(0);
    damage(k.m, k.f[0], 500, k.c, "lancer", false);
    expect(k.c.charges.E).toBe(0);
    k.m.events.length = 0;
    damage(k.m, k.f[1], 500, k.c, "lancer", false);
    expect(k.c.charges.E).toBe(1);
    expect(k.m.events.some((e) => e.t === "recharge" && e.key === "E")).toBe(true);
  });

  it("Talon Fan: 150 / 55 / 45, one blade per 0.35 s, a kill refills, ends at 0 blades or 15 s", () => {
    const { m, c, f } = setup("rider");
    c.pos = { x: 20, y: 0, z: 31 };
    f[0].pos = { x: 30, y: 0, z: 31 }; f[1].pos = { x: 30, y: 0, z: 37 };
    cast(m, c, "X", YAW.px, 0, 0.5);
    expect(c.special).toMatchObject({ kind: "talons", left: 5 });
    const at = (p: Player, y: number) => Math.atan2(y - (c.pos.y + MOVE.eye), 10);
    const throwAt = (p: Player, y: number) => run(m, 0.36, { c: aim(c, YAW.px, at(p, y), { fire: true }) });
    let ev = throwAt(f[0], 1.2); // body
    expect(hits(ev, "f0").map((h) => h.dmg)).toEqual([55]);
    expect(ev.filter((e) => e.t === "shot" && e.id === "c").map((e) => (e as { weapon: string }).weapon)).toEqual(["talons"]);
    c.yaw = Math.atan2(-10, -6); // f1, 6 m to the side
    ev = run(m, 0.36, { c: aim(c, Math.atan2(-10, -6), Math.atan2(0.4 - MOVE.eye, Math.hypot(10, 6)), { fire: true }) }); // leg
    expect(hits(ev, "f1").map((h) => h.dmg)).toEqual([45]);
    expect(c.special!.left).toBe(3);
    const h = headOf(f[0]); // as tall as this hero is, and leaning the way it faces
    ev = run(m, 0.36, { c: aim(c, Math.atan2(c.pos.x - h.x, c.pos.z - h.z), at(f[0], h.y), { fire: true }) }); // head: a kill refills all five
    expect(hits(ev, "f0").map((h) => h.dmg)).toEqual([150]);
    expect(f[0].alive).toBe(false);
    expect(c.special!.left).toBe(5);
    expect(ev.some((e) => e.t === "recharge" && e.key === "X")).toBe(true);
    run(m, 2, { c: aim(c, YAW.nx, 0, { fire: true }) }); // five throws at nothing
    expect(c.special).toBeNull();
    const t = setup("rider");
    cast(t.m, t.c, "X", YAW.px, 0, 0.5);
    run(t.m, 15);
    expect(t.c.special).toBeNull();
  });
});

describe("Cha-er Mama", () => {
  it("Cinder Cluster: lands, then 55 at the centre falling to 15 at 5 m, then three bomblets of 25 in 1.5 m", () => {
    const { m, c, f } = setup("mama");
    const ev0 = cast(m, c, "C", YAW.px, pitchTo(10), 0.35);
    const e = mine(m, c, "cluster")!;
    expect(e.bounce).toBe(true);
    expect(e.popAt! - e.thrown!).toBeCloseTo(1.2, 5);
    f[0].pos = { ...e.pos, y: 0 }; f[1].pos = { x: e.pos.x, y: 0, z: e.pos.z + 2.5 }; f[2].pos = { x: e.pos.x, y: 0, z: e.pos.z + 6 };
    const ev = ev0.concat(run(m, 1.8));
    expect(ev.filter((x) => x.t === "burst").map((x) => (x as { part?: number }).part)).toEqual([0, 1, 2, 3]);
    expect(hits(ev, "f0")[0]!.dmg).toBe(55);
    expect(hits(ev, "f1")[0]!.dmg).toBe(35);
    expect(hits(ev, "f2")).toHaveLength(0);
    expect(hits(ev, "f0").slice(1).every((h) => h.dmg === 25)).toBe(true);
    expect(hits(ev, "f0").length).toBeGreaterThan(1); // bomblets 1.5 m out reach the centre
    expect(ev.some((x) => x.t === "kill" && x.weapon === "cluster")).toBe(true);
  });

  it("Stoke: 6 s of +20 % run speed, 30 % faster reloads and swaps", () => {
    const { m, c } = setup("mama");
    c.primary = "lancer"; c.ammo.lancer = { mag: 5, reserve: 75 }; c.slot = "primary";
    cast(m, c, "Q", YAW.px, 0, 0.45);
    expect(c.buffs.haste - m.time).toBeGreaterThan(5.5);
    const x0 = c.pos.x;
    run(m, 1, { c: aim(c, YAW.px, 0, { mz: 1, slot: "primary" }) });
    const x1 = c.pos.x;
    run(m, 0.5, { c: aim(c, YAW.px, 0, { mz: 1, slot: "primary" }) });
    expect(STOKE_RUN).toBe(1.2);
    expect((c.pos.x - x1) / 0.5).toBeCloseTo(MOVE.run * STOKE_RUN, 1);
    expect(x1).toBeGreaterThan(x0);
    run(m, 1 / 30, { c: aim(c, YAW.px, 0, { reload: true }) });
    expect(c.reloadUntil - m.time).toBeCloseTo(WEAPONS.lancer!.reload * 0.7, 1);
  });

  it("Kindling: lands after its flight, then burns 30 a second inside 3 m for 6 s", () => {
    const { m, c, f } = setup("mama");
    cast(m, c, "E", YAW.px, pitchTo(10), 0.4);
    const e = mine(m, c, "fire")!;
    expect(m.time).toBeLessThan(e.start);
    f[0].pos = { ...e.pos, y: 0 };
    run(m, e.start - m.time + 1e-6);
    const hp = f[0].hp;
    run(m, 1);
    expect(hp - f[0].hp).toBeGreaterThan(28);
    expect(hp - f[0].hp).toBeLessThan(32);
    expect(e.until - e.start).toBeCloseTo(6, 5);
  });

  it("Furnace: faster fire; a kill sets 100 hp, a full magazine and +4 s; enemies see her through smoke", () => {
    const { m, c, f } = setup("mama");
    c.primary = "lancer"; c.ammo.lancer = { mag: 3, reserve: 75 }; c.slot = "primary"; c.hp = 30;
    cast(m, c, "X", YAW.px, 0, 0.85);
    const until = c.buffs.furnace;
    expect(until - m.time).toBeGreaterThan(9);
    damage(m, f[0], 500, c, "lancer", false);
    expect(c.hp).toBe(100);
    expect(c.ammo.lancer!.mag).toBe(25);
    expect(c.buffs.furnace).toBeCloseTo(until + 4, 9);
    run(m, 1 / 30, { c: aim(c, YAW.nx, 0, { fire: true }) });
    expect(c.nextFire - m.time).toBeCloseTo(1 / (WEAPONS.lancer!.rate * 1.15), 3);
    // a smoke between her and an enemy facing her: spotted only while the Furnace burns
    const seenThroughSmoke = (furnace: boolean) => {
      const s = setup("mama");
      s.c.pos = { x: 20, y: 0, z: 31 }; s.f[0].pos = { x: 34, y: 0, z: 31 }; s.f[0].yaw = YAW.nx;
      s.m.effects.push({ id: 900, kind: "smoke", owner: "m", team: 0, pos: { x: 27, y: 0, z: 31 }, radius: 3.5, start: 0, until: 999, amount: 0 });
      if (furnace) s.c.buffs.furnace = 999;
      run(s.m, 0.6, { f0: aim(s.f[0], YAW.nx) });
      return s.c.spotted > s.m.time;
    };
    expect(seenThroughSmoke(false)).toBe(false);
    expect(seenThroughSmoke(true)).toBe(true);
  });
});

describe("Bus Helper", () => {
  it("Drizzle: enemies inside move at half speed and can't jump", () => {
    const { m, c, f } = setup("helper");
    cast(m, c, "C", YAW.px, pitchTo(10), 0.8);
    const e = mine(m, c, "slow")!;
    f[0].pos = { ...e.pos, y: 0 };
    run(m, 0.1);
    run(m, 0.2, { f0: aim(f[0], YAW.pz, 0, { jump: true }) });
    expect(f[0].buffs.mired).toBeGreaterThan(m.time);
    expect(f[0].pos.y).toBe(0);
    const z0 = f[0].pos.z;
    run(m, 0.5, { f0: aim(f[0], YAW.pz, 0, { mz: 1 }) });
    const z1 = f[0].pos.z;
    run(m, 0.5, { f0: aim(f[0], YAW.pz, 0, { mz: 1 }) });
    expect((f[0].pos.z - z1) / 0.5).toBeCloseTo(MOVE.run * 0.5, 1);
    expect(z1).toBeGreaterThan(z0);
    expect(e.until - e.start).toBeCloseTo(7, 5);
  });

  it("Undertow: forms 0.8 s after landing, drags at 3.5 m/s; running out still nets ≈ 1.9 m/s", () => {
    const { m, c, f } = setup("helper");
    cast(m, c, "Q", YAW.px, pitchTo(12), 0.3);
    const e = mine(m, c, "pull")!;
    run(m, e.start - m.time + 1e-6);
    f[0].pos = { x: e.pos.x, y: 0, z: e.pos.z + 4 }; // idle, 4 m out
    f[1].pos = { x: e.pos.x, y: 0, z: e.pos.z - 1 }; // runs away (−z) once it forms
    const out = { f1: aim(f[1], YAW.nz, 0, { mz: 1 }) };
    run(m, e.armAt! - m.time - 0.15);
    expect(f[0].pos.z).toBeCloseTo(e.pos.z + 4, 5); // still forming: nothing moves it
    run(m, 0.25 + 1e-6, out);
    const a0 = dist(f[0].pos, e.pos), b0 = dist(f[1].pos, e.pos);
    run(m, 0.5, out);
    expect(a0 - dist(f[0].pos, e.pos)).toBeCloseTo(1.75, 1);
    expect((dist(f[1].pos, e.pos) - b0) / 0.5).toBeCloseTo(MOVE.run - 3.5, 0);
    expect(f[0].buffs.pulled).toBeGreaterThan(m.time - 0.2);
  });

  it("Fog Bank: no line of sight through it once it's up (not during the windup)", () => {
    const { m, c } = setup("helper");
    const a = { x: 20, y: 1.6, z: 40 }, b = { x: 40, y: 1.6, z: 40 };
    run(m, 1 / 30, { c: { ...aim(c, YAW.px, pitchTo(10)), ability: "E" } });
    expect(los(m, a, b)).toBe(true);
    run(m, 0.4, { c: aim(c, YAW.px, pitchTo(10)) });
    const e = mine(m, c, "smoke")!;
    expect(e.until - e.start).toBeCloseTo(15, 5);
    expect(los(m, { x: e.pos.x - 6, y: 1.6, z: e.pos.z }, { x: e.pos.x + 6, y: 1.6, z: e.pos.z })).toBe(false);
  });

  it("Tide Shift: a 2 s rooted channel, then he is at the aimed spot", () => {
    const { m, c } = setup("helper");
    const ev = cast(m, c, "X", YAW.px, -0.15, 2.2);
    const at = ev.find((e) => e.t === "burst" && e.kind === "shift") as { pos: Vec } | undefined;
    expect(at).toBeTruthy();
    expect(dist(c.pos, at!.pos)).toBeLessThan(1e-6);
    expect(c.pos.x - 21).toBeGreaterThan(8);
    expect(c.alive).toBe(true);
  });
});

describe("News Reader", () => {
  it("Moth: crawls to the nearest enemy and Exposes them (+25 % damage taken for 4 s)", () => {
    const { m, c, f } = setup("news");
    f[0].pos = { x: 33, y: 0, z: 31 };
    const ev = cast(m, c, "C", YAW.px, 0, 2.5);
    const contact = ev.find((e) => e.t === "burst" && e.kind === "moth");
    expect(contact).toMatchObject({ target: "f0" });
    expect(f[0].buffs.exposed - m.time).toBeGreaterThan(2);
    m.events.length = 0;
    damage(m, f[0], 40, c, "lancer", false);
    expect(hits(m.events, "f0")[0]!.dmg).toBe(50);
  });

  it("Moth: one bullet shoots it out; with nobody within 20 m it fizzles", () => {
    const { m, c, f } = setup("news");
    f[0].pos = { x: 21, y: 0, z: 46 }; // 15 m to the side: the quarry, and the shooter
    cast(m, c, "C", YAW.px, 0, 0.75);
    const e = mine(m, c, "moth")!;
    expect(m.time).toBeGreaterThanOrEqual(e.start);
    const eye = { x: f[0].pos.x, y: f[0].pos.y + MOVE.eye, z: f[0].pos.z };
    const yaw = Math.atan2(-(e.pos.x - eye.x), -(e.pos.z - eye.z)), pitch = Math.atan2(e.pos.y - eye.y, dist(e.pos, eye));
    const ev = run(m, 1 / 30, { f0: aim(f[0], yaw, pitch, { fire: true, slot: "sidearm" }) });
    expect(ev.find((x) => x.t === "broken")).toMatchObject({ kind: "moth" });
    expect(mine(m, c, "moth")).toBeUndefined();
    const n = setup("news");
    const ev2 = cast(n.m, n.c, "C", YAW.px, 0, 1);
    expect(ev2.find((x) => x.t === "broken")).toMatchObject({ kind: "moth" });
  });

  it("Sunstroke: passes through the first box only; 1 s later Concusses (spread ×3, no ADS, no jump)", () => {
    const one = setup("news", block(15, 15, 12, 12)); // a 2 m wall x 24–26 in front
    one.f[0].pos = { x: 36, y: 0, z: 31 };
    cast(one.m, one.c, "Q", YAW.px, 0, 0.36);
    const e = mine(one.m, one.c, "concuss")!;
    expect(e.pos.x).toBeCloseTo(36, 1); // 15 m out, through the wall
    run(one.m, 1.1);
    expect(one.f[0].buffs.concussed - one.m.time).toBeGreaterThan(2);
    run(one.m, 0.3, { f0: aim(one.f[0], YAW.nx, 0, { jump: true, ads: 1 }) });
    expect(one.f[0].ads).toBe(0);
    expect(one.f[0].pos.y).toBe(0);
    const two = setup("news", [...block(15, 15, 12, 12), ...block(15, 15, 15, 15)]); // and a second at x 30–32
    cast(two.m, two.c, "Q", YAW.px, 0, 0.36);
    expect(mine(two.m, two.c, "concuss")!.pos.x).toBeCloseTo(30 - 0.4, 1);
  });

  it("Lantern: sticks where it hits; two pulses reveal only enemies with a clear line to it", () => {
    const { m, c, f } = setup("news", [...block(15, 15, 17, 17), ...block(12, 12, 14, 14)]); // target wall x 34–36; a box at x 28–30, z 24–26
    f[0].pos = { x: 30, y: 0, z: 36 }; // in the open, 6.5 m from the lantern
    f[1].pos = { x: 26, y: 0, z: 20 }; // 13.5 m away, behind the box
    const ev = cast(m, c, "E", YAW.px, 0, 2.5);
    const e = ev.find((x) => x.t === "land" && x.kind === "reveal") as { pos: Vec };
    expect(e.pos.x).toBeCloseTo(34 - 0.1, 2);
    expect(ev.filter((x) => x.t === "burst" && x.kind === "reveal")).toHaveLength(2);
    expect(f[0].buffs.revealed).toBeGreaterThan(0);
    expect(f[1].buffs.revealed).toBe(0);
  });

  it("Solar Lance: three beams; each one 0.6 s after the shot hits everyone on its 60 m line, through walls", () => {
    const { m, c, f } = setup("news", block(15, 15, 13, 13)); // wall x 26–28 between
    c.pos = { x: 20, y: 0, z: 31 };
    f[0].pos = { x: 32, y: 0, z: 31 }; f[1].pos = { x: 44, y: 0, z: 31 }; f[2].pos = { x: 38, y: 0, z: 33 }; // two in line, one 2 m off
    cast(m, c, "X", YAW.px, 0, 0.45);
    expect(c.special).toMatchObject({ kind: "lance", left: 3 });
    let ev = run(m, 1 / 30, { c: aim(c, YAW.px, 0, { fire: true }) });
    expect(mine(m, c, "lance")!.to!.x).toBeCloseTo(20 + 60, 1);
    ev = ev.concat(run(m, 0.5));
    expect(hits(ev, "f0")).toHaveLength(0); // the aim line warns first
    ev = run(m, 0.2);
    expect(hits(ev, "f0").map((h) => h.dmg)).toEqual([75]);
    expect(hits(ev, "f1").map((h) => h.dmg)).toEqual([75]);
    expect(hits(ev, "f2")).toHaveLength(0);
    run(m, 2, { c: aim(c, YAW.nx, 0, { fire: true }) });
    expect(c.special).toBeNull(); // two more beams, then it ends
  });
});

describe("placementOf: the aim preview and the cast agree", () => {
  const look = (p: Player, yaw: number, pitch: number) => { p.yaw = yaw; p.pitch = pitch; };

  it("Forge Wall: the cast puts down exactly the previewed box, locked in at the press", () => {
    const { m, c } = setup("guard");
    look(c, YAW.px + 0.2, pitchTo(6));
    const pl = placementOf(m, c, "E")!;
    expect(pl).toMatchObject({ kind: "wall", ok: true });
    run(m, 1 / 30, { c: { ...aim(c, c.yaw, c.pitch), ability: "E" } });
    run(m, 1, { c: aim(c, YAW.nz, 0.5) }); // looking elsewhere through the windup doesn't move it
    const e = mine(m, c, "wall")!;
    expect(e.box).toEqual(pl.box);
    expect(e.pos).toEqual(pl.pos);
  });

  it("Forge Wall: lands where the crosshair meets the floor (it went out to the full 12 m, underground)", () => {
    const { m, c } = setup("guard");
    look(c, YAW.px, pitchTo(5));
    const pl = placementOf(m, c, "E")!;
    expect(pl.pos.x - c.pos.x).toBeCloseTo(5, 3);
    expect(pl.pos.z).toBeCloseTo(c.pos.z, 3);
    expect(pl.box!.min[1]).toBe(0);
    expect(pl.box!.max[1]).toBeCloseTo(3, 5);
  });

  it("Forge Wall: always across your view, centred on the aim point", () => {
    const { m, c } = setup("guard");
    for (const yaw of [0, 0.3, -0.7, 1.2, Math.PI / 2, 2, Math.PI, -2.5, -Math.PI / 2, 5]) {
      look(c, yaw, pitchTo(6));
      const pl = placementOf(m, c, "E")!, b = pl.box!;
      const sx = b.max[0] - b.min[0], sz = b.max[2] - b.min[2], fx = Math.abs(Math.sin(yaw)), fz = Math.abs(Math.cos(yaw));
      expect(Math.max(sx, sz)).toBeCloseTo(6, 5);
      expect(Math.min(sx, sz)).toBeCloseTo(0.4, 5);
      expect(sx > sz).toBe(fz >= fx); // long side across the more forward axis
      expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(pl.pos.x, 5);
      expect((b.min[2] + b.max[2]) / 2).toBeCloseTo(pl.pos.z, 5);
      expect(Math.hypot(pl.pos.x - c.pos.x, pl.pos.z - c.pos.z)).toBeCloseTo(6, 3);
    }
  });

  it("Forge Wall: aimed at a crate top, it stands on the floor and still rises 3 m above the crate", () => {
    const { m, c } = setup("guard", [[15, 13, "o"]]); // a 1.1 m crate at x 26–28, z 30–32
    look(c, YAW.px, -Math.atan2(MOVE.eye - 1.1, 6));
    const pl = placementOf(m, c, "E")!;
    expect(pl.box!.min[1]).toBe(0);
    expect(pl.box!.max[1]).toBeCloseTo(4.1, 5);
    expect(pl.pos.y).toBe(0);
  });

  it("buy phase: placements stay inside your spawn", () => {
    const { m, c } = setup("guard");
    const z = m.map.spawnZone[sideOf(m, c.team)];
    m.phase = "buy";
    c.pos = { x: (z.x0 + z.x1) / 2, y: 0, z: (z.z0 + z.z1) / 2 };
    look(c, YAW.px, 0);
    const pl = placementOf(m, c, "E")!;
    expect(pl.pos.x).toBeLessThanOrEqual(z.x1 - 0.5 + 1e-9);
    expect(pl.pos.x).toBeGreaterThanOrEqual(z.x0 + 0.5 - 1e-9);
  });

  it("Rivet with no facing wall is not ok (and the press is refused); a gun is no placement", () => {
    const { m, c } = setup("guard");
    look(c, YAW.px, -0.3);
    expect(placementOf(m, c, "C")).toMatchObject({ kind: "trap", ok: false });
    const ev = cast(m, c, "C", YAW.px, -0.3);
    expect(ev.find((e) => e.t === "refused")).toMatchObject({ why: "noSurface" });
    expect(placementOf(m, c, "Q")).toMatchObject({ kind: "turret", ok: true });
    c.hero = "rider";
    expect(placementOf(m, c, "E")).toBeNull();
  });
});

describe("Darwan Chacha", () => {
  const corridor = [...block(15, 15, 8, 8), ...block(15, 15, 13, 13)]; // walls x 16–18 and x 26–28 facing each other

  it("Rivet: a wire from the aimed wall to the facing one; the first enemy across is Tethered 2 s and pinged", () => {
    const { m, c, f } = setup("guard", corridor);
    cast(m, c, "C", YAW.nx, -0.3, 1);
    const e = mine(m, c, "trap")!;
    expect(e.pos).toMatchObject({ y: 0.35 });
    expect(e.pos.x).toBeCloseTo(18.05, 3);
    expect(e.to!.x).toBeCloseTo(25.95, 3);
    f[0].pos = { x: 22, y: 0, z: 33 };
    const ev = run(m, 1, { f0: aim(f[0], YAW.nz, 0, { mz: 1 }) });
    expect(ev.find((x) => x.t === "burst" && x.kind === "trap")).toMatchObject({ target: "f0" });
    expect(ev.some((x) => x.t === "ping" && x.team === 0 && x.kind === "enemy")).toBe(true);
    const z = f[0].pos.z;
    run(m, 0.5, { f0: aim(f[0], YAW.nz, 0, { mz: 1, jump: true }) });
    expect(f[0].pos.z).toBeCloseTo(z, 6);
    expect(f[0].pos.y).toBe(0);
    run(m, 1.6, { f0: aim(f[0], YAW.nz, 0, { mz: 1 }) });
    expect(f[0].pos.z).toBeLessThan(z - 0.5); // free again after 2 s
  });

  it("Rivet: 20 hp, a bullet on a rivet head shoots it out", () => {
    const { m, c, f } = setup("guard", corridor);
    cast(m, c, "C", YAW.nx, -0.3, 1);
    const e = mine(m, c, "trap")!;
    f[0].pos = { x: 22, y: 0, z: 36 };
    const eye = { x: 22, y: MOVE.eye, z: 36 };
    const yaw = Math.atan2(-(e.pos.x - eye.x), -(e.pos.z - eye.z)), pitch = Math.atan2(e.pos.y - eye.y, dist(e.pos, eye));
    const ev = run(m, 1 / 30, { f0: aim(f[0], yaw, pitch, { fire: true, slot: "sidearm" }) });
    expect(ev.find((x) => x.t === "broken")).toMatchObject({ kind: "trap" });
    expect(mine(m, c, "trap")).toBeUndefined();
  });

  it("Sentry: lands, locks on for 0.5 s, then 7 a shot; 100° arc; needs line of sight", () => {
    const { m, c, f } = setup("guard", block(10, 10, 14, 14)); // a box at x 28–30, z 20–22
    c.pos = { x: 20, y: 0, z: 40 };
    f[0].pos = { x: 34, y: 0, z: 40 }; // straight ahead
    f[1].pos = { x: 6, y: 0, z: 40 }; // behind it
    f[2].pos = { x: 34, y: 0, z: 18 }; // in the arc but behind the box
    let ev = cast(m, c, "Q", YAW.px, -0.5, 1 + TURRET.arm);
    const e = mine(m, c, "turret")!;
    const lock = ev.find((x) => x.t === "burst" && x.kind === "turret" && x.target) as { target: string } | undefined;
    expect(lock?.target).toBe("f0");
    expect(e.armAt! - (e.popAt ?? 0)).toBeGreaterThanOrEqual(0.5 - 1e-6);
    ev = ev.concat(run(m, 2.25)); // armed at popAt + 0.5 ≈ 1.8 s after the press: 2 s of fire at 5 a second
    const shots = ev.filter((x): x is Extract<GameEvent, { t: "shot" }> => x.t === "shot" && x.weapon === "turret");
    expect(shots.length).toBeGreaterThanOrEqual(10);
    expect(shots[0]!.id).toBe(`fx${e.id}`);
    expect(hits(ev, "f0").length).toBeGreaterThan(0);
    expect(hits(ev, "f0").every((h) => h.dmg === 7)).toBe(true);
    expect(f[0].hp).toBeLessThan(100);
    expect(f[1].hp).toBe(100);
    expect(f[2].hp).toBe(100);
  });

  it("Sentry: no shot before the 0.5 s lock-on", () => {
    const { m, c, f } = setup("guard");
    c.pos = { x: 20, y: 0, z: 40 }; f[0].pos = { x: 34, y: 0, z: 40 };
    cast(m, c, "Q", YAW.px, -0.5);
    let lockAt = -1, shotAt = -1;
    for (let i = 0; i < 150 && shotAt < 0; i++) {
      for (const e of run(m, 1 / 30)) {
        if (e.t === "burst" && e.kind === "turret" && e.target && lockAt < 0) lockAt = m.time;
        if (e.t === "shot" && e.weapon === "turret" && shotAt < 0) shotAt = m.time;
      }
    }
    expect(lockAt).toBeGreaterThan(0);
    expect(shotAt - lockAt).toBeGreaterThanOrEqual(0.5 - 1e-6);
    expect(shotAt - lockAt).toBeLessThan(0.5 + 1 / 30 + 1e-6);
  });

  it("Forge Wall: the 600 hp box is only solid 0.3 s after the release", () => {
    const { m, c } = setup("guard");
    cast(m, c, "E", YAW.px, pitchTo(6));
    while (!mine(m, c, "wall")) run(m, 1 / 30);
    const e = mine(m, c, "wall")!;
    expect(e.hp).toBe(600);
    expect(e.start - m.time).toBeCloseTo(0.3, 5); // made at the release, solid 0.3 s later
    expect(solids(m)).not.toContain(e.box);
    run(m, 0.3 + 1e-6);
    expect(solids(m)).toContain(e.box);
    expect(e.until - e.start).toBeCloseTo(20, 5);
  });

  it("Lockdown: shot down in its 4 s wind-up, nothing; else enemies within 12 m can't fire, cast or plant for 5 s", () => {
    // the caster is a defender (team 1); the victims attack, one carrying the Charge onto site A
    const mk = () => {
      const s = setup("guard");
      const [anvil, victim] = [s.f[0], s.c];
      anvil.hero = "guard"; anvil.ult = 8; anvil.pos = { x: 40, y: 0, z: 30 };
      victim.hero = "news"; victim.ult = 7; victim.pos = { x: 50, y: 0, z: 30 };
      victim.primary = "kite"; victim.ammo.kite = { mag: 7, reserve: 21 }; victim.slot = "primary";
      return { ...s, anvil, victim };
    };
    const a = mk();
    cast(a.m, a.anvil, "X", YAW.px, pitchTo(6), 0.6);
    const e = mine(a.m, a.anvil, "detain")!;
    run(a.m, Math.max(0, e.start - a.m.time) + 0.05);
    const eye = { x: a.victim.pos.x, y: MOVE.eye, z: a.victim.pos.z }, c = { ...e.pos, y: e.pos.y + 0.3 };
    const yaw = Math.atan2(-(c.x - eye.x), -(c.z - eye.z)), pitch = Math.atan2(c.y - eye.y, dist(c, eye));
    let tap = false;
    const ev = run(a.m, 3, () => ({ c: aim(a.victim, yaw, pitch, { fire: (tap = !tap), ads: 1, slot: "primary" }) }));
    expect(ev.some((x) => x.t === "broken" && x.kind === "detain")).toBe(true);
    run(a.m, 2);
    expect(a.victim.buffs.detained).toBe(0);

    const b = mk();
    cast(b.m, b.anvil, "X", YAW.px, pitchTo(6), 0.6);
    const ev2 = run(b.m, 4.8);
    expect(ev2.some((x) => x.t === "burst" && x.kind === "detain")).toBe(true);
    expect(b.victim.buffs.detained - b.m.time).toBeGreaterThan(4);
    const ev3 = run(b.m, 0.5, { c: aim(b.victim, YAW.px, 0, { fire: true, slot: "primary" }) });
    expect(ev3.some((x) => x.t === "shot" && x.id === "c")).toBe(false);
    expect(cast(b.m, b.victim, "Q", YAW.px).some((x) => x.t === "ability")).toBe(false);
    b.m.charge = { ...b.m.charge, state: "carried", carrier: "c" };
    b.victim.pos = { x: 72, y: 0, z: 3 }; // site A
    run(b.m, 1, { c: aim(b.victim, YAW.px, 0, { use: true }) });
    expect(b.victim.plant).toBe(0);
  });
});

describe("Ammu", () => {
  it("Thornbed: 6 per metre running, 2 walking, nothing crouched", () => {
    const perMetre = (more: Partial<InputCommand>) => {
      const { m, c, f } = setup("ammu");
      cast(m, c, "C", YAW.px, pitchTo(12), 0.8);
      const e = mine(m, c, "thorns")!;
      f[0].pos = { x: e.pos.x - 3, y: 0, z: e.pos.z };
      const x0 = f[0].pos.x, hp = f[0].hp;
      const ev = run(m, 0.7, { f0: aim(f[0], YAW.px, 0, { mz: 1, ...more }) });
      const metres = f[0].pos.x - x0;
      return { dmg: hp - f[0].hp, metres, cuts: ev.filter((x) => x.t === "burst" && x.kind === "thorns").length };
    };
    const run6 = perMetre({}), walk = perMetre({ walk: true }), crouch = perMetre({ crouch: true });
    expect(run6.dmg).toBe(6 * run6.cuts);
    expect(run6.cuts).toBe(Math.floor(run6.metres));
    expect(walk.dmg).toBe(2 * walk.cuts);
    expect(walk.cuts).toBeGreaterThan(0);
    expect(crouch.dmg).toBe(0);
  });

  it("Graft and Salve: the aimed ally, else yourself; a self-heal is halved", () => {
    const { m, c, mate } = setup("ammu");
    mate.pos = { x: 28, y: 0, z: 31 }; mate.hp = 30;
    const ev = cast(m, c, "Q", YAW.px, Math.atan2(mate.pos.y + MOVE.height * 0.7 - MOVE.eye, 7), 0.5);
    expect(ev.find((e) => e.t === "cast")).toMatchObject({ target: "m" });
    expect(mate.buffs.overshield).toBe(50);
    expect(mate.buffs.overshieldUntil - m.time).toBeGreaterThan(9.5);
    cast(m, c, "E", YAW.px, Math.atan2(mate.pos.y + MOVE.height * 0.7 - MOVE.eye, 7), 3.4);
    expect(Math.abs(mate.hp - 90)).toBeLessThan(1); // 60 over 3 s (± a tick)
    const s = setup("ammu");
    s.c.hp = 30;
    cast(s.m, s.c, "E", YAW.nx, 0.5, 3.4);
    expect(Math.abs(s.c.hp - 60)).toBeLessThan(1); // halved on yourself
    cast(s.m, s.c, "Q", YAW.nx, 0.5, 0.5);
    expect(s.c.buffs.overshield).toBe(50);
  });

  it("Second Spring: a 1.5 s channel stands the body up (60 hp, no armor, its rifle back), once a round", () => {
    const { m, c, mate } = setup("ammu");
    mate.primary = "lancer"; mate.ammo.lancer = { mag: 11, reserve: 30 }; mate.armor = 50;
    mate.pos = { x: 23, y: 0, z: 31 }; // 2 m in front of her (facing +x)
    damage(m, mate, 500, null, "charge", false);
    expect(m.drops.some((d) => d.weapon === "lancer")).toBe(true);
    const ev = cast(m, c, "X", YAW.px, -0.6, 2);
    expect(ev.find((e) => e.t === "respawn")).toMatchObject({ id: "m" });
    expect(mate).toMatchObject({ alive: true, hp: 60, armor: 0, primary: "lancer" });
    expect(mate.ammo.lancer).toEqual({ mag: 11, reserve: 30 });
    expect(m.drops.some((d) => d.weapon === "lancer")).toBe(false);
    damage(m, mate, 500, null, "charge", false);
    c.ult = 7;
    expect(cast(m, c, "X", YAW.px, -0.6, 0.1).find((e) => e.t === "refused")).toMatchObject({ why: "noTarget" });
    expect(c.ult).toBe(7);
  });
});

// ---------- flightAt ----------

describe("flightAt", () => {
  const base: Effect = { id: 1, kind: "fire", owner: "c", team: 0, pos: { x: 10, y: 0, z: 0 }, radius: 3, start: 2, until: 8, amount: 30, thrown: 1, from: { x: 0, y: 1.4, z: 0 }, arc: 2 };
  const out: Vec = { x: 0, y: 0, z: 0 };
  it("starts at the hand, ends on the landing point, peaks with the arc, and returns `out` (no allocation)", () => {
    expect(flightAt(base, 1, out)).toBe(out);
    expect(out).toEqual({ x: 0, y: 1.4, z: 0 });
    expect(flightAt(base, 2, out)).toEqual({ x: 10, y: 0, z: 0 });
    expect(flightAt(base, 5, out)).toEqual({ x: 10, y: 0, z: 0 });
    flightAt(base, 1.5, out);
    expect(out.x).toBeCloseTo(5, 9);
    expect(out.y).toBeCloseTo(0.7 + 2, 9); // halfway down the line plus the full arc
    expect(flightAt({ ...base, thrown: undefined }, 1.5, out)).toEqual(base.pos); // not thrown: where it is
  });
  it("follows the via curve (Glint) and the bounce (Cinder Cluster)", () => {
    const g = { ...base, via: { x: 5, y: 1.4, z: 5 } };
    flightAt(g, 1.5, out);
    expect(out).toEqual({ x: 0.25 * 0 + 0.5 * 5 + 0.25 * 10, y: 0.25 * 1.4 + 0.5 * 1.4, z: 0.5 * 5 });
    const b = { ...base, bounce: true };
    flightAt(b, 1 + 0.65, out); // first touchdown: 80 % of the way, on the floor
    expect(out.x).toBeCloseTo(8, 9);
    expect(out.y).toBeCloseTo(0, 9);
    flightAt(b, 1 + 0.65 + 0.175, out); // the small hop: a quarter of the arc
    expect(out.x).toBeCloseTo(9, 9);
    expect(out.y).toBeCloseTo(0.5, 9);
  });
});

// ---------- snapshot ----------

describe("snapshot (protocol 2)", () => {
  it("carries casts, specials, statuses and the effect fields the client draws; stays small", () => {
    const { m, c, f } = setup("mama");
    cast(m, c, "C", YAW.px, pitchTo(10), 0.6); // released and recovered: a cluster in flight
    cast(m, f[1], "Q", YAW.px, 0, 0); // f1 (Darwan Chacha) mid-windup
    f[0].buffs.exposed = m.time + 2; f[0].buffs.overshield = 50; f[0].buffs.overshieldUntil = m.time + 5;
    const s = snapshot(m, "c");
    const pc = s.players.find((p) => p.id === "c")!, p1 = s.players.find((p) => p.id === "f1")!, p0 = s.players.find((p) => p.id === "f0")!;
    expect(pc.cast).toBeNull();
    expect(p1.cast).toMatchObject({ key: "Q", kind: "turret" });
    expect(p0.status).toMatchObject({ exposed: true, shield: 50, detained: false });
    const e = s.effects.find((x) => x.kind === "cluster")!;
    expect(e).toMatchObject({ owner: "c", bounce: true });
    expect(e.from).toBeTruthy();
    expect(e.thrown).toBeTypeOf("number");
    expect(e.popAt).toBeTypeOf("number");
    expect("path" in e).toBe(false);
    expect(s.v).toBe(5);
    // 6 players and 10 effects with every field set
    for (let i = 0; i < 9; i++) m.effects.push({ ...mine(m, c, "cluster")!, id: 100 + i, via: { x: 1, y: 2, z: 3 }, to: { x: 4, y: 5, z: 6 }, hp: 150, armAt: 9, yaw: 1, target: "f0" });
    m.players.push({ ...m.players[1]!, id: "x", cast: c.cast, special: { kind: "talons", until: 9, left: 5, next: 0 } });
    expect(JSON.stringify(snapshot(m, "c")).length).toBeLessThan(8000); // the full one goes once per connection (with `me`); then only diffs (net.test.ts)
  });

  it("an enemy sees your windup and statuses (public), never your money", () => {
    const { m, c } = setup("helper");
    cast(m, c, "X", YAW.px, 0, 0.5);
    const seen = snapshot(m, "f0").players.find((p) => p.id === "c")!;
    expect(seen.cast).toMatchObject({ kind: "shift" });
    expect("funds" in seen).toBe(false);
    expect(playerById(m, "c")!.cast!.aim).toBeTruthy(); // the aim stays in the sim (the shade effect carries the spot)
  });
});

// ---------- playtest fixes: what players said didn't work ----------
describe("playtest fixes", () => {
  it("Drizzle slows a practice-range dummy (its strafe used to push harder when slowed) and stops its jump", () => {
    const m = createMatch({ players: [{ id: "c", name: "C", team: 0, hero: "helper", bot: false }], mode: "practice" });
    const d = m.players.find((p) => p.dummy?.strafe)!;
    const peak = (secs: number) => { let v = 0; for (let t = 0; t < secs; t += 1 / 30) { step(m, 1 / 30, {}); v = Math.max(v, Math.hypot(d.vel.x, d.vel.z)); } return v; };
    const free = peak(4);
    expect(free).toBeGreaterThan(2);
    m.effects.push({ id: 900, kind: "slow", owner: "c", team: 0, pos: { ...d.dummy!.anchor }, radius: 4, start: m.time, until: m.time + 99, amount: 0 });
    peak(0.5);
    const slowed = peak(4);
    expect(d.buffs.mired).toBeGreaterThan(m.time);
    expect(slowed).toBeLessThan(free * 0.6);
    expect(slowed).toBeLessThanOrEqual(MOVE.run * 0.5 + 1e-6);
  });

  it("Drizzle slows bots too (they run on the same rules)", () => {
    const m = createMatch({ map: "kiln", seed: 3, players: [
      { id: "a0", name: "A0", team: 0, hero: "rider", bot: true }, { id: "a1", name: "A1", team: 0, hero: "mama", bot: true },
      { id: "d0", name: "D0", team: 1, hero: "helper", bot: true }, { id: "d1", name: "D1", team: 1, hero: "guard", bot: true },
    ] });
    m.phase = "combat"; m.phaseT = 99;
    const bots = new BotController("normal");
    const a0 = m.players[0]!;
    const peak = (secs: number, mired: boolean) => {
      let v = 0;
      for (let t = 0; t < secs; t += 1 / 30) {
        if (mired) m.effects = [{ id: 901, kind: "slow", owner: "d0", team: 1, pos: { ...a0.pos }, radius: 4, start: 0, until: m.time + 9, amount: 0 }];
        step(m, 1 / 30, bots.think(m, 1 / 30));
        if (t > 0.3) v = Math.max(v, Math.hypot(a0.vel.x, a0.vel.z));
      }
      return v;
    };
    expect(peak(3, false)).toBeGreaterThan(MOVE.run * 0.8); // the bot runs to its site
    expect(peak(3, true)).toBeLessThan(MOVE.run * 0.56); // half a run (a knife or a body push adds a little)
    expect(a0.buffs.mired).toBeGreaterThan(m.time);
  });

  it("Sunstroke: aimed at the floor it lands where the crosshair meets it (not 15 m out); the preview ring is the cast", () => {
    const { m, c, f } = setup("news");
    c.yaw = YAW.px; c.pitch = pitchTo(6);
    const pl = placementOf(m, c, "Q")!;
    expect(pl).toMatchObject({ kind: "concuss", ok: true, radius: 3 });
    expect(pl.pos.x - c.pos.x).toBeCloseTo(6, 1);
    f[0].pos = { x: pl.pos.x + 1, y: 0, z: pl.pos.z };
    cast(m, c, "Q", c.yaw, c.pitch, 0.4);
    const e = mine(m, c, "concuss")!;
    expect(e.pos).toEqual(pl.pos);
    const ev = run(m, 1.1);
    expect(hits(ev, "f0").map((h) => h.dmg)).toEqual([SUNSTROKE.damage]);
    expect(f[0].buffs.concussed).toBeGreaterThan(m.time);
  });

  it("Forge Wall: a quarter turn (right click while aiming) puts it along your view; the cast uses the turned box", () => {
    const { m, c } = setup("guard");
    c.yaw = YAW.px; c.pitch = pitchTo(6);
    const flat = placementOf(m, c, "E")!, turned = placementOf(m, c, "E", undefined, 1)!;
    const span = (b: NonNullable<typeof flat.box>) => [b.max[0] - b.min[0], b.max[2] - b.min[2]];
    expect(span(flat.box!)[1]).toBeCloseTo(6, 5); // facing +x: across = along z
    expect(span(turned.box!)[0]).toBeCloseTo(6, 5); // turned: along x, the way you look
    expect(turned.yaw - flat.yaw).toBeCloseTo(Math.PI / 2, 5);
    expect(placementOf(m, c, "E", undefined, 2)!.box).toEqual(flat.box); // two turns: back across
    run(m, 1 / 30, { c: { ...aim(c, c.yaw, c.pitch), ability: "E", turn: 1 } });
    run(m, 1, { c: aim(c, YAW.nz, 0.5) });
    const e = mine(m, c, "wall")!;
    expect(e.box).toEqual(turned.box);
    expect(e.yaw).toBeCloseTo(turned.yaw, 5);
  });

  it(`Sentry: unfolds for ${TURRET.arm} s (no lock, no shot), then arms with a burst; bullets and blasts break it`, () => {
    const { m, c, f } = setup("guard");
    c.pos = { x: 20, y: 0, z: 40 }; f[0].pos = { x: 30, y: 0, z: 40 };
    const ev = cast(m, c, "Q", YAW.px, -0.5, 0.5 + 0.35 + 0.05);
    const e = mine(m, c, "turret")!;
    expect(e.popAt! - e.start).toBeCloseTo(TURRET.arm, 5);
    const early = run(m, e.popAt! - m.time - 0.05);
    expect([...ev, ...early].some((x) => (x.t === "burst" && x.kind === "turret") || (x.t === "shot" && x.weapon === "turret"))).toBe(false);
    const late = run(m, 0.2);
    expect(late.find((x) => x.t === "burst" && x.kind === "turret")).toMatchObject({ part: 1 }); // armed: amber → red
    expect(late.some((x) => x.t === "burst" && x.kind === "turret" && x.target === "f0")).toBe(true); // then it looks
    // bullets: a defender's pistol on the head
    const eye = { x: f[0].pos.x, y: MOVE.eye, z: f[0].pos.z };
    const yaw = Math.atan2(-(e.pos.x - eye.x), -(e.pos.z - eye.z)), pitch = Math.atan2(e.pos.y + 0.4 - eye.y, dist(e.pos, eye));
    const hp = e.hp!;
    run(m, 1 / 30, { f0: aim(f[0], yaw, pitch, { fire: true, slot: "sidearm" }) });
    expect(e.hp!).toBeLessThan(hp);
    // a blast: an enemy Cinder Cluster going off on it breaks it
    m.effects.push({ id: 950, kind: "cluster", owner: "f0", team: 1, pos: { ...e.pos }, radius: 5, start: m.time, until: m.time + 1, amount: 200, popAt: m.time + 0.02, armAt: m.time + 0.5 });
    const boom = run(m, 0.1);
    expect(boom.find((x) => x.t === "broken")).toMatchObject({ kind: "turret", eid: e.id });
    expect(mine(m, c, "turret")).toBeUndefined();
  });

  it("Sentry: Kindling fire burns it down over time", () => {
    const { m, c } = setup("guard");
    c.pos = { x: 20, y: 0, z: 40 };
    cast(m, c, "Q", YAW.px, -0.5, 1);
    const e = mine(m, c, "turret")!;
    m.effects.push({ id: 951, kind: "fire", owner: "f0", team: 1, pos: { ...e.pos }, radius: 3, start: m.time, until: m.time + 6, amount: 30 });
    run(m, 2);
    expect(e.hp!).toBeCloseTo(TURRET.hp - 60, 0);
  });
});
