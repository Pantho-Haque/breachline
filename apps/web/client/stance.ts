import * as THREE from "three";
import { gripPose, type GripPose, grips, type HandRig, handRig, holdKind, measureHolds } from "./guns";

/**
 * How a drawn body stands and holds its gun, after the clip has posed it. The clips are shared and were made for one
 * rifle and one body, so left alone every hero stands alike and the support hand floats beside each gun's fore-end.
 * Here the gun is put to the shoulder (a pistol where the clip has it), both arms reach for it, both hands close on
 * its own grips (guns.ts, the same ones first person uses), and each hero gets a bearing of their own.
 */
export type Arm = [THREE.Object3D, THREE.Object3D, THREE.Object3D]; // upper arm, forearm, hand

const IK_A = new THREE.Vector3(), IK_B = new THREE.Vector3(), IK_C = new THREE.Vector3(), IK_E = new THREE.Vector3(), IK_Q = new THREE.Quaternion(), IK_W = new THREE.Quaternion();
/** Turns `bone` (world space) so its child's direction `from` → `to`, keeping its world matrix current. */
export function aim(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  IK_Q.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(IK_W).premultiply(IK_Q);
  bone.parent!.getWorldQuaternion(IK_Q).invert();
  bone.quaternion.copy(IK_Q.multiply(IK_W));
  bone.updateWorldMatrix(false, true);
}
/**
 * Two-bone IK, world space: moves the wrist of [upper arm, forearm, hand] toward `target` (by weight `w`), the
 * elbow bending toward `pole`. Out of reach, the arm points straight at the target.
 */
export function armIK(bones: Arm, target: THREE.Vector3, pole: THREE.Vector3, w: number) {
  const arm = bones[0], fore = bones[1], hand = bones[2];
  const a = arm.getWorldPosition(IK_A), b = fore.getWorldPosition(IK_B), c = hand.getWorldPosition(IK_C);
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  target.lerpVectors(c, target, w);
  const toT = IK_E.subVectors(target, a), d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  toT.normalize();
  // elbow: along the shoulder→target line, pushed toward the pole
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  pole.sub(a);
  pole.addScaledVector(toT, -pole.dot(toT)).normalize(); // pole direction, square to the arm line
  const elbow = pole.multiplyScalar(l1 * Math.sqrt(Math.max(0, 1 - cosA * cosA))).addScaledVector(toT, l1 * cosA); // from a
  aim(arm, b.sub(a), elbow);
  fore.getWorldPosition(b);
  hand.getWorldPosition(c);
  aim(fore, c.sub(b), target.sub(b));
}
/** Turns `bone` by `angle` about a world-space `axis` (unit), keeping its world matrix current (`below`: and everything under it). */
export function turnWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number, below = true) {
  bone.getWorldQuaternion(IK_W).premultiply(IK_Q.setFromAxisAngle(axis, angle));
  bone.parent!.getWorldQuaternion(IK_Q).invert();
  bone.quaternion.copy(IK_Q.multiply(IK_W));
  if (below) bone.updateWorldMatrix(false, true);
}

/** How each hero carries the body, degrees: spine, chest, neck and head forward (-: back), a lean to the left, feet apart. */
const BEARING: Record<string, readonly [number, number, number, number, number, number]> = {
  rider: [8, 5, 2, -11, 0, 2], // on his toes, into the next corner
  mama: [-3, 2, 0, 3, 0, 3], // planted behind his belly
  helper: [2, 11, 8, -16, 5, 1], // slouched, hip out, as if still hanging off the bus door
  news: [-3, -3, -2, 5, 0, -2], // straight as in front of the camera
  guard: [6, 14, 8, -20, 0, 3], // forty years of night shifts in the shoulders
  ammu: [6, 2, 0, -5, -2, 3], // weight low and forward
};
/** One body's holding parts. `spot`: where a gun's back end goes, in the chest bone's space (long: the shoulder, pistol: the clip's hand). */
export interface Stance {
  right: Arm; left: Arm; chest: THREE.Object3D; rigs: [HandRig, HandRig];
  spot: Record<"long" | "pistol", THREE.Vector3>; ref: Record<"long" | "pistol", THREE.Quaternion>;
  /** Every bone touched, and the clip's own turn for it: the mixer skips a bone whose pose didn't change. */
  bones: THREE.Object3D[]; clip: THREE.Quaternion[]; bent: boolean;
  body: THREE.Object3D[]; bear: readonly number[]; sway: THREE.Quaternion; // spine, chest, neck, head, left and right thigh; the chest as the clip has it
  up: number; w: number; wl: number; low: number; // how much of the bearing; both hands on the gun, the left one too, and the gun carried low (0..1; the menu carries it lower still)
  out: number; // metres the gun is held off the shoulder, to the front
}
export interface TpGrip { kind: ReturnType<typeof holdKind>; right: GripPose; left: GripPose | null; butt: THREE.Vector3 }

/** `model` in its rest pose, facing +z, unturned; leaves the skeleton posed. */
export function stanceOf(who: string, model: THREE.Object3D, right: Arm, left: Arm, chest: THREE.Object3D, mixer: THREE.AnimationMixer, clips: Map<string, THREE.AnimationClip>): Stance | null {
  const rr = handRig(right[2], "Right"), rl = handRig(left[2], "Left");
  if (!rr || !rl) return null;
  const spot = {} as Stance["spot"], ref = {} as Stance["ref"], p = new THREE.Vector3();
  for (const [kind, name] of [["long", "rifle-aim-idle"], ["pistol", "pistol-idle"]] as const) {
    const clip = clips.get(name);
    mixer.stopAllAction();
    if (clip) { mixer.clipAction(clip).play(); mixer.update(0); }
    model.updateWorldMatrix(true, true);
    if (kind === "long") right[0].getWorldPosition(p).add(V.set(0.035, -0.03, 0.075)); // the hollow inside the shoulder joint
    else right[2].getWorldPosition(p);
    spot[kind] = chest.worldToLocal(p.clone());
    ref[kind] = chest.getWorldQuaternion(new THREE.Quaternion()).invert();
  }
  mixer.stopAllAction();
  const body = [/Spine$/, /Spine1$/, /Neck$/, /Head$/, /LeftUpLeg$/, /RightUpLeg$/].map((re) => { let f: THREE.Object3D | undefined; model.traverse((o) => { if (!f && re.test(o.name)) f = o; }); return f; });
  if (!body.every((b) => !!b)) return null;
  const bones = [...(body as THREE.Object3D[]), ...right, ...left, ...rr.bones, ...rl.bones];
  return { right, left, chest, rigs: [rr, rl], spot, ref, bones, clip: bones.map(() => new THREE.Quaternion()), bent: false, body: body as THREE.Object3D[], bear: BEARING[who] ?? [0, 0, 0, 0, 0, 0], sway: new THREE.Quaternion(), up: 1, w: 0, wl: 0, low: 0, out: 0 };
}

/** Weapon `id`'s grips on one hero's hands, and the point of it that goes to the body. */
export function tpGrip(s: Stance, id: string, g: { right: Parameters<typeof gripPose>[1]; left: Parameters<typeof gripPose>[1] | null }, gun: THREE.Object3D): TpGrip {
  const scale = s.right[2].getWorldScale(new THREE.Vector3()).x, kind = holdKind(id);
  const right = gripPose(s.rigs[0], g.right, scale), left = g.left ? gripPose(s.rigs[1], g.left, scale) : null;
  const butt = right.wrist.clone(); // a pistol: the wrist stays where the clip has it
  const at = (gun as THREE.Mesh).geometry?.attributes.position;
  if (kind === "long" && at) {
    let z = -Infinity, y = 0, n = 0;
    for (let i = 0; i < at.count; i++) z = Math.max(z, at.getZ(i));
    for (let i = 0; i < at.count; i++) if (at.getZ(i) > z - 0.03) { y += at.getY(i); n++; }
    butt.set(0, y / n, z);
  }
  return { kind, right, left, butt };
}

/** Puts the clip's own turns back: before the mixer runs. */
export function unbend(s: Stance) {
  if (s.bent) s.bones.forEach((b, i) => b.quaternion.copy(s.clip[i]!));
  s.bent = false;
}

const V = new THREE.Vector3(), W = new THREE.Vector3(), T = new THREE.Vector3(), P = new THREE.Vector3(), F = new THREE.Vector3();
const Q = new THREE.Quaternion(), R = new THREE.Quaternion(), G = new THREE.Quaternion(), H = new THREE.Quaternion(), FLIP = new THREE.Quaternion(0, 1, 0, 0), ONE = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ");

/** The hand turned to `want` (world) by `w`, half of the turn along the forearm taken by the forearm: the sleeve twists, not the wrist. */
function turnHand(arm: Arm, want: THREE.Quaternion, w: number) {
  const [, fore, hand] = arm;
  hand.getWorldQuaternion(H).slerp(want, w);
  V.setFromMatrixPosition(hand.matrixWorld).sub(W.setFromMatrixPosition(fore.matrixWorld)).normalize();
  hand.getWorldQuaternion(Q).invert().premultiply(H); // what the hand still has to turn
  const k = Math.sign(Q.w || 1), twist = 2 * Math.atan2((Q.x * V.x + Q.y * V.y + Q.z * V.z) * k, Q.w * k);
  turnWorld(fore, V, twist * 0.5);
  hand.quaternion.copy(fore.getWorldQuaternion(Q).invert().multiply(H));
  hand.updateWorldMatrix(false, true);
}

/** The hero's own bearing over the clip, `k` of it. Run after the clip, with world matrices current. */
export function stand(s: Stance, root: THREE.Object3D, k: number) {
  s.bones.forEach((b, i) => s.clip[i]!.copy(b.quaternion)); s.bent = true;
  s.chest.getWorldQuaternion(s.sway);
  const [spine, chest, neck, head, lean, feet] = s.bear.map((d) => (d * k * Math.PI) / 180) as [number, number, number, number, number, number], [a, b, c, d, l, r] = s.body as [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D];
  F.set(1, 0, 0).applyQuaternion(root.quaternion);
  turnWorld(a, F, spine, false); turnWorld(b, F, chest, false); turnWorld(c, F, neck, false); turnWorld(d, F, head, false); // reading a bone refreshes what is above it; the rest once, at the end
  F.set(0, 0, 1).applyQuaternion(root.quaternion);
  if (lean) { turnWorld(a, F, -lean, false); turnWorld(d, F, lean * 0.7, false); }
  turnWorld(l, F, feet, false); turnWorld(r, F, -feet, false);
  a.updateWorldMatrix(false, true);
}

/**
 * Both hands on `gun` (a child of the right hand, at the grip's own offset), the gun at the shoulder and level with
 * where the player looks. `root` is the avatar's (facing +z). Run after stand().
 */
export function holdGun(s: Stance, g: TpGrip, gun: THREE.Object3D, root: THREE.Object3D, pitch: number) {
  if (s.w < 0.01) return;
  const kind = g.kind === "pistol" ? "pistol" : "long";
  if (g.kind !== "knife") {
    // the way the gun points: ahead, with a quarter of the chest's sway, lower and across the body on the run
    Q.copy(s.sway).multiply(s.ref[kind]).premultiply(R.copy(root.quaternion).invert());
    G.copy(root.quaternion).multiply(Q.slerp(ONE, 0.75)).multiply(FLIP).multiply(R.setFromEuler(E.set(pitch * 0.8 - 0.38 * s.low, 0.42 * s.low, 0)));
    // the gun's origin, then its right wrist
    T.copy(s.spot[kind]); s.chest.localToWorld(T).add(V.set(0, 0, s.out).applyQuaternion(root.quaternion)).sub(V.copy(g.butt).applyQuaternion(G));
    T.add(V.copy(g.right.wrist).applyQuaternion(G));
    P.set(-0.4, -0.8, -0.3).applyQuaternion(root.quaternion).add(W.setFromMatrixPosition(s.right[0].matrixWorld));
    armIK(s.right, T, P, s.w);
    turnHand(s.right, R.copy(G).multiply(g.right.rot), s.w);
    if (g.left && s.wl > 0.01) {
      gun.updateWorldMatrix(true, false);
      gun.localToWorld(T.copy(g.left.wrist)); gun.getWorldQuaternion(G);
      // short arms on a long gun: the hand holds the handguard further back, as far as it takes to reach
      const reach = 0.995 * (W.setFromMatrixPosition(s.left[1].matrixWorld).distanceTo(V.setFromMatrixPosition(s.left[0].matrixWorld)) + W.distanceTo(P.setFromMatrixPosition(s.left[2].matrixWorld)));
      if (kind === "long") for (let i = 0; i < 3 && T.distanceTo(V) > reach; i++) T.addScaledVector(F.set(0, 0, 1).applyQuaternion(G), T.distanceTo(V) - reach + 0.004);
      P.set(0.3, -0.8, 0.1).applyQuaternion(root.quaternion).add(V);
      armIK(s.left, T, P, s.w * s.wl);
      turnHand(s.left, R.copy(G).multiply(g.left.rot), s.w * s.wl);
    }
  }
  s.rigs[0].bones.forEach((b, i) => b.quaternion.slerp(g.right.fingers[i]!, s.w));
  if (g.left) s.rigs[1].bones.forEach((b, i) => b.quaternion.slerp(g.left!.fingers[i]!, s.w * s.wl));
}

/** How far off the shoulder a hero carries the gun in the menu, metres (a round belly needs more). */
const CARRY: Record<string, number> = { mama: 0.17, ammu: 0.13 };
export interface Carry { s: Stance; g: TpGrip; gun: THREE.Object3D }
/**
 * The menu's pose (the hero stage, the portraits): puts `gun` (weapon `id`) in the right hand, to be carried low across
 * the body, the whole gun in view. `model` in its rest pose, unturned. Null without finger bones: the clip's hold then.
 */
export function carryGun(who: string, model: THREE.Object3D, hand: THREE.Object3D, mixer: THREE.AnimationMixer, clips: Map<string, THREE.AnimationClip>, id: string, gun: THREE.Object3D): Carry | null {
  const bone = (tail: string) => { let f: THREE.Object3D | undefined; model.traverse((o) => { if (!f && o.name.endsWith(tail)) f = o; }); return f; };
  const [right, left] = ["Right", "Left"].map((side) => ["Arm", "ForeArm", "Hand"].map((b) => bone(side + b))), chest = bone("Spine1");
  const s = chest && [...right!, ...left!].every((b) => b) ? stanceOf(who, model, right as Arm, left as Arm, chest, mixer, clips) : null; // first: it reads the rest pose
  const hold = measureHolds(hand, mixer, clips)[holdKind(id)];
  if (!s) { gun.position.copy(hold.pos); gun.quaternion.copy(hold.rot); return null; }
  const g = tpGrip(s, id, grips(id), gun);
  gun.quaternion.copy(g.right.rot).invert();
  gun.position.copy(g.right.wrist).applyQuaternion(gun.quaternion).negate();
  s.w = s.wl = 1; s.low = 1.9; s.out = CARRY[who] ?? 0.07;
  return { s, g, gun };
}
/** Holds it, after the clip; `root` turns the hero. */
export function poseCarry(c: Carry, root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  stand(c.s, root, c.s.w);
  holdGun(c.s, c.g, c.gun, root, 0);
}
