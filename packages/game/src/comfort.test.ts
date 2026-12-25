// Playing against (and with) bots, as a human: their skill scales with the difficulty, they never see through walls or
// smoke, never stand pinned on geometry or each other, fetch the Charge, play with a teammate who does nothing, and
// whole matches with an idle human always end cleanly. Headless and seeded: every number here is deterministic.
import { describe, expect, it } from "vitest";
import {
  BotController, CELL, ECONOMY, dirFrom, rayBox, MAPS, MODES, TIMINGS, WEAPONS, chestOf, createMatch, damage, eyeOf, foes,
  idleInput, los, playerById, sideOf, siteAt, step,
  type Difficulty, type InputCommand, type MapId, type Match, type Mode, type Player, type PlayerSetup, type Vec,
} from "./index";

const MAP_IDS = Object.keys(MAPS) as MapId[];
const DIFFS: Difficulty[] = ["easy", "normal", "hard"];
const HERO_IDS = ["kestrel", "anvil", "murk", "ember", "lumen", "mend"];
/** Six seats, team 0 first; `human` is the seat (0-5) of the one human (h<seat>), or -1 for all bots. */
const roster = (human = -1): PlayerSetup[] =>
  HERO_IDS.map((hero, i) => ({ id: i === human ? `h${i}` : `b${i}`, name: `P${i}`, team: (i < 3 ? 0 : 1) as 0 | 1, hero, bot: i !== human }));
const yawTo = (a: Vec, b: Vec) => Math.atan2(-(b.x - a.x), -(b.z - a.z));
const pitchTo = (a: Vec, b: Vec) => Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const fighting = (m: Match) => m.phase === "combat" || m.phase === "planted";

// ---------- duels: one bot against one human standing in the open on Kiln's back lane (row 21, no cover on the line) ----------

interface DuelOpts { human: Vec; bot: Vec; facing: boolean; still?: boolean; shootAt?: number; seconds: number; smoke?: Vec }
/** Everyone but the human (h0, attacking) and one defending bot (b3) is out. The bot carries a Lancer and no
 *  abilities (so only the gun decides); `still` tethers it in place (holding an angle), else it walks as it likes. */
function duel(difficulty: Difficulty, seed: number, o: DuelOpts) {
  const m = createMatch({ players: roster(0), seed });
  m.phase = "combat"; m.phaseT = m.phaseTotal = TIMINGS.combat;
  const h = playerById(m, "h0")!, bot = playerById(m, "b3")!;
  for (const p of m.players) if (p !== h && p !== bot) { p.alive = false; p.hp = 0; }
  h.pos = { ...o.human }; bot.pos = { ...o.bot };
  h.yaw = yawTo(h.pos, bot.pos);
  bot.yaw = o.facing ? yawTo(bot.pos, h.pos) : yawTo(h.pos, bot.pos);
  bot.primary = "lancer"; bot.ammo.lancer = { mag: WEAPONS.lancer!.mag, reserve: WEAPONS.lancer!.reserve }; bot.slot = "primary";
  bot.charges = { C: 0, Q: 0, E: 0 };
  if (o.still) bot.buffs.tethered = 1e9;
  if (o.smoke) m.effects.push({ id: m.nextId++, kind: "smoke", owner: bot.id, team: bot.team, pos: { ...o.smoke }, radius: 3.5, start: 0, until: 1e9, amount: 0 });
  const bots = new BotController(difficulty, seed);
  const DT = 1 / 60;
  const r = { firstShot: -1, firstHitOnHuman: -1, botHitAt: -1, died: -1, shots: 0, hits: 0, hp: 100 };
  for (let t = 0; t < o.seconds && h.alive; t += DT) {
    const inputs = bots.think(m, DT);
    const hi = idleInput(h.yaw, pitchTo(eyeOf(h), chestOf(bot)), "sidearm");
    if (o.shootAt !== undefined && Math.abs(t - o.shootAt) < DT / 2) { hi.yaw = yawTo(h.pos, bot.pos); hi.fire = true; }
    inputs.h0 = hi;
    step(m, DT, inputs);
    for (const e of m.events) {
      if (e.t === "shot" && e.id === bot.id) { r.shots++; if (e.hit) r.hits++; if (r.firstShot < 0) r.firstShot = t; }
      if (e.t === "hit" && e.id === "h0" && r.firstHitOnHuman < 0) r.firstHitOnHuman = t;
      if (e.t === "hit" && e.id === bot.id && e.by === "h0" && r.botHitAt < 0) r.botHitAt = t;
      if (e.t === "kill" && e.victim === "h0") r.died = t;
    }
    m.events.length = 0;
  }
  r.hp = h.hp;
  return r;
}
const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const OPEN = { human: { x: 20, y: 0, z: 43 }, bot: { x: 40, y: 0, z: 43 } }; // 20 m apart in the open

describe("bot skill scales with the difficulty: a human standing still in the open, 20 m, 24 seeded duels each", () => {
  const stats = (difficulty: Difficulty, still: boolean) => {
    const rs = SEEDS.map((s) => duel(difficulty, s, { ...OPEN, facing: true, still, seconds: 4 }));
    const shots = rs.reduce((a, r) => a + r.shots, 0), hits = rs.reduce((a, r) => a + r.hits, 0);
    return {
      firstShot: Math.min(...rs.map((r) => (r.firstShot < 0 ? 99 : r.firstShot))),
      deadIn1s: rs.filter((r) => r.died >= 0 && r.died < 1).length,
      ttk: median(rs.map((r) => (r.died < 0 ? 99 : r.died))),
      accuracy: hits / Math.max(1, shots),
    };
  };

  it("no bot fires before its reaction time (0.8 × 0.65 / 0.38 / 0.22 s), even already facing you", () => {
    const floor: Record<Difficulty, number> = { easy: 0.52, normal: 0.304, hard: 0.176 };
    for (const d of DIFFS) {
      const s = stats(d, true);
      expect(s.firstShot, d).toBeGreaterThanOrEqual(floor[d] - 1 / 60);
    }
    expect(stats("easy", true).firstShot).toBeGreaterThan(stats("normal", true).firstShot);
    expect(stats("normal", true).firstShot).toBeGreaterThan(stats("hard", true).firstShot);
  });

  it("holding an angle (not moving): easy hits least and kills slowest, hard the reverse", () => {
    // Regression: the aim error used to shrink from first sight, so easy's longer reaction ate its bigger error and an
    // easy bot holding still killed in under a second as often as a normal one (19 vs 18 of 24, accuracy 0.28 vs 0.20).
    const [e, n, h] = DIFFS.map((d) => stats(d, true));
    expect(e!.accuracy).toBeLessThan(n!.accuracy);
    expect(n!.accuracy).toBeLessThan(h!.accuracy);
    expect(e!.deadIn1s).toBeLessThan(n!.deadIn1s);
    expect(n!.deadIn1s).toBeLessThan(h!.deadIn1s);
    expect(e!.deadIn1s, "easy rarely kills a still human inside a second").toBeLessThanOrEqual(SEEDS.length / 3);
    expect(e!.ttk).toBeGreaterThan(n!.ttk);
    expect(n!.ttk).toBeGreaterThan(h!.ttk);
  });

  it("as they really play (walking too): the same order, easy clearly the most forgiving", () => {
    const [e, n, h] = DIFFS.map((d) => stats(d, false));
    expect(e!.accuracy).toBeLessThan(n!.accuracy);
    expect(n!.accuracy).toBeLessThan(h!.accuracy);
    expect(e!.deadIn1s).toBeLessThan(n!.deadIn1s);
    expect(n!.deadIn1s).toBeLessThanOrEqual(h!.deadIn1s);
    expect(e!.ttk).toBeGreaterThan(n!.ttk);
    expect(n!.ttk).toBeGreaterThan(h!.ttk);
  });
});

describe("bots facing away", () => {
  it("holding an angle, shot once in the back from 12 m, a bot turns and answers within 3 s; easy takes the longest, never an instant flick", () => {
    // Regression: bots never reacted to being shot by someone out of view; you could empty a magazine into one's back.
    // Held still: a bot walking on (to its spot) may simply leave the line of sight, which is fair, not a reaction.
    const reply: Record<Difficulty, number[]> = { easy: [], normal: [], hard: [] };
    for (const d of DIFFS) for (const s of SEEDS.slice(0, 12)) {
      const r = duel(d, s, { human: { x: 28, y: 0, z: 43 }, bot: OPEN.bot, facing: false, still: true, shootAt: 0.3, seconds: 5 });
      expect(r.botHitAt, `${d}/${s}: the human's shot lands`).toBeGreaterThanOrEqual(0);
      expect(r.firstShot, `${d}/${s}: the bot answers`).toBeGreaterThan(r.botHitAt);
      reply[d].push(r.firstShot - r.botHitAt);
    }
    for (const d of DIFFS) expect(Math.max(...reply[d]), d).toBeLessThan(3);
    expect(Math.min(...reply.easy), "easy: a slow turn and a slow reaction").toBeGreaterThan(0.8);
    expect(median(reply.easy)).toBeGreaterThan(median(reply.normal));
    expect(median(reply.normal)).toBeGreaterThan(median(reply.hard));
  });

  it("a human 2.5 m behind a bot holding an angle (close enough to be heard): easy needs over 0.7 s to turn and fire, hard under 0.4 s", () => {
    for (const s of SEEDS.slice(0, 8)) {
      const at = { human: { x: 37.5, y: 0, z: 43 }, bot: OPEN.bot, facing: false, still: true, seconds: 3 };
      const easy = duel("easy", s, at), hard = duel("hard", s, at);
      expect(easy.firstShot, `easy/${s}`).toBeGreaterThan(0.7);
      expect(hard.firstShot, `hard/${s}`).toBeGreaterThan(0);
      expect(hard.firstShot, `hard/${s}`).toBeLessThan(0.4);
    }
  });
});

describe("bots never see or shoot through solid walls or smoke", () => {
  it("a human behind a 5 m wall, the bot looking straight at it: no shot in 3 s, at any difficulty", () => {
    for (const d of DIFFS) for (const s of [1, 2, 3]) {
      // Kiln row 16: the left lane (x 6-16) and the mid lane (x 36-44), cols 8-17 solid wall between
      const r = duel(d, s, { human: { x: 11, y: 0, z: 33 }, bot: { x: 39, y: 0, z: 33 }, facing: true, still: true, seconds: 3 });
      expect(r.shots, `${d}/${s}`).toBe(0);
      expect(r.hp).toBe(100);
    }
  });

  it("a smoke between them: no shot while it stands; the same duel without it is a fight (the setup isn't blind)", () => {
    for (const d of DIFFS) for (const s of [1, 2, 3]) {
      const smoked = duel(d, s, { ...OPEN, facing: true, still: true, seconds: 3, smoke: { x: 30, y: 0, z: 43 } });
      expect(smoked.shots, `${d}/${s} smoked`).toBe(0);
      const clear = duel(d, s, { ...OPEN, facing: true, still: true, seconds: 3 });
      expect(clear.shots, `${d}/${s} clear`).toBeGreaterThan(0);
    }
  });
});

// ---------- whole matches: every map × difficulty, all bots and with an idle human ----------

interface Sweep {
  label: string; rounds: number; plants: number; defuses: number; atkRoundsWithBotCarrier: number;
  wedged: string[]; blindTriggers: string[]; buyAbilities: string[]; drops: number; refetched: number; shoves: number[];
}
/** A full standard match. Watches every bot's input against the state it was made from. */
function sweep(map: MapId, difficulty: Difficulty, seed: number, human: boolean): Sweep {
  const m = createMatch({ map, players: roster(human ? 0 : -1), seed });
  const bots = new BotController(difficulty, seed);
  const DT = 1 / 30, label = `${map}/${difficulty}/${seed}${human ? "/idle human" : ""}`;
  const s: Sweep = { label, rounds: 0, plants: 0, defuses: 0, atkRoundsWithBotCarrier: 0, wedged: [], blindTriggers: [], buyAbilities: [], drops: 0, refetched: 0, shoves: [] };
  const still = new Map<string, { x: number; z: number; t: number }>();
  let dropAt = -1, carrierCounted = -1;
  const h = human ? playerById(m, "h0")! : null;
  let spawnPos: Vec | null = null;
  while (!m.over) {
    const inputs = bots.think(m, DT);
    for (const p of m.players) {
      const inp = inputs[p.id];
      if (!p.bot || !inp || !p.alive) { still.delete(p.id); continue; }
      const eye = eyeOf(p);
      // a trigger pull with no enemy in a clear line (walls, cover, smoke; Furnace glows through smoke); Solar Lance
      // beams through walls by design
      if (inp.fire && fighting(m) && p.special?.kind !== "lance" &&
        !m.players.some((q) => q.alive && foes(m, p, q) && los(m, eye, chestOf(q), undefined, q.buffs.furnace > m.time))) s.blindTriggers.push(`${label} t=${m.time.toFixed(1)} ${p.id}`);
      if (inp.ability && m.phase === "buy") s.buyAbilities.push(`${label} ${p.id} ${inp.ability}`);
      // pinned: asking to move, nothing to shoot, free to move, and not getting anywhere for 4 s
      const free = fighting(m) && !p.acting && !p.cast && p.buffs.tethered <= m.time && !m.players.some((q) => q.alive && foes(m, p, q) && los(m, eye, chestOf(q)));
      const w = still.get(p.id);
      if (!free || Math.hypot(inp.mx, inp.mz) < 0.3 || !w || Math.hypot(p.pos.x - w.x, p.pos.z - w.z) > 0.5) still.set(p.id, { x: p.pos.x, z: p.pos.z, t: m.time });
      else if (m.time - w.t > 4) { s.wedged.push(`${label} r${m.round} ${p.id} (${sideOf(m, p.team)}) at ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}`); still.delete(p.id); }
    }
    if (h) {
      inputs.h0 = idleInput(h.yaw, h.pitch, h.slot);
      if (m.phase === "buy") spawnPos = { ...h.pos };
      else if (m.phase === "combat" && spawnPos && m.phaseTotal - m.phaseT > 8) { s.shoves.push(Math.hypot(h.pos.x - spawnPos.x, h.pos.z - spawnPos.z)); spawnPos = null; }
    }
    if (m.phase === "combat" && carrierCounted !== m.round && playerById(m, m.charge.carrier)?.bot) { carrierCounted = m.round; s.atkRoundsWithBotCarrier++; }
    const wasDropped = m.charge.state === "dropped";
    step(m, DT, inputs);
    if (!wasDropped && m.charge.state === "dropped" && m.phase === "combat" && m.phaseT > 20 && m.players.some((q) => q.bot && q.alive && sideOf(m, q.team) === "atk")) { s.drops++; dropAt = m.time; }
    if (dropAt >= 0 && m.charge.state === "carried") { if (m.time - dropAt < 20) s.refetched++; dropAt = -1; }
    if (m.phase !== "combat") dropAt = -1;
    for (const e of m.events) {
      if (e.t === "round") s.rounds++;
      else if (e.t === "plant") s.plants++;
      else if (e.t === "defuse") s.defuses++;
    }
    m.events.length = 0;
  }
  return s;
}

describe("bots over whole matches: 3 maps × 3 difficulties × 2 seeds, all bots and with an idle human", () => {
  let all: Sweep[];
  const runs = () => (all ??= MAP_IDS.flatMap((map) => DIFFS.flatMap((d) => [1, 2].flatMap((seed) => [sweep(map, d, seed, false), sweep(map, d, seed, true)]))));

  it("no bot stands pinned for 4 s while trying to move (on geometry, a wall, or a teammate)", { timeout: 120_000 }, () => {
    // Regressions: two defenders leaving Kiln's spawn head-on pushed into each other for the whole round; a hold
    // spot jittered into a crate (Saltworks' pump house) had its bot run into the crate face all round; a path past a
    // Forge Wall's end clipped its corner for the wall's 20 s; a Charge just behind a wall in the same cell.
    expect(runs().flatMap((s) => s.wedged)).toEqual([]);
  });

  it("every trigger pull has an enemy in a clear line: no shots through walls, cover or smoke", () => {
    expect(runs().flatMap((s) => s.blindTriggers)).toEqual([]);
  });

  it("no ability is pressed in the buy phase (nothing wasted or refused behind the barrier)", () => {
    expect(runs().flatMap((s) => s.buyAbilities)).toEqual([]);
  });

  it("attackers plant in most rounds, defenders defuse in some, on every map", () => {
    for (const map of MAP_IDS) {
      const ms = runs().filter((s) => s.label.startsWith(map));
      const bots = ms.filter((s) => !s.label.includes("human"));
      const rounds = bots.reduce((a, s) => a + s.rounds, 0), plants = bots.reduce((a, s) => a + s.plants, 0);
      expect(plants / rounds, `${map}: plants ${plants}/${rounds}`).toBeGreaterThan(0.5);
      expect(ms.reduce((a, s) => a + s.defuses, 0), `${map} defuses`).toBeGreaterThan(0);
      // with the idle human: whenever a bot has the Charge, the attackers still get it down in a fair share of rounds
      const hs = ms.filter((s) => s.label.includes("human"));
      const withBot = hs.reduce((a, s) => a + s.atkRoundsWithBotCarrier, 0), hPlants = hs.reduce((a, s) => a + s.plants, 0);
      expect(hPlants / Math.max(1, withBot), `${map} with an idle human: ${hPlants} plants, ${withBot} bot-carried rounds`).toBeGreaterThan(0.4);
    }
  });

  it("a Charge dropped mid-round (its carrier killed) is picked up again by an attacker bot", () => {
    const drops = runs().reduce((a, s) => a + s.drops, 0), back = runs().reduce((a, s) => a + s.refetched, 0);
    expect(drops).toBeGreaterThan(5);
    expect(back / drops, `${back} of ${drops} drops picked up within 20 s`).toBeGreaterThan(0.5);
  });

  it("bot teammates leave the spawn without shoving an idle human around", () => {
    const shoves = runs().flatMap((s) => s.shoves);
    expect(shoves.length).toBeGreaterThan(50);
    expect(Math.max(...shoves), "metres the idle human was pushed in the first 8 s of a round").toBeLessThan(1);
  });
});

describe("the Charge and an idle human", () => {
  it("a Charge dropped right next to an idle human attacker is fetched by a bot teammate", () => {
    // Regression: the fetcher was the nearest living attacker, human included, so a human standing near it (AFK, or
    // busy elsewhere) left it on the floor all round and no bot went for it.
    for (const map of MAP_IDS) {
      const m = createMatch({ map, players: roster(0), seed: 2 });
      const bots = new BotController("normal", 2);
      const h = playerById(m, "h0")!;
      while (m.phase === "buy") step(m, 1 / 30, { ...bots.think(m, 1 / 30), h0: idleInput() });
      const atk = sideOf(m, h.team) === "atk";
      expect(atk).toBe(true);
      // the human stands in the open lane in front of the spawn, the Charge 2 m away (closer to them than any bot)
      const lane = m.map.spawns.atk[0]!;
      h.pos = { x: lane.x, y: 0, z: lane.z - 6 };
      m.charge = { ...m.charge, state: "dropped", carrier: null, pos: { x: h.pos.x, y: 0, z: h.pos.z - 2 } };
      let t = 0;
      for (; t < 20 && m.charge.state === "dropped"; t += 1 / 30) { step(m, 1 / 30, { ...bots.think(m, 1 / 30), h0: idleInput(h.yaw) }); m.events.length = 0; }
      expect(m.charge.state, `${map}`).toBe("carried");
      expect(playerById(m, m.charge.carrier)!.bot).toBe(true);
      expect(t).toBeLessThan(10);
    }
  });
});

describe("bots buying as a human's teammates", () => {
  const buyRound = (funds: number) => {
    const m = createMatch({ players: roster(0), seed: 4 });
    const bots = new BotController("normal", 4);
    m.round = 2; m.score = [1, 0]; m.lossStreak = [0, 1]; m.phase = "end"; m.phaseT = 0;
    for (const p of m.players) p.funds = funds;
    const h = playerById(m, "h0")!;
    while ((m.phase as string) !== "combat") { step(m, 1 / 30, { ...bots.think(m, 1 / 30), h0: idleInput() }); m.events.length = 0; }
    return { m, h, bots };
  };

  it("with rifle money every bot buys a rifle and armor, keeps a little, and never touches the human's funds", () => {
    const { m, h, bots } = buyRound(5000);
    expect(h.funds).toBe(5000); // the round was skipped to, not won: nothing paid, and nothing spent for them
    for (const p of m.players.filter((q) => q.bot)) {
      expect(bots.plans[p.team]).toBe("full");
      expect(WEAPONS[p.primary ?? ""]?.cls, `${p.id} ${p.primary}`).toMatch(/Rifle|Sniper/);
      expect(p.armor, p.id).toBeGreaterThan(0);
      expect(p.funds, p.id).toBeGreaterThanOrEqual(300);
    }
  });

  it("short of money they buy what they can afford, never going below 0, and go into the round armed", () => {
    for (const funds of [0, 150, 450, 1000, 1900, 2600]) {
      const { m } = buyRound(funds);
      for (const p of m.players.filter((q) => q.bot)) {
        expect(p.funds, `${funds}: ${p.id}`).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(p.funds)).toBe(true);
        expect(WEAPONS[p.sidearm]).toBeDefined();
        expect(p.ammo[p.sidearm]!.mag).toBeGreaterThan(0);
      }
    }
  });
});

// ---------- whole matches with a human who never touches anything ----------

function idleMatch(map: MapId, mode: Mode, difficulty: Difficulty, seed: number, seconds = Infinity) {
  const m = createMatch({ map, mode, players: roster(mode === "practice" ? 0 : seed % 6), seed }); // practice keeps seat 0 only
  const bots = new BotController(difficulty, seed);
  const human = m.players.find((p) => !p.bot && !p.dummy)!;
  const problems: string[] = [];
  const sideAt = new Map<number, string>();
  const DT = 1 / 30;
  while (!m.over && m.time < seconds) {
    const inputs: Record<string, InputCommand> = bots.think(m, DT);
    inputs[human.id] = idleInput(human.yaw, human.pitch, human.slot);
    step(m, DT, inputs);
    m.events.length = 0;
    if (!sideAt.has(m.round)) sideAt.set(m.round, sideOf(m, human.team));
    for (const p of m.players) {
      const nums = [p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z, p.yaw, p.pitch, p.hp, p.armor, p.funds, p.ult, p.recoilP, p.recoilY];
      if (nums.some((v) => !Number.isFinite(v))) problems.push(`t=${m.time.toFixed(1)} ${p.id} non-finite state`);
      if (p.funds < 0 || p.funds > ECONOMY.cap) problems.push(`t=${m.time.toFixed(1)} ${p.id} funds ${p.funds}`);
      if (p.hp < 0 || p.hp > 100) problems.push(`t=${m.time.toFixed(1)} ${p.id} hp ${p.hp}`);
    }
    if (problems.length > 5) break;
  }
  return { m, human, problems, sideAt };
}

describe("full matches with a human who does nothing all match", () => {
  for (const map of MAP_IDS) for (const mode of ["standard", "fast", "deathmatch"] as Mode[]) {
    it(`${map} · ${mode}: every difficulty ends inside its clock with a valid result`, () => {
      for (const d of DIFFS) {
        const seed = 3 + DIFFS.indexOf(d);
        const { m, human, problems, sideAt } = idleMatch(map, mode, d, seed);
        const tag = `${map}/${mode}/${d}`;
        expect(problems, tag).toEqual([]);
        expect(m.over, tag).toBe(true);
        expect(m.time, tag).toBeLessThanOrEqual(MODES[mode].clock + 1e-6);
        expect(m.result, tag).not.toBeNull();
        if (mode === "deathmatch") {
          const top = Math.max(...m.players.map((p) => p.kills));
          expect(top, tag).toBeGreaterThan(0);
          if (m.result!.reason === "kills") expect(top).toBe(MODES.deathmatch.winKills);
          expect(human.kills, `${tag}: the idle human kills nobody`).toBe(0);
          continue;
        }
        const mo = MODES[mode];
        expect(m.score[0] + m.score[1], tag).toBe(m.rounds.length);
        expect(m.rounds.filter((r) => r.winner === 0).length, tag).toBe(m.score[0]);
        expect(Math.max(...m.score), tag).toBeLessThanOrEqual(mo.winRounds);
        if (m.result!.reason === "rounds") expect(m.result!.winner).toBe(m.score[0] > m.score[1] ? 0 : 1);
        for (const r of m.rounds) expect(["eliminated", "time", "detonated", "defused"], tag).toContain(r.reason);
        // sides: the human's team attacks up to the swap, defends after it
        for (const [round, side] of sideAt) expect(side, `${tag} round ${round}`).toBe((round <= mo.swapAfter) === (human.team === 0) ? "atk" : "def");
        if (m.rounds.length > mo.swapAfter) expect(new Set(sideAt.values()).size, `${tag}: sides swapped`).toBe(2);
      }
    }, 60_000);
  }

  it("practice range: a minute of doing nothing ends nothing and breaks nothing", () => {
    for (const map of MAP_IDS) {
      const { m, problems } = idleMatch(map, "practice", "normal", 1, 60);
      expect(problems).toEqual([]);
      expect(m.over).toBe(false);
      expect(m.players.filter((p) => p.dummy).every((p) => p.alive)).toBe(true);
    }
  });
});

// ---------- the rules a human leans on ----------

describe("rules a human relies on", () => {
  const DT = 1 / 60;
  const fresh = () => {
    const m = createMatch({ players: roster(0), seed: 1 });
    while (m.phase === "buy") step(m, DT, {});
    return m;
  };
  /** The first plantable cell of site A, cell centre. */
  const siteCell = (m: Match): Vec => {
    for (let r = 0; r < m.map.rows.length; r++) for (let c = 0; c < m.map.w; c++) {
      const x = (c + 0.5) * CELL, z = (r + 0.5) * CELL;
      if (m.map.rows[r]![c] === "a" && siteAt(m.map, x, z) === "A") return { x, y: 0, z };
    }
    throw new Error("no site A");
  };

  it("the timings are the documented ones: 70 s round, 3.5 s plant, 30 s fuse, 6 s defuse saved at 3 s, 15/25 s buy, 15:00", () => {
    expect(TIMINGS).toMatchObject({ combat: 70, plant: 3.5, planted: 30, defuse: 6, defuseHalf: 3, buy: 15, buyPistol: 25, end: 5, matchClock: 900, winRounds: 5, swapAfter: 4 });
  });

  it("nobody acting: the round runs exactly 70 s and the defenders win on time", () => {
    const m = fresh();
    const start = m.time;
    while (m.phase === "combat") step(m, DT, {});
    expect(m.time - start).toBeGreaterThan(TIMINGS.combat - 2 * DT);
    expect(m.time - start).toBeLessThan(TIMINGS.combat + 2 * DT);
    expect(m.rounds).toEqual([{ winner: 1, reason: "time" }]);
  });

  it("a plant takes 3.5 s of holding F on the site; a defuse 6 s", () => {
    const m = fresh();
    const p = playerById(m, m.charge.carrier)!;
    p.pos = siteCell(m);
    const use = { ...idleInput(), use: true };
    let t = 0;
    while (m.phase === "combat" && t < 5) { step(m, DT, { [p.id]: use }); t += DT; }
    expect(m.phase).toBe("planted");
    expect(t).toBeGreaterThan(TIMINGS.plant - 2 * DT);
    expect(t).toBeLessThan(TIMINGS.plant + 2 * DT);
    const d = m.players.find((q) => sideOf(m, q.team) === "def")!;
    d.pos = { ...m.charge.pos };
    t = 0;
    while (m.phase === "planted" && t < 8) { step(m, DT, { [d.id]: use }); t += DT; }
    expect(m.rounds.at(-1)).toEqual({ winner: d.team, reason: "defused" });
    expect(t).toBeGreaterThan(TIMINGS.defuse - 2 * DT);
    expect(t).toBeLessThan(TIMINGS.defuse + 2 * DT);
  });

  it("no friendly fire: a rifle shot passes a teammate unhurt and hits the enemy behind; a knife does nothing to a teammate", () => {
    const m = fresh();
    const [me, mate] = m.players.filter((p) => p.team === 0) as [Player, Player];
    const foe = m.players.find((p) => p.team === 1)!;
    me.primary = "lancer"; me.ammo.lancer = { mag: 25, reserve: 75 }; me.slot = "primary";
    me.pos = { x: 20, y: 0, z: 43 }; mate.pos = { x: 24, y: 0, z: 43 }; foe.pos = { x: 30, y: 0, z: 43 };
    const aim = { ...idleInput(yawTo(me.pos, foe.pos), pitchTo(eyeOf(me), chestOf(foe)), "primary"), fire: true };
    step(m, DT, { [me.id]: aim });
    expect(mate.hp).toBe(100);
    expect(foe.hp).toBeLessThan(100);
    mate.pos = { x: 21, y: 0, z: 43 };
    me.nextFire = 0;
    for (let i = 0; i < 30; i++) step(m, DT, { [me.id]: { ...aim, slot: "knife", fire: i % 2 === 0, pitch: pitchTo(eyeOf(me), chestOf(mate)) } });
    expect(mate.hp).toBe(100);
  });

  it("an ability's damage spares the caster's team too (Kindling dropped on a teammate)", () => {
    const m = fresh();
    const ember = m.players.find((p) => p.hero === "ember")!;
    const mate = m.players.find((p) => p.team === ember.team && p !== ember)!;
    mate.pos = { x: 30, y: 0, z: 43 };
    m.effects.push({ id: m.nextId++, kind: "fire", owner: ember.id, team: ember.team, pos: { ...mate.pos }, radius: 3, start: m.time, until: m.time + 6, amount: 30 });
    for (let i = 0; i < 120; i++) step(m, DT, {});
    expect(mate.hp).toBe(100);
  });
});

it("nobody comes back facing a wall: the first look is down an open street", () => {
  for (const map of ["mirpur", "gulshan2", "uttara"] as const) for (let seed = 1; seed <= 8; seed++) {
    const m = createMatch({ seed, mode: "deathmatch", map, players: roster() });
    for (const p of m.players) {
      const eye = { ...p.pos, y: 1.5 }, d = dirFrom(p.yaw, 0);
      expect(Math.min(...m.map.boxes.map((b) => rayBox(eye, d, b))), `${map} ${seed} ${p.id}`).toBeGreaterThan(5);
    }
  }
});

it("deathmatch: a person who just came in can't be hurt for a moment, until they shoot; bots can", () => {
  const m = createMatch({ mode: "deathmatch", map: "mirpur", players: roster(0) }), me = m.players[0]!, bot = m.players[1]!;
  damage(m, me, 60, bot, "lancer", false);
  expect(me.hp).toBe(100);
  damage(m, bot, 20, me, "lancer", false);
  expect(bot.hp).toBeLessThan(100);
  for (let i = 0; i < 40; i++) step(m, 1 / 60, { [me.id]: { ...idleInput(me.yaw, me.pitch, me.slot), fire: i > 5 } });
  expect(me.shots).toBeGreaterThan(0);
  me.hp = 100; me.armor = 0; damage(m, me, 60, bot, "lancer", false);
  expect(me.hp).toBe(40);
});
