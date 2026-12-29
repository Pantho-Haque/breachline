import * as THREE from "three";
import type { Vec } from "@tokkor/game";

/**
 * The body a shot is tested against: the drawn one, triangle by triangle. Each bone first gets the hull (13 slab
 * directions) of the skin that moves with it, in the bone's own space; only a ray through a hull pays for posing the skin.
 */
const S = Math.SQRT1_2, T = 1 / Math.sqrt(3);
const DIRS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [T, T, T], [T, T, -T], [T, -T, T], [-T, T, T], [S, S, 0], [S, -S, 0], [S, 0, S], [S, 0, -S], [0, S, S], [0, S, -S]] as const;
const N = DIRS.length;
export type Part = 0 | 1 | 2; // head, body, legs
interface Piece { bone: THREE.Object3D; lo: Float32Array; hi: Float32Array }
interface Skin { mesh: THREE.SkinnedMesh; data: Data; at: Float32Array | null } // at: posed vertices, world space
export interface Body { pieces: Piece[]; skins: Skin[]; frame: number }

const partOf = (bone: THREE.Object3D | null): Part => {
  for (let b = bone; b; b = b.parent) { if (/Head$/.test(b.name)) return 0; if (/(UpLeg|Leg|Foot)$/.test(b.name)) return 2; }
  return 1;
};

/** Per geometry: every hero is measured once, however many avatars wear it. Plain copies of the attributes: reading them through their getters took most of a hit's time. */
interface Data { p: Float32Array; bone: Uint16Array; weight: Float32Array; hulls: Map<number, [Float32Array, Float32Array]> }
const measured = new WeakMap<THREE.BufferGeometry, Data>();

function measure(mesh: THREE.SkinnedMesh): Data {
  const known = measured.get(mesh.geometry);
  if (known) return known;
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
  const n = position!.count, p = new Float32Array(n * 3), bone = new Uint16Array(n * 4), weight = new Float32Array(n * 4), hulls: Data["hulls"] = new Map();
  const v = new THREE.Vector3(), mats = mesh.skeleton.boneInverses.map((inv) => inv.clone().multiply(mesh.bindMatrix));
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(position!, i).toArray(p, i * 3);
    for (let k = 0; k < 4; k++) {
      const j = (bone[i * 4 + k] = skinIndex!.getComponent(i, k)), w = (weight[i * 4 + k] = skinWeight!.getComponent(i, k));
      if (w < 0.35) continue; // skin shared by two bones at a joint belongs to both: no gap when it bends
      let h = hulls.get(j);
      if (!h) hulls.set(j, (h = [new Float32Array(N).fill(Infinity), new Float32Array(N).fill(-Infinity)]));
      v.fromArray(p, i * 3).applyMatrix4(mats[j]!);
      for (let q = 0; q < N; q++) { const [x, y, z] = DIRS[q]!, s = v.x * x + v.y * y + v.z * z; if (s < h[0][q]!) h[0][q] = s; if (s > h[1][q]!) h[1][q] = s; }
    }
  }
  const data = { p, bone, weight, hulls };
  measured.set(mesh.geometry, data);
  return data;
}

/** `model`'s hulls. Call before anything else is added to it (the enemy outline is a second set of skinned meshes). */
export function bodyOf(model: THREE.Object3D): Body {
  const pieces: Piece[] = [], skins: Skin[] = [];
  let far = false; // a hero's light copy (assets.ts) is the same skin with a third of the corners to pose
  model.traverse((o) => { far ||= o.name.endsWith("_far"); });
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || (far && !mesh.name.endsWith("_far"))) return;
    const data = measure(mesh);
    skins.push({ mesh, data, at: null });
    for (const [j, [lo, hi]] of data.hulls) pieces.push({ bone: mesh.skeleton.bones[j]!, lo, hi });
  });
  return { pieces, skins, frame: -1 };
}

const INV = new THREE.Matrix4(), O = new THREE.Vector3(), D = new THREE.Vector3();
/** Whether the ray passes any bone's hull before maxT. */
function near(pieces: Piece[], o: Vec, d: Vec, maxT: number) {
  for (const { bone, lo, hi } of pieces) {
    INV.copy(bone.matrixWorld).invert();
    O.set(o.x, o.y, o.z).applyMatrix4(INV);
    D.set(o.x + d.x, o.y + d.y, o.z + d.z).applyMatrix4(INV).sub(O); // not unit: t stays in world metres
    let t0 = 0, t1 = maxT;
    for (let n = 0; n < N && t0 <= t1; n++) {
      const [x, y, z] = DIRS[n]!, a = O.x * x + O.y * y + O.z * z, b = D.x * x + D.y * y + D.z * z;
      if (Math.abs(b) < 1e-12) { if (a < lo[n]! || a > hi[n]!) t0 = Infinity; continue; }
      const p = (lo[n]! - a) / b, q = (hi[n]! - a) / b;
      t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    }
    if (t0 <= t1) return true;
  }
  return false;
}

/** The skin's vertices as the graphics card posed them. */
function posed({ mesh, data: { p, bone, weight }, at }: Skin) {
  const bones = mesh.skeleton.bones, M = new Float32Array(bones.length * 16), out = at ?? new Float32Array(p.length);
  bones.forEach((b, j) => M.set(INV.copy(b.matrixWorld).multiply(mesh.skeleton.boneInverses[j]!).multiply(mesh.bindMatrix).elements, j * 16));
  for (let i = 0, q = 0; i < p.length; i += 3, q += 4) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
    let X = 0, Y = 0, Z = 0;
    for (let k = q; k < q + 4; k++) {
      const w = weight[k]!;
      if (!w) continue;
      const m = bone[k]! * 16;
      X += w * (M[m]! * x + M[m + 4]! * y + M[m + 8]! * z + M[m + 12]!);
      Y += w * (M[m + 1]! * x + M[m + 5]! * y + M[m + 9]! * z + M[m + 13]!);
      Z += w * (M[m + 2]! * x + M[m + 6]! * y + M[m + 10]! * z + M[m + 14]!);
    }
    out[i] = X; out[i + 1] = Y; out[i + 2] = Z;
  }
  return out;
}

/** Where the ray first meets the body as last drawn, before maxT. `frame` names the picture: the skin is posed once for each. */
export function hitBody(body: Body, o: Vec, d: Vec, maxT: number, frame: number): { part: Part; t: number } | null {
  if (!near(body.pieces, o, d, maxT)) return null;
  if (body.frame !== frame) { body.frame = frame; for (const s of body.skins) s.at = posed(s); }
  let t = maxT, skin: Skin | null = null, corner = 0;
  for (const s of body.skins) {
    const P = s.at!, ix = s.mesh.geometry.index?.array, count = ix ? ix.length : P.length / 3;
    for (let i = 0; i < count; i += 3) {
      const a = (ix ? ix[i]! : i) * 3, b = (ix ? ix[i + 1]! : i + 1) * 3, c = (ix ? ix[i + 2]! : i + 2) * 3;
      const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, vz = P[c + 2]! - P[a + 2]!;
      const px = d.y * vz - d.z * vy, py = d.z * vx - d.x * vz, pz = d.x * vy - d.y * vx, det = ux * px + uy * py + uz * pz;
      if (Math.abs(det) < 1e-14) continue;
      const sx = o.x - P[a]!, sy = o.y - P[a + 1]!, sz = o.z - P[a + 2]!, u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (d.x * qx + d.y * qy + d.z * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const w = (vx * qx + vy * qy + vz * qz) / det;
      if (w >= 0 && w < t) { t = w; skin = s; corner = a / 3; }
    }
  }
  if (!skin) return null;
  const { bone, weight } = skin.data;
  let k = corner * 4;
  for (let i = k + 1; i < corner * 4 + 4; i++) if (weight[i]! > weight[k]!) k = i;
  return { part: partOf(skin.mesh.skeleton.bones[bone[k]!]!), t };
}
