"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { MAPS } from "@breachline/game";
import type { HudState } from "@/client/game";
import "./map.css"; // objective gold for sites and the Charge, ally colour for pings

const PX = 2.2; // px per degree
const SPAN = 180; // degrees visible
const VIEW_W = SPAN * PX;
const NAMES: Record<number, string> = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
/** Bearing in degrees clockwise from north (north = -z), from a yaw or a direction. */
const deg = (rad: number) => ((rad * 180) / Math.PI % 360 + 360) % 360;
const bearing = (dx: number, dz: number) => deg(Math.atan2(dx, -dz));

/** Heading strip under the score: ticks and N/E/S/W move with your yaw; pings, the planted Charge and the sites sit at their bearing.
 * The strip holds three turns (−360..720°) so a 10 Hz update can glide with a CSS transform transition. */
export function Compass({ s }: { s: HudState }) {
  const strip = useRef<HTMLDivElement>(null);
  const ticks = useRef<HTMLCanvasElement>(null);
  const last = useRef<number | null>(null);
  const head = deg(-s.view.yaw);

  useEffect(() => {
    const c = ticks.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = 3 * 360 * PX, h = 26;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    c.style.width = `${w}px`; c.style.height = `${h}px`;
    const x = c.getContext("2d")!;
    x.scale(dpr, dpr); x.textAlign = "center"; x.textBaseline = "alphabetic";
    for (let d = 0; d < 1080; d += 5) {
      const b = d % 360, px = d * PX + 0.5, name = NAMES[b];
      x.fillStyle = name ? "#fff" : "rgba(230,236,245,0.6)";
      x.fillRect(px - 0.5, 0, b % 15 === 0 ? 1.5 : 1, name ? 8 : b % 15 === 0 ? 6 : 3);
      if (name) { x.font = b % 90 === 0 ? "900 13px system-ui" : "800 10px system-ui"; x.fillStyle = "#fff"; x.fillText(name, px, 23); }
      else if (b % 15 === 0) { x.font = "600 9px system-ui"; x.fillStyle = "rgba(230,236,245,0.55)"; x.fillText(String(b), px, 20); }
    }
  }, []);

  // Glide between updates; skip the transition when the heading wraps past north.
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const prev = last.current;
    last.current = head;
    el.style.transition = prev === null || Math.abs(head - prev) > 180 ? "none" : "transform 0.1s linear";
    el.style.transform = `translateX(${(VIEW_W / 2 - (360 + head) * PX).toFixed(1)}px)`;
  }, [head]);

  const map = MAPS[s.map as keyof typeof MAPS] ?? MAPS.kiln, v = s.view;
  const marks: { key: string; b: number; text: string; cls: string }[] = [];
  const ch = s.charge, planted = ch.state === "planted";
  let merged = false; // a Charge planted on a site shares its bearing: one gold "◆A" box instead of two marks on top of each other
  if (s.mode === "standard" || s.mode === "fast") for (const site of ["A", "B"] as const) {
    const z = map.sites[site], on = planted && ch.x >= z.x0 && ch.x <= z.x1 && ch.z >= z.z0 && ch.z <= z.z1;
    merged ||= on;
    marks.push(on ? { key: site, b: bearing(ch.x - v.x, ch.z - v.z), text: `◆${site}`, cls: "site planted" }
      : { key: site, b: bearing((z.x0 + z.x1) / 2 - v.x, (z.z0 + z.z1) / 2 - v.z), text: site, cls: "site" });
  }
  if (planted && !merged) marks.push({ key: "c", b: bearing(ch.x - v.x, ch.z - v.z), text: "◆", cls: "charge" });
  s.pings.forEach((p, i) => marks.push({ key: `p${i}`, b: bearing(p.x - v.x, p.z - v.z), text: "●", cls: p.enemy ? "ping enemy" : "ping" }));

  return (
    <div className="compass" style={{ width: VIEW_W }}>
      <div className="strip" ref={strip}>
        <canvas ref={ticks} />
        {marks.flatMap((m) => [-360, 0, 360].map((o) => (
          <span key={`${m.key}${o}`} className={`mark ${m.cls}`} style={{ transform: `translateX(${((360 + m.b + o) * PX).toFixed(1)}px)` }}>{m.text}</span>
        )))}
      </div>
      <i className="needle" />
    </div>
  );
}
