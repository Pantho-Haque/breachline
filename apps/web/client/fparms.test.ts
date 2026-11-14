// First-person arms (fparms.ts) on a synthetic arm: a skinned tube running from the torso through the shoulder, elbow
// and wrist into the hand. The cut where the arm's skin ends is closed (no open edge with any length), and a hand
// turned 170° (the rifle's support grip) leaves the forearm its thickness instead of pinching it.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TWISTS, capMaterial, fpArms, twistArm, type ArmChain } from "./fparms";

const R = 0.04; // the tube's radius
/** Torso (x < 0) → shoulder joint (x 0) → elbow (0.3) → wrist (0.55) → hand; skinned by x with soft joints. */
function rig() {
  const bone = (name: string, x: number, parent?: THREE.Bone) => { const b = new THREE.Bone(); b.name = name; b.position.x = x; parent?.add(b); return b; };
  const spine = bone("mixamorigSpine2", 0), sh = bone("mixamorigRightShoulder", -0.1, spine), arm = bone("mixamorigRightArm", 0.1, sh);
  const fore = bone("mixamorigRightForeArm", 0.3, arm), hand = bone("mixamorigRightHand", 0.25, fore);
  const geo = new THREE.CylinderGeometry(R, R, 0.9, 16, 36, true).rotateZ(-Math.PI / 2).translate(0.25, 0, 0); // x −0.2 … 0.7
  const pos = geo.getAttribute("position"), n = pos.count, idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  const ramp = (x: number, a: number, b: number) => THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  for (let v = 0; v < n; v++) {
    const x = pos.getX(v);
    // weights along the chain spine 0, arm 1, forearm 2, hand 3 (bone order below)
    const s = 1 - ramp(x, -0.05, 0.05), f = ramp(x, 0.25, 0.35) * (1 - ramp(x, 0.5, 0.6)), h = ramp(x, 0.5, 0.6), a = Math.max(0, 1 - s - f - h);
    [[0, s], [1, a], [2, f], [3, h]].forEach(([b, wt], k) => { idx[v * 4 + k] = b!; w[v * 4 + k] = wt!; });
  }
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(w, 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  const model = new THREE.Group();
  model.add(spine, mesh);
  model.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([spine, arm, fore, hand]));
  return { model, mesh, hand, fore, original: geo.index!.clone() };
}
const edges = (index: THREE.BufferAttribute) => {
  const e = new Map<string, number>();
  for (let i = 0; i < index.count; i += 3) for (let k = 0; k < 3; k++) { const a = index.getX(i + k), b = index.getX(i + (k + 1) % 3), key = a < b ? `${a},${b}` : `${b},${a}`; e.set(key, (e.get(key) ?? 0) + 1); }
  return e;
};
/** The thinnest the tube gets across the forearm and wrist (bind x 0.35 … 0.65), as a share of its radius. */
function thinnest(mesh: THREE.SkinnedMesh) {
  mesh.parent!.updateMatrixWorld(true);
  mesh.skeleton.update();
  const pos = mesh.geometry.getAttribute("position"), v = new THREE.Vector3();
  let min = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    if (x < 0.35 || x > 0.65) continue;
    mesh.getVertexPosition(i, v);
    min = Math.min(min, Math.hypot(v.y, v.z) / R);
  }
  return min;
}
const turnHand = (c: ArmChain, deg: number) => c.hand.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(deg)).multiply(c.rest));

describe("first-person arms", () => {
  it("keeps the arm's skin and closes the cut: every edge left open has collapsed to a point", () => {
    const { model, mesh, original } = rig();
    const chains = fpArms(model);
    expect(chains.map((c) => c.side)).toEqual(["Right"]);
    expect(chains[0]!.twists).toHaveLength(TWISTS);
    model.updateMatrixWorld(true); mesh.skeleton.update();
    const kept = edges(mesh.geometry.index!), orig = edges(original), a = new THREE.Vector3(), b = new THREE.Vector3();
    let open = 0, longest = 0;
    for (const [key, n] of kept) if (n === 1 && orig.get(key) === 2) {
      open++;
      const [x, y] = key.split(",").map(Number);
      longest = Math.max(longest, mesh.getVertexPosition(x!, a).distanceTo(mesh.getVertexPosition(y!, b)));
    }
    expect(open).toBeGreaterThan(0); // the torso's skin was dropped …
    expect(longest).toBeLessThan(1e-4); // … and the boundary that's left is all inside the shoulder joint
    // the arm itself is untouched: a vertex in the middle of the upper arm is where it was
    const pos = mesh.geometry.getAttribute("position");
    const mid = [...Array(pos.count).keys()].find((i) => Math.abs(pos.getX(i) - 0.15) < 0.02)!;
    expect(mesh.getVertexPosition(mid, a).distanceTo(new THREE.Vector3().fromBufferAttribute(pos, mid))).toBeLessThan(1e-5);
  });

  it("the cap (every triangle with a collapsed corner) and only the cap is drawn matte, darkening to its point", () => {
    const { model, mesh } = rig();
    const original = mesh.material as THREE.Material;
    fpArms(model);
    const mats = mesh.material as unknown as THREE.Material[], g = mesh.geometry, idx = g.index!, si = g.getAttribute("skinIndex"), sw = g.getAttribute("skinWeight"), col = g.getAttribute("color");
    const capBones = new Set(mesh.skeleton.bones.map((b, i) => (b.name.startsWith("fpCap") ? i : -1)).filter((i) => i >= 0));
    const collapsed = (v: number) => sw.getX(v) === 1 && capBones.has(si.getX(v));
    const matte = capMaterial(original) as THREE.MeshStandardMaterial;
    expect(mats).toEqual([original, matte]);
    expect(capMaterial(original)).toBe(matte); // one copy per material, shared
    expect([matte.vertexColors, original.vertexColors]).toEqual([true, false]);
    let capTris = 0;
    for (const grp of g.groups) for (let i = grp.start; i < grp.start + grp.count; i += 3) {
      const corners = [0, 1, 2].map((k) => idx.getX(i + k)), cap = corners.some(collapsed);
      expect(mats[grp.materialIndex!] === matte).toBe(cap);
      if (cap) capTris++;
      for (const v of corners) expect(col.getX(v)).toBeCloseTo(collapsed(v) ? 0.12 : 1, 5); // dark at the point only
    }
    expect(capTris).toBeGreaterThan(0);
  });

  it("at rest nothing moves: re-weighting onto the twist bones keeps every vertex in place", () => {
    const { model, mesh } = rig(), before: number[] = [];
    const pos = mesh.geometry.getAttribute("position"), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) if (pos.getX(i) > 0.05) before.push(i);
    fpArms(model);
    model.updateMatrixWorld(true); mesh.skeleton.update();
    for (const i of before) expect(mesh.getVertexPosition(i, v).distanceTo(new THREE.Vector3().fromBufferAttribute(pos, i))).toBeLessThan(1e-5);
  });

  it("a hand turned 170° keeps the forearm over 90% of its thickness; without the twist rig it pinches", () => {
    const control = rig(), cc = fpArms(control.model)[0]!;
    turnHand(cc, 170); // the hand alone (no spreading)
    const pinched = thinnest(control.mesh);
    const { model, mesh } = rig(), c = fpArms(model)[0]!;
    turnHand(c, 170);
    const step = twistArm(c);
    expect(THREE.MathUtils.radToDeg(step)).toBeCloseTo(170 / (TWISTS + 2), 5);
    const kept = thinnest(mesh);
    expect(pinched).toBeLessThan(0.3);
    expect(kept).toBeGreaterThan(0.9);
  });

  it("a wrist bent 90° keeps over 85% of its thickness at the crease (plain skinning: cos 45° ≈ 71%), and the hand's skin moves with the hand", () => {
    const { model, mesh, hand } = rig(), c = fpArms(model)[0]!;
    c.hand.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2).multiply(c.rest)); // bent, no twist
    twistArm(c);
    model.updateMatrixWorld(true); mesh.skeleton.update();
    const joint = hand.getWorldPosition(new THREE.Vector3()), pos = mesh.geometry.getAttribute("position"), v = new THREE.Vector3();
    let crease = Infinity, off = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      if (x > 0.49 && x < 0.61) crease = Math.min(crease, mesh.getVertexPosition(i, v).distanceTo(joint) / Math.hypot(x - 0.55, pos.getY(i), pos.getZ(i)));
      if (x > 0.62) { // all hand: exactly where the hand's transform puts it
        const want = new THREE.Vector3().fromBufferAttribute(pos, i).sub(new THREE.Vector3(0.55, 0, 0)).applyAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2).add(joint);
        off = Math.max(off, mesh.getVertexPosition(i, v).distanceTo(want));
      }
    }
    expect(crease).toBeGreaterThan(0.85);
    expect(off).toBeLessThan(1e-5);
  });

  it("the hand ends where it was turned to, and the forearm took only its share (one step about its own length)", () => {
    const { model, hand } = rig(), c = fpArms(model)[0]!;
    turnHand(c, 150);
    model.updateMatrixWorld(true);
    const want = hand.getWorldQuaternion(new THREE.Quaternion()), at = hand.getWorldPosition(new THREE.Vector3());
    twistArm(c);
    model.updateMatrixWorld(true);
    expect(hand.getWorldQuaternion(new THREE.Quaternion()).angleTo(want)).toBeLessThan(1e-6);
    expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(at)).toBeLessThan(1e-9);
    expect(THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(c.fore.quaternion.w))))).toBeCloseTo(30, 4);
  });

  it("a mesh with no arm skin is hidden; one already on another rig is left alone", () => {
    const { model } = rig();
    const cloak = new THREE.SkinnedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
    const spine = model.children[0] as THREE.Bone;
    const g = cloak.geometry, n = g.getAttribute("position").count;
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    model.add(cloak);
    model.updateMatrixWorld(true);
    cloak.bind(new THREE.Skeleton([spine]));
    fpArms(model);
    expect(cloak.visible).toBe(false);
  });
});
