// First-person arms from a full-body hero model (render.ts fpBody): only the arms' skin, with no open cut and no
// pinched wrists.
//
// Cut: the skin is kept where it's weighted to the arm, plus the ring of triangles bordering it, whose outer corners
// are collapsed into a point: the neck for those round the shoulder (just under the camera, so that end of the sleeve
// runs off the bottom of the screen like an arm coming into view), inside the elbow or wrist for a cloak's or
// strap's skin there. No open, torn edge where the arm meets a pauldron, cloak or the torso, and no visible end cap.
//
// Twist: a rifle's handguard turns the support palm ~170° from the model's rest. Linear skinning with only a forearm
// and a hand bone pinches the skin wherever that turn happens (a candy wrapper). Each forearm gets TWISTS twist bones
// along its length, its skin re-weighted onto them, and twistArm spreads the turn evenly over the elbow, the twist
// bones and the wrist: five equal steps, no step over a fifth of it.
//
// Bend: a wrist bent hard on a grip loses volume the same way. A half-way wrist bone turns halfway between the last
// twist bone and the hand, and the skin blended across the wrist is shared over it, so each side bends half as far.
import * as THREE from "three";

/** Bones whose skin is the arm. */
export const ARM_BONES = /(Left|Right)Arm$|ForeArm|Hand/;
export const TWISTS = 3;
/** A collapsed corner sits at its joint scaled to nothing (a zero scale makes a singular matrix). */
const CAP_SCALE = 1e-5;
/** A cap continues the sleeve's own texture (from its most arm-weighted neighbour) and darkens to this at its point,
 *  through a matte copy of the sleeve's material: the shadowed inside of a sleeve. Flat black read as a hole; the
 *  sleeve's own glossy material caught the sky at a cap's grazing angle. */
const CAP_SHADE = 0.12, CAP_RIM = 0.35;
const mattes = new WeakMap<THREE.Material, THREE.Material>();
/** The matte, vertex-coloured copy of `m` the caps are drawn with (shared by every mesh using `m`). */
export function capMaterial(m: THREE.Material) {
  let c = mattes.get(m);
  if (c) return c;
  const x = m.clone() as THREE.MeshPhysicalMaterial & Record<string, unknown>;
  x.vertexColors = true;
  for (const [k, v] of [["roughness", 1], ["metalness", 0], ["envMapIntensity", 0], ["clearcoat", 0], ["sheen", 0], ["specularIntensity", 0], ["iridescence", 0], ["transmission", 0]] as const) if (k in x) x[k] = v;
  for (const k of ["roughnessMap", "metalnessMap", "normalMap", "clearcoatMap", "specularIntensityMap", "specularColorMap", "emissiveMap", "lightMap"]) if (k in x) x[k] = null;
  if (x.emissive) x.emissive.setRGB(0, 0, 0); // self-lit armour isn't darkened by a vertex colour
  x.color?.multiplyScalar(CAP_RIM); // an opening's inside is in shadow from its rim (a silver sleeve's edge read as a pale fan)
  mattes.set(m, (c = x));
  return c;
}

/** One arm's twist rig: its forearm and hand, the hand's bind turn (forearm frame), and the twist bones. */
export interface ArmChain { side: "Left" | "Right"; fore: THREE.Bone; hand: THREE.Bone; rest: THREE.Quaternion; twists: THREE.Bone[]; wrist: THREE.Bone; hinge: THREE.Vector3 | null }

interface Side {
  side: "Left" | "Right"; arm: THREE.Bone; fore: THREE.Bone; hand: THREE.Bone;
  twists: THREE.Bone[]; wrist: THREE.Bone; caps: [THREE.Bone, THREE.Bone, THREE.Bone]; // shoulder, elbow, wrist
  offsets: THREE.Vector3[]; // twist bones' positions, forearm frame (bind)
  rest: THREE.Quaternion | null;
  hinge: THREE.Vector3 | null; // the axis the elbow bends about, upper arm frame (bind)
}

const bindOf = (sk: THREE.Skeleton, b: THREE.Bone) => { const i = sk.bones.indexOf(b); return i < 0 ? null : new THREE.Matrix4().copy(sk.boneInverses[i]!).invert(); };

/**
 * Turns `model` (a fresh clone) into first-person arms: adds the twist and cap bones, rebinds every skinned mesh to
 * them, keeps only the arms' skin (closed at the cut) and hides meshes with none. Returns each arm's twist rig.
 */
export function fpArms(model: THREE.Object3D, keepBones: RegExp = ARM_BONES): ArmChain[] {
  const named: Record<string, THREE.Bone> = {};
  model.traverse((o) => { const m = /(Left|Right)(Arm|ForeArm|Hand)$|(Neck)$/.exec(o.name); if (m && (o as THREE.Bone).isBone) named[m[3] ?? m[1]! + m[2]!] ??= o as THREE.Bone; });
  const sides: Side[] = [];
  for (const side of ["Right", "Left"] as const) {
    const arm = named[`${side}Arm`], fore = named[`${side}ForeArm`], hand = named[`${side}Hand`];
    if (!arm || !fore || !hand) continue;
    const bone = (name: string, parent: THREE.Bone, cap = false) => {
      const b = new THREE.Bone();
      b.name = name;
      if (cap) b.scale.setScalar(CAP_SCALE);
      parent.add(b);
      return b;
    };
    const twists = Array.from({ length: TWISTS }, (_, i) => bone(`fpTwist${side}${i + 1}`, fore));
    sides.push({ side, arm, fore, hand, twists, wrist: bone(`fpWrist${side}`, fore), caps: [bone(`fpCap${side}Shoulder`, named.Neck ?? arm, true), bone(`fpCap${side}Elbow`, fore, true), bone(`fpCap${side}Wrist`, hand, true)], offsets: [], rest: null, hinge: null });
  }
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    if (mesh.name.endsWith("_far")) { mesh.visible = false; return; } // the light copy is for further off
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const geo = rebind(mesh, sides, keepBones, mats.length);
    if (!geo) { mesh.visible = false; return; }
    mesh.geometry = geo;
    mesh.material = [...mats, ...mats.map(capMaterial)]; // a cap group's material: its own group's, matte (rebind)
  });
  return sides.map((s) => ({ side: s.side, fore: s.fore, hand: s.hand, rest: s.rest ?? s.hand.quaternion.clone(), twists: s.twists, wrist: s.wrist, hinge: s.hinge }));
}

/** The heroes' own twist bones ("<bone>Twist", for the whole body: stance.ts) given back to the bone they roll with: the arms before the eye have finer ones. */
function untwist(si: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, sw: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, bones: THREE.Bone[]): [THREE.BufferAttribute, THREE.BufferAttribute] {
  const to = bones.map((b, i) => (b.name.endsWith("Twist") ? bones.indexOf(b.parent as THREE.Bone) : i)), n = si.count, idx = new Uint16Array(n * 4), wts = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) {
    const w = sw.getComponent(v, k), b = to[si.getComponent(v, k)]!;
    if (!w) continue;
    let j = 0;
    while (wts[v * 4 + j] && idx[v * 4 + j] !== b) j++; // merged with the parent's own share
    idx[v * 4 + j] = b; wts[v * 4 + j]! += w;
  }
  return [new THREE.BufferAttribute(idx, 4), new THREE.BufferAttribute(wts, 4)];
}

/** Extends `mesh`'s skeleton with the sides' new bones and builds its arms-only geometry (null: no arm skin). */
function rebind(mesh: THREE.SkinnedMesh, sides: Side[], keepBones: RegExp, matCount: number): THREE.BufferGeometry | null {
  const src = mesh.geometry, pos = src.getAttribute("position");
  if (!src.getAttribute("skinIndex") || !src.getAttribute("skinWeight")) return null;
  const [si, sw] = untwist(src.getAttribute("skinIndex"), src.getAttribute("skinWeight"), mesh.skeleton.bones);
  const sk = mesh.skeleton, bones = [...sk.bones], inv = [...sk.boneInverses];
  // per side in this skeleton: bind positions of the joints, the forearm's index, the new bones' indices
  const here: { s: Side; fore: number; hand: number; twist: number[]; wrist: number; cap: number[]; joints: THREE.Vector3[]; f0: THREE.Vector3; f1: THREE.Vector3 }[] = [];
  for (const s of sides) {
    const A = bindOf(sk, s.arm), F = bindOf(sk, s.fore), H = bindOf(sk, s.hand);
    if (!A || !F || !H) continue;
    const top = bindOf(sk, s.caps[0].parent as THREE.Bone) ?? A; // the shoulder cap's point: the neck (if this skin uses it)
    const handInF = new THREE.Matrix4().copy(F).invert().multiply(H), off = new THREE.Vector3().setFromMatrixPosition(handInF);
    if (!s.offsets.length) { // the bones' places come from the bind pose (the clone may already be posed)
      s.offsets = s.twists.map((_, i) => off.clone().multiplyScalar((i + 1) / (TWISTS + 1)));
      s.twists.forEach((t, i) => t.position.copy(s.offsets[i]!));
      s.wrist.position.copy(off);
      s.hinge = new THREE.Vector3(0, s.side === "Right" ? 1 : -1, 0).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(A)).invert()); // T-pose, facing +z: forearms bend forward
      s.rest = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(handInF));
    }
    const at = (m: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(m);
    const add = (b: THREE.Bone, bind: THREE.Matrix4) => { bones.push(b); inv.push(bind.clone().invert()); return bones.length - 1; };
    here.push({
      s, fore: sk.bones.indexOf(s.fore), hand: sk.bones.indexOf(s.hand),
      twist: s.twists.map((t, i) => add(t, F.clone().multiply(new THREE.Matrix4().makeTranslation(s.offsets[i]!)))),
      wrist: add(s.wrist, F.clone().multiply(new THREE.Matrix4().makeTranslation(off))),
      cap: [add(s.caps[0], top), add(s.caps[1], F), add(s.caps[2], H)],
      joints: [at(A), at(F), at(H)], f0: at(F), f1: at(H),
    });
  }
  if (!here.length) return null;
  const keep = bones.map((b, i) => i < sk.bones.length && keepBones.test(b.name));
  const n = si.count, onArm = new Uint8Array(n), armW = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (keep[si.getComponent(v, k)]) w += sw.getComponent(v, k);
    armW[v] = w;
    onArm[v] = w >= 0.08 ? 1 : 0;
  }
  // the arm's triangles and the ring bordering them (one corner on the arm is enough)
  const index = src.index, at = (i: number) => (index ? index.getX(i) : i);
  const groups = src.groups.length ? src.groups : [{ start: 0, count: index ? index.count : n, materialIndex: 0 }];
  const geo = new THREE.BufferGeometry(), out: number[] = [], used = new Uint8Array(n), caps = new Map<number, number[]>();
  const like = new Int32Array(n).fill(-1); // a collapsed corner's most arm-weighted neighbour: the cap takes its texture
  for (const g of groups) {
    const start = out.length, mi = g.materialIndex ?? 0;
    for (let i = g.start; i < g.start + g.count; i += 3) {
      const a = at(i), b = at(i + 1), c = at(i + 2);
      const on = onArm[a]! + onArm[b]! + onArm[c]!;
      if (on === 0) continue;
      used[a] = used[b] = used[c] = 1;
      if (on === 3) { out.push(a, b, c); continue; }
      (caps.get(mi) ?? caps.set(mi, []).get(mi)!).push(a, b, c); // the ring: closes the cut
      const arm = [a, b, c].reduce((q, r) => (armW[r]! > armW[q]! ? r : q));
      for (const x of [a, b, c]) if (!onArm[x] && (like[x] < 0 || armW[arm]! > armW[like[x]!]!)) like[x] = arm;
    }
    geo.addGroup(start, out.length - start, mi);
  }
  if (!out.length && !caps.size) return null;
  for (const [mi, tris] of caps) { geo.addGroup(out.length, tris.length, matCount + mi); out.push(...tris); }
  // new weights: the forearm's share spread along its twist bones; ring corners collapsed into the nearest joint
  const idx = new Uint16Array(n * 4), wts = new Float32Array(n * 4), p = new THREE.Vector3(), d = new THREE.Vector3();
  for (let v = 0; v < n; v++) {
    for (let k = 0; k < 4; k++) { idx[v * 4 + k] = si.getComponent(v, k); wts[v * 4 + k] = sw.getComponent(v, k); }
    if (!used[v]) continue;
    p.fromBufferAttribute(pos, v).applyMatrix4(mesh.bindMatrix);
    if (!onArm[v]) {
      let best = Infinity, cap = 0;
      for (const h of here) h.joints.forEach((j, i) => { const dd = j.distanceToSquared(p); if (dd < best) { best = dd; cap = h.cap[i]!; } });
      idx.fill(0, v * 4, v * 4 + 4); wts.fill(0, v * 4, v * 4 + 4);
      idx[v * 4] = cap; wts[v * 4] = 1;
      continue;
    }
    for (const h of here) {
      const k = [0, 1, 2, 3].find((k) => idx[v * 4 + k] === h.fore && wts[v * 4 + k]! > 0);
      if (k === undefined) continue;
      // where along the forearm (0 elbow … 1 wrist): between which two of forearm, twist 1..TWISTS
      const len2 = d.subVectors(h.f1, h.f0).lengthSq(), u = THREE.MathUtils.clamp(p.clone().sub(h.f0).dot(d) / len2, 0, 1);
      const chain = [h.fore, ...h.twist], x = Math.min(u * (TWISTS + 1), TWISTS), i0 = Math.floor(x), t = x - i0;
      const w = wts[v * 4 + k]!;
      idx[v * 4 + k] = chain[i0]!; wts[v * 4 + k] = w * (1 - t);
      if (t > 0 && i0 < TWISTS) {
        // the next bone takes the rest: in an empty slot, else in place of the lightest other influence
        let slot = [0, 1, 2, 3].find((j) => j !== k && wts[v * 4 + j] === 0);
        if (slot === undefined) slot = [0, 1, 2, 3].filter((j) => j !== k).sort((a, b) => wts[v * 4 + a]! - wts[v * 4 + b]!)[0]!;
        idx[v * 4 + slot] = chain[i0 + 1]!; wts[v * 4 + slot] = w * t;
      }
      let sum = 0;
      for (let j = 0; j < 4; j++) sum += wts[v * 4 + j]!;
      for (let j = 0; j < 4; j++) wts[v * 4 + j]! /= sum || 1;
      // across the wrist (the last twist bone blended with the hand): over the half-way bone, T3 → wrist → hand
      const kt = [0, 1, 2, 3].find((j) => idx[v * 4 + j] === h.twist[TWISTS - 1] && wts[v * 4 + j]! > 0);
      const kh = [0, 1, 2, 3].find((j) => idx[v * 4 + j] === h.hand && wts[v * 4 + j]! > 0);
      if (kt === undefined || kh === undefined) continue;
      const W = wts[v * 4 + kt]! + wts[v * 4 + kh]!, sh = wts[v * 4 + kh]! / W;
      if (sh < 0.5) { wts[v * 4 + kt] = W * (1 - 2 * sh); idx[v * 4 + kh] = h.wrist; wts[v * 4 + kh] = W * 2 * sh; }
      else { idx[v * 4 + kt] = h.wrist; wts[v * 4 + kt] = W * (2 - 2 * sh); wts[v * 4 + kh] = W * (2 * sh - 1); }
    }
  }
  for (const [name, attr] of Object.entries(src.attributes)) geo.setAttribute(name, attr);
  // collapsed corners take their neighbour's texture and shading; the vertex colour darkens the cap toward its point
  for (const name of ["uv", "normal", "tangent"]) {
    const a = src.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const c = new THREE.BufferAttribute(new Float32Array(a.count * a.itemSize), a.itemSize); // getComponent reads quantised data as floats
    for (let v = 0; v < a.count; v++) { const from = like[v]! >= 0 ? like[v]! : v; for (let k = 0; k < a.itemSize; k++) c.setComponent(v, k, a.getComponent(from, k)); }
    geo.setAttribute(name, c);
  }
  const col = src.getAttribute("color") as THREE.BufferAttribute | undefined, shade = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const k = like[v]! >= 0 ? CAP_SHADE : 1;
    for (let j = 0; j < 3; j++) shade[v * 3 + j] = k * (col ? col.getComponent(v, Math.min(j, col.itemSize - 1)) : 1);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(shade, 3));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(wts, 4));
  geo.setIndex(out);
  mesh.bind(new THREE.Skeleton(bones, inv), mesh.bindMatrix);
  return geo;
}

/**
 * After the IK, before the hand is turned: rolls the upper arm about its own length until its elbow bends the way an
 * elbow does, by weight `w`. The IK leaves that roll as it finds it, which shows as a notch at the elbow of an arm that
 * is bent hard and seen whole (hands on the Charge). The forearm keeps its place.
 */
export function squareElbow(c: ArmChain, w: number) {
  const arm = c.fore.parent!;
  if (!c.hinge) return;
  const a = arm.getWorldPosition(EL_A), b = c.fore.getWorldPosition(EL_B), axis = EL_X.subVectors(b, a).normalize(), n = c.hand.getWorldPosition(EL_N).sub(b).normalize().cross(axis).negate();
  if (n.length() < 0.15) return; // nearly straight: it can't tell
  const h = EL_H.copy(c.hinge).applyQuaternion(arm.getWorldQuaternion(TW_D));
  h.addScaledVector(axis, -h.dot(axis)).normalize(); n.normalize();
  const turn = Math.atan2(EL_A.crossVectors(h, n).dot(axis), h.dot(n)) * w;
  c.fore.getWorldQuaternion(EL_F);
  arm.quaternion.copy(arm.parent!.getWorldQuaternion(TW_Q).invert().multiply(EL_Q.setFromAxisAngle(axis, turn).multiply(TW_D)));
  c.fore.quaternion.copy(arm.getWorldQuaternion(TW_Q).invert().multiply(EL_F));
  arm.updateWorldMatrix(false, true);
}
const EL_A = new THREE.Vector3(), EL_B = new THREE.Vector3(), EL_X = new THREE.Vector3(), EL_N = new THREE.Vector3(), EL_H = new THREE.Vector3(), EL_Q = new THREE.Quaternion(), EL_F = new THREE.Quaternion();

/**
 * After the hand is turned (poseFp): its twist since the bind pose, about the forearm's length, spread in equal steps
 * over the elbow (the forearm turns about its own length; the hand keeps its place and its turn), the twist bones and
 * the wrist. Returns the step (radians).
 */
export function twistArm(c: ArmChain): number {
  const a = TW_A.copy(c.hand.position).normalize(); // the forearm's length, in its own frame
  const d = TW_D.copy(c.hand.quaternion).multiply(TW_Q.copy(c.rest).invert());
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const total = 2 * Math.atan2(a.x * d.x + a.y * d.y + a.z * d.z, d.w), step = total / (TWISTS + 2);
  TW_Q.setFromAxisAngle(a, step);
  c.fore.quaternion.multiply(TW_Q);
  c.hand.quaternion.premultiply(TW_Q.invert());
  for (let i = 0; i < c.twists.length; i++) c.twists[i]!.quaternion.setFromAxisAngle(a, step * (i + 1));
  // the half-way wrist: between the last twist bone and the hand's turn since its bind pose (forearm frame)
  TW_D.copy(c.hand.quaternion).multiply(TW_Q.copy(c.rest).invert());
  c.wrist.quaternion.copy(c.twists[c.twists.length - 1]!.quaternion).slerp(TW_D, 0.5);
  c.fore.updateWorldMatrix(false, true);
  return step;
}
const TW_A = new THREE.Vector3(), TW_D = new THREE.Quaternion(), TW_Q = new THREE.Quaternion();
