// Step 3: find the most playable 80×60 m windows (a 40×30 grid of 2 m cells) in each area.
// Slides a window over maps-src/<id>/02-clean (every 8 m / 10°, then refines the best ones by 4 m / 5°), scores it
// against the shipped maps (Kiln, Driftyard, Saltworks, read from packages/game), and writes the best 3 to
// maps-src/<id>/00-search/{candidates.json, cand-N.png}.
// Usage: node tools/maps/search.mjs [id ...]
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url).pathname;
const AREAS = JSON.parse(readFileSync(join(root, "tools/maps/areas.json"), "utf8"));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(AREAS);
const CELL = 2;
let W = 40, H = 30, N = W * H; // the shipped maps' grid; setGrid() switches to a map's own size (areas.json sizeM)
/** Grid size in cells for everything below (live bindings: importers see the change). */
function setGrid(w, h) { W = w; H = h; N = w * h; }
const L = { metro: 1, major: 2, road: 4, park: 8, landmark: 16 };

// ---------- grid metrics (shared by the shipped maps and the candidates) ----------
function components(g) { // 4-connected walkable regions; returns label array and the largest label
  const lab = new Int32Array(N).fill(-1), sizes = [];
  for (let s = 0; s < N; s++) if (!g[s] && lab[s] < 0) {
    const q = [s]; lab[s] = sizes.length; let n = 0;
    while (q.length) { const i = q.pop(); n++; const c = i % W, r = (i / W) | 0;
      for (const j of [c > 0 ? i - 1 : -1, c < W - 1 ? i + 1 : -1, r > 0 ? i - W : -1, r < H - 1 ? i + W : -1]) if (j >= 0 && !g[j] && lab[j] < 0) { lab[j] = lab[s]; q.push(j); } }
    sizes.push(n);
  }
  const big = sizes.indexOf(Math.max(...sizes, 0));
  return { lab, big, bigSize: sizes[big] ?? 0 };
}
function bfs(g, starts) {
  const d = new Int32Array(N).fill(-1), q = [];
  for (const s of starts) if (!g[s]) { d[s] = 0; q.push(s); }
  for (let h = 0; h < q.length; h++) { const i = q[h], c = i % W, r = (i / W) | 0;
    for (const j of [c > 0 ? i - 1 : -1, c < W - 1 ? i + 1 : -1, r > 0 ? i - W : -1, r < H - 1 ? i + W : -1]) if (j >= 0 && !g[j] && d[j] < 0) { d[j] = d[i] + 1; q.push(j); } }
  return d;
}
function squares(g) { // sq[i] = side of the largest open square whose bottom-right corner is i
  const sq = new Int32Array(N);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const i = r * W + c; if (g[i]) continue;
    sq[i] = r && c ? 1 + Math.min(sq[i - 1], sq[i - W], sq[i - W - 1]) : 1; }
  return sq;
}
function lanes(g) { // median number of separate walkable runs across the middle rows (routes running top↔bottom)
  const runs = [];
  for (let r = Math.round(H * 0.3); r <= Math.round(H * 0.67); r++) { let n = 0; for (let c = 0; c < W; c++) if (!g[r * W + c] && (c === 0 || g[r * W + c - 1])) n++; runs.push(n); }
  return runs.sort((a, b) => a - b)[runs.length >> 1];
}
function junctions(g) { // clusters of cells with ≥3 corridor arms of ≥6 m that aren't inside an open plaza
  const open = (c, r) => c >= 0 && r >= 0 && c < W && r < H && !g[r * W + c];
  const arm = (c, r, dc, dr) => { for (let k = 1; k <= 3; k++) if (!open(c + dc * k, r + dr * k)) return false; return true; };
  const j = new Uint8Array(N);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { if (!open(c, r)) continue;
    let o = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) o += open(c + a, r + b) ? 1 : 0;
    if (o < 22 && [arm(c, r, 1, 0), arm(c, r, -1, 0), arm(c, r, 0, 1), arm(c, r, 0, -1)].filter(Boolean).length >= 3) j[r * W + c] = 1; }
  let n = 0; const seen = new Uint8Array(N);
  for (let s = 0; s < N; s++) if (j[s] && !seen[s]) { n++; const q = [s]; seen[s] = 1;
    while (q.length) { const i = q.pop(), c = i % W, r = (i / W) | 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const cc = c + a, rr = r + b, k = rr * W + cc; if (cc >= 0 && rr >= 0 && cc < W && rr < H && j[k] && !seen[k]) { seen[k] = 1; q.push(k); } } } }
  return n;
}
const band = (g, r0, r1) => { const s = []; for (let r = r0; r <= r1; r++) for (let c = 0; c < W; c++) if (!g[r * W + c]) s.push(r * W + c); return s; };

// ---------- reference: the shipped maps ----------
function shipped() {
  const src = readFileSync(join(root, "packages/game/src/map.ts"), "utf8") + readFileSync(join(root, "packages/game/src/maps.ts"), "utf8");
  return [...src.matchAll(/export const (\w+) = `\n([\s\S]*?)`;/g)].filter(([, name]) => ["KILN", "DRIFTYARD", "SALTWORKS"].includes(name)).map(([, name, text]) => {
    const rows = text.trim().split("\n"); const w = rows[0].length, h = rows.length;
    // crop/pad to 40×30 so every metric reads the same grid size (Saltworks is 42 wide: drop its outer columns)
    const off = (w - W) >> 1, g = new Uint8Array(N), cells = { a: [], b: [], T: [], D: [] };
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const ch = rows[r]?.[c + off] ?? "#"; g[r * W + c] = ch === "#" ? 1 : 0; if (cells[ch]) cells[ch].push(r * W + c); }
    const mid = (l) => l.reduce((s, i) => [s[0] + (i % W), s[1] + ((i / W) | 0)], [0, 0]).map((v) => Math.round(v / l.length));
    const dA = bfs(g, cells.T), dD = bfs(g, cells.D);
    const ratio = ["a", "b"].map((k) => { const [c, r] = mid(cells[k]); return dA[r * W + c] / dD[r * W + c]; });
    const sq = squares(g);
    return { name, walk: g.reduce((s, v) => s + (1 - v), 0) / N, maxSq: Math.max(...sq), lanes: lanes(g), junctions: junctions(g), ratio };
  });
}
const REF = shipped();
const avg = (k) => REF.reduce((s, m) => s + m[k], 0) / REF.length;
const REF_WALK = avg("walk"), REF_MAXSQ = Math.max(...REF.map((m) => m.maxSq)), REF_RATIO = REF.flatMap((m) => m.ratio).reduce((a, b) => a + b) / (REF.length * 2);

// ---------- rasters of the area (1 px = 1 m) ----------
function rasterise(id) {
  const A = AREAS[id], R = A.radius, S = 2 * R, dir = join(root, "maps-src", id, "02-clean");
  const read = (f) => JSON.parse(readFileSync(join(dir, f), "utf8")).features;
  const blds = read("buildings.geojson"), roads = read("roads.geojson"), props = read("props.geojson");
  const bid = new Int32Array(S * S), mark = new Uint8Array(S * S); // bid: building index + 1, or -1 for water
  const fill = (ring, put) => {
    const zs = ring.map((p) => p[1]); const z0 = Math.max(0, Math.floor(Math.min(...zs) + R)), z1 = Math.min(S - 1, Math.ceil(Math.max(...zs) + R));
    for (let pz = z0; pz <= z1; pz++) { const z = pz - R + 0.5, xs = [];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[j], [bx, bz] = ring[i]; if ((az > z) !== (bz > z)) xs.push(ax + ((z - az) * (bx - ax)) / (bz - az)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let px = Math.max(0, Math.ceil(xs[k] + R - 0.5)); px <= Math.min(S - 1, Math.floor(xs[k + 1] + R - 0.5)); px++) put(pz * S + px); }
  };
  const stroke = (line, w, bit) => { const r = w / 2, rr = Math.ceil(r);
    for (let i = 1; i < line.length; i++) { const [ax, az] = line[i - 1], [bx, bz] = line[i], len = Math.hypot(bx - ax, bz - az);
      for (let t = 0; t <= len; t += 1) { const x = ax + ((bx - ax) * t) / (len || 1) + R, z = az + ((bz - az) * t) / (len || 1) + R;
        for (let a = -rr; a <= rr; a++) for (let b = -rr; b <= rr; b++) { if (a * a + b * b > r * r) continue; const px = Math.floor(x + a), pz = Math.floor(z + b); if (px >= 0 && pz >= 0 && px < S && pz < S) mark[pz * S + px] |= bit; } } } };
  for (const f of props) if (f.geometry.type === "Polygon") {
    const k = f.properties.kind;
    if (k === "water") fill(f.geometry.coordinates[0], (i) => { bid[i] = -1; });
    else if (k === "park") fill(f.geometry.coordinates[0], (i) => { mark[i] |= L.park; });
    else if (k === "station") fill(f.geometry.coordinates[0], (i) => { mark[i] |= L.landmark; });
  }
  for (const f of roads) { const p = f.properties;
    if (p.kind === "rail" && p.bridge) stroke(f.geometry.coordinates, 9, L.metro);
    if (p.kind === "road") stroke(f.geometry.coordinates, p.width, ["trunk", "primary", "secondary"].includes(p.class) ? L.road | L.major : L.road); }
  const meta = blds.map((f, i) => {
    const ring = f.geometry.coordinates[0], use = f.properties.use;
    // the metro station is elevated: the road runs under it (piers come in step 4), so it marks but doesn't block
    fill(ring, (k) => { if (use !== "metro") bid[k] = i + 1; if (["market", "mosque", "metro"].includes(use)) mark[k] |= L.landmark | (use === "metro" ? L.metro : 0); });
    let best = 0, ang = 0; // dominant wall direction (mod 90°) = its longest edge
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) { const dx = ring[a][0] - ring[b][0], dz = ring[a][1] - ring[b][1], l = Math.hypot(dx, dz); if (l > best) { best = l; ang = ((Math.atan2(dz, dx) * 180) / Math.PI + 360) % 90; } }
    return { use, ang, area: f.properties.area };
  });
  return { A, R, S, bid, mark, meta };
}

// ---------- evaluate one window ----------
function sampleGrid(ras, cx, cz, deg, full) {
  const { R, S, bid } = ras, c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  const g = new Uint8Array(N), seen = full ? new Set() : null;
  const at = (u, v) => { const px = Math.floor(cx + u * c - v * s + R), pz = Math.floor(cz + u * s + v * c + R); return px < 0 || pz < 0 || px >= S || pz >= S ? -2 : bid[pz * S + px]; };
  for (let r = 0; r < H; r++) for (let col = 0; col < W; col++) {
    const u = (col + 0.5) * CELL - (W * CELL) / 2, v = (r + 0.5) * CELL - (H * CELL) / 2;
    if (!full) { g[r * W + col] = at(u, v) ? 1 : 0; continue; }
    let n = 0; for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) { const k = at(u + a, v + b); if (k) { n++; if (k > 0) seen.add(k - 1); } }
    g[r * W + col] = n >= 2 ? 1 : 0;
  }
  return { g, seen };
}
function marksIn(ras, cx, cz, deg) {
  const { R, S, mark } = ras, c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), n = { metro: 0, metroInner: 0, major: 0, landmark: 0 };
  for (let v = 1 - H; v < H; v += 2) for (let u = 1 - W; u < W; u += 2) { const px = Math.floor(cx + u * c - v * s + R), pz = Math.floor(cz + u * s + v * c + R);
    if (px < 0 || pz < 0 || px >= S || pz >= S) continue; const m = mark[pz * S + px]; if (m & L.metro) { n.metro++; if (Math.abs(u) <= W * 0.7 && Math.abs(v) <= H * 0.6) n.metroInner++; } if (m & L.major) n.major++; if (m & L.landmark) n.landmark++; }
  return n;
}
function evaluate(ras, cx, cz, deg) {
  const { g: g0, seen } = sampleGrid(ras, cx, cz, deg, true);
  const walk0 = g0.reduce((s, v) => s + (1 - v), 0);
  const { lab, big, bigSize } = components(g0);
  if (!walk0 || bigSize / walk0 < 0.85) return null;
  const g = g0.map((v, i) => (v || lab[i] !== big ? 1 : 0));
  const walk = bigSize / N;
  const atk = band(g, H - 3, H - 1), def = band(g, 0, 2);
  if (atk.length < 12 || def.length < 12) return null;
  const sq = squares(g), maxSq = Math.max(...sq);
  if (maxSq * CELL > (ras.A.maxOpenSquareM ?? (REF_MAXSQ + 2) * CELL)) return null;
  const ln = lanes(g); if (ln < 3) return null;
  const jn = junctions(g); if (jn < 2) return null;
  // site pairs: 12×12 m open squares, centre rows 6..23, 25–45 m apart; balanced routes like the shipped maps
  const dA = bfs(g, atk), dD = bfs(g, def), cands = [];
  for (let i = 0; i < N; i++) if (sq[i] >= 6) { const c = (i % W) - 2.5, r = ((i / W) | 0) - 2.5, k = Math.round(r) * W + Math.round(c);
    if (r >= 6 && r <= 23 && dA[k] > 0 && dD[k] > 0 && !cands.some((o) => Math.hypot(o.c - c, o.r - r) < 3)) cands.push({ c, r, a: dA[k], d: dD[k] }); }
  let best = null;
  for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) {
    const p = cands[i], q = cands[j], dist = Math.hypot(p.c - q.c, p.r - q.r) * CELL;
    if (dist < 25 || dist > 45) continue;
    const pen = Math.abs(p.a / p.d - REF_RATIO) + Math.abs(q.a / q.d - REF_RATIO) + Math.abs(p.a - q.a) / ((p.a + q.a) / 2);
    if (!best || pen < best.pen) best = { pen, A: p, B: q, dist };
  }
  if (!best) return null;
  let wsum = 0, err = 0; const r90 = ((deg % 90) + 90) % 90;
  for (const k of seen) { const m = ras.meta[k], d = Math.abs(m.ang - r90), e = Math.min(d, 90 - d); err += e * m.area; wsum += m.area; }
  const align = wsum ? err / wsum : 45, mk = marksIn(ras, cx, cz, deg);
  if (ras.A.requireMetro && mk.metroInner < 30) return null; // the viaduct crosses the middle of the window, not an edge
  const score = Math.min(seen.size, 60) / 60 + 0.5 * Math.min(ln, 5) / 5 + 0.5 * Math.min(jn, 5) / 5 - align / 45 - 1.5 * Math.abs(walk - REF_WALK) - 0.3 * best.pen
    + (mk.metro ? 0.4 : 0) + (mk.major ? 0.2 : 0) + (mk.landmark ? 0.2 : 0);
  return { cx, cz, deg, score, g, sites: best, metrics: { buildings: seen.size, walk: +walk.toFixed(3), lanes: ln, junctions: jn, maxOpenSquareM: maxSq * CELL, alignErrDeg: +align.toFixed(1), siteGapM: +best.dist.toFixed(1), metro: mk.metro > 0, majorRoad: mk.major > 0, landmark: mk.landmark > 0 } };
}

// ---------- PNG ----------
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc32(Buffer.concat([Buffer.from(t), d])), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const USE_RGB = { apartment: [196, 160, 128], mixed: [214, 132, 92], "office-glass": [96, 150, 196], market: [200, 90, 90], mosque: [120, 190, 130], school: [190, 170, 90], "tin-shed": [140, 130, 120], "under-construction": [150, 150, 150], metro: [170, 120, 200] };
function preview(ras, w) {
  const IW = 960, IH = 480, img = Buffer.alloc(IW * IH * 3, 24);
  const put = (x, y, [r, g, b]) => { if (x < 0 || y < 0 || x >= IW || y >= IH) return; const k = (y * IW + x) * 3; img[k] = r; img[k + 1] = g; img[k + 2] = b; };
  const { R, S, bid, mark, meta } = ras, c = Math.cos((w.deg * Math.PI) / 180), s = Math.sin((w.deg * Math.PI) / 180);
  for (let y = 0; y < 480; y++) for (let x = 0; x < 480; x++) { // context: 240 m around the window, in the window's frame, 2 px/m
    const u = (x - 240) / 2, v = (y - 240) / 2, px = Math.floor(w.cx + u * c - v * s + R), pz = Math.floor(w.cz + u * s + v * c + R);
    if (px < 0 || pz < 0 || px >= S || pz >= S) continue;
    const k = bid[pz * S + px], m = mark[pz * S + px];
    let col = m & L.metro ? [120, 80, 170] : k > 0 ? USE_RGB[meta[k - 1].use] ?? [180, 180, 180] : k < 0 ? [60, 110, 170] : m & L.major ? [110, 110, 115] : m & L.road ? [150, 150, 150] : m & L.park ? [90, 140, 80] : [205, 200, 185];
    if (m & L.metro && k > 0) col = col.map((v2) => v2 - 30);
    if ((Math.abs(Math.abs(u) - 40) < 0.6 && Math.abs(v) <= 30) || (Math.abs(Math.abs(v) - 30) < 0.6 && Math.abs(u) <= 40)) col = [255, 210, 60];
    put(x, y, col);
  }
  const ox = 480, oy = 60, k = 12, sA = w.sites.A, sB = w.sites.B; // the game grid, 12 px per cell
  for (let r = 0; r < H; r++) for (let col = 0; col < W; col++) {
    const inSite = (st) => Math.abs(col - st.c) <= 3 && Math.abs(r - st.r) <= 3;
    const v = w.g[r * W + col] ? [45, 48, 56] : inSite(sA) || inSite(sB) ? [240, 200, 80] : r >= H - 3 ? [220, 110, 100] : r <= 2 ? [100, 150, 220] : [215, 215, 205];
    for (let y = 0; y < k - 1; y++) for (let x = 0; x < k - 1; x++) put(ox + col * k + x, oy + r * k + y, v);
  }
  return png(IW, IH, img);
}

// ---------- search ----------
export { AREAS, W, H, N, CELL, setGrid, L, REF, REF_RATIO, components, bfs, squares, band, rasterise, sampleGrid, png, USE_RGB };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
console.log(`reference (shipped maps): walk ${REF_WALK.toFixed(2)}, max open square ${REF_MAXSQ * CELL} m, atk/def route ratio ${REF_RATIO.toFixed(2)}`, REF.map((m) => `${m.name}: lanes ${m.lanes}, junctions ${m.junctions}`).join("; "));
for (const id of ids) {
  const t0 = Date.now(), ras = rasterise(id), sr = ras.A.searchRadius, coarse = [];
  for (let cz = -sr; cz <= sr; cz += 8) for (let cx = -sr; cx <= sr; cx += 8) { if (cx * cx + cz * cz > sr * sr) continue;
    for (let deg = 0; deg < 180; deg += 10) { const { g } = sampleGrid(ras, cx, cz, deg, false); const wf = g.reduce((s, v) => s + (1 - v), 0) / N;
      if (Math.abs(wf - REF_WALK) < 0.15) { const e = evaluate(ras, cx, cz, deg); if (e) coarse.push(e); } } }
  coarse.sort((a, b) => b.score - a.score);
  const refined = coarse.slice(0, 60).map((e) => { let best = e;
    for (let dz = -4; dz <= 4; dz += 4) for (let dx = -4; dx <= 4; dx += 4) for (let dd = -5; dd <= 5; dd += 5) { const r = evaluate(ras, e.cx + dx, e.cz + dz, (e.deg + dd + 180) % 180); if (r && r.score > best.score) best = r; }
    return best; }).sort((a, b) => b.score - a.score);
  const top = [];
  for (const e of refined) if (top.length < 3 && top.every((o) => Math.hypot(o.cx - e.cx, o.cz - e.cz) > 70)) top.push(e);
  const out = join(root, "maps-src", id, "00-search"); mkdirSync(out, { recursive: true });
  const K = 111320 * Math.cos((ras.A.lat * Math.PI) / 180);
  const cands = top.map((e, i) => {
    writeFileSync(join(out, `cand-${i + 1}.png`), preview(ras, e));
    const rows = []; for (let r = 0; r < H; r++) { let line = ""; for (let c = 0; c < W; c++) line += e.g[r * W + c] ? "#" : "."; rows.push(line); }
    return { n: i + 1, score: +e.score.toFixed(3), centre: { x: e.cx, z: e.cz, lat: +(ras.A.lat - e.cz / 110574).toFixed(6), lon: +(ras.A.lon + e.cx / K).toFixed(6) }, rotationDeg: e.deg,
      sites: { A: { col: e.sites.A.c, row: e.sites.A.r }, B: { col: e.sites.B.c, row: e.sites.B.r } }, metrics: e.metrics, grid: rows };
  });
  writeFileSync(join(out, "candidates.json"), JSON.stringify({ reference: { walk: +REF_WALK.toFixed(3), maxOpenSquareM: REF_MAXSQ * CELL, routeRatio: +REF_RATIO.toFixed(2), maps: REF }, windowsScored: coarse.length, candidates: cands }, null, 2) + "\n");
  console.log(`${id}: ${coarse.length} playable windows in ${((Date.now() - t0) / 1000).toFixed(1)} s; top: ${cands.map((c) => `#${c.n} ${c.score} (${c.metrics.buildings} bldg, lanes ${c.metrics.lanes}, jn ${c.metrics.junctions}, align ${c.metrics.alignErrDeg}°${c.metrics.metro ? ", metro" : ""}${c.metrics.landmark ? ", landmark" : ""})`).join(" | ")}`);
}
}
