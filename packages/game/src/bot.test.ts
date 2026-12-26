import { describe, expect, it } from "vitest";
import { BotController, HEROES, MAPS, MODES, createMatch, heroById, step, type GameEvent, type Match, type MapId, type PlayerSetup, type Team } from "./index";

declare const console: { log(...a: unknown[]): void };
const MAP_IDS = Object.keys(MAPS) as MapId[];
const roster = (human = false): PlayerSetup[] => HEROES.map((h, i) => ({ id: i ? `b${i}` : "p0", name: h.name, team: (i < 3 ? 0 : 1) as Team, hero: h.id, bot: i ? true : !human }));

interface Stats {
  rounds: number; plants: number; defuses: number; detonations: number; blastKills: number; midDefuseBlasts: number;
  teamRounds: number; saves: number; brokeRounds: number; longestStreak: number; cells: number;
  uses: Record<string, number>; casts: number; refused: number; released: number;
}

/** 20 seeded hard bot matches (up to 20 more until every ability has been seen: Sunstroke comes up about once in 20), cycling the maps, with everything the bot tests check. */
function run(): Stats {
  const s: Stats = { rounds: 0, plants: 0, defuses: 0, detonations: 0, blastKills: 0, midDefuseBlasts: 0, teamRounds: 0, saves: 0, brokeRounds: 0, longestStreak: 0, cells: 0, uses: {}, casts: 0, refused: 0, released: 0 };
  const unseen = () => HEROES.some((h) => (Object.keys(h.abilities) as (keyof typeof h.abilities)[]).some((k) => !s.uses[`${h.id} ${k} ${h.abilities[k].name}`]));
  for (let i = 0; i < 20 || (i < 40 && unseen()); i++) {
    const seed = i + 1, m: Match = createMatch({ players: roster(), map: MAP_IDS[i % 3]!, seed, mode: "standard" }), bots = new BotController("hard", seed);
    const dt = 1 / 30;
    let last: Team | null = null, streak = 0, defusing = 0; // open "defusing" on/off pairs
    while (!m.over && m.time < 1000) {
      const wasBuy = m.phase === "buy", round = m.round;
      step(m, dt, bots.think(m, dt));
      if (wasBuy && m.phase === "combat") {
        const pistol = round === 1 || round === MODES[m.mode].swapAfter + 1;
        for (const team of [0, 1] as const) {
          if (pistol) continue;
          const plan = bots.plans[team];
          s.teamRounds++;
          if (plan === "save") s.saves++;
          if (plan !== "force" && m.players.every((p) => p.team !== team || p.funds < 300)) s.brokeRounds++;
        }
      }
      for (const e of m.events as GameEvent[]) {
        if (e.t === "round") { s.rounds++; streak = e.winner === last ? streak + 1 : 1; last = e.winner; s.longestStreak = Math.max(s.longestStreak, streak); }
        else if (e.t === "plant") s.plants++;
        else if (e.t === "defuse") s.defuses++;
        else if (e.t === "defusing") defusing += e.on ? 1 : -1;
        else if (e.t === "explode") { // the blast's kill closes the pair after this event, so an open pair here means mid-defuse
          s.detonations++;
          if (defusing > 0) s.midDefuseBlasts++;
        } else if (e.t === "kill" && e.weapon === "charge") s.blastKills++;
        else if (e.t === "pickup" && e.item === "orb") s.cells++;
        else if (e.t === "ability") {
          const me = m.players.find((p) => p.id === e.id)!, ab = heroById(me.hero).abilities[e.key];
          const k = `${me.hero} ${e.key} ${ab.name}`;
          s.uses[k] = (s.uses[k] ?? 0) + 1; s.casts++;
        } else if (e.t === "refused") s.refused++;
        else if (e.t === "cast" && e.stage === "release") s.released++;
      }
      m.events.length = 0;
    }
  }
  return s;
}

// Measured with the bot code before these rules (same 20 seeds): 1 Charge-blast kill, 0 save rounds, 60 broke
// team-rounds, longest win streak 5.
const BASELINE_STREAK = 5;

describe("bots over 20 hard matches", () => {
  let s: Stats;
  const stats = () => (s ??= run());

  it("hold from cover after the plant, clear the blast, and only defuse with time to finish", { timeout: 120000 }, () => {
    const { rounds, plants, defuses, detonations, blastKills, midDefuseBlasts } = stats();
    const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))}%`;
    console.log(`rounds ${rounds}: planted ${pct(plants, rounds)}, defused ${pct(defuses, plants)} of plants, detonated ${pct(detonations, plants)}; blast kills ${blastKills}`);
    expect(plants).toBeGreaterThan(0);
    expect(blastKills).toBeLessThanOrEqual(2);
    expect(midDefuseBlasts).toBe(0);
  });

  it("teams save, force or full buy", () => {
    const { teamRounds, saves, brokeRounds, longestStreak } = stats();
    console.log(`save rounds ${saves}/${teamRounds} non-pistol team-rounds; longest win streak ${longestStreak} (baseline ${BASELINE_STREAK})`);
    expect(saves / teamRounds).toBeGreaterThanOrEqual(0.1);
    expect(brokeRounds).toBe(0);
    expect(longestStreak).toBeLessThanOrEqual(BASELINE_STREAK);
  });

  it("take Cells; every hero uses each of its four abilities; refusals are rare", () => {
    const { cells, uses, casts, refused, released } = stats();
    console.log(`Cells taken ${cells}; abilities ${JSON.stringify(uses)}; ${casts} casts, ${released} released, ${refused} refused`);
    expect(cells).toBeGreaterThan(0);
    for (const h of HEROES) for (const k of ["C", "Q", "E", "X"] as const) {
      const name = `${h.id} ${k} ${h.abilities[k].name}`;
      expect(uses[name] ?? 0, name).toBeGreaterThan(0);
    }
    expect(refused, "bots check what the sim would refuse").toBeLessThanOrEqual(casts * 0.02);
    expect(released / casts, "most casts reach their release (few cancelled by death)").toBeGreaterThan(0.85);
  });

  it("the first saving bot on the human's team calls it", () => {
    const m = createMatch({ players: roster(true), seed: 3 }), bots = new BotController("hard", 3);
    m.round = 2; m.score = [0, 1]; m.lossStreak = [1, 0]; m.phase = "end"; m.phaseT = 0;
    for (const p of m.players) p.funds = 2200;
    const calls: GameEvent[] = [];
    for (let t = 0; t < 30 && !m.over; t += 1 / 30) {
      step(m, 1 / 30, bots.think(m, 1 / 30)); // the end phase rolls into round 3's buy
      calls.push(...m.events.filter((e) => e.t === "call"));
      m.events.length = 0;
      if ((m.phase as string) === "combat") break;
    }
    expect(bots.plans[0]).toBe("save");
    expect(calls.filter((e) => e.t === "call" && e.team === 0)).toHaveLength(1);
  });
});
