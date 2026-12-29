import * as THREE from "three";
import { holdKind } from "./guns";
import { bendFingers, C, Ci, doing, Handling, handAt0, handRest, Recoil, RELAX, type Doing, type HandRest, type Side } from "./handling";

/**
 * How a drawn body stands and holds its gun, after the clip has posed it: the same as in Blender (tools/cast/moves.py armed()).
 * The stock goes into the shoulder (a pistol out in front), the eye to the sight, and both arms reach for where the hands
 * are on this gun right now (handling.ts), also while it is reloaded or its bolt is worked. Each hero gets a bearing of
 * their own.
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

// ---------- one arm, exactly ----------
/** An arm in its rest pose (the model unturned, facing +z): bone lengths, their directions and turns. */
export interface ArmRest { u: number; v: number; d1: THREE.Vector3; d2: THREE.Vector3; r: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion] }
export function armRest([arm, fore, hand]: Arm): ArmRest {
  const [a, b, c] = [arm, fore, hand].map((o) => o.getWorldPosition(new THREE.Vector3())) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const d1 = b.clone().sub(a), d2 = c.clone().sub(b);
  return { u: d1.length(), v: d2.length(), d1: d1.normalize(), d2: d2.normalize(), r: [arm, fore, hand].map((o) => o.getWorldQuaternion(new THREE.Quaternion())) as ArmRest["r"] };
}
const LB_D = new THREE.Vector3(), LB_S = new THREE.Vector3(), LB_X = new THREE.Vector3(), LB_Y = new THREE.Vector3(), LB_Z = new THREE.Vector3(), LB_M = new THREE.Matrix4(), LB_N = new THREE.Matrix4(), LB_E = new THREE.Vector3();
/** The basis along `d`, its second axis as near `side` as it can be. */
const frame = (d: THREE.Vector3, side: THREE.Vector3, out: THREE.Matrix4) => { LB_X.copy(d).normalize(); LB_Y.copy(side).addScaledVector(LB_X, -side.dot(LB_X)).normalize(); return out.makeBasis(LB_X, LB_Y, LB_Z.crossVectors(LB_X, LB_Y)); };
/** Two bones from `a` to `t`, the elbow toward `pole` (a direction): the elbow into `mid`, both turns from rest into q1, q2. */
export function limb(r: ArmRest, a: THREE.Vector3, t: THREE.Vector3, pole: THREE.Vector3, restPole: THREE.Vector3, mid: THREE.Vector3, q1: THREE.Quaternion, q2: THREE.Quaternion) {
  const d = LB_D.subVectors(t, a), dist = Math.min(d.length(), (r.u + r.v) * 0.9985);
  d.normalize();
  const k = (r.u * r.u + dist * dist - r.v * r.v) / (2 * dist), h = Math.sqrt(Math.max(0, r.u * r.u - k * k)), side = LB_S.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  mid.copy(a).addScaledVector(d, k).addScaledVector(side, h);
  const end = LB_E.copy(a).addScaledVector(d, dist).sub(mid);
  q2.setFromRotationMatrix(frame(end, side, LB_M).multiply(frame(r.d2, restPole, LB_N).transpose()));
  q1.setFromRotationMatrix(frame(end.subVectors(mid, a), side, LB_M).multiply(frame(r.d1, restPole, LB_N).transpose()));
}
const ST_Q = new THREE.Quaternion(), ST_P = new THREE.Quaternion();
/** Turns `bone` to `turn` from its rest `r`, in the space that is itself turned by `space`; `w`: how much of it. */
export function setTurn(bone: THREE.Object3D, space: THREE.Quaternion, turn: THREE.Quaternion, r: THREE.Quaternion, w = 1) {
  ST_Q.copy(space).multiply(turn).multiply(r).premultiply(bone.parent!.getWorldQuaternion(ST_P).invert());
  if (w >= 1) bone.quaternion.copy(ST_Q); else bone.quaternion.slerp(ST_Q, w);
  bone.updateWorldMatrix(false, false);
}

// ---------- the body ----------
/** How each hero carries the body, degrees: spine and chest forward (-: back; the neck and head make up for it), feet apart. */
const BEARING: Record<string, readonly [number, number, number]> = { rider: [6, 4, 2], mama: [-3, 2, 3], helper: [2, 9, 1], news: [-3, -2, -2], guard: [5, 10, 3], ammu: [5, 2, 3] };
interface Twist { bone: THREE.Object3D; of: THREE.Object3D; inv: THREE.Quaternion; rest: THREE.Quaternion; k: number }
/** One body's holding parts. */
export interface Stance {
  who: string; right: Arm; left: Arm; arms: [ArmRest, ArmRest]; hands: Record<Side, HandRest>;
  /** Every bone touched, and the clip's own turn for it: the mixer skips a bone whose pose didn't change. */
  bones: THREE.Object3D[]; clip: THREE.Quaternion[]; bent: boolean;
  body: THREE.Object3D[]; hips: THREE.Object3D; hipsRest: THREE.Quaternion; twists: Twist[]; bear: readonly number[]; // body: spine, chest, upper chest, neck, head, left and right thigh
  recoil: Recoil;
  up: number; w: number; wl: number; low: number; aim: number; // how much of the bearing; both hands on the gun, the left one too; the gun carried low; up at the eye (0..1)
  out: number; // metres the gun is held off the body, to the front (the menu)
}

/** `model` in its rest pose, facing +z, unturned. Null for a body without fingers, or a hero whose holds nobody worked out. */
export function stanceOf(who: string, model: THREE.Object3D): Stance | null {
  const find = (re: RegExp) => { let f: THREE.Object3D | undefined; model.traverse((o) => { if (!f && re.test(o.name)) f = o; }); return f; };
  model.updateWorldMatrix(true, true);
  const arm = (s: Side) => ["Arm", "ForeArm", "Hand"].map((b) => find(new RegExp(`${s}${b}$`))), right = arm("Right"), left = arm("Left");
  const body = [/Spine$/, /Spine1$/, /Spine2$/, /Neck$/, /Head$/, /LeftUpLeg$/, /RightUpLeg$/].map(find), hips = find(/Hips$/), R = handRest(who, model, "Right"), L = handRest(who, model, "Left");
  if (!R || !L || !hips || [...right, ...left, ...body].some((b) => !b)) return null;
  const twists: Twist[] = [];
  model.traverse((o) => {
    const m = /(Left|Right)(ForeArm|Arm|UpLeg)Twist$/.exec(o.name);
    if (m) { const of = m[2] === "ForeArm" ? find(new RegExp(`${m[1]}Hand$`))! : o.parent!; twists.push({ bone: o, of, inv: of.quaternion.clone().invert(), rest: o.quaternion.clone(), k: m[2] === "ForeArm" ? 0.6 : -0.6 }); }
  });
  const bones = [...(body as THREE.Object3D[]), ...(right as Arm), ...(left as Arm), ...R.bones, ...L.bones];
  return { who, right: right as Arm, left: left as Arm, arms: [armRest(right as Arm), armRest(left as Arm)], hands: { Right: R, Left: L }, bones, clip: bones.map(() => new THREE.Quaternion()), bent: false,
    body: body as THREE.Object3D[], hips, hipsRest: hips.getWorldQuaternion(new THREE.Quaternion()).invert(), twists, bear: BEARING[who] ?? [0, 0, 0], recoil: new Recoil(), up: 1, w: 0, wl: 0, low: 0, aim: 1, out: 0 };
}

/** Puts the clip's own turns back: before the mixer runs. */
export function unbend(s: Stance) {
  if (s.bent) s.bones.forEach((b, i) => b.quaternion.copy(s.clip[i]!));
  s.bent = false;
}

const deg = Math.PI / 180, V = new THREE.Vector3(), F = new THREE.Vector3(), Q = new THREE.Quaternion(), N = new THREE.Quaternion();
const RQ = new THREE.Quaternion(), RI = new THREE.Quaternion(); // the avatar's turn, and back
/** Turns a bone by `q`, given in the guns' and Blender's axes (x: the body's left, y back, z up). */
function turnBody(bone: THREE.Object3D, q: THREE.Quaternion) {
  ST_Q.copy(RQ).multiply(C).multiply(q).multiply(Ci).multiply(RI).multiply(bone.getWorldQuaternion(ST_P));
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(ST_P).invert().multiply(ST_Q));
}
const BX = new THREE.Vector3(1, 0, 0), BY = new THREE.Vector3(0, 1, 0), BZ = new THREE.Vector3(0, 0, 1), TQ = new THREE.Quaternion(), ONE = new THREE.Quaternion();
const about = (axis: THREE.Vector3, a: number) => TQ.setFromAxisAngle(axis, a);

/** The hero's own bearing over the clip, `k` of it. Run after the clip, with world matrices current. */
export function stand(s: Stance, root: THREE.Object3D, k: number) {
  s.bones.forEach((b, i) => s.clip[i]!.copy(b.quaternion)); s.bent = true;
  root.getWorldQuaternion(RQ); RI.copy(RQ).invert();
  const [spine, chest, feet] = s.bear as [number, number, number], [a, b, , c, d, l, r] = s.body as [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D], sum = spine + chest;
  turnBody(a, about(BX, spine * k * deg)); turnBody(b, about(BX, chest * k * deg)); turnBody(c, about(BX, -sum * 0.45 * k * deg)); turnBody(d, about(BX, -sum * 0.55 * k * deg)); // reading a bone refreshes what is above it; the rest once, at the end
  F.set(0, 0, 1).applyQuaternion(RQ);
  turnWorld(l, F, feet * k * deg, false); turnWorld(r, F, -feet * k * deg, false);
  a.updateWorldMatrix(false, true);
}

/** The roll of hands, arms and thighs shared along the skin by the twist bones: last, whatever posed the body. */
export function rollSkin(s: Stance) {
  for (const t of s.twists) { const q = Q.copy(t.inv).multiply(t.of.quaternion); t.bone.quaternion.copy(t.rest).multiply(N.setFromAxisAngle(BY, 2 * Math.atan2(q.w < 0 ? -q.y : q.y, Math.abs(q.w)) * t.k)); }
}

const HOLD = handAt0(), V6 = [0, 0, 0, 0, 0, 0], K6 = [0, 0, 0, 0, 0, 0], GP = new THREE.Vector3(), GQ = new THREE.Quaternion(), HP = new THREE.Vector3(), HQ = new THREE.Quaternion(), A = new THREE.Vector3(), L = new THREE.Vector3(), MID = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), W = new THREE.Vector3(), T = new THREE.Vector3(), P = new THREE.Vector3();
const BELT = new THREE.Matrix4(), GM = new THREE.Matrix4(), S1 = new THREE.Vector3(1, 1, 1), FRONT = new THREE.Quaternion(0, 0, 1, 0), REST_POLE = new THREE.Vector3(0, -1, -0.35).normalize();
/** A bone's place in the body's own space, Blender's axes. */
const spot = (b: THREE.Object3D, root: THREE.Object3D, out: THREE.Vector3) => root.worldToLocal(b.getWorldPosition(out)).applyQuaternion(Ci);

/**
 * The gun and both hands, after stand(): `h` this hero with this gun, `gun` a child of `root` (the avatar, facing +z), `d` what
 * the gun is doing, `now` for the recoil.
 */
export function holdGun(s: Stance, h: Handling, gun: THREE.Object3D, root: THREE.Object3D, pitch: number, d: Doing, now: number) {
  const kind = holdKind(h.id), R = s.hands.Right, own = h.own;
  root.getWorldQuaternion(RQ); RI.copy(RQ).invert();
  h.belt = null; h.hand("Right", d, HOLD);
  // the gun as the clip's own hand would carry it: gun = hand x hold back
  s.right[2].getWorldQuaternion(HQ).premultiply(RI).multiply(Q.copy(R.r0).invert());
  GQ.copy(HQ).multiply(Q.copy(HOLD.turn).invert());
  GP.copy(HOLD.wrist).applyQuaternion(GQ).negate().add(root.worldToLocal(s.right[2].getWorldPosition(V)));
  if (kind === "knife" || s.w < 0.01) {
    if (kind === "knife") { bendFingers(R, HOLD.fingers, s.w); bendFingers(s.hands.Left, RELAX, s.w * s.wl); }
    gun.position.copy(GP); gun.quaternion.copy(GQ);
    return;
  }
  const long = kind === "long", busy = !!d.busy, v = h.tilt(d, V6), low = s.low, aimed = s.aim;
  const tilt = busy ? Math.min(1, Math.max(Math.abs(v[3]!), Math.abs(v[4]!), Math.abs(v[5]!)) / 22) : 0;
  K6.fill(0); s.recoil.add(h.id, now, 1, K6);
  const kick = -K6[1]! * 0.6, up = (K6[3]! * (long ? 0.55 : 0.8) + (busy ? 0 : v[3]! * 0.5)) * deg + pitch * 0.8, cock = (K6[4]! * 0.6 + (busy ? 0 : v[4]! * 0.5)) * deg;
  const [, chest, , neck, head] = s.body as [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D];
  if (!long || h.id === "hornet") { // the shoulders square to it, so that both arms can be long
    spot(s.left[0], root, L).sub(spot(s.right[0], root, A));
    const sq = -Math.atan2(L.y, L.x) * (long ? 0.23 : 0.3) * (1 - 0.6 * tilt) * s.w;
    for (let i = 0; i < 3; i++) turnBody(s.body[i]!, about(BZ, sq));
  }
  if (kick) turnBody(chest, about(BX, -kick * 1.6 * s.w));
  // where the gun goes (moves.py place()): the stock in the shoulder, or a pistol in front of the chest
  spot(s.right[0], root, A); spot(s.left[0], root, L);
  const level = own.level ?? 0.2, eye = own.sight?.[2] ?? 0, at = MID, q = HQ, up01 = aimed * (1 - 0.7 * tilt);
  if (long) {
    q.setFromAxisAngle(BZ, (38 * low + 16 * tilt) * deg).multiply(FRONT).multiply(about(BX, (-34 * low + 13 * tilt) * deg + up)).multiply(about(BY, -24 * tilt * deg + cock));
    const b = own.butt ?? [0, -0.2, 0];
    at.set(0.04, -0.078 - 0.05 * low + kick - s.out, -0.02 + up01 * (Math.max(-0.02, Math.min(0.13, level - 0.034 - (eye - b[2]!))) + 0.02) - 0.075 * low - 0.085 * tilt).add(A).sub(V.fromArray(b).applyQuaternion(q));
  } else {
    q.setFromAxisAngle(BZ, (22 * low + 10 * tilt) * deg).multiply(FRONT).multiply(about(BX, (-38 * low + 24 * tilt) * deg + up)).multiply(about(BY, -16 * tilt * deg + cock));
    const r = s.arms[0].u + s.arms[0].v, y = (A.y + L.y) / 2;
    at.set(0, -r * (1.05 - 0.46 * low - 0.24 * tilt) + kick, 0.03 + up01 * (level - 0.06 - eye) - 0.2 * low - 0.1 * tilt).applyQuaternion(about(BX, -pitch * 0.8)); // up and down round the shoulders
    at.x = A.x * 0.32; at.y += y; at.z += A.z;
  }
  // the head to the sight, and with the look up or down
  if (own.look) {
    const w = aimed * (1 - 0.55 * tilt) * s.w, [x, y, z] = own.look as [number, number, number], look = N.setFromAxisAngle(BX, x * w).multiply(about(BY, y * w)).multiply(about(BZ, z * w));
    turnBody(neck, Q.copy(ONE).slerp(look, 0.62).premultiply(about(BX, 9 * tilt * deg - pitch * 0.3 * s.w)));
    turnBody(head, Q.copy(ONE).slerp(look, 0.38).premultiply(about(BX, -x * w * 0.45)).premultiply(about(BX, (8 * tilt - 4 * low) * deg - pitch * 0.3 * s.w)));
  }
  GM.compose(at, q, S1);
  // where loads are fetched from: the belt, on this gun
  s.hips.getWorldQuaternion(Q).premultiply(RI).multiply(s.hipsRest).premultiply(Ci).multiply(C); // the hips' turn from rest
  h.belt = BELT.compose(spot(s.hips, root, V), Q2.copy(ONE).slerp(Q, 0.6).multiply(FRONT), S1).premultiply(GM.invert());
  GP.lerp(at.applyQuaternion(C), s.w); GQ.slerp(q.premultiply(C).multiply(Ci), s.w);
  gun.position.copy(GP); gun.quaternion.copy(GQ);
  s.body[0]!.updateWorldMatrix(false, true);
  for (let i = 0; i < 2; i++) {
    const arm = i ? s.left : s.right, rest = s.arms[i]!, side: Side = i ? "Left" : "Right", w = s.w * (i ? s.wl : 1);
    if (w < 0.01) continue;
    h.hand(side, d, HOLD);
    root.worldToLocal(arm[0].getWorldPosition(A));
    W.copy(HOLD.wrist).applyQuaternion(GQ).add(GP);
    if (low > 0 || !own.elbow) P.set(i ? 0.55 : -0.62, -1, i ? -0.1 : -0.25); // carried low the elbows hang
    else P.copy(HOLD.elbow).applyQuaternion(GQ).add(GP).sub(T.addVectors(A, W).multiplyScalar(0.5));
    limb(rest, A, W, P, REST_POLE, MID, Q1, Q2);
    setTurn(arm[0], RQ, Q1, rest.r[0], w); setTurn(arm[1], RQ, Q2, rest.r[1], w); setTurn(arm[2], RQ, Q.copy(GQ).multiply(HOLD.turn), rest.r[2], w);
    bendFingers(s.hands[side], HOLD.fingers, w);
    arm[2].updateWorldMatrix(false, true);
  }
}

/** How far off the body a hero carries the gun in the menu, metres (a round belly needs more). */
const CARRY: Record<string, number> = { mama: 0.1, ammu: 0.06 };
export interface Carry { s: Stance; h: Handling; gun: THREE.Object3D; d: Doing }
/**
 * The menu's pose (the hero stage, the portraits): `gun` (weapon `id`) carried low across the body, the whole gun in view; add it to
 * the hero's root. `model` in its rest pose, unturned. Null without finger bones.
 */
export function carryGun(who: string, model: THREE.Object3D, id: string, gun: THREE.Object3D): Carry | null {
  const s = stanceOf(who, model);
  if (!s) return null;
  s.w = s.wl = s.low = 1; s.aim = 0; s.out = CARRY[who] ?? 0;
  return { s, h: new Handling(id, who, s.hands), gun, d: doing(id, -1, false, -1, { T: 0, since: -1 }) };
}
/** Holds it, after the clip; `root` turns the hero. */
export function poseCarry(c: Carry, root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  stand(c.s, root, c.s.w);
  holdGun(c.s, c.h, c.gun, root, 0, c.d, 0);
  rollSkin(c.s);
}

// ---------- first person ----------
/** An arm before the eye (Blender's tools/guns/hands.py elbow()): a wrist bends so far and no further, then the elbow comes round behind the hand, out of view. */
export interface FpArm { rest: ArmRest; bones: Arm; hand: HandRest; side: Side; fore: THREE.Vector3; upper: THREE.Vector3; set: boolean }
const FP_POLE = new THREE.Vector3(0, 0, -1), EL = new THREE.Vector3(), SH = new THREE.Vector3();
const over = (x: number, lo: number, hi: number) => { const y = Math.max(lo, Math.min(hi, x)), o = x - y; return y + Math.sign(o) * 8 * deg * (1 - Math.exp(-Math.abs(o) / (25 * deg))); };
/**
 * Both bones, the hand and the shoulder of one arm for a wrist at `w` turned `turn` from rest (`root`'s space: the eye at 0, looking
 * along -z). `aim` 0..1. The elbow follows its hand within a few frames, never at once.
 */
export function fpArm(f: FpArm, root: THREE.Object3D, id: string, w: THREE.Vector3, turn: THREE.Quaternion, aim: number, dt: number) {
  const x = f.side === "Right" ? 1 : -1, r = f.rest, h = f.hand, bolt = id === "kite" || id === "brute";
  if (id === "knife") SH.set(x * 0.2, -0.4, 0.04); else SH.set(x * (0.19 - 0.02 * aim), -0.25 + 0.05 * aim, 0.05 + 0.01 * aim);
  if (bolt && x > 0) P.set(0.85, -0.6, 0.25); else P.set(x * (0.75 - 0.35 * aim), -0.75, 0.25);
  const far = (r.u + r.v) * 0.95, off = V.subVectors(w, SH).length();
  if (off > far) SH.add(V.multiplyScalar((off - far) / off)); // a far reach carries the shoulder along
  limb(r, SH, w, P, FP_POLE, EL, Q1, Q2);
  V.subVectors(w, EL).normalize().applyQuaternion(Q.copy(turn).invert());
  const t = h.t, a = Math.atan2(-V.dot(h.p), V.dot(h.f)), b = Math.atan2(-V.dot(t), V.dot(h.f));
  const a1 = over(a, -32 * deg, 10 * deg), b1 = over(b, (bolt && x > 0 ? -32 : -20) * deg, 10 * deg), most = Math.max(Math.abs(a - a1), Math.abs(b - b1));
  if (most > 1e-4) {
    V.copy(h.f).addScaledVector(h.p, -Math.tan(a1)).addScaledVector(t, -Math.tan(b1)).applyQuaternion(turn).normalize();
    EL.copy(w).addScaledVector(V, -r.v);
    V.subVectors(SH, EL); V.y -= 0.25 * Math.min(1, most / (20 * deg)); V.z += 0.45 * Math.min(1, most / (20 * deg)); // leaning back and down
    SH.copy(EL).addScaledVector(V.normalize(), r.u);
  }
  const k = f.set ? 1 - Math.exp(-dt * 14) : 1; f.set = true;
  f.fore.lerp(V.subVectors(EL, w).normalize(), k).normalize(); f.upper.lerp(V.subVectors(SH, EL).normalize(), k).normalize();
  EL.copy(w).addScaledVector(f.fore, r.v); SH.copy(EL).addScaledVector(f.upper, r.u);
  limb(r, SH, w, V.addVectors(SH, w).multiplyScalar(-0.5).add(EL).addScaledVector(P, 0.02), FP_POLE, EL, Q1, Q2);
  root.getWorldQuaternion(RQ);
  const [arm, fore, hand] = f.bones, collar = arm.parent!;
  collar.position.copy(collar.parent!.worldToLocal(root.localToWorld(V.copy(SH)).sub(arm.getWorldPosition(T)).add(collar.getWorldPosition(W2)))); // the whole shoulder moves, out of view
  collar.updateWorldMatrix(false, true);
  setTurn(arm, RQ, Q1, r.r[0]); setTurn(fore, RQ, Q2, r.r[1]); setTurn(hand, RQ, turn, r.r[2]);
}
const W2 = new THREE.Vector3();
