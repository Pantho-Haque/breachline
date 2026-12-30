"use client";
// Top-down sketch of a map from its text grid. With `labels`, it's drawn ×8 with sites, spawns and north marked (versus screen).
import { useEffect, useRef } from "react";
import { CELL, type GameMap } from "@tokkor/game";
import { load } from "@/lib/storage";
import { teamColors } from "@/lib/team";
import { inLang } from "../lib/lang"; // relative: hud-views.test.ts has no @ alias

const COLORS: Record<string, string> = {
  "#": "#0d1117", ".": "#2a3340", o: "#46505e", m: "#505a69", O: "#5a6575", a: "#6b4a2a", b: "#2a4a6b", T: "#7a5a24", D: "#24607a",
};
/** Labelled: sites in muted gold and spawns in neutral grey, so only the words carry the ally/enemy colour. */
const LABELLED: Record<string, string> = { ...COLORS, a: "#5e5126", b: "#5e5126", T: "#3a4350", D: "#3a4350" };
const S = 8; // px per cell when labelled, so text stays sharp

export function MapPreview({ map, className, labels }: { map: GameMap; className?: string; labels?: boolean | { side?: "atk" | "def" } }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const on = !!labels, side = typeof labels === "object" ? labels.side : undefined; // no side known: neutral ATK/DEF labels
  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const k = on ? S : 1;
    el.width = map.w * k;
    el.height = map.h * k;
    const pal = on ? LABELLED : COLORS;
    map.rows.forEach((row, z) => [...row].forEach((ch, x) => { ctx.fillStyle = pal[ch] ?? pal["."]!; ctx.fillRect(x * k, z * k, k, k); }));
    if (!on) return;
    const team = teamColors(load("settings"));
    const text = (t: string, x: number, y: number, font: string, color: string) => {
      ctx.font = font; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(6,9,14,0.9)"; ctx.strokeText(t, x, y);
      ctx.fillStyle = color; ctx.fillText(inLang(t), x, y);
    };
    const mid = (r: { x0: number; z0: number; x1: number; z1: number }) => [((r.x0 + r.x1) / 2 / CELL) * k, ((r.z0 + r.z1) / 2 / CELL) * k] as const;
    for (const site of ["A", "B"] as const) { const [x, y] = mid(map.sites[site]); text(site, x, y, "900 44px system-ui", "#ffcf5a"); }
    for (const z of ["atk", "def"] as const) { const [x, y] = mid(map.spawnZone[z]); text(!side ? `${z.toUpperCase()} START` : z === side ? "YOU START" : "ENEMY", x, y, "900 14px system-ui", !side ? "#e6ebf2" : z === side ? team.ally : team.enemy); }
    const nx = el.width - 16; // north arrow, top right
    text("N", nx, 12, "900 13px system-ui", "#fff");
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(nx, 21); ctx.lineTo(nx - 5, 30); ctx.lineTo(nx + 5, 30); ctx.fill();
  }, [map, on, side]);
  return <canvas ref={canvas} className={className} style={{ imageRendering: on ? "auto" : "pixelated", aspectRatio: `${map.w} / ${map.h}` }} aria-label={`${map.name} map overview`} role="img" />;
}
