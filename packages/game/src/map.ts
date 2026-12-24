// A map is a text grid. Each cell is CELL metres square.
//   #  wall          o  low cover (1.1 m)     O  high cover (2.5 m: above a jump off low cover, 1.1 + 1.24)
//   m  vehicle cover (1.7 m: hides all but the top of a standing head, only climbed from low cover)
//   .  floor         a / b  site A / B floor (plantable)
//   T  attacker spawn          D  defender spawn
import type { Side } from "./data";
import { DRIFTYARD, GULSHAN2, MIRPUR, SALTWORKS, UTTARA } from "./maps";
export { DHAKA_CALLOUTS } from "./maps";

export const CELL = 2;
const WALL_H = 5;
const COVER_H: Record<string, number> = { "#": WALL_H, o: 1.1, m: 1.7, O: 2.5 };

export interface Box { min: [number, number, number]; max: [number, number, number]; kind: "wall" | "low" | "high" | "ability"; }
export interface Vec { x: number; y: number; z: number; }
export interface Rect { x0: number; z0: number; x1: number; z1: number; }

export interface GameMap {
  id: string;
  name: string;
  rows: string[];
  w: number;
  h: number;
  boxes: Box[];
  spawns: Record<Side, Vec[]>;
  spawnZone: Record<Side, Rect>;
  sites: Record<"A" | "B", Rect>;
  size: { x: number; z: number };
}

export const KILN = `
########################################
###############DDDDDDDDDD###############
#####..........DDDDDDDDDD..........#####
#####..........DDDDDDDDDD..........#####
#####.....########....########.....#####
##aaaaaaaaaaa#####....#####bbbbbbbbbbb##
##aaaaaaaaoaa#####....#####bbbbbbbbbbb##
##aaaooaaaaaa#####....#####bbbOObbbbbb##
##aaaaaaaaaaa#####....#####bbbOObbbbbb##
##aaaaaaaaaaa..............bbbbbbbbbbb##
##aaaaaaaOOaa..o........o..bbbbbbbbbbb##
##aaaaaaaOOaa..............bbbbbbboobb##
##aaaaaaaaaaa#####....#####bbbbbbbbbbb##
###.....##########....##########.....###
###.....##########....##########.....###
###.....##########..OO##########.....###
###.....##########....##########..o..###
###..O..##########OOO.##########.....###
###.....##########....##########.....###
###.....##########O...##########.....###
###.....##########....##########.....###
###..................................###
###.......o..................o.......###
###..................................###
##############TTTTTTTTTTTT##############
##############TTTTTTTTTTTT##############
##############TTTTTTTTTTTT##############
##############TTTTTTTTTTTT##############
##############TTTTTTTTTTTT##############
########################################`;

const FLOOR = new Set([".", "a", "b", "T", "D"]);

export function parseMap(id: string, name: string, text: string): GameMap {
  const rows = text.trim().split("\n");
  const h = rows.length, w = rows[0]!.length;
  const at = (r: number, c: number) => rows[r]?.[c] ?? "#";

  // Merge solid cells into boxes: horizontal runs per row, then stack identical runs downwards.
  const runs: { r: number; c0: number; c1: number; ch: string }[] = [];
  for (let r = 0; r < h; r++) {
    let c = 0;
    while (c < w) {
      const ch = at(r, c);
      if (FLOOR.has(ch)) { c++; continue; }
      let c1 = c;
      while (c1 + 1 < w && at(r, c1 + 1) === ch) c1++;
      runs.push({ r, c0: c, c1, ch });
      c = c1 + 1;
    }
  }
  const used = new Set<number>();
  const boxes: Box[] = [];
  runs.forEach((run, i) => {
    if (used.has(i)) return;
    used.add(i);
    let r1 = run.r;
    for (;;) {
      const j = runs.findIndex((o, k) => !used.has(k) && o.r === r1 + 1 && o.c0 === run.c0 && o.c1 === run.c1 && o.ch === run.ch);
      if (j < 0) break;
      used.add(j);
      r1++;
    }
    const height = COVER_H[run.ch] ?? WALL_H;
    boxes.push({
      min: [run.c0 * CELL, 0, run.r * CELL],
      max: [(run.c1 + 1) * CELL, height, (r1 + 1) * CELL],
      kind: run.ch === "#" ? "wall" : run.ch === "o" ? "low" : "high",
    });
  });

  const cells = (ch: string) => {
    const out: [number, number][] = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (at(r, c) === ch) out.push([r, c]);
    return out;
  };
  const rectOf = (ch: string): Rect => {
    const cs = cells(ch);
    const rs = cs.map((x) => x[0]), cols = cs.map((x) => x[1]);
    return { x0: Math.min(...cols) * CELL, z0: Math.min(...rs) * CELL, x1: (Math.max(...cols) + 1) * CELL, z1: (Math.max(...rs) + 1) * CELL };
  };
  // Three spread-out spawn points per side, nearest the exit row.
  const spawnsOf = (ch: string, front: "top" | "bottom"): Vec[] => {
    const z = rectOf(ch);
    const zRow = front === "top" ? z.z0 + CELL * 1.5 : z.z1 - CELL * 1.5;
    const mid = (z.x0 + z.x1) / 2;
    return [-4, 0, 4].map((dx) => ({ x: mid + dx, y: 0, z: zRow }));
  };
  const tz = rectOf("T"), dz = rectOf("D");
  return {
    id, name, rows, w, h, boxes,
    spawns: { atk: spawnsOf("T", tz.z0 > dz.z0 ? "top" : "bottom"), def: spawnsOf("D", tz.z0 > dz.z0 ? "bottom" : "top") },
    spawnZone: { atk: tz, def: dz },
    sites: { A: rectOf("a"), B: rectOf("b") },
    size: { x: w * CELL, z: h * CELL },
  };
}

export const MAPS = {
  kiln: parseMap("kiln", "Kiln", KILN),
  driftyard: parseMap("driftyard", "Driftyard", DRIFTYARD),
  saltworks: parseMap("saltworks", "Saltworks", SALTWORKS),
  gulshan2: parseMap("gulshan2", "Gulshan 2", GULSHAN2),
  mirpur: parseMap("mirpur", "Mirpur 10", MIRPUR),
  uttara: parseMap("uttara", "Uttara", UTTARA),
};
export type MapId = keyof typeof MAPS;

export function cellAt(map: GameMap, x: number, z: number): string {
  return map.rows[Math.floor(z / CELL)]?.[Math.floor(x / CELL)] ?? "#";
}
export const walkable = (map: GameMap, r: number, c: number) => FLOOR.has(map.rows[r]?.[c] ?? "#");

export function siteAt(map: GameMap, x: number, z: number): "A" | "B" | null {
  const ch = cellAt(map, x, z);
  return ch === "a" ? "A" : ch === "b" ? "B" : null;
}

export const inRect = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

// ---------- collision and rays ----------

/**
 * Moves an upright box (feet at pos, half-width rad, height h) by vel*dt against boxes, one axis at a time,
 * snapping flush to whatever face it hits. Landing on a box top counts as ground, so cover can be stood on.
 * Returns whether the feet are on something.
 */
export function moveAndCollide(pos: Vec, vel: Vec, dt: number, rad: number, h: number, boxes: Box[]): boolean {
  const over = (b: Box) =>
    pos.x + rad > b.min[0] && pos.x - rad < b.max[0] &&
    pos.z + rad > b.min[2] && pos.z - rad < b.max[2] &&
    pos.y + h > b.min[1] && pos.y < b.max[1];
  // A box we already overlap (an ability wall dropped on us) doesn't block, so nobody gets stuck inside one.
  const inside = boxes.filter(over);
  // Substeps shorter than the body keep a dash or a long fall from passing through thin boxes.
  const n = Math.min(8, Math.ceil((Math.max(Math.abs(vel.x), Math.abs(vel.y), Math.abs(vel.z)) * dt) / (rad * 0.8)) || 1);
  const sdt = dt / n, gap = 1e-4;
  let onGround = false;
  for (let i = 0; i < n; i++) {
    for (const axis of ["x", "z", "y"] as const) {
      const step = vel[axis] * sdt;
      if (step === 0) continue;
      pos[axis] += step;
      for (const b of boxes) {
        if (!over(b) || inside.includes(b)) continue;
        if (axis === "y") {
          // feet land exactly on the top (strict overlap test, so standing there is not "inside")
          if (step < 0) { pos.y = b.max[1]; onGround = true; } else pos.y = b.min[1] - h - gap;
        } else {
          const k = axis === "x" ? 0 : 2;
          pos[axis] = step > 0 ? b.min[k] - rad - gap : b.max[k] + rad + gap;
        }
        vel[axis] = 0;
      }
    }
    if (pos.y <= 0) { pos.y = 0; if (vel.y < 0) vel.y = 0; onGround = true; }
  }
  return onGround;
}

/** Distance along a unit ray to a box, or Infinity. */
export function rayBox(o: Vec, d: Vec, b: Box): number {
  let t0 = 0, t1 = Infinity;
  const os = [o.x, o.y, o.z], ds = [d.x, d.y, d.z];
  for (let i = 0; i < 3; i++) {
    const inv = 1 / (ds[i] || 1e-12);
    let ta = (b.min[i]! - os[i]!) * inv, tb = (b.max[i]! - os[i]!) * inv;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

export function raySphere(o: Vec, d: Vec, c: Vec, r: number): number {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const q = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - q;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : q < 0 ? 0 : Infinity;
}

/** Height of the highest box top at or below y under the point (x, z); 0 is the floor. */
export function groundBelow(boxes: Box[], x: number, z: number, y: number): number {
  let g = 0;
  for (const b of boxes) if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] <= y + 1e-6) g = Math.max(g, b.max[1]);
  return g;
}

export function nearestBox(o: Vec, d: Vec, boxes: Box[], max = Infinity): { t: number; box: Box | null } {
  let t = max, box: Box | null = null;
  for (const b of boxes) { const bt = rayBox(o, d, b); if (bt < t) { t = bt; box = b; } }
  return { t, box };
}

// ---------- pathfinding (A* over grid cells, no corner cutting) ----------

const MOVE_PAD = 0.38; // a body's radius (0.35) and a little
let gScore = new Float64Array(0), fScore = new Float64Array(0), cameFrom = new Int32Array(0), seenAt = new Uint32Array(0), shutAt = new Uint32Array(0), gen = 0;

/** blocked: extra solids the grid doesn't know about (ability walls). Only ones too tall to hop count. */
export function findPath(map: GameMap, from: Vec, to: Vec, blocked: Box[] = []): Vec[] {
  blocked = blocked.filter((b) => b.max[1] > 1.2);
  // Finer than whole cells for ability walls: a cell is shut only when the wall reaches where a body stands in it (its
  // centre), and a step is refused when its line crosses a wall. So a bot whose own cell a wall cuts through (or a thin
  // strip between a wall and the spawn) still finds the way out instead of walking into the wall until it expires.
  const near = (x: number, z: number, pad: number) => blocked.some((b) => x > b.min[0] - pad && x < b.max[0] + pad && z > b.min[2] - pad && z < b.max[2] + pad);
  const free = (r: number, c: number) => walkable(map, r, c) && !near((c + 0.5) * CELL, (r + 0.5) * CELL, MOVE_PAD);
  const crosses = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
    // MOVE_PAD, not less: a line that passes a wall's end closer than a body's radius clips its corner, and a bot on it
    // walked into that corner until the wall came down (20 s)
    for (let s = 1; s <= n; s++) if (near(ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n, MOVE_PAD)) return true;
    return false;
  };
  const sc = clampCell(map, from), gc = clampCell(map, to);
  const key = (r: number, c: number) => r * map.w + c;
  const goal = key(gc[0], gc[1]);
  const startKey = key(sc[0], sc[1]);
  if (startKey === goal && blocked.length && crosses(from.x, from.z, to.x, to.z)) {
    // The goal is in this very cell but behind an ability wall (a Charge dropped just past a Forge Wall): walking
    // straight at it only pushed into the wall. Go round to the neighbouring cell with a clear line to it.
    let via: Vec | null = null, bd = Infinity;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const x = (gc[1] + dc + 0.5) * CELL, z = (gc[0] + dr + 0.5) * CELL, d = Math.hypot(x - to.x, z - to.z);
      if ((dr || dc) && d < bd && free(gc[0] + dr, gc[1] + dc) && !crosses(x, z, to.x, to.z)) { bd = d; via = { x, y: 0, z }; }
    }
    if (via) return [...findPath(map, from, via, blocked), { x: to.x, y: 0, z: to.z }];
  }
  const n = map.w * map.h;
  // Typed scratch reused between calls instead of Maps/Sets: all six bots path on the same tick at round start, and
  // with Maps that tick cost 5-15 ms. seen/shut hold the call's generation, so nothing needs clearing.
  if (seenAt.length < n) { gScore = new Float64Array(n); fScore = new Float64Array(n); cameFrom = new Int32Array(n); seenAt = new Uint32Array(n); shutAt = new Uint32Array(n); gen = 0; }
  const G = ++gen;
  const hf = (k: number) => Math.hypot((k % map.w) - gc[1], Math.floor(k / map.w) - gc[0]);
  const open: number[] = [startKey];
  seenAt[startKey] = G; gScore[startKey] = 0; fScore[startKey] = hf(startKey); cameFrom[startKey] = -1;
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (fScore[open[i]!]! < fScore[open[bi]!]!) bi = i;
    const cur = open.splice(bi, 1)[0]!;
    if (cur === goal) break;
    shutAt[cur] = G;
    const r = Math.floor(cur / map.w), c = cur % map.w;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const nr = r + dr, nc = c + dc;
      if (!free(nr, nc)) continue;
      const nk = key(nr, nc);
      if (shutAt[nk] === G) continue;
      if (dr && dc && (!free(r + dr, c) || !free(r, c + dc))) continue;
      if (blocked.length && crosses(cur === startKey ? from.x : (c + 0.5) * CELL, cur === startKey ? from.z : (r + 0.5) * CELL, (nc + 0.5) * CELL, (nr + 0.5) * CELL)) continue;
      const ng = gScore[cur]! + (dr && dc ? 1.414 : 1);
      const had = seenAt[nk] === G;
      if (!had || ng < gScore[nk]!) { gScore[nk] = ng; fScore[nk] = ng + hf(nk); cameFrom[nk] = cur; if (!had) { seenAt[nk] = G; open.push(nk); } }
    }
  }
  if (seenAt[goal] !== G) return [to];
  const cellsOut: number[] = [];
  for (let k = goal; k !== -1; k = cameFrom[k]!) cellsOut.unshift(k);
  const pts = cellsOut.slice(1).map((k) => ({ x: ((k % map.w) + 0.5) * CELL, y: 0, z: (Math.floor(k / map.w) + 0.5) * CELL }));
  // End on the exact goal only if it's somewhere a body can stand ('o' low crates are standable, and dropped guns
  // and the Charge can lie on them). A goal inside a wall would leave the bot grinding into it forever.
  const tc = cellAt(map, to.x, to.z);
  if (pts.length && (FLOOR.has(tc) || tc === "o")) pts[pts.length - 1] = { x: to.x, y: 0, z: to.z };
  return smooth(map, from, pts, blocked);
}

function clampCell(map: GameMap, p: Vec): [number, number] {
  let r = Math.floor(p.z / CELL), c = Math.floor(p.x / CELL);
  if (walkable(map, r, c)) return [r, c];
  for (let d = 1; d < 4; d++) for (let dr = -d; dr <= d; dr++) for (let dc = -d; dc <= d; dc++) if (walkable(map, r + dr, c + dc)) return [r + dr, c + dc];
  return [r, c];
}

/** Drops waypoints that can be skipped in a straight, clear line. */
function smooth(map: GameMap, from: Vec, pts: Vec[], blocked: Box[]): Vec[] {
  const out: Vec[] = [];
  let anchor = from, i = 0;
  while (i < pts.length) {
    let j = i;
    while (j + 1 < pts.length && clearLine(map, anchor, pts[j + 1]!, 0.45, blocked)) j++;
    out.push(pts[j]!);
    anchor = pts[j]!;
    i = j + 1;
  }
  return out;
}

export function clearLine(map: GameMap, a: Vec, b: Vec, pad = 0.45, blocked: Box[] = []): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.ceil(dist / 0.5);
  for (let s = 0; s <= steps; s++) {
    const t = s / Math.max(1, steps);
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (blocked.some((q) => x > q.min[0] - pad && x < q.max[0] + pad && z > q.min[2] - pad && z < q.max[2] + pad)) return false;
    for (const [ox, oz] of [[pad, pad], [-pad, pad], [pad, -pad], [-pad, -pad]] as const) {
      if (!FLOOR.has(cellAt(map, x + ox, z + oz))) return false;
    }
  }
  return true;
}
