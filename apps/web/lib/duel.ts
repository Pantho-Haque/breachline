// The "beat me" duel: a 75-second deathmatch against bots whose map, seed and bot level travel in a link, so a friend
// plays the same setup whenever they like and tries to beat the score. No server.
// ponytail: the score sits in the link in plain sight, so it can be faked; fine between friends, a prize needs a server.
import { MAPS, heroId, type Difficulty } from "@tokkor/game";
import { callsign } from "./storage";

export const DUEL_SECONDS = 75;
export const DUEL_MAPS = ["mirpur", "gulshan2", "uttara"] as const;
export type DuelMap = (typeof DUEL_MAPS)[number];
/** The friend to beat. */
export interface Rival { name: string; hero: string; score: number }
export interface Duel { map: DuelMap; seed: number; difficulty: Difficulty; rival?: Rival;
  /** Only for your own match, never sent on: the friend one bot is named after, and test mode (measures the filming). */
  foe?: string; test?: boolean }

const HERO_IDS = ["rider", "mama", "helper", "news", "guard", "ammu"];
const MAX_SCORE = 9999;
/** Place names in Bangla: plain, "of …", "in …". */
export const PLACE: Record<DuelMap, [string, string, string]> = { mirpur: ["মিরপুর", "মিরপুরের", "মিরপুরে"], gulshan2: ["গুলশান", "গুলশানের", "গুলশানে"], uttara: ["উত্তরা", "উত্তরার", "উত্তরায়"] };

export const duelScore = (r: { kills: number; headshots: number; deaths: number }) =>
  Math.min(MAX_SCORE, Math.max(0, r.kills * 100 + r.headshots * 25 - r.deaths * 25));

/** `map`: the player's own pick; anything that isn't a duel map means a random one. */
export function newDuel(difficulty: Difficulty, rnd = Math.random, map?: string): Duel {
  return { map: DUEL_MAPS.find((m) => m === map) ?? DUEL_MAPS[Math.floor(rnd() * DUEL_MAPS.length)]!, seed: 1 + Math.floor(rnd() * 99999), difficulty };
}

export function duelQuery(d: Duel): string {
  const q = new URLSearchParams({ m: d.map, s: String(d.seed), d: d.difficulty });
  if (d.rival) { q.set("n", d.rival.name); q.set("h", d.rival.hero); q.set("p", String(d.rival.score)); }
  if (d.foe) q.set("f", d.foe);
  if (d.test) q.set("test", "1");
  return q.toString();
}

/** A link's duel, or null when it isn't one. Links come from anywhere: every field is checked. */
export function parseDuel(q: { get(k: string): string | null }): Duel | null {
  const map = q.get("m") ?? "", seed = q.get("s") ?? "", d = q.get("d") ?? "", score = q.get("p") ?? "", hero = heroId(q.get("h") ?? "");
  if (!(DUEL_MAPS as readonly string[]).includes(map) || !Object.hasOwn(MAPS, map) || !/^[1-9]\d{0,4}$/.test(seed)) return null;
  const duel: Duel = { map: map as DuelMap, seed: Number(seed), difficulty: (["easy", "normal", "hard"].includes(d) ? d : "easy") as Difficulty };
  if (/^\d{1,4}$/.test(score)) duel.rival = { name: callsign(q.get("n")), hero: HERO_IDS.includes(hero) ? hero : "mama", score: Number(score) };
  if (q.get("f")?.trim()) duel.foe = callsign(q.get("f"));
  if (q.get("test") === "1") duel.test = true;
  return duel;
}

export interface DuelStats { kills: number; deaths: number; headshots: number; accuracy: number; score: number }

/** The film your duel turns into. Jokes on how you played, never on who you are. */
export function filmTitle(map: DuelMap, s: DuelStats, rival?: Rival): string {
  if (s.kills === 0) return "শান্তির দূত"; // messenger of peace
  if (rival && s.score > rival.score) return "মধুর প্রতিশোধ"; // sweet revenge
  if (s.deaths >= s.kills + 3) return "মরেও মরি না"; // I die but don't die
  if (s.accuracy > 0 && s.accuracy < 12) return "গুলি বেশি লাভ কম"; // many bullets, little gain
  if (s.kills >= 8) return `${PLACE[map][1]} বাঘ`; // the tiger of …
  if (s.headshots >= 4) return "ঠান্ডা মাথার খেলা"; // a cool-headed game
  return `${PLACE[map][1]} রংবাজ`; // the tough of …
}
