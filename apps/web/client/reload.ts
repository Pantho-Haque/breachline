// When a reload is and what it sounds like. What it looks like is in handling.ts.
import { WEAPONS, type Player } from "@tokkor/game";
import { cues } from "./handling";

export type Cue = "out" | "in" | "rack" | "shell";
/** The weapon in hand. */
export const heldWeapon = (p: Player) => (p.slot === "knife" ? "knife" : p.slot === "primary" && p.primary ? p.primary : p.sidearm);
/** Reload progress 0..1, or -1 when not reloading. ponytail: the haste factor is read now, not when the reload began
 * (the rules don't keep the start): a haste running out mid-reload jumps it ahead; keep the start if that shows. */
export function reloadProgress(p: Player, now: number) {
  const w = WEAPONS[heldWeapon(p)];
  if (!w || !(p.reloadUntil > now)) return -1;
  const dur = w.reload * (p.buffs.haste > now ? 0.7 : 1);
  return Math.min(1, Math.max(0, 1 - (p.reloadUntil - now) / dur));
}
/** The rules fill the magazine when the reload ends: until then it says whether the gun was empty (its bolt is worked at the end then). */
export const wasEmpty = (p: Player, id: string) => p.ammo[id]?.mag === 0;

const CUES: Cue[] = [], known = new Map<string, [number, Cue][]>();
/** The sounds of weapon `id`'s reload in (k0, k1], in order (one reused array: read it before the next call). */
export function reloadCues(id: string, k0: number, k1: number, empty = false) {
  const key = empty ? `${id}!` : id;
  let list = known.get(key);
  if (!list) known.set(key, (list = cues(id, empty)));
  CUES.length = 0;
  for (const [t, c] of list) if (t > k0 && t <= k1) CUES.push(c);
  return CUES;
}
