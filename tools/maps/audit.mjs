// Visual vs collision audit for the Dhaka maps.
//   The grid (04-gameplay/<id>.txt) is what the player collides with; the GLB (06-export/<id>.raw.glb) is what the
//   player sees. This walks every triangle of the model below head height and reports:
//     - furniture: visible geometry standing INSIDE a walkable cell (you walk through it), and
//     - phantom:   a wall cell with no visible wall on its border (you are stopped by air).
// Usage: node tools/maps/audit.mjs [id ...]
import { readFileSync } from "node:fs";

const CELL = 2, BODY = 1.7, INSET = 0.3, STEP = 0.25;
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ["gulshan2", "gulshan2-hd", "mirpur", "mirpur-hd", "uttara", "uttara-hd"];

function parseGlb(path) {
  const buf = readFileSync(path);
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString("utf8"));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  const read = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const n = { 5126: 4, 5123: 2, 5125: 4 }[a.componentType];
    const per = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const out = new Float64Array(a.count * per);
    for (let k = 0; k < out.length; k++) {
      const at = start + k * n;
      out[k] = a.componentType === 5126 ? bin.readFloatLE(at) : a.componentType === 5123 ? bin.readUInt16LE(at) : bin.readUInt32LE(at);
    }
    return { values: out, per, count: a.count };
  };
  const inst = json.scenes[0].extras?.inst ?? {}; // the detailed model's repeated parts, put where they stand
  return json.meshes.flatMap((m) => {
    const p = m.primitives[0], pos = read(p.attributes.POSITION), idx = read(p.indices), at = inst[/^P_(.+)__/.exec(m.name)?.[1]];
    if (!at) return [{ name: m.name, pos, idx }];
    return at.map(([x, y, z, ...R]) => {
      const values = new Float64Array(pos.values.length), P = pos.values;
      for (let k = 0; k < P.length; k += 3) for (let j = 0; j < 3; j++) values[k + j] = [x, y, z][j] + R[j * 3] * P[k] + R[j * 3 + 1] * P[k + 1] + R[j * 3 + 2] * P[k + 2];
      return { name: m.name, pos: { values, per: 3, count: pos.count }, idx };
    });
  });
}

for (const file of ids) {
  const id = file.replace(/-hd$/, "");
  const rows = readFileSync(`maps-src/${id}/04-gameplay/${id}.txt`, "utf8").trim().split("\n");
  const H = rows.length, W = rows[0].length;
  const open = ".abTD"; // the cells the rules call floor (map.ts FLOOR); 'o'/'O' are cover boxes, not floor
  const walk = (r, c) => open.includes(rows[r]?.[c] ?? "#");
  const nearWalk = (r, c) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => walk(r + dr, c + dc));
  // wallSamples[r][c] = points where visible geometry stands in this cell, below head height
  const solid = Array.from({ length: H }, () => Array.from({ length: W }, () => []));
  const blame = new Map(); // what stands in the way, by mesh
  const seen = new Set(); // 0.1 m grid of every wall sample, so a face on a cell border counts for both cells
  const key = (x, z) => Math.round(x * 10) * 1e6 + Math.round(z * 10);
  const meshes = parseGlb(`maps-src/${id}/06-export/${file}.raw.glb`);
  let tris = 0;
  for (const m of meshes) {
    const { values: p, per } = m.pos, idx = m.idx.values;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * per, b = idx[t + 1] * per, c = idx[t + 2] * per;
      const ys = [p[a + 1], p[b + 1], p[c + 1]];
      if (Math.min(...ys) > BODY || Math.max(...ys) < 0.12) continue; // above head or under the foot (litter, drain covers)
      const pts = [[p[a], p[a + 2]], [p[b], p[b + 2]], [p[c], p[c + 2]]];
      // a face with no vertical extent is a floor: skip (the floor is not a wall)
      const flat = ys.every((y) => Math.abs(y - ys[0]) < 1e-4);
      if (flat) continue;
      tris++;
      for (let e = 0; e < 3; e++) {
        const [x0, z0] = pts[e], [x1, z1] = pts[(e + 1) % 3];
        const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / STEP));
        for (let s = 0; s <= n; s++) {
          const x = x0 + ((x1 - x0) * s) / n, z = z0 + ((z1 - z0) * s) / n;
          const r = Math.floor(z / CELL), c = Math.floor(x / CELL);
          if (r < 0 || c < 0 || r >= H || c >= W) continue;
          solid[r][c].push(x, z);
          if (walk(r, c) && Math.min(x - c * CELL, (c + 1) * CELL - x) > INSET && Math.min(z - r * CELL, (r + 1) * CELL - z) > INSET) blame.set(m.name, (blame.get(m.name) ?? 0) + 1);
          seen.add(key(x, z));
        }
      }
    }
  }
  const intruding = [], phantom = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const x0 = c * CELL, z0 = r * CELL;
    const pts = solid[r][c];
    // how deep into the cell do the samples go? (a wall on the cell border is 0 m deep)
    let deep = false;
    for (let i = 0; i < pts.length; i += 2) {
      const dx = Math.min(pts[i] - x0, x0 + CELL - pts[i]), dz = Math.min(pts[i + 1] - z0, z0 + CELL - pts[i + 1]);
      if (dx > INSET && dz > INSET) { deep = true; break; }
    }
    if (walk(r, c)) {
      if (deep) intruding.push([r, c]);
    } else if ("#omO".includes(rows[r][c]) && nearWalk(r, c)) {
      // a wall the player can reach and see the far side of, with no face anywhere on or in it
      let any = false;
      for (let z = z0 - 0.2; z <= z0 + CELL + 0.2 && !any; z += 0.1)
        for (let x = x0 - 0.2; x <= x0 + CELL + 0.2 && !any; x += 0.1) any = seen.has(key(x, z));
      if (!any) phantom.push([r, c]);
    }
  }
  console.log(`\n${id}: ${W}×${H} cells, ${tris} upright triangles below ${BODY} m`);
  console.log(`  geometry inside a walkable cell (walk-through walls): ${intruding.length}${blame.size ? ` (${[...blame].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(", ")})` : ""}`);
  console.log(`  solid cell with no visible geometry (invisible):     ${phantom.length}`);
  const mark = (list, ch) => {
    const g = rows.map((row) => [...row]);
    for (const [r, c] of list) g[r][c] = ch;
    return g;
  };
  const show = (list, ch, name) => {
    if (!list.length) return;
    console.log(`  ${name} cells: ${list.slice(0, 12).map(([r, c]) => `r${r}c${c}`).join(" ")}`);
    const g = mark(list, ch);
    for (const row of g) console.log("   " + row.join(""));
  };
  show(intruding, "!", "walk-through");
  show(phantom, "?", "invisible");
}
