// Step 4: turn the chosen window (maps-src/<id>/00-area.json) into the game grid and its cover layout.
//   real buildings → '#' (2 m cells, ≥ half a cell covered), the window edge closed ('#' = barricades, dressed in step 5),
//   stray 1-cell blocks opened, 1-cell dead-end slivers filled, spawn rooms T/D found (or carved) on the bottom/top edges,
//   sites a/b placed like the search did, metro piers ('#') along the viaduct, cover ('o' 1.1 m / 'O' 2.5 m) from the
//   area's prop mix. Every prop cell keeps a free ring, so cover never closes a lane.
// Writes maps-src/<id>/04-gameplay/{<id>.txt, layout.json, routes.json, preview.png} and the generated block in
// packages/game/src/maps.ts. Usage: node tools/maps/grid.mjs [id ...]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { AREAS, W, H, N, CELL, setGrid, REF_RATIO, components, bfs, squares, rasterise, sampleGrid, png } from "./search.mjs";
import { rand } from "./prepare.mjs";

if (!process.argv.includes("--force")) { console.error("Retired: tools/maps/layouts.py makes this now, and running this would overwrite it (--force runs it anyway)."); process.exit(1); }

const root = new URL("../../", import.meta.url).pathname;
const args = process.argv.slice(2), VARIANTS = args.includes("--variants"), ids = args.filter((a) => !a.startsWith("--")).length ? args.filter((a) => !a.startsWith("--")) : Object.keys(AREAS);
/** The layout the bots picked (packages/game/tune/dhaka.test.ts), else the best by routes. */
const picked = (id) => { try { return JSON.parse(readFileSync(join(root, "maps-src", id, "04-gameplay", "bots.json"), "utf8")).pick; } catch { return 0; } };
const NAMES = { gulshan2: "Gulshan 2", mirpur: "Mirpur 10", uttara: "Uttara" };

/** Cover props. ch = collision height ('o' 1.1 m, 'O' 2.5 m); len = cells long (1 cell wide). Visuals must fit the box. */
const PROPS = {
  "rickshaw-van": { ch: "o", len: 2 }, sacks: { ch: "o", len: 1 }, bricks: { ch: "o", len: 2 }, divider: { ch: "o", len: 3 },
  "tea-stall": { ch: "o", len: 2 }, planter: { ch: "o", len: 1 }, "covered-van": { ch: "O", len: 2 }, booth: { ch: "O", len: 1 }, bus: { ch: "O", len: 5 },
};
/** What breaks up an open area wider than the shipped maps allow. */
const BREAKER = { gulshan2: "covered-van", mirpur: "bus", uttara: "covered-van" };
/** Widest open square (cells) left after breaking up: the shipped maps reach 10; Mirpur's road under the viaduct is a jam. */
const OPEN_MAX = { mirpur: 6 };
/** Cover cells relative to the shipped maps' average: Mirpur's road is jammed. */
const COVER_X = { mirpur: 1.6 };
const MIX = {
  gulshan2: { divider: 2, planter: 2, booth: 1, "covered-van": 2, "tea-stall": 1 },
  mirpur: { "rickshaw-van": 3, sacks: 2, "tea-stall": 2, bricks: 1, "covered-van": 2, booth: 1 },
  uttara: { "rickshaw-van": 3, "tea-stall": 2, bricks: 2, "covered-van": 1, booth: 1, sacks: 1 },
};
const pick = (key, weights) => { let r = rand(key) * Object.values(weights).reduce((a, b) => a + b, 0); for (const [k, w] of Object.entries(weights)) if ((r -= w) < 0) return k; return Object.keys(weights)[0]; };
const WALK = new Set([".", "a", "b", "T", "D"]);

// The shipped maps, as full character grids (for the cover target and the route comparison).
const shippedSrc = readFileSync(join(root, "packages/game/src/map.ts"), "utf8") + readFileSync(join(root, "packages/game/src/maps.ts"), "utf8");
const SHIPPED = [...shippedSrc.matchAll(/export const (KILN|DRIFTYARD|SALTWORKS) = `\n([\s\S]*?)`;/g)].map(([, name, t]) => ({ name, rows: t.trim().split("\n") }));
const COVER_TARGET = Math.round(SHIPPED.reduce((s, m) => s + m.rows.join("").replace(/[^oO]/g, "").length, 0) / SHIPPED.length);

/** Route lengths (m) from each spawn room to each site centre over walkable cells, on any char grid. */
function routes(rows) {
  const h = rows.length, w = rows[0].length, cells = (ch) => { const o = []; rows.forEach((r, i) => [...r].forEach((c, j) => { if (c === ch) o.push([i, j]); })); return o; };
  const dist = (from) => { const d = new Map(), q = from.map(([r, c]) => `${r},${c}`); q.forEach((k) => d.set(k, 0));
    for (let i = 0; i < q.length; i++) { const [r, c] = q[i].split(",").map(Number); for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = r + dr, cc = c + dc, k = `${rr},${cc}`;
      if (rr >= 0 && cc >= 0 && rr < h && cc < w && WALK.has(rows[rr][cc]) && !d.has(k)) { d.set(k, d.get(q[i]) + 1); q.push(k); } } } return d; };
  const mid = (l) => { const m = [l.reduce((s, x) => s + x[0], 0) / l.length, l.reduce((s, x) => s + x[1], 0) / l.length]; return l.reduce((b, x) => (Math.hypot(x[0] - m[0], x[1] - m[1]) < Math.hypot(b[0] - m[0], b[1] - m[1]) ? x : b)); };
  const dT = dist(cells("T")), dD = dist(cells("D")), A = mid(cells("a")), B = mid(cells("b")), at = (d, p) => (d.get(`${p[0]},${p[1]}`) ?? NaN) * CELL;
  return { atkToA: at(dT, A), atkToB: at(dT, B), defToA: at(dD, A), defToB: at(dD, B) };
}

/** Shortest path (cells) between two cell sets over walkable chars, for callout placement. */
function path(rows, from, to) {
  const key = (r, c) => r * W + c, prev = new Map(), q = [];
  for (const [r, c] of from) { prev.set(key(r, c), -1); q.push([r, c]); }
  const goal = new Set(to.map(([r, c]) => key(r, c)));
  for (let i = 0; i < q.length; i++) { const [r, c] = q[i];
    if (goal.has(key(r, c))) { const out = []; let k = key(r, c); while (k !== -1) { out.push([(k / W) | 0, k % W]); k = prev.get(k); } return out.reverse(); }
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = r + dr, cc = c + dc; if (rr >= 0 && cc >= 0 && rr < H && cc < W && WALK.has(rows[rr][cc]) && !prev.has(key(rr, cc))) { prev.set(key(rr, cc), key(r, c)); q.push([rr, cc]); } } }
  return [];
}

/** Size scale against the shipped 80×60 m maps (areas.json sizeM; 2 = 160×120 m). Routes, site spacing and cover grow with it. */
const scaleOf = (id) => (AREAS[id].sizeM?.[0] ?? 80) / 80;

function build(id, variant = picked(id)) {
  const S = scaleOf(id);
  setGrid((AREAS[id].sizeM?.[0] ?? 80) / CELL, (AREAS[id].sizeM?.[1] ?? 60) / CELL);
  const area = JSON.parse(readFileSync(join(root, "maps-src", id, "00-area.json"), "utf8")), ras = rasterise(id);
  const { x: cx, z: cz } = area.centre, deg = area.rotationDeg, cs = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180);
  const toCell = ([x, z]) => { const dx = x - cx, dz = z - cz, u = dx * cs + dz * sn, v = -dx * sn + dz * cs; return [(v + (H * CELL) / 2) / CELL, (u + (W * CELL) / 2) / CELL]; }; // [row, col] floats
  const log = { lone: 0, deadEnds: 0, carved: 0, piers: 0 };
  const g = sampleGrid(ras, cx, cz, deg, true).g;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (!r || !c || r === H - 1 || c === W - 1) g[r * W + c] = 1;
  const keepLargest = () => { const { lab, big } = components(g); for (let i = 0; i < N; i++) if (!g[i] && lab[i] !== big) g[i] = 1; };
  const nb = (i) => { const c = i % W, r = (i / W) | 0; return [c > 0 ? i - 1 : -1, c < W - 1 ? i + 1 : -1, r > 0 ? i - W : -1, r < H - 1 ? i + W : -1].filter((j) => j >= 0); };
  keepLargest();
  for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) { const i = r * W + c; if (g[i] && nb(i).every((j) => !g[j])) { g[i] = 0; log.lone++; } }
  for (let changed = true; changed;) { changed = false; for (let i = 0; i < N; i++) if (!g[i] && nb(i).filter((j) => !g[j]).length === 1) { g[i] = 1; log.deadEnds++; changed = true; } }
  keepLargest();
  // Lanes at least 3 cells (6 m) wide, like every shipped map: a narrower run (between two walls, with floor above or
  // below it, i.e. a lane rather than a nook) pushes the building face on one side back until it is 3 wide.
  const open = (r, c) => r > 0 && c > 0 && r < H - 1 && c < W - 1 && !g[r * W + c];
  log.widened = 0;
  for (let pass = 0; pass < 4; pass++) for (const vertical of [true, false]) {
    const A = vertical ? H : W, B = vertical ? W : H, at = (a, b) => (vertical ? [a, b] : [b, a]);
    for (let a = 1; a < A - 1; a++) for (let b = 1; b < B - 1;) {
      if (!open(...at(a, b))) { b++; continue; }
      let e = b; while (open(...at(a, e + 1))) e++;
      const len = e - b + 1, lane = [-1, 1].some((d) => { for (let k = b; k <= e; k++) if (open(...at(a + d, k))) return true; return false; });
      if (len < 3 && lane) for (let k = len, lo = b, hi = e; k < 3; k++) {
        if (hi + 1 < B - 1) { hi++; const [r, c] = at(a, hi); g[r * W + c] = 0; } else { lo--; const [r, c] = at(a, lo); g[r * W + c] = 0; }
        log.widened++;
      }
      b = e + 1;
    }
  }
  keepLargest();

  // Spawn rooms: the biggest fully open rectangle (6–12 × 2–4 cells) near each short edge, else carve an 8×3 one.
  const blockedIn = (r0, c0, h, w) => { let n = 0; for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) n += g[r * W + c]; return n; };
  function spawnRects(bottom) { // the best few non-overlapping candidates, or one carved room if none fits
    const all = [];
    for (let h = 2; h <= 4; h++) for (let w = 6; w <= 12; w++) for (let r0 = bottom ? H - 1 - h - 6 : 1; r0 <= (bottom ? H - 1 - h : 4); r0++) for (let c0 = 1; c0 + w <= W - 1; c0++) {
      if (blockedIn(r0, c0, h, w)) continue;
      const mid = c0 + w / 2, front = bottom ? (k) => r0 - k : (k) => r0 + h - 1 + k; // the spawn points (mid ± 4 m) face open floor
      let clear = true; for (let c = Math.floor(mid - 3); c < Math.ceil(mid + 3) && clear; c++) for (let k = 1; k <= 4; k++) if (!open(front(k), c)) { clear = false; break; }
      if (!clear) continue; // a 12 m wide, 8 m deep lane in front: bodies at the spawn points (mid ± 4 m) walk straight out
      const edge = bottom ? H - 1 - (r0 + h) : r0 - 1;
      all.push({ r0, c0, h, w, score: w * h * 10 - edge * 15 });
    }
    const out = [];
    for (const q of all.sort((a, b) => b.score - a.score)) if (out.length < 10 && out.every((o) => Math.abs(o.c0 + o.w / 2 - q.c0 - q.w / 2) >= 6)) out.push(q);
    if (out.length) return out;
    let carve = null; const r0 = bottom ? H - 4 : 1;
    for (let c0 = 1; c0 + 8 <= W - 1; c0++) { const n = blockedIn(r0, c0, 3, 8); if (!carve || n < carve.n) carve = { r0, c0, h: 3, w: 8, n }; }
    for (let r = carve.r0; r < carve.r0 + 3; r++) for (let c = carve.c0; c < carve.c0 + 8; c++) if (g[r * W + c]) { g[r * W + c] = 0; log.carved++; }
    for (let r = bottom ? carve.r0 - 1 : carve.r0 + 3, c = carve.c0 + 4; r > 0 && r < H - 1; r += bottom ? -1 : 1) { // a 1-cell door to the rest of the map
      const { lab, big } = components(g); if (lab[carve.r0 * W + carve.c0] === big) break;
      if (g[r * W + c]) { g[r * W + c] = 0; log.carved++; }
    }
    return [carve];
  }
  const Ts = spawnRects(true), Ds = spawnRects(false);
  keepLargest();
  const inRect = (q, r, c, pad = 0) => r >= q.r0 - pad && r < q.r0 + q.h + pad && c >= q.c0 - pad && c < q.c0 + q.w + pad;

  // Metro piers: a 2×2 m pier every 32 m along each viaduct line inside the window.
  const piers = [], viaduct = [];
  for (const f of JSON.parse(readFileSync(join(root, "maps-src", id, "02-clean", "roads.geojson"), "utf8")).features) {
    if (f.properties.kind !== "rail" || !f.properties.bridge) continue;
    const line = f.geometry.coordinates; viaduct.push(line.map((p) => toCell(p).map((v) => +v.toFixed(2))));
    let run = 16;
    for (let i = 1; i < line.length; i++) { const [ax, az] = line[i - 1], [bx, bz] = line[i], len = Math.hypot(bx - ax, bz - az);
      for (let t = 0; t < len; t += 1, run++) { if (run < 32) continue;
        const [rf, cf] = toCell([ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len]), r = Math.floor(rf), c = Math.floor(cf);
        if (r < 1 || c < 1 || r >= H - 1 || c >= W - 1 || [...Ts, ...Ds].some((q) => inRect(q, r, c, 1)) || piers.some(([pr, pc]) => Math.hypot(pr - r, pc - c) < 4)) continue;
        if (g[r * W + c]) { run = 0; continue; }
        g[r * W + c] = 1; if (components(g).bigSize !== g.reduce((s, v) => s + (1 - v), 0)) { g[r * W + c] = 0; continue; }
        piers.push([r, c]); log.piers++; run = 0; } }
  }

  // Station piers: the elevated station's footprint gets a pier every 10 m (cells at 5-cell steps across the window).
  const station = JSON.parse(readFileSync(join(root, "maps-src", id, "02-clean", "buildings.geojson"), "utf8")).features.filter((f) => f.properties.use === "metro").map((f) => f.geometry.coordinates[0]);
  const inPoly = ([x, z], p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  const world = (r, c) => { const u = (c + 0.5) * CELL - (W * CELL) / 2, v = (r + 0.5) * CELL - (H * CELL) / 2; return [cx + u * cs - v * sn, cz + u * sn + v * cs]; };
  // Station stairs: a 2×4-cell stair block ('#') at each mapped metro entrance, along the window's rows.
  const stairs = [];
  for (const f of JSON.parse(readFileSync(join(root, "maps-src", id, "02-clean", "props.geojson"), "utf8")).features) {
    if (f.properties.kind !== "entrance") continue;
    const [rf, cf] = toCell(f.geometry.coordinates), r = Math.floor(rf), c = Math.floor(cf) - 2;
    if (r < 2 || c < 2 || r + 2 > H - 2 || c + 4 > W - 2 || [...Ts, ...Ds].some((q) => inRect({ ...q, r0: q.r0 - 5, h: q.h + 10 }, r, c, 2))) continue;
    const cells = []; for (let a = 0; a < 2; a++) for (let b = 0; b < 4; b++) cells.push((r + a) * W + c + b);
    if (cells.some((i) => g[i])) continue;
    cells.forEach((i) => { g[i] = 1; });
    if (components(g).bigSize !== g.reduce((s2, v) => s2 + (1 - v), 0)) { cells.forEach((i) => { g[i] = 0; }); continue; }
    stairs.push([r, c, 2, 4]);
  }
  const overhead = [];
  for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) if (station.some((p) => inPoly(world(r, c), p))) overhead.push([r, c]);
  for (const [r, c] of overhead) {
    if (r % 5 !== 2 || c % 5 !== 2 || g[r * W + c] || [...Ts, ...Ds].some((q) => inRect({ ...q, r0: q.r0 - 5, h: q.h + 10 }, r, c, 1))) continue;
    g[r * W + c] = 1; if (components(g).bigSize !== g.reduce((s, v) => s + (1 - v), 0)) { g[r * W + c] = 0; continue; }
    piers.push([r, c]); log.piers++;
  }

  // Spawns + sites together: every spawn candidate pair × every pair of 10×10 m open squares 25–45 m apart; keep the
  // combination whose four spawn→site routes are closest to Kiln's, with A and B about as far from the attackers.
  const KILN = Object.fromEntries(Object.entries(routes(SHIPPED.find((m) => m.name === "KILN").rows)).map(([k, v]) => [k, v * S])), idx = (q) => [...Array(N).keys()].filter((i) => inRect(q, (i / W) | 0, i % W));
  const combos = [];
  for (const SPREAD0 of [AREAS[id].siteSpread ?? { dc: 12, dr: 6 }, { dc: 8, dr: 10 }]) {
  const SPREAD = { dc: SPREAD0.dc * S, dr: SPREAD0.dr * S }; // Kiln's spread first; a looser one only if nothing fits
  if (combos.length) break;
  if (SPREAD0.dc < 12) log.spreadRelaxed = true;
  for (const T of Ts) for (const D of Ds) {
    const gs = g.map((v, i) => (v || inRect(T, (i / W) | 0, i % W, 2) || inRect(D, (i / W) | 0, i % W, 2) ? 1 : 0));
    const sq = squares(gs), dA = bfs(g, idx(T)), dD = bfs(g, idx(D)), cands = [];
    for (let i = 0; i < N; i++) if (sq[i] >= 5) { const c = (i % W) - 2, r = ((i / W) | 0) - 2, k = r * W + c;
      if (dA[k] > 0 && dD[k] > 0 && !cands.some((o) => Math.hypot(o.c - c, o.r - r) < 2)) cands.push({ c, r, a: dA[k] * CELL, d: dD[k] * CELL }); }
    for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) { const p = cands[i], q = cands[j], dist = Math.hypot(p.c - q.c, p.r - q.r) * CELL;
      if (dist < 25 + 15 * (S - 1) || dist > 45 + 30 * (S - 1)) continue; // 25–45 m on Kiln's size, 40–75 m at twice it
      // both sites lie ahead of both spawn rooms: bots leaving for a site walk out the front, not along the spawn line
      if ([p, q].some((x) => x.r - 2 < D.r0 + D.h || x.r + 2 > T.r0 - 1)) continue;
      const [sA, sB] = p.c < q.c ? [p, q] : [q, p];
      // Kiln's shape: A on the west, B on the east, side by side in the middle band (not stacked, not in a corner)
      if (sB.c - sA.c < SPREAD.dc || Math.abs(sA.r - sB.r) > SPREAD.dr || [sA, sB].some((x) => x.r < H * 0.2 || x.r > H * 0.72)) continue;
      const pen = Math.abs(sA.a / KILN.atkToA - 1) + Math.abs(sB.a / KILN.atkToB - 1) + Math.abs(sA.d / KILN.defToA - 1) + Math.abs(sB.d / KILN.defToB - 1) + Math.abs(sA.a - sB.a) / ((sA.a + sB.a) / 2)
        + (Math.abs(T.c0 + T.w / 2 - W / 2) + Math.abs(D.c0 + D.w / 2 - W / 2)) / (W / 2) // lobbies near the middle of their edge
        + 2 * (Math.abs(sA.a / sA.d / (KILN.atkToA / KILN.defToA) - 1) + Math.abs(sB.a / sB.d / (KILN.atkToB / KILN.defToB) - 1)); // who gets there first decides plants
      combos.push({ pen, A: sA, B: sB, T, D }); }
  }
  }
  // distinct layouts by pen; variant n = the n-th best (bots pick among the first few)
  const sig = (q) => `${q.T.r0},${q.T.c0},${q.D.r0},${q.D.c0},${Math.round(q.A.r / 3)},${Math.round(q.A.c / 3)},${Math.round(q.B.r / 3)},${Math.round(q.B.c / 3)}`, seen = new Set();
  const layouts = combos.sort((a, b) => a.pen - b.pen).filter((q) => !seen.has(sig(q)) && seen.add(sig(q)));
  const best = layouts[variant];
  if (!best) throw new Error(`${id}: no spawn + site layout ${variant} fits`);
  const { T, D } = best;
  const rows = [...Array(H)].map((_, r) => [...Array(W)].map((_, c) => (g[r * W + c] ? "#" : inRect(T, r, c) ? "T" : inRect(D, r, c) ? "D" : ".")));
  for (const [ch, s] of [["a", best.A], ["b", best.B]]) { const r0 = Math.round(s.r), c0 = Math.round(s.c), q = [[r0, c0]]; rows[r0][c0] = ch;
    for (let i = 0; i < q.length; i++) for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const r = q[i][0] + dr, c = q[i][1] + dc;
      const near = (o) => { for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (rows[r + a]?.[c + b] === o) return true; return false; };
      if (Math.abs(r - r0) <= 4 && Math.abs(c - c0) <= 5 && rows[r][c] === "." && !near(ch === "a" ? "b" : "a")) { rows[r][c] = ch; q.push([r, c]); } } } // ≥ 6 m of plain floor between the sites

  // Cover. A prop fits if its cells and the ring round them are open floor (or site floor for site props), clear of spawns.
  const props = [], free = (r, c, site) => rows[r]?.[c] !== undefined && (rows[r][c] === "." || rows[r][c] === site);
  function place(r, c, kind, horiz, site) {
    const { ch, len } = PROPS[kind], cells = [...Array(len)].map((_, k) => (horiz ? [r, c + k] : [r + k, c]));
    for (const [pr, pc] of cells) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const rr = pr + a, cc = pc + b;
      if (!(free(rr, cc, site ?? ".") || (site && rows[rr]?.[cc] === "."))) return false; if (inRect({ ...T, r0: T.r0 - 5, h: T.h + 5 }, rr, cc, 1) || inRect({ ...D, h: D.h + 5 }, rr, cc, 1)) return false; } // spawn rooms and the lane in front stay clear
    if (site && !cells.every(([pr, pc]) => rows[pr][pc] === site)) return false;
    if (!site && props.some((p) => Math.max(Math.abs(p.cells[0][0] - r), Math.abs(p.cells[0][1] - c)) < 4)) return false;
    const across = ([pr, pc]) => { let n = 1; for (const d of [-1, 1]) for (let k = 1; WALK.has(rows[pr + (horiz ? d * k : 0)]?.[pc + (horiz ? 0 : d * k)]); k++) n++; return n; };
    if (!cells.every((cell) => across(cell) >= 5)) return false; // ≥ 2 cells to walk past on each side
    const before = cells.map(([pr, pc]) => rows[pr][pc]); cells.forEach(([pr, pc]) => { rows[pr][pc] = ch; });
    props.push({ kind, ch, cells, site: site ?? null, was: before });
    return true;
  }
  const runLen = (r, c, dr, dc) => { let n = 0; for (let k = -6; k <= 6; k++) if (WALK.has(rows[r + dr * k]?.[c + dc * k])) n++; return n; };
  for (const site of ["a", "b"]) { const cells = rows.flatMap((row, r) => row.map((ch, c) => (ch === site ? [r, c] : null)).filter(Boolean)).sort((p, q) => rand(`${id}${site}${p}`) - rand(`${id}${site}${q}`));
    let high = 0, low = 0;
    for (const [r, c] of cells) { if (high < 1 && place(r, c, "covered-van", rand(`${id}${r},${c}h`) < 0.5, site)) high++; else if (low < 2 && place(r, c, pick(`${id}${r},${c}`, { sacks: 1, planter: id === "gulshan2" ? 2 : 0 }), true, site)) low++; } }
  // Break open plazas: while the biggest open square (floor or site) is wider than the shipped maps' (20 m), stand a
  // high prop across its middle.
  for (let guard = 0; guard < 40; guard++) {
    const sq = squares(Uint8Array.from(rows.flat(), (ch) => (ch === "." || ch === "a" || ch === "b" ? 0 : 1)));
    let m = 0, end = -1; for (let i = 0; i < N; i++) if (sq[i] > m) { m = sq[i]; end = i; }
    if (m <= (OPEN_MAX[id] ?? 10)) break;
    const r = ((end / W) | 0) - (m >> 1), c = (end % W) - (m >> 1), len = PROPS[BREAKER[id]].len;
    let ok = false;
    for (let d = 0; d <= 3 && !ok; d++) for (const [dr, dc] of [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d]]) {
      const rr = r + dr, cc = c + dc - (len >> 1), ch = rows[rr]?.[cc], site = ch === "a" || ch === "b" ? ch : undefined;
      if (place(rr, cc, BREAKER[id], true, site) || place(rr - (len >> 1), c + dc, BREAKER[id], false, site)) { ok = true; break; }
    }
    if (!ok) break;
  }
  const anchors = rows.flatMap((row, r) => row.map((ch, c) => (ch === "." ? [r, c] : null)).filter(Boolean)).sort((p, q) => rand(`${id}@${p}`) - rand(`${id}@${q}`));
  for (const [r, c] of anchors) { if (props.reduce((s, p) => s + p.cells.length, 0) >= COVER_TARGET * S * S * (COVER_X[id] ?? 1)) break;
    place(r, c, pick(`${id}k${r},${c}`, MIX[id]), runLen(r, c, 0, 1) >= runLen(r, c, 1, 0)); }

  const text = rows.map((r) => r.join(""));
  const flat = text.join("");
  if (components(Uint8Array.from(flat, (ch) => (WALK.has(ch) ? 0 : 1))).bigSize !== [...flat].filter((ch) => WALK.has(ch)).length) throw new Error(`${id}: cover split the map`);

  // Callouts: A/B Main 60 % of the way from the attackers to each site, Mid halfway between the sites, Lobby, and landmarks.
  const cellsOf = (ch) => text.flatMap((row, r) => [...row].map((x, c) => (x === ch ? [r, c] : null)).filter(Boolean));
  const at = (p, f) => p[Math.min(p.length - 1, Math.floor(p.length * f))];
  const callouts = [];
  const add = (name, [r, c]) => { if (r !== undefined && callouts.every(([, cc, rr]) => Math.hypot(cc - c, rr - r) >= 5)) callouts.push([name, c + 0.5, r + 0.5]); };
  add("A Main", at(path(text, cellsOf("T"), cellsOf("a")), 0.6)); add("B Main", at(path(text, cellsOf("T"), cellsOf("b")), 0.6));
  add("Mid", at(path(text, cellsOf("a"), cellsOf("b")), 0.5)); add("Lobby", [T.r0 - 1, T.c0 + (T.w >> 1)]); add("Top", [D.r0 + D.h, D.c0 + (D.w >> 1)]);
  if (piers.length) add("Pillars", piers[piers.length >> 1]);
  for (const p of props.filter((p) => p.kind === "tea-stall" && !p.site)) add("Tea Stall", p.cells[0]);

  return { text, layout: { id, name: NAMES[id], area, cell: CELL, size: [W, H], spawns: { T, D }, sites: { A: best.A, B: best.B }, piers, stairs, viaduct, overhead, props, callouts, log, coverCells: props.reduce((s, p) => s + p.cells.length, 0), coverTarget: Math.round(COVER_TARGET * S * S * (COVER_X[id] ?? 1)) } };
}

function preview(text, layout) {
  const k = 16, IW = W * k, IH = H * k, img = Buffer.alloc(IW * IH * 3);
  const COL = { "#": [45, 48, 56], ".": [215, 213, 203], a: [240, 200, 80], b: [240, 200, 80], T: [220, 110, 100], D: [100, 150, 220], o: [176, 140, 96], O: [120, 84, 52] };
  const pier = new Set(layout.piers.map(([r, c]) => `${r},${c}`));
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const col = pier.has(`${r},${c}`) ? [150, 100, 200] : COL[text[r][c]];
    for (let y = 0; y < k - 1; y++) for (let x = 0; x < k - 1; x++) { const i = ((r * k + y) * IW + c * k + x) * 3; img[i] = col[0]; img[i + 1] = col[1]; img[i + 2] = col[2]; } }
  return png(IW, IH, img);
}

if (VARIANTS) {
  for (const id of ids) {
    const out = [];
    for (let n = 0; n < 24; n++) { try { const { text } = build(id, n); out.push({ n, text, routes: routes(text) }); } catch { break; } }
    writeFileSync(join(root, "maps-src", id, "04-gameplay", "variants.json"), JSON.stringify(out) + "\n");
    console.log(`${id}: ${out.length} variants → run DHAKA_TUNE=1 npx vitest run tune/dhaka.test.ts in packages/game`);
  }
  process.exit(0);
}
const built = {};
for (const id of ids) {
  const { text, layout } = build(id), out = join(root, "maps-src", id, "04-gameplay");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${id}.txt`), text.join("\n") + "\n");
  writeFileSync(join(out, "layout.json"), JSON.stringify(layout, null, 1) + "\n");
  writeFileSync(join(out, "preview.png"), preview(text, layout));
  const ref = Object.fromEntries(SHIPPED.map((m) => [m.name.toLowerCase(), routes(m.rows)])), mine = routes(text);
  const S = scaleOf(id), warn = Object.entries(mine).filter(([k, v]) => !(Math.abs(v / (ref.kiln[k] * S) - 1) <= 0.25)).map(([k, v]) => `${k} ${v} m vs Kiln×${S} ${ref.kiln[k] * S} m`);
  writeFileSync(join(out, "routes.json"), JSON.stringify({ [id]: mine, ...ref, outsideKilnPlusMinus25: warn }, null, 2) + "\n");
  built[id] = { text, layout };
  console.log(`${id}: cover ${layout.coverCells}/${layout.coverTarget} cells in ${layout.props.length} props, ${JSON.stringify(layout.log)}, routes ${JSON.stringify(mine)}${warn.length ? ` ⚠ ${warn.join("; ")}` : ""}`);
}

// The generated block in packages/game/src/maps.ts: every Dhaka map that has a 04-gameplay grid.
const mapsTs = join(root, "packages/game/src/maps.ts"), START = "// ---- Dhaka maps: generated by tools/maps/grid.mjs from maps-src/<id>/04-gameplay. Don't edit by hand. ----";
const all = Object.keys(AREAS).map((id) => { try { return built[id] ?? { text: readFileSync(join(root, "maps-src", id, "04-gameplay", `${id}.txt`), "utf8").trim().split("\n"), layout: JSON.parse(readFileSync(join(root, "maps-src", id, "04-gameplay", "layout.json"), "utf8")) }; } catch { return null; } }).filter(Boolean);
const block = `${START}\n\n${all.map(({ text, layout }) => `/** ${layout.name}: a real ${layout.size[0] * CELL}×${layout.size[1] * CELL} m block (${layout.area.centre.lat}, ${layout.area.centre.lon}, rotated ${layout.area.rotationDeg}°). */\nexport const ${layout.id.toUpperCase()} = \`\n${text.join("\n")}\`;`).join("\n\n")}\n\n/** Minimap callouts for the Dhaka maps: [name, column, row]. */\nexport const DHAKA_CALLOUTS: Record<string, [string, number, number][]> = {\n${all.map(({ layout }) => `  ${layout.id}: ${JSON.stringify(layout.callouts)},`).join("\n")}\n};\n`;
const src = readFileSync(mapsTs, "utf8"), at = src.indexOf(START);
writeFileSync(mapsTs, (at < 0 ? src.trimEnd() + "\n\n" : src.slice(0, at)) + block);
