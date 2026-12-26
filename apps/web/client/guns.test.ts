import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HEROES, WEAPONS } from "@tokkor/game";
import { GRIP_SHIFT, VIEW_SCALE, gripPose, grips, handRig, holdKind, type Grip } from "./guns";

/** A T-pose hand like the Mixamo rigs: fingers along -x (right) / +x (left), palm down, index toward +z. */
function hand(side: "Left" | "Right") {
  const m = side === "Right" ? -1 : 1, h = new THREE.Bone();
  h.name = `mixamorig${side}Hand`;
  const roots: Record<string, [number, number, number]> = {
    Thumb: [0.02, -0.02, 0.03], Index: [0.09, 0, 0.025], Middle: [0.095, 0, 0.005], Ring: [0.09, 0, -0.015], Pinky: [0.08, 0, -0.035],
  };
  for (const [f, [x, y, z]] of Object.entries(roots)) {
    let parent: THREE.Object3D = h;
    for (let i = 1; i <= 4; i++) {
      const b = new THREE.Bone();
      b.name = `mixamorig${side}Hand${f}${i}`;
      b.position.set(i === 1 ? m * x : m * 0.03, i === 1 ? y : 0, i === 1 ? z : 0);
      parent.add(b);
      parent = b;
    }
  }
  h.updateMatrixWorld(true);
  return h;
}
const pos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

describe("grips", () => {
  for (const side of ["Right", "Left"] as const) {
    it(`${side} hand: palm faces the part from r away, knuckles along the grip, fingers close into the palm`, () => {
      const h = hand(side), rig = handRig(h, side)!;
      expect(rig.bones).toHaveLength(15);
      const g = side === "Right" ? grips("ranger").right : grips("ranger").left!;
      const pose = gripPose(rig, g, 1);
      // the palm's centre, carried into gun space, sits r from `at` against the palm direction (slid along the
      // part to put the index knuckle at `top`)
      const centre = rig.frame.centre.clone().applyQuaternion(pose.rot).add(pose.wrist);
      const palm = new THREE.Vector3(...g.palm).normalize(), axis = new THREE.Vector3(...(g.part?.axis ?? g.index)).normalize();
      const off = new THREE.Vector3(...g.at).addScaledVector(palm, -g.r).sub(centre);
      expect(off.clone().addScaledVector(axis, -off.dot(axis)).length()).toBeLessThan(1e-6);
      if (g.top !== undefined) expect(rig.frame.knuckle.clone().applyQuaternion(pose.rot).add(pose.wrist).y).toBeCloseTo(g.top, 6);
      expect(rig.frame.palm.clone().applyQuaternion(pose.rot).dot(palm)).toBeCloseTo(1, 5);
      expect(rig.frame.index.clone().applyQuaternion(pose.rot).dot(new THREE.Vector3(...g.index).normalize())).toBeGreaterThan(0.9);
      // curled, the middle fingertip comes round toward the palm side
      const knuckle = pos(rig.bones[6]!), tip0 = pos(rig.bones[8]!.children[0]!);
      rig.bones.forEach((b, i) => b.quaternion.copy(pose.fingers[i]!));
      h.updateMatrixWorld(true);
      const tip = pos(rig.bones[8]!.children[0]!);
      expect(tip.clone().sub(knuckle).dot(rig.frame.palm)).toBeGreaterThan(0.015);
      expect(tip0.clone().sub(knuckle).dot(rig.frame.palm)).toBeCloseTo(0, 6);
    });
  }
  it("the knife has no support hand; long guns and pistols do", () => {
    expect(grips("knife").left).toBeNull();
    expect(grips("pip").left).not.toBeNull();
    expect(grips("halberd").left).not.toBeNull();
    // the SMGs and the bullpup hold a foregrip or magazine (palm sideways), not the generic handguard
    for (const id of ["hornet", "gale", "wasp"]) expect(grips(id).left!.palm).toEqual([1, 0, 0]);
  });
});

// Every hero's own hand on every weapon, from the built hero files (skipped when `pnpm assets:glb` hasn't run: the
// Mixamo sources aren't in the repo). Gun space, metres: where the finger bones end up against the held part.
const HERO_DIR = fileURLToPath(new URL("../public/assets-glb/heroes/", import.meta.url));
/** A hero's skeleton (the .glb's nodes, rest pose) and the first-person world scale of its model. */
function skeleton(hero: string) {
  const b = readFileSync(`${HERO_DIR}${hero}.glb`), gltf = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  type Node = { name?: string; translation?: number[]; rotation?: number[]; scale?: number[]; children?: number[] };
  const nodes = (gltf.nodes as Node[]).map((n) => {
    const o = new THREE.Bone();
    o.name = n.name ?? "";
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  (gltf.nodes as Node[]).forEach((n, i) => n.children?.forEach((c) => nodes[i]!.add(nodes[c]!)));
  const root = new THREE.Group();
  for (const i of gltf.scenes[0].nodes as number[]) root.add(nodes[i]!);
  root.updateMatrixWorld(true);
  // assets.ts scales each hero to its height (its bounds; the joints from heel to head top come within 2 %)
  let lo = Infinity, hi = -Infinity;
  root.traverse((o) => { const y = pos(o).y; lo = Math.min(lo, y); hi = Math.max(hi, y); });
  root.scale.setScalar((HEROES.find((h) => h.id === hero)!.tall / (hi - lo)) * (VIEW_SCALE[hero] ?? 1));
  root.updateMatrixWorld(true);
  const bone = (tail: string) => nodes.find((o) => o.name.endsWith(tail))!;
  return { right: bone("RightHand"), left: bone("LeftHand") };
}
/** The hand on `grip`: every finger joint past the knuckle and every tip in gun space, and the part's frame. */
function onGrip(hand: THREE.Object3D, side: "Left" | "Right", grip: Grip, inset: number) {
  const rig = handRig(hand, side)!, scale = hand.getWorldScale(new THREE.Vector3()).x;
  const pose = gripPose(rig, grip, scale, inset);
  rig.bones.forEach((b, i) => b.quaternion.copy(pose.fingers[i]!));
  hand.updateMatrixWorld(true);
  const toHand = hand.matrixWorld.clone().invert();
  const gun = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(toHand).multiplyScalar(scale).applyQuaternion(pose.rot).add(pose.wrist);
  const fingers = ["Thumb", "Index", "Middle", "Ring", "Pinky"].map((f) => [2, 3, 4].map((i) => gun(hand.getObjectByProperty("name", hand.name.replace(/Hand$/, `Hand${f}${i}`))!)));
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.rest[i]!)); // back to rest for the next weapon
  const part = grip.part!, c = new THREE.Vector3(...(part.at ?? grip.at)), ax = new THREE.Vector3(...(part.axis ?? grip.index)).normalize();
  const n = new THREE.Vector3(...grip.palm).normalize();
  n.addScaledVector(ax, -n.dot(ax)).normalize();
  const v = new THREE.Vector3().crossVectors(ax, n), palm = gun(hand).sub(pose.wrist).add(rig.frame.centre.clone().multiplyScalar(scale).applyQuaternion(pose.rot)).add(pose.wrist);
  /** Signed distance from the part's surface (its rounded section, as gripPose sees it). */
  const out = (p: THREE.Vector3) => {
    const d = p.clone().sub(c), rc = Math.min(...part.half) * 0.7;
    const qx = Math.abs(d.dot(n)) - part.half[0] + rc, qy = Math.abs(d.dot(v)) - part.half[1] + rc;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rc;
  };
  /** How far past the part's centre toward the far side (away from the palm). */
  const far = (p: THREE.Vector3) => p.clone().sub(c).dot(n);
  return { fingers, out, far, palm: -far(palm) - part.half[0] };
}
const built = HEROES.every((h) => existsSync(`${HERO_DIR}${h.id}.glb`));
describe.skipIf(!built)("every hero's hands on every weapon", () => {
  for (const { id: hero } of HEROES) {
    const sk = skeleton(hero);
    for (const id of [...Object.keys(WEAPONS), "knife"]) {
      it(`${hero} × ${id}`, () => {
        const g = grips(id), inset = GRIP_SHIFT[hero] ?? 0;
        for (const [side, grip] of [["Right", g.right], ["Left", g.left]] as const) {
          if (!grip) continue;
          const h = onGrip(sk[side === "Right" ? "right" : "left"], side, grip, inset), [thumb, ...fingers] = h.fingers;
          const at = (f: string, p: THREE.Vector3) => `${side} ${f} at ${p.toArray().map((x) => (x * 100).toFixed(1))} cm`;
          // no finger through the part: every joint past the knuckle and every tip stays outside it
          fingers.forEach((f, i) => f.forEach((p) => expect(h.out(p), at(`finger ${i + 1}`, p)).toBeGreaterThan(-0.001)));
          // the thumb too; the pistol support thumb's root sits in the shooting hand's knuckles on Cha-er Mama's big rig
          thumb!.forEach((p) => expect(h.out(p), at("thumb", p)).toBeGreaterThan(id === "pip" || id === "needle" ? -0.012 : -0.001));
          // wrapped: the middle and ring fingertips come round past the part's middle to its far side, and rest on it
          for (const f of [fingers[1]!, fingers[2]!]) {
            expect(h.far(f[2]!), at("fingertip (far side)", f[2]!)).toBeGreaterThan(0.002);
            expect(h.out(f[2]!), at("fingertip (on the part)", f[2]!)).toBeLessThan(0.03);
          }
          // under a handguard: the middle and ring fingertips come round its far side, at least 105° round it from
          // the palm (straight up its side is 90°: the flat clamp they were)
          if (side === "Left" && grip.part!.axis) {
            const c = new THREE.Vector3(...grip.at), ax = new THREE.Vector3(...grip.part!.axis), n = new THREE.Vector3(...grip.palm).normalize();
            n.addScaledVector(ax, -n.dot(ax)).normalize();
            const v = new THREE.Vector3().crossVectors(ax, n);
            for (const f of [fingers[1]!, fingers[2]!]) {
              const d = f[2]!.clone().sub(c);
              expect(THREE.MathUtils.radToDeg(Math.atan2(Math.abs(d.dot(v)), -d.dot(n))), at("fingertip (round the handguard)", f[2]!)).toBeGreaterThan(105);
            }
          }
          // the support thumb lies on the gun: along a handguard's near side or round a foregrip; on a pistol forward
          // along the frame's left side (not through it, not off in the air)
          const tip = thumb![2]!;
          if (side === "Left" && holdKind(id) === "pistol") {
            expect(tip.x, at("thumb tip (frame's left side)", tip)).toBeLessThan(-0.012);
            expect(tip.x, at("thumb tip (frame's left side)", tip)).toBeGreaterThan(-0.045);
            expect(tip.z, at("thumb tip (forward)", tip)).toBeLessThan(-0.02);
          } else if (side === "Left") expect(h.out(tip), at("thumb tip (on the gun)", tip)).toBeLessThan(0.035);
          if (side === "Right") {
            expect(h.far(thumb![2]!), at("thumb tip (far side)", thumb![2]!)).toBeGreaterThan(0.01); // never up beside the slide
            expect(h.palm, "palm on the grip").toBeGreaterThan(0);
            expect(h.palm, "palm on the grip").toBeLessThan(0.02);
          }
        }
      });
    }
  }
});
