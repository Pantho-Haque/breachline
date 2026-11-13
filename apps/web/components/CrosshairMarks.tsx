"use client";
import type { CSSProperties } from "react";
import type { Crosshair } from "@/lib/storage";

/**
 * The crosshair's dot and four lines, drawn inside a `.crosshair` box. The game sets `--gap` on that box every frame
 * (6 px + spread); the player's own gap replaces the 6 px.
 */
export function CrosshairMarks({ c }: { c: Crosshair }) {
  const gap = `calc(var(--gap, 6px) - 6px + ${c.gap}px)`, t = c.thickness, h = t / 2, L = c.length;
  const base: CSSProperties = { position: "absolute", background: c.color, boxShadow: c.outline ? "0 0 0 1px rgba(0,0,0,0.7)" : "none" };
  return (
    <>
      {c.dot && <i style={{ ...base, width: t, height: t, left: -h, top: -h }} />}
      {L > 0 && (
        <>
          <i style={{ ...base, height: t, width: L, top: -h, right: gap }} />
          <i style={{ ...base, height: t, width: L, top: -h, left: gap }} />
          <i style={{ ...base, width: t, height: L, left: -h, bottom: gap }} />
          <i style={{ ...base, width: t, height: L, left: -h, top: gap }} />
        </>
      )}
    </>
  );
}
