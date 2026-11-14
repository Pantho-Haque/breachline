// Account level: XP from every finished match (bots or online), a bonus for a win, and double XP for the first win of
// the day. Shown on the menu (level and bar) and on the match summary (what this match earned).
import type { MatchRecord } from "./storage";

export interface XpGain { match: number; rounds: number; combat: number; result: number; firstWin: number; total: number }

/** What a match is worth. `firstWinToday`: no win recorded yet today, and this one is a win. */
export function xpFor(rec: MatchRecord, firstWinToday: boolean): XpGain {
  const match = 100, rounds = 30 * rec.score[0], combat = 15 * rec.kills + 5 * rec.assists;
  const result = rec.result === "win" ? 250 : rec.result === "draw" ? 100 : 0;
  const base = match + rounds + combat + result;
  const firstWin = firstWinToday && rec.result === "win" ? base : 0; // ×2
  return { match, rounds, combat, result, firstWin, total: base + firstWin };
}

/** XP to go from `level` to the next: 1,000 at first, 150 more each level. */
export const xpToNext = (level: number) => 1000 + 150 * (level - 1);

/** Level for a lifetime XP total, the XP into it, and what the next one needs. */
export function levelOf(xp: number) {
  let level = 1, left = Math.max(0, Math.floor(xp));
  while (left >= xpToNext(level)) { left -= xpToNext(level); level++; }
  return { level, into: left, need: xpToNext(level) };
}

/** Hero mastery: each hero levels on its own from the matches played as it (that match's XP, before the first-win
 *  bonus). 800 XP to the first level up, 200 more each level; a tier every five levels. */
export const masteryToNext = (level: number) => 800 + 200 * (level - 1);
export const MASTERY_TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Master"] as const;
export function masteryOf(xp: number) {
  let level = 1, left = Math.max(0, Math.floor(xp));
  while (left >= masteryToNext(level)) { left -= masteryToNext(level); level++; }
  return { level, into: left, need: masteryToNext(level), tier: MASTERY_TIERS[Math.min(MASTERY_TIERS.length - 1, Math.floor((level - 1) / 5))]! };
}

/** The local calendar day ("2026-11-14"), for the first-win bonus. */
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
