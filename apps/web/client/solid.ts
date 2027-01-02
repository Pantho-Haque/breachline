import * as THREE from "three";
import type { Box, Vec } from "@tokkor/game";

/**
 * What a map model shows, for bullets: a rickshaw is open where its cover box is solid. Its triangles sit in a flat grid
 * of 2 m cells, so a ray only meets the ones along its way.
 */
const CELL = 2;
export class Solid {
  private p: Float32Array;
  private cells = new Map<number, number[]>();
  private stamp: Uint32Array;
  private n = 0;
  readonly normal = new THREE.Vector3(); // of the last cast that met something, facing the ray

  /** `meshes`: static, already in world space (or with a world matrix that is current). */
  constructor(meshes: THREE.Mesh[]) {
    const size = (m: THREE.Mesh) => (m.geometry.index ?? m.geometry.attributes.position!).count, v = new THREE.Vector3();
    const p = (this.p = new Float32Array(meshes.reduce((n, m) => n + size(m) * 3, 0)));
    let at = 0;
    for (const m of meshes) {
      const P = m.geometry.attributes.position!, ix = m.geometry.index, n = size(m);
      for (let k = 0; k < n; k++, at += 3) v.fromBufferAttribute(P, ix ? ix.getX(k) : k).applyMatrix4(m.matrixWorld).toArray(p, at);
    }
    this.stamp = new Uint32Array(p.length / 9);
    for (let t = 0; t < p.length; t += 9) {
      if (Math.max(p[t + 1]!, p[t + 4]!, p[t + 7]!) < 0.03) continue; // the ground: the rules' floor is exact
      const x1 = Math.floor(Math.max(p[t]!, p[t + 3]!, p[t + 6]!) / CELL), z1 = Math.floor(Math.max(p[t + 2]!, p[t + 5]!, p[t + 8]!) / CELL);
      for (let x = Math.floor(Math.min(p[t]!, p[t + 3]!, p[t + 6]!) / CELL); x <= x1; x++) for (let z = Math.floor(Math.min(p[t + 2]!, p[t + 5]!, p[t + 8]!) / CELL); z <= z1; z++) {
        const c = x * 4096 + z, list = this.cells.get(c);
        if (list) list.push(t); else this.cells.set(c, [t]);
      }
    }
  }

  /** The first thing seen along the unit ray between `from` and `to` metres, or null. */
  cast(o: Vec, d: Vec, from: number, to: number): number | null {
    const p = this.p, id = ++this.n;
    let best = to, hit = -1;
    // cell by cell along the ray (flat)
    let x = Math.floor((o.x + d.x * from) / CELL), z = Math.floor((o.z + d.z * from) / CELL);
    const sx = Math.sign(d.x), sz = Math.sign(d.z);
    let tx = sx ? ((x + (sx > 0 ? 1 : 0)) * CELL - o.x) / d.x : Infinity, tz = sz ? ((z + (sz > 0 ? 1 : 0)) * CELL - o.z) / d.z : Infinity;
    for (let at = from; at <= best;) {
      for (const t of this.cells.get(x * 4096 + z) ?? []) {
        if (this.stamp[t / 9] === id) continue;
        this.stamp[t / 9] = id;
        const ux = p[t + 3]! - p[t]!, uy = p[t + 4]! - p[t + 1]!, uz = p[t + 5]! - p[t + 2]!, vx = p[t + 6]! - p[t]!, vy = p[t + 7]! - p[t + 1]!, vz = p[t + 8]! - p[t + 2]!;
        const px = d.y * vz - d.z * vy, py = d.z * vx - d.x * vz, pz = d.x * vy - d.y * vx, det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-12) continue;
        const ox = o.x - p[t]!, oy = o.y - p[t + 1]!, oz = o.z - p[t + 2]!, u = (ox * px + oy * py + oz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = oy * uz - oz * uy, qy = oz * ux - ox * uz, qz = ox * uy - oy * ux, v = (d.x * qx + d.y * qy + d.z * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const w = (vx * qx + vy * qy + vz * qz) / det;
        if (w >= from && w < best) { best = w; hit = t; this.normal.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); }
      }
      if (tx < tz) { at = tx; tx += (CELL * sx) / d.x; x += sx; } else { at = tz; tz += (CELL * sz) / d.z; z += sz; }
      if (at === Infinity) break;
    }
    if (hit < 0) return null;
    this.normal.normalize();
    if (this.normal.x * d.x + this.normal.y * d.y + this.normal.z * d.z > 0) this.normal.negate();
    return best;
  }

  /** Where a ray that enters a piece of cover's box at `t` meets what stands there; null: it passes through a gap. */
  meets(b: Box, o: Vec, d: Vec, t: number): number | null {
    let out = Infinity; // where it leaves the box
    for (const [oo, dd, i] of [[o.x, d.x, 0], [o.y, d.y, 1], [o.z, d.z, 2]] as const) if (Math.abs(dd) > 1e-9) out = Math.min(out, Math.max((b.min[i] - oo) / dd, (b.max[i] - oo) / dd));
    return this.cast(o, d, Math.max(0, t - 0.05), out + 0.05);
  }
}
