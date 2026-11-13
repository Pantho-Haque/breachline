"use client";
// Hold-to-open tactical map: the minimap's drawing at 3×, centred, with a legend. Rendered by Minimap.
// LocalGame owns the key and the cursor (client/comms.ts MapPing): a click pings the spot under it.
import { useEffect, useRef, useState } from "react";
import type { HudState } from "@/client/game";

export function TacMap({ s, w, h, paint }: { s: HudState; w: number; h: number; paint: (c: HTMLCanvasElement, s: HudState) => void }) {
  const open = s.tac.open && !s.buyOpen && !s.paused; // not under the pause menu
  const [opened, setOpened] = useState(false); // the canvas mounts on the first open and is kept after
  if (open && !opened) setOpened(true);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (open && ref.current) paint(ref.current, s); });
  if (!opened) return null;
  return (
    <div className="tacmap" style={{ display: open ? undefined : "none" }}>
      <canvas ref={ref} style={{ width: w, height: h }} />
      <div className="tac-legend">
        <span><i className="tl-arrow" style={{ color: "#fff" }}>▲</i>You</span>
        <span><i className="tl-arrow" style={{ color: "var(--ally)" }}>▲</i>Ally</span>
        <span><i className="tl-arrow" style={{ color: "var(--enemy)" }}>▲</i>Enemy seen</span>
        <span><i style={{ color: "var(--enemy)", opacity: 0.7 }}>?</i>Last seen</span>
        <span><i style={{ color: "#ffcf5a" }}>◆</i>Charge</span>
        <span><i style={{ color: "#ffcf5a" }}>◯</i>Carrier</span>
        <span><i style={{ color: "#fff" }}>◇</i>Cell</span>
        <span><i style={{ color: "var(--ally)" }}>◯</i>Ping</span>
        {s.me.alive && <span className="tac-hint"><i>+</i>Click: ping for your team</span>}
      </div>
    </div>
  );
}
