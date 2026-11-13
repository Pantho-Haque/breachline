"use client";
import type { HudState } from "@/client/game";

/** Red arcs around the crosshair pointing to whoever just hit you (up = in front, rotates as you turn). */
export function DamageArcs({ hurt }: { hurt: HudState["hurt"] }) {
  if (!hurt.length) return null;
  const r = 130, half = 0.32; // radius px, half the arc's angle (rad)
  const at = (a: number) => `${Math.sin(a) * r} ${-Math.cos(a) * r}`;
  return (
    <svg style={{ left: "50%", top: "50%", overflow: "visible" }} width={1} height={1} aria-hidden>
      {hurt.map((h, i) => (
        <path key={i} d={`M ${at(h.angle - half)} A ${r} ${r} 0 0 1 ${at(h.angle + half)}`}
          fill="none" stroke="var(--bad)" strokeWidth={7} strokeLinecap="round" opacity={0.85 * h.fade} />
      ))}
    </svg>
  );
}
