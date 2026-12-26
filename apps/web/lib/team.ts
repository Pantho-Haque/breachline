// The two team colours. Everything that shows a team (avatars, name tags, HUD, minimap, kill feed, scoreboard)
// takes them from here: allies are always ALLY, enemies the player's highlight setting (red by default).
// No map palette, hero accent or effect should use a colour that reads as either at a glance.
import type { CSSProperties } from "react";
import type { Settings } from "./storage";

export const ALLY = "#3aa6ff"; // azure: clear of Delivery Bhai's teal and Bus Helper's lavender
export const ENEMY = "#ff3b6b"; // default enemy highlight
/** Enemy highlight choices. Amber against the azure allies is the colour-blind-safe pair (blue vs orange).
 *  No yellow or purple: News Reader's and Bus Helper's accents (and their traps, reveal and suppress rings) use those. */
export const HIGHLIGHTS = [
  { value: ENEMY, label: "Red" },
  { value: "#ffb000", label: "Amber (colour-blind safe)" },
] as const;

/** A saved highlight that is no longer offered (old yellow/purple) falls back to red. */
export const teamColors = (s: Pick<Settings, "highlight">) => ({ ally: ALLY, enemy: HIGHLIGHTS.some((h) => h.value === s.highlight) ? s.highlight : ENEMY });
/** The same colours as CSS custom properties (`var(--ally)`, `var(--enemy)`) for a container's style. */
export const teamVars = (s: Pick<Settings, "highlight">) => {
  const c = teamColors(s);
  return { "--ally": c.ally, "--enemy": c.enemy } as CSSProperties;
};
