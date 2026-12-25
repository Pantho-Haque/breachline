// What's acting on the body you're looking through, as HUD pills with a countdown: the statuses abilities put on
// you (Exposed, Pinned, Detained, Dazed, Slowed, Blinded, Revealed, Dragged) and your own buffs (Stoke, Furnace,
// Healing, Shield). The world shows them on other bodies (fx.ts aura); this is your own.
import type { Player } from "@breachline/game";

export interface Status { id: string; label: string; left: number | null; good: boolean; }

/** Bad first, in a fixed order (pills don't jump about as timers run). `left`: seconds to go, null when it only lasts while you stay in it. */
export function statusOf(p: Player, now: number): Status[] {
  if (!p.alive) return [];
  const b = p.buffs, out: Status[] = [];
  const add = (id: string, label: string, until: number, good: boolean) => { if (until > now) out.push({ id, label, left: until - now, good }); };
  add("detained", "Detained · no guns", b.detained, false);
  add("tethered", "Pinned", b.tethered, false);
  add("blind", "Blinded", b.blind, false);
  add("concussed", "Dazed · no aim", b.concussed, false);
  add("exposed", "Exposed +25% dmg", b.exposed, false);
  add("revealed", "Revealed", b.revealed, false);
  if (b.mired > now) out.push({ id: "mired", label: "Slowed · no jump", left: null, good: false });
  if (b.pulled > now) out.push({ id: "pulled", label: "Dragged", left: null, good: false });
  add("safe", "Protected · until you shoot", p.safeUntil, true);
  add("furnace", "Furnace", b.furnace, true);
  add("haste", "Stoke", b.haste, true);
  add("healing", "Healing", b.healUntil, true);
  if (b.overshield > 0 && b.overshieldUntil > now) out.push({ id: "shield", label: `Shield ${Math.ceil(b.overshield)}`, left: b.overshieldUntil - now, good: true });
  return out;
}
