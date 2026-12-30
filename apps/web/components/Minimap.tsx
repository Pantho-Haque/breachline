"use client";
import { isTouch } from "../lib/touch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CELL, DHAKA_CALLOUTS, MAPS, type GameMap, type Side } from "@tokkor/game";
import type { HudState } from "@/client/game";
import { load } from "@/lib/storage";
import { teamColors } from "@/lib/team";
import { TacMap } from "./TacMap";
import "./map.css";
import { inLang } from "../lib/lang"; // relative: hud-views.test.ts has no @ alias

const W = isTouch() ? 150 : 260; // CSS px wide; height follows the map's aspect
const TAC = 3; // the tactical map draws the same map at this scale
/** Objective gold: sites, the Charge and its pulse. Never red: red means enemy. */
const GOLD = "#ffcf5a";
/** Callout names per map, at cell coordinates (column, row) of the label's centre. */
const CALLOUTS: Record<string, [string, number, number][]> = {
  kiln: [["A Main", 5.5, 17], ["B Main", 34.5, 17], ["Mid", 20, 16.5], ["Link", 20, 10.5], ["A Back", 10, 3], ["B Back", 30, 3], ["Lobby", 10, 22.5]],
  driftyard: [["A Main", 4, 16.5], ["B Main", 32.5, 19.5], ["Mid", 17, 15.5], ["Courtyard", 19.5, 9], ["Quay", 10, 3.5], ["Lobby", 19, 22.5]],
  ...DHAKA_CALLOUTS,
  saltworks: [["A Main", 3.5, 18], ["B Main", 38, 18.5], ["Pump House", 21, 13], ["Mid", 21, 17.5], ["A Link", 15, 12], ["B Link", 28, 9.5], ["Top", 12, 4.5], ["Lobby", 21, 22.5]],
};
type Rect = { x0: number; z0: number; x1: number; z1: number };
type Team = { ally: string; enemy: string };
const mid = (r: Rect) => [(r.x0 + r.x1) / 2 / CELL, (r.z0 + r.z1) / 2 / CELL] as const;
const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** A spawn label's cell position: just past the zone's outer edge (the side away from the map centre), where nobody stands at round start. */
function outerEdge(map: GameMap, r: Rect): [number, number] {
  const [c, row] = mid(r), dc = (c - map.w / 2) / map.w, dr = (row - map.h / 2) / map.h, m = 0.75;
  const clamp = (v: number, hi: number) => Math.min(hi - m, Math.max(m, v));
  if (Math.abs(dr) >= Math.abs(dc)) return [c, clamp(dr > 0 ? r.z1 / CELL + 0.6 : r.z0 / CELL - 0.6, map.h)];
  return [clamp(dc > 0 ? r.x1 / CELL + 0.6 : r.x0 / CELL - 0.6, map.w), row];
}

interface Label { t: string; c: number; r: number; font: string; color: string }
/** `brief`: a big map on the small minimap names only the main streets (the rest is under it, and on the M map). */
function labelsOf(map: GameMap, side: Side, team: Team, brief = false): Label[] {
  const out: Label[] = [];
  for (const site of ["A", "B"] as const) { const [c, r] = mid(map.sites[site]); out.push({ t: site, c, r, font: "900 30px system-ui", color: GOLD }); }
  for (const z of ["atk", "def"] as const) {
    const [c, r] = outerEdge(map, map.spawnZone[z]), mine = z === side;
    out.push({ t: inLang(mine ? "YOUR SPAWN" : "ENEMY SPAWN"), c, r, font: "800 9px system-ui", color: mine ? team.ally : team.enemy });
  }
  for (const [t, c, r] of CALLOUTS[map.id] ?? []) if (!brief || map.w < 60 || / Main$|^Mid$/.test(t)) out.push({ t: inLang(t.toUpperCase()), c, r, font: "700 8.5px system-ui", color: "rgba(235,240,248,0.82)" });
  return out;
}
/** fs scales the font (the tactical map's bake uses 2); 1 keeps the per-frame path allocation-free. */
function drawLabel(x: CanvasRenderingContext2D, l: Label, px: number, py: number, fs = 1) {
  x.font = fs === 1 ? l.font : l.font.replace(/[\d.]+px/, (m) => `${parseFloat(m) * fs}px`); x.textAlign = "center"; x.textBaseline = "middle";
  x.lineWidth = 3; x.strokeStyle = "rgba(6,9,14,0.85)"; x.strokeText(l.t, px, py);
  x.fillStyle = l.color; x.fillText(l.t, px, py);
}
const YOU: Label = { t: inLang("YOU"), c: 0, r: 0, font: "900 9px system-ui", color: "#fff" };
const YOU_TAC: Label = { ...YOU, font: "900 16px system-ui" };
const NORTH: Label = { t: "N", c: 0, r: 0, font: "900 10px system-ui", color: "#fff" };

/** Where the watched player stands, in words: a site, a spawn, the nearest callout within 6 cells, or nothing. */
function placeOf(map: GameMap, side: Side | null, wx: number, wz: number) {
  if (side) for (const site of ["A", "B"] as const) if (inside(map.sites[site], wx, wz)) return `${site} SITE`;
  if (side) for (const z of ["atk", "def"] as const) if (inside(map.spawnZone[z], wx, wz)) return z === side ? "YOUR SPAWN" : "ENEMY SPAWN";
  const c = wx / CELL, r = wz / CELL;
  let best = "", d2 = 36;
  for (const [t, lc, lr] of CALLOUTS[map.id] ?? []) { const d = (lc - c) ** 2 + (lr - r) ** 2; if (d <= d2) { d2 = d; best = t; } }
  return best.toUpperCase();
}

/** The static layers (floor, walls, cover, sites, spawns and, north-up, the labels), drawn once per side. */
function bake(map: GameMap, k: number, dpr: number, labels: Label[] | null, fs = 1, sites = true) {
  const c = document.createElement("canvas");
  c.width = Math.round(map.w * k * dpr); c.height = Math.round(map.h * k * dpr);
  const x = c.getContext("2d")!;
  x.scale(dpr, dpr);
  const solid = (r: number, col: number) => (map.rows[r]?.[col] ?? "#") === "#";
  const rect = (r: Rect) => [r.x0 / CELL * k, r.z0 / CELL * k, (r.x1 - r.x0) / CELL * k, (r.z1 - r.z0) / CELL * k] as const;
  x.fillStyle = "rgba(190,200,215,0.2)"; x.beginPath(); // one path, one fill: no seams where cells meet
  map.rows.forEach((row, r) => { for (let col = 0; col < row.length; col++) if (!solid(r, col)) x.rect(col * k, r * k, k, k); });
  x.fill();
  if (sites) {
    x.fillStyle = "rgba(255,207,90,0.24)";
    for (const s of ["A", "B"] as const) x.fillRect(...rect(map.sites[s]));
    x.strokeStyle = "rgba(255,207,90,0.8)"; x.lineWidth = 1.5;
    for (const s of ["A", "B"] as const) x.strokeRect(...rect(map.sites[s]));
    // spawn floors in neutral grey: the labels carry the ally/enemy colour
    x.fillStyle = "rgba(220,226,236,0.12)"; x.fillRect(...rect(map.spawnZone.atk)); x.fillRect(...rect(map.spawnZone.def));
  }
  // cover: low boxes dimmer than high ones
  map.rows.forEach((row, r) => { for (let col = 0; col < row.length; col++) {
    const ch = row[col];
    if (ch === "o" || ch === "m" || ch === "O") { x.fillStyle = ch !== "o" ? "rgba(235,240,250,0.75)" : "rgba(235,240,250,0.42)"; x.fillRect(col * k + 0.5, r * k + 0.5, k - 1, k - 1); }
  } });
  // wall edges: a light line wherever floor meets wall
  x.strokeStyle = "rgba(225,232,245,0.55)"; x.lineWidth = 1; x.beginPath();
  for (let r = 0; r < map.h; r++) for (let col = 0; col < map.w; col++) {
    if (solid(r, col)) continue;
    if (solid(r - 1, col)) { x.moveTo(col * k, r * k); x.lineTo((col + 1) * k, r * k); }
    if (solid(r + 1, col)) { x.moveTo(col * k, (r + 1) * k); x.lineTo((col + 1) * k, (r + 1) * k); }
    if (solid(r, col - 1)) { x.moveTo(col * k, r * k); x.lineTo(col * k, (r + 1) * k); }
    if (solid(r, col + 1)) { x.moveTo((col + 1) * k, r * k); x.lineTo((col + 1) * k, (r + 1) * k); }
  }
  x.stroke();
  if (labels) for (const l of labels) drawLabel(x, l, l.c * k, l.r * k, fs);
  return c;
}

function arrow(x: CanvasRenderingContext2D, px: number, py: number, ang: number, size: number, fill: string) {
  x.save(); x.translate(px, py); x.rotate(ang);
  x.beginPath(); x.moveTo(0, -size * 1.25); x.lineTo(size, size); x.lineTo(0, size * 0.45); x.lineTo(-size, size); x.closePath();
  x.fillStyle = fill; x.fill(); x.lineWidth = 1.2; x.strokeStyle = "rgba(6,9,14,0.9)"; x.stroke();
  x.restore();
}

/** A crosshair with a gap and a ring: where a click on the tactical map pings. */
function cross(x: CanvasRenderingContext2D, px: number, py: number) {
  x.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { x.moveTo(px + dx * 6, py + dy * 6); x.lineTo(px + dx * 16, py + dy * 16); }
  x.moveTo(px + 10, py); x.arc(px, py, 10, 0, Math.PI * 2);
  x.stroke();
}

interface View { layer: HTMLCanvasElement; labels: Label[]; map: GameMap; k: number; W: number; H: number; rotate: boolean; team: Team; u: number; you: boolean }
/** One 10 Hz frame: blit the baked layer, then the icons. `u` scales icon sizes (the tactical map uses 2). */
function draw(c: HTMLCanvasElement, s: HudState, o: View) {
  const { layer, labels, map, k, W, H, rotate, team, u } = o;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  const x = c.getContext("2d")!;
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
  // world metres → canvas px; rotated mode turns the map so your view points up, centred on you
  const v = s.view, cx = (v.x / CELL) * k, cy = (v.z / CELL) * k;
  const turn = rotate ? v.yaw : 0, cos = Math.cos(turn), sin = Math.sin(turn);
  const sx = (wx: number, wz: number) => { const ux = (wx / CELL) * k, uy = (wz / CELL) * k; return rotate ? W / 2 + (ux - cx) * cos - (uy - cy) * sin : ux; };
  const sy = (wx: number, wz: number) => { const ux = (wx / CELL) * k, uy = (wz / CELL) * k; return rotate ? H / 2 + (ux - cx) * sin + (uy - cy) * cos : uy; };
  const screenAng = (yaw: number) => -yaw + turn; // yaw 0 faces -z (up); canvas angles turn clockwise
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (rotate) { x.save(); x.translate(W / 2, H / 2); x.rotate(turn); x.translate(-cx, -cy); x.drawImage(layer, 0, 0, map.w * k, map.h * k); x.restore(); for (const l of labels) drawLabel(x, l, sx(l.c * CELL, l.r * CELL), sy(l.c * CELL, l.r * CELL)); }
  else x.drawImage(layer, 0, 0, W, H);

  // your view cone
  const vx = sx(v.x, v.z), vy = sy(v.x, v.z), a = screenAng(v.yaw) - Math.PI / 2;
  const g = x.createRadialGradient(vx, vy, 2, vx, vy, 9 * k);
  g.addColorStop(0, "rgba(255,255,255,0.42)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.beginPath(); x.moveTo(vx, vy); x.arc(vx, vy, 9 * k, a - 0.7, a + 0.7); x.closePath(); x.fill();

  // Cells: white hollow diamonds
  x.strokeStyle = "#fff"; x.lineWidth = 1.5 * u;
  for (const orb of s.orbs) { const ox = sx(orb.x, orb.z), oy = sy(orb.x, orb.z), r = 4 * u; x.beginPath(); x.moveTo(ox, oy - r); x.lineTo(ox + r, oy); x.lineTo(ox, oy + r); x.lineTo(ox - r, oy); x.closePath(); x.stroke(); }
  x.textAlign = "center"; x.textBaseline = "middle";
  x.font = u > 1 ? "900 22px system-ui" : "900 12px system-ui"; x.fillStyle = team.enemy;
  for (const gh of s.ghosts) { x.globalAlpha = 0.25 + 0.55 * gh.fade; x.fillText("?", sx(gh.x, gh.z), sy(gh.x, gh.z)); }
  x.globalAlpha = 1;
  const pulse = (performance.now() % 1000) / 1000;
  for (const p of s.pings) {
    const px = sx(p.x, p.z), py = sy(p.x, p.z);
    x.strokeStyle = p.enemy ? team.enemy : team.ally; x.lineWidth = 2 * u;
    x.beginPath(); x.arc(px, py, 5 * u, 0, Math.PI * 2); x.stroke();
    x.globalAlpha = 1 - pulse; x.beginPath(); x.arc(px, py, (5 + 8 * pulse) * u, 0, Math.PI * 2); x.stroke(); x.globalAlpha = 1;
  }
  const ch = s.charge;
  if (ch.state === "dropped" || ch.state === "planted") {
    const px = sx(ch.x, ch.z), py = sy(ch.x, ch.z), r = 5 * u;
    x.strokeStyle = GOLD; x.lineWidth = 2 * u; x.globalAlpha = 1 - pulse; x.beginPath(); x.arc(px, py, (6 + 9 * pulse) * u, 0, Math.PI * 2); x.stroke(); x.globalAlpha = 1;
    x.save(); x.translate(px, py); x.rotate(Math.PI / 4);
    x.fillStyle = GOLD; x.strokeStyle = ch.state === "planted" ? "#fff" : "rgba(6,9,14,0.9)"; x.lineWidth = 1.5;
    x.fillRect(-r, -r, r * 2, r * 2); x.strokeRect(-r, -r, r * 2, r * 2); x.restore();
  }
  let mx = NaN, my = NaN;
  for (const d of s.dots) {
    if (!d.alive && !d.ally) continue;
    const px = sx(d.x, d.z), py = sy(d.x, d.z);
    if (!d.alive) { const e = 3 * u; x.globalAlpha = 0.45; x.strokeStyle = team.ally; x.lineWidth = 2; x.beginPath(); x.moveTo(px - e, py - e); x.lineTo(px + e, py + e); x.moveTo(px + e, py - e); x.lineTo(px - e, py + e); x.stroke(); x.globalAlpha = 1; continue; }
    if (d.me) { mx = px; my = py; }
    arrow(x, px, py, screenAng(d.me ? v.yaw : d.yaw ?? 0), (d.me ? 5 : 4) * u, d.me ? "#fff" : d.ally ? team.ally : team.enemy);
  }
  // the carrier wears a gold ring
  if (ch.state === "carried") { x.strokeStyle = GOLD; x.lineWidth = 2; x.beginPath(); x.arc(sx(ch.x, ch.z), sy(ch.x, ch.z), 8 * u, 0, Math.PI * 2); x.stroke(); }
  if (o.you && mx === mx) drawLabel(x, u > 1 ? YOU_TAC : YOU, mx, my + (my > H / 2 ? -13 : 13) * u); // map-centre side: clear of the spawn label at the outer edge
  // north: a fixed corner marker, or a tick on whichever edge north has turned to
  if (!rotate) {
    x.font = u > 1 ? "900 18px system-ui" : "900 10px system-ui"; x.fillStyle = "#fff"; x.textAlign = "center";
    x.fillText("N", W - 10 * u, 9 * u); x.beginPath(); x.moveTo(W - 10 * u, 15 * u); x.lineTo(W - 13 * u, 21 * u); x.lineTo(W - 7 * u, 21 * u); x.fill();
  } else {
    const dx = Math.sin(turn), dy = -Math.cos(turn), m = 9;
    const t = Math.min(Math.abs(dx) > 1e-3 ? (W / 2 - m) / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-3 ? (H / 2 - m) / Math.abs(dy) : Infinity);
    drawLabel(x, NORTH, W / 2 + dx * t, H / 2 + dy * t);
  }
}

/** Minimap: static layers baked once per side; each HUD update (10 Hz) only blits them and draws the icons.
 *  Also shows where you are in words, and hosts the hold-to-open tactical map. */
/** Where the location line under the minimap ends (CSS px from the top): panels below it start here. */
export function mapLocBottom(id: string) {
  const map = MAPS[id as keyof typeof MAPS] ?? MAPS.kiln;
  return 12 + Math.round(map.h * (W / map.w)) + 8 + 6 + 14;
}

export function Minimap({ s }: { s: HudState }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [rotate] = useState(() => load("settings").minimapRotate);
  const [team] = useState(() => teamColors(load("settings")));
  const map = MAPS[s.map as keyof typeof MAPS] ?? MAPS.kiln;
  const k = W / map.w, H = Math.round(map.h * k), side = s.side;
  const free = s.mode === "deathmatch" || s.mode === "teamdm" || s.mode === "elim"; // no sites and no sides: the map shows streets and people only
  const labels = useMemo(() => (free ? [] : labelsOf(map, side, team)), [map, side, team, free]);
  const brief = useMemo(() => (free ? [] : labelsOf(map, side, team, true)), [map, side, team, free]);
  const layer = useMemo(() => (typeof document === "undefined" ? null : bake(map, k, Math.min(2, window.devicePixelRatio || 1), rotate ? null : brief, 1, !free)), [map, k, rotate, brief, free]);
  // "YOU" for the first 10 s of round 1, however long that buy phase is (pistol rounds run longer)
  const buyLen = useRef(0);
  if (s.round === 1 && s.phase === "buy") buyLen.current = Math.max(buyLen.current, s.phaseT);
  const you = s.round === 1 && s.phase === "buy" && s.phaseT > buyLen.current - 10;
  // the tactical map's own 3× layer: baked on its first open, again only when the side changes
  const tac = useRef<{ labels: Label[]; layer: HTMLCanvasElement } | null>(null);
  const paintTac = useCallback((c: HTMLCanvasElement, hs: HudState) => {
    if (tac.current?.labels !== labels) tac.current = { labels, layer: bake(map, k * TAC, Math.min(2, window.devicePixelRatio || 1), labels, 2, !free) };
    draw(c, hs, { layer: tac.current.layer, labels, map, k: k * TAC, W: W * TAC, H: H * TAC, rotate: false, team, u: 2, you: false });
    // the ping cursor (draw left the transform at dpr, north-up)
    if (hs.me.alive) {
      const x = c.getContext("2d")!, px = (hs.tac.x / CELL) * k * TAC, py = (hs.tac.z / CELL) * k * TAC;
      x.lineWidth = 4; x.strokeStyle = "rgba(6,9,14,0.9)"; cross(x, px, py);
      x.lineWidth = 2; x.strokeStyle = team.ally; cross(x, px, py);
    }
  }, [labels, map, k, H, team, free]);

  useEffect(() => {
    if (ref.current && layer) draw(ref.current, s, { layer, labels: brief, map, k, W, H, rotate, team, u: 1, you });
  });
  return (
    <>
      <div className="minimap panel" style={{ width: W + 8, height: H + 8 }}><canvas ref={ref} style={{ width: W, height: H }} /></div>
      <div className="map-loc" style={{ top: 12 + H + 8 + 6, width: W + 8 }}>{placeOf(map, free ? null : side, s.view.x, s.view.z)}</div>
      <TacMap s={s} w={W * TAC} h={H * TAC} paint={paintTac} />
    </>
  );
}
