// Plant-site signage, built once from the map grid: a big A/B on the wall each site doorway looks at and on the
// outer walls beside it, floor arrows leading in, and a glowing outline round the plantable floor. Two draw calls in all (signs, outline);
// update() only changes the outline's opacity (brighter while you carry the Charge).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CELL, cellAt, type GameMap } from "@breachline/game";

const GOLD = "#ffd04a"; // the minimap's site colour
const COVER = new Set(["o", "m", "O"]);
const WALKABLE = new Set([".", "a", "b", "T", "D"]);

/** Atlas: A | B | arrow (pointing up), gold with a dark outline so it reads on brick, steel or plaster. */
function atlas() {
  const c = document.createElement("canvas");
  c.width = 768; c.height = 256;
  const x = c.getContext("2d")!;
  x.lineJoin = "round";
  x.fillStyle = GOLD;
  x.strokeStyle = "rgba(12,14,18,0.9)";
  x.lineWidth = 16;
  x.font = "900 220px system-ui, sans-serif";
  x.textAlign = "center"; x.textBaseline = "middle";
  ["A", "B"].forEach((l, i) => { x.strokeText(l, 128 + i * 256, 140); x.fillText(l, 128 + i * 256, 140); });
  x.beginPath(); // chevron arrow
  x.moveTo(640, 28); x.lineTo(740, 150); x.lineTo(684, 150); x.lineTo(684, 228); x.lineTo(596, 228); x.lineTo(596, 150); x.lineTo(540, 150); x.closePath();
  x.stroke(); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A quad showing atlas cell `cell`, `size` metres, facing +z (wall) or +y (floor), turned so its top points along `up`. */
function quad(cell: number, size: number, floor: boolean, x: number, y: number, z: number, nx: number, nz: number) {
  const g = new THREE.PlaneGeometry(size, size), uv = g.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (cell + uv.getX(i)) / 3);
  if (floor) g.rotateX(-Math.PI / 2);
  return g.rotateY(Math.atan2(-nx, -nz)).translate(x, y, z);
}

interface Opening { site: "A" | "B"; x: number; z: number; nx: number; nz: number; width: number }

/** Doorways into a site: runs of site-edge cells whose outside neighbour is open floor. n = into the site. */
function openings(map: GameMap): Opening[] {
  const at = (r: number, c: number) => map.rows[r]?.[c] ?? "#";
  const edges = new Map<string, { site: "A" | "B"; r: number; c: number; dr: number; dc: number }[]>();
  for (let r = 0; r < map.h; r++) for (let c = 0; c < map.w; c++) {
    const ch = at(r, c);
    if (ch !== "a" && ch !== "b") continue;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const n = at(r + dr, c + dc);
      if (n === ch || !WALKABLE.has(n)) continue;
      const key = `${dr},${dc},${dr ? r : c}`; // same side, same boundary line
      const list = edges.get(key) ?? [];
      list.push({ site: ch === "a" ? "A" : "B", r, c, dr, dc });
      edges.set(key, list);
    }
  }
  const out: Opening[] = [];
  for (const list of edges.values()) {
    const along = (e: (typeof list)[number]) => (e.dr ? e.c : e.r);
    list.sort((a, b) => along(a) - along(b));
    let run = [list[0]!];
    const flush = () => {
      const e = run[0]!, mid = (along(run[0]!) + along(run.at(-1)!) + 1) / 2;
      const line = e.dr ? (e.dr < 0 ? e.r : e.r + 1) : (e.dc < 0 ? e.c : e.c + 1);
      out.push({ site: e.site, x: (e.dr ? mid : line) * CELL, z: (e.dr ? line : mid) * CELL, nx: -e.dc, nz: -e.dr, width: run.length * CELL });
    };
    for (const e of list.slice(1)) {
      if (along(e) === along(run.at(-1)!) + 1 && e.site === run[0]!.site) run.push(e);
      else { flush(); run = [e]; }
    }
    flush();
  }
  return out;
}

const solid = (map: GameMap, x: number, z: number) => cellAt(map, x, z) === "#";

/** Where a big letter goes for a doorway: on the first wall straight ahead, shifted sideways until 3 m of it is flat. */
function wallSpot(map: GameMap, o: Opening): { x: number; z: number } | null {
  const tx = -o.nz, tz = o.nx; // along the wall
  for (let d = 0.5; d < 44; d += 0.25) {
    const px = o.x + o.nx * d, pz = o.z + o.nz * d;
    if (!solid(map, px, pz)) continue;
    // the face of the wall cell we hit, a hair in front of it
    const fx = o.nx ? (o.nx > 0 ? Math.floor(px / CELL) * CELL : (Math.floor(px / CELL) + 1) * CELL) - o.nx * 0.17 : px;
    const fz = o.nz ? (o.nz > 0 ? Math.floor(pz / CELL) * CELL : (Math.floor(pz / CELL) + 1) * CELL) - o.nz * 0.17 : pz;
    for (const s of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      const cx = fx + tx * s, cz = fz + tz * s;
      const flat = [-1.5, 0, 1.5].every((k) => {
        const wx = cx + tx * k, wz = cz + tz * k;
        return solid(map, wx + o.nx * 0.3, wz + o.nz * 0.3) && !solid(map, wx - o.nx * 0.3, wz - o.nz * 0.3);
      });
      if (flat) return { x: cx, z: cz };
    }
    return null;
  }
  return null;
}

/** Outside a doorway: the wall faces either side of it that look out at the approach (one per side at most). */
function entrySpots(map: GameMap, o: Opening): { x: number; z: number }[] {
  const tx = -o.nz, tz = o.nx, out: { x: number; z: number }[] = [];
  for (const s of [1, -1]) {
    const qx = o.x + tx * s * (o.width / 2 + 1.9), qz = o.z + tz * s * (o.width / 2 + 1.9);
    let inWall = false;
    for (let d = 0.25; d < 8; d += 0.25) { // march out of the site until we leave the wall beside the doorway
      const px = qx - o.nx * d, pz = qz - o.nz * d, hit = solid(map, px, pz);
      if (hit) { inWall = true; continue; }
      if (!inWall) continue;
      // crossed the wall's outer face: it lies on the cell edge just behind us
      const bx = o.nx ? Math.round((px + o.nx * 0.125) / CELL) * CELL - o.nx * 0.17 : px;
      const bz = o.nz ? Math.round((pz + o.nz * 0.125) / CELL) * CELL - o.nz * 0.17 : pz;
      const flat = [-1.4, 0, 1.4].every((k) => {
        const wx = bx + tx * k, wz = bz + tz * k;
        return solid(map, wx + o.nx * 0.3, wz + o.nz * 0.3) && !solid(map, wx - o.nx * 0.3, wz - o.nz * 0.3);
      });
      if (flat) out.push({ x: bx, z: bz });
      break;
    }
  }
  return out;
}

interface Mark { site: "A" | "B"; x: number; z: number; nx: number; nz: number }

/** Big maps: way-markers on the floor, a letter and an arrow every ~18 m along the walk from each spawn to each site. */
export function wayMarks(map: GameMap): Mark[] {
  const out: Mark[] = [], open = (r: number, c: number) => WALKABLE.has(map.rows[r]?.[c] ?? "#");
  if (map.w < 60) return out;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  // walking close to a wall costs more, so the marks lie in the middle of the street
  const cost = (r: number, c: number) => (dirs.some(([a, b]) => !open(r + a, c + b)) ? 4 : dirs.some(([a, b]) => !open(r + 2 * a, c + 2 * b)) ? 2 : 1);
  for (const site of ["A", "B"] as const) {
    const s = map.sites[site], dist = new Map<number, number>(), queue: number[] = [];
    for (let r = s.z0 / CELL; r < s.z1 / CELL; r++) for (let c = s.x0 / CELL; c < s.x1 / CELL; c++) if (open(r, c)) { dist.set(r * map.w + c, 0); queue.push(r * map.w + c); }
    for (let i = 0; i < queue.length; i++) { // ponytail: label-correcting search over ~2000 cells, once per load
      const k = queue[i]!, r = Math.floor(k / map.w), c = k % map.w;
      for (const [a, b] of dirs) {
        if (!open(r + a, c + b)) continue;
        const n = (r + a) * map.w + c + b, d = dist.get(k)! + cost(r + a, c + b);
        if (d < (dist.get(n) ?? Infinity)) { dist.set(n, d); queue.push(n); }
      }
    }
    for (const z of ["atk", "def"] as const) {
      const sp = map.spawnZone[z], path: [number, number][] = [];
      let r = Math.floor((sp.z0 + sp.z1) / 2 / CELL), c = Math.floor((sp.x0 + sp.x1) / 2 / CELL);
      while ((dist.get(r * map.w + c) ?? 0) > 0) {
        path.push([r, c]);
        const [a, b] = dirs.reduce((m, d) => ((dist.get((r + d[0]) * map.w + c + d[1]) ?? Infinity) < (dist.get((r + m[0]) * map.w + c + m[1]) ?? Infinity) ? d : m));
        r += a; c += b;
      }
      for (let i = 5; i < path.length - 4; i += 9) {
        const [r0, c0] = path[i]!, [r1, c1] = path[Math.min(path.length - 1, i + 3)]!;
        const alongX = Math.abs(c1 - c0) > Math.abs(r1 - r0);
        const nx = alongX ? Math.sign(c1 - c0) : 0, nz = alongX ? 0 : Math.sign(r1 - r0);
        // where both routes share a street, A keeps left and B right
        const side = site === "A" ? -1 : 1, x = (c0 + 0.5) * CELL - nz * side * 1.2, zz = (r0 + 0.5) * CELL + nx * side * 1.2;
        if (!out.some((m) => Math.hypot(m.x - x, m.z - zz) < (m.site === site ? 9 : 1.8))) out.push({ site, x, z: zz, nx, nz });
      }
    }
  }
  return out;
}

export interface SiteSigns { update(carrying: boolean, dt: number): void; hide(): void }

export function siteSigns(scene: THREE.Scene, map: GameMap): SiteSigns {
  const signs: THREE.BufferGeometry[] = [], placed: { site: string; x: number; z: number }[] = [];
  for (const o of openings(map)) {
    const cell = o.site === "A" ? 0 : 1;
    // floor: an arrow at the doorway pointing in, the letter just outside it
    const walk = (d: number) => WALKABLE.has(cellAt(map, o.x - o.nx * d, o.z - o.nz * d));
    if (walk(1.4)) signs.push(quad(2, 1.4, true, o.x - o.nx * 1.4, 0.025, o.z - o.nz * 1.4, o.nx, o.nz));
    if (walk(3.2) && o.width >= 4) signs.push(quad(cell, 1.8, true, o.x - o.nx * 3.3, 0.025, o.z - o.nz * 3.3, o.nx, o.nz));
    // wall: the big letter the doorway looks at (one per wall)
    const w = wallSpot(map, o);
    if (w && !placed.some((p) => p.site === o.site && Math.hypot(p.x - w.x, p.z - w.z) < 5)) {
      placed.push({ site: o.site, ...w });
      signs.push(quad(cell, 3.6, false, w.x, 3, w.z, o.nx, o.nz)); // high enough to clear 2.2 m cover in front
    }
    // and beside the doorway, facing the people walking up to it
    for (const e of entrySpots(map, o)) {
      if (placed.some((p) => p.site === o.site && Math.hypot(p.x - e.x, p.z - e.z) < 4)) continue;
      placed.push({ site: o.site, ...e });
      signs.push(quad(cell, 2.6, false, e.x, 2.6, e.z, o.nx, o.nz));
    }
  }
  for (const m of wayMarks(map)) {
    signs.push(quad(m.site === "A" ? 0 : 1, 1.5, true, m.x, 0.025, m.z, m.nx, m.nz));
    signs.push(quad(2, 1.1, true, m.x + m.nx * 1.5, 0.025, m.z + m.nz * 1.5, m.nx, m.nz));
  }
  const signMat = new THREE.MeshBasicMaterial({ map: atlas(), transparent: true, alphaTest: 0.05, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const signMesh = new THREE.Mesh(mergeGeometries(signs), signMat);
  signMesh.matrixAutoUpdate = false;
  signMesh.renderOrder = 1;
  scene.add(signMesh);
  signs.forEach((g) => g.dispose());

  // Outline: a strip on the floor along every plantable edge (not round cover inside the site), plus a low fading
  // curtain above it so the zone reads at a glance. Vertex alpha does the fade.
  const strips: THREE.BufferGeometry[] = [];
  const strip = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
    const w = 0.14, h = 0.45, i = 0.06; // strip width, curtain height, inset from the edge
    const ox = nx * i, oz = nz * i, wx = nx * w, wz = nz * w;
    const p = [x0 + ox, 0.03, z0 + oz, x1 + ox, 0.03, z1 + oz, x1 + ox + wx, 0.03, z1 + oz + wz, x0 + ox + wx, 0.03, z0 + oz + wz,
      x0 + ox, 0.03, z0 + oz, x1 + ox, 0.03, z1 + oz, x1 + ox, h, z1 + oz, x0 + ox, h, z0 + oz];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    // one RGBA per vertex (8): the floor strip solid, the curtain's foot at 0.55, its top clear
    g.setAttribute("color", new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.55, 1, 1, 1, 0.55, 1, 1, 1, 0, 1, 1, 1, 0], 4));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    strips.push(g);
  };
  const at = (r: number, c: number) => map.rows[r]?.[c] ?? "#";
  for (let r = 0; r < map.h; r++) for (let c = 0; c < map.w; c++) {
    const ch = at(r, c);
    if (ch !== "a" && ch !== "b") continue;
    const x0 = c * CELL, z0 = r * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
    const out = (n: string) => n !== ch && !COVER.has(n);
    if (out(at(r - 1, c))) strip(x0, z0, x1, z0, 0, 1);
    if (out(at(r + 1, c))) strip(x0, z1, x1, z1, 0, -1);
    if (out(at(r, c - 1))) strip(x0, z0, x0, z1, 1, 0);
    if (out(at(r, c + 1))) strip(x1, z0, x1, z1, -1, 0);
  }
  const lineMat = new THREE.MeshBasicMaterial({ color: GOLD, vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false });
  const lines = new THREE.Mesh(mergeGeometries(strips), lineMat);
  lines.matrixAutoUpdate = false;
  scene.add(lines);
  strips.forEach((g) => g.dispose());

  let t = 0, level = 0.4;
  return {
    hide() { signMesh.visible = lines.visible = false; }, // deathmatch: nothing to plant
    update(carrying, dt) {
      t += dt;
      const want = carrying ? 0.8 + 0.2 * Math.sin(t * 4) : 0.4;
      level += (want - level) * Math.min(1, dt * 6);
      if (Math.abs(lineMat.opacity - level) > 0.005) lineMat.opacity = level;
    },
  };
}
