// Bot balance report for the Dhaka maps' hand-made layouts (tools/maps/layouts.py): all-bot matches, Kiln beside them.
//   DHAKA_TUNE=1 npx vitest run tune/dhaka.test.ts   (in packages/game; add DHAKA_TUNE_IDS=mirpur for one map)
// Writes maps-src/<id>/04-gameplay/bots.json: attack wins, plants and defuses per round, kills by place.
import { writeFileSync } from "node:fs";
import { env, stdout } from "node:process";
import { describe, it } from "vitest";
import { BotController, createMatch, sideOf, siteAt, step, type Difficulty, type MapId, type PlayerSetup } from "../src/index";

const root = new URL("../../../", import.meta.url).pathname;
const roster: PlayerSetup[] = ["kestrel", "anvil", "murk", "ember", "lumen", "mend"].map((hero, i) => ({ id: `b${i}`, name: `P${i}`, team: (i < 3 ? 0 : 1) as 0 | 1, hero, bot: true }));

function play(map: string) {
  let rounds = 0, atkWins = 0, plants = 0, defuses = 0, timeouts = 0;
  const plantsAt = { A: 0, B: 0 }, firstKill: number[] = [];
  for (const difficulty of ["easy", "normal", "hard"] as Difficulty[]) for (let seed = 1; seed <= 6; seed++) {
    const m = createMatch({ map: map as MapId, players: roster, seed }), bots = new BotController(difficulty, seed);
    let killed = false;
    while (!m.over) {
      step(m, 1 / 30, bots.think(m, 1 / 30));
      for (const e of m.events) {
        if (e.t === "phase" && e.phase === "combat") killed = false;
        else if (e.t === "kill" && !killed) { killed = true; firstKill.push(m.phaseTotal - m.phaseT); }
        else if (e.t === "plant") { plants++; const s = siteAt(m.map, m.charge.pos.x, m.charge.pos.z); if (s) plantsAt[s]++; }
        else if (e.t === "defuse") defuses++;
        else if (e.t === "round") { rounds++; if (sideOf(m, e.winner) === "atk") atkWins++; if (e.reason === "time") timeouts++; }
      }
      m.events.length = 0;
    }
  }
  return { rounds, atkWins, plants, plantsAt, defuses, timeouts, atkWinRate: +(atkWins / rounds).toFixed(2), plantRate: +(plants / rounds).toFixed(2), firstKillSec: +(firstKill.sort((a, b) => a - b)[firstKill.length >> 1] ?? 0).toFixed(1) };
}

describe.runIf(env.DHAKA_TUNE)("Dhaka map balance", () => {
  for (const id of (env.DHAKA_TUNE_IDS ?? "kiln,gulshan2,mirpur,uttara").split(",")) it.concurrent(id, () => {
    const r = play(id);
    if (id !== "kiln") writeFileSync(`${root}maps-src/${id}/04-gameplay/bots.json`, JSON.stringify(r, null, 2) + "\n");
    stdout.write(`${id}: ${JSON.stringify(r)}\n`);
  }, 900_000);
});
