// Reload choreography: the gun's tilt, the support (left) hand, the load (magazine, shell, round, speedloader) and the
// action (charging handle, bolt, slide, pump, cylinder) as pure functions of reload progress k (0..1), plus the sound
// cues on the way. render.ts poses the first-person hands and the gun's parts from a sample; game.ts plays the cues.
// Offsets are gun-local metres (grip at 0, barrel along -z), from where each thing sits on the gun.
import * as THREE from "three";
import { WEAPONS, type Player } from "@breachline/game";
import { gripPose, type Grip, type GripPose, type HandRig } from "./guns";

export type V3 = [number, number, number];
type Ease = "io" | "in" | "out";
interface Key<T> { t: number; v: T; e: Ease }
/** Where the left hand is: on its usual grip, on the load (wherever the load is), on the action. */
export const FORE = 0, LOAD = 1, ACTION = 2;
export type Anchor = typeof FORE | typeof LOAD | typeof ACTION;
export type Cue = "out" | "in" | "rack" | "shell";
/** mag: pulled by the hand and dropped; drop: falls free (pistols); shells / rounds: loaded one at a time; cylinder: a revolver. */
export type Style = "mag" | "drop" | "shells" | "rounds" | "cylinder";
export interface Plan {
  style: Style;
  /** The gun's pose change at full tilt (viewmodel space, added to VIEW_POSE): turned to show the hand's work. */
  tilt: { pos: V3; rot: V3 };
  tiltK: Key<number>[];
  hand: Key<{ a: Anchor; off: V3 }>[];
  right: Key<number>[];
  load: Key<V3>[];
  loadRot: Key<V3>[];
  show: { t: number; on: boolean }[];
  action: Key<V3>[];
  actionRot: Key<V3>[];
  cues: { t: number; cue: Cue }[];
  /** The charging handle the left hand pulls when the gun has no action part for it (gun-local, right of the receiver). */
  rackAt?: V3;
  /** The left hand works the action part from its side (a revolver's cylinder). */
  rackSide?: boolean;
  /** Where the new load is fetched from (gun-local): third person moves that to the belt. */
  pouch?: V3;
}

const Z: V3 = [0, 0, 0];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const ease = (e: Ease, x: number) => (e === "in" ? x * x : e === "out" ? 1 - (1 - x) ** 3 : x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** Plan builder: each call adds a key at time t (keys per track in time order); the eases shape the way *into* a key. */
class B {
  p: Plan;
  constructor(style: Style, tilt: Plan["tilt"], shown: boolean) {
    const z = <T>(v: T): Key<T>[] => [{ t: 0, v, e: "io" }];
    this.p = { style, tilt, tiltK: z(0), hand: z({ a: FORE, off: Z }), right: z(0), load: z(Z), loadRot: z(Z), show: [{ t: 0, on: shown }], action: z(Z), actionRot: z(Z), cues: [] };
  }
  tilt(t: number, v: number) { this.p.tiltK.push({ t, v, e: "io" }); return this; }
  hand(t: number, a: Anchor, off = Z, e: Ease = "io") { this.p.hand.push({ t, v: { a, off }, e }); return this; }
  /** The right hand: 0 on its grip, 1 on the action part (a bolt), following it. */
  right(t: number, w: number) { this.p.right.push({ t, v: w, e: "io" }); return this; }
  load(t: number, off: V3, rot = Z, e: Ease = "io") { this.p.load.push({ t, v: off, e }); this.p.loadRot.push({ t, v: rot, e }); return this; }
  /** The hand carries the load: both move as one. */
  carry(t: number, off: V3, rot = Z, e: Ease = "io") { return this.hand(t, LOAD, off, e).load(t, off, rot, e); }
  act(t: number, off: V3, rot = Z, e: Ease = "io") { this.p.action.push({ t, v: off, e }); this.p.actionRot.push({ t, v: rot, e }); return this; }
  /** The left hand works the action part: both move as one. */
  rack(t: number, off: V3, rot = Z, e: Ease = "io") { return this.hand(t, ACTION, off, e).act(t, off, rot, e); }
  show(t: number, on: boolean) { this.p.show.push({ t, on }); return this; }
  cue(t: number, cue: Cue) { this.p.cues.push({ t, cue }); return this; }
  /** Every track ends at rest at k = 1: the hands on their grips, the load seated, the action home, the gun untilted. */
  done() {
    const p = this.p, end = <T>(keys: Key<T>[], v: T) => { if (keys[keys.length - 1]!.t < 1) keys.push({ t: 1, v, e: "io" }); };
    end(p.tiltK, 0); end(p.hand, { a: FORE, off: Z }); end(p.right, 0); end(p.load, Z); end(p.loadRot, Z); end(p.action, Z); end(p.actionRot, Z);
    return p;
  }
}

/** A bolt worked by the right hand from `t` (it takes the knob, lifts, pulls back by `back`, pushes home, lets go):
 * open only (`close` false: it stays back), or the whole cycle. */
const BOLT_UP: V3 = [-0.01, 0.014, 0], BOLT_TURN: V3 = [0, 0, 0.9];
function boltOpen(b: B, t: number, back: V3) {
  return b.right(t, 0).act(t, Z).right(t + 0.05, 1).act(t + 0.05, Z).act(t + 0.09, BOLT_UP, BOLT_TURN).act(t + 0.14, add(BOLT_UP, back), BOLT_TURN).cue(t + 0.14, "rack");
}
function boltClose(b: B, t: number, back: V3, end: number) {
  return b.act(t, add(BOLT_UP, back), BOLT_TURN).act(t + 0.04, BOLT_UP, BOLT_TURN).act(t + 0.07, Z, Z).cue(t + 0.07, "rack").right(t + 0.08, 1).right(end, 0);
}

/**
 * Magazine guns. `pull`: the way out of the well (clear of it); `pouch`: where the hand fetches the new one (below the
 * view, toward the body); `rock`: the magazine rocks out (an AK's curved one); `at`: the charging handle the hand
 * works after (right side of the receiver); `bolt`: a bolt action, cycled by the right hand instead.
 */
interface MagCfg { pull: V3; pouch: V3; tilt: Plan["tilt"]; at?: V3; rock?: number; bolt?: V3 }
function magPlan(c: MagCfg) {
  const b = new B("mag", c.tilt, true), P = c.pull, rock: V3 = [c.rock ?? 0, 0, 0];
  b.tilt(0.14, 1).hand(0.11, LOAD).load(0.11, Z);
  b.cue(0.13, "out").carry(0.15, mul(P, 0.12), mul(rock, 0.3), "out").carry(0.25, P, rock); // unlatched, then pulled clear
  b.load(0.42, add(P, [-0.03, -0.55, 0.06]), [0.9, 0.3, 0.7], "in").show(0.42, false); // let go: it falls out of view
  b.hand(0.39, LOAD, c.pouch); // the hand goes down for the new one
  b.load(0.43, c.pouch).show(0.43, true).carry(0.46, c.pouch);
  b.carry(0.6, add(mul(P, 1.15), [0, 0, 0.01]), mul(rock, 1.2)).carry(0.66, mul(P, 0.3), mul(rock, 0.3)).carry(0.7, Z, Z, "out"); // up into the well
  b.hand(0.74, LOAD, [0, -0.035, 0.005]).hand(0.78, LOAD, Z, "out").cue(0.78, "in"); // a slap on the base seats it
  if (c.bolt) { // the left hand back on its grip while the right works the bolt
    b.hand(0.86, FORE);
    boltOpen(b, 0.74, c.bolt);
    boltClose(b, 0.88, c.bolt, 1);
  } else { // the charging handle on the right, reached under the gun (the forearm stays below it): pulled back, let go
    b.hand(0.83, ACTION).hand(0.87, ACTION, [0, -0.005, 0.05]).hand(0.91, ACTION, Z, "out").cue(0.91, "rack")
      .hand(0.955, FORE, [0, -0.05, 0.03]).hand(1, FORE); // back under the handguard, not over it
  }
  b.p.rackAt = c.at; b.p.pouch = c.pouch;
  return b.tilt(0.84, 1).done();
}

/** Pistol: the slide locks back, the magazine drops free, the hand brings the new one up into the grip and slaps it
 * home, the slide slams forward (the right thumb on the release: the left forearm would cover the gun racking it). */
function dropPlan(pull: V3, pouch: V3, tilt: Plan["tilt"]) {
  const b = new B("drop", tilt, true);
  b.p.pouch = pouch;
  b.tilt(0.12, 1).load(0.05, Z).cue(0.06, "out").load(0.15, pull, Z, "in").load(0.32, add(pull, [-0.02, -0.45, 0.05]), [0.8, 0, 0.6], "in").show(0.32, false);
  b.hand(0.08, FORE).hand(0.28, LOAD, pouch);
  b.load(0.33, pouch).show(0.33, true).carry(0.35, pouch).carry(0.52, mul(pull, 1.15)).carry(0.6, Z, Z, "out");
  b.hand(0.65, LOAD, [0, -0.03, 0.005]).hand(0.7, LOAD, Z, "out").cue(0.7, "in");
  b.act(0.06, [0, 0, 0.028], Z, "out").act(0.7, [0, 0, 0.028]).act(0.75, Z, Z, "out").cue(0.75, "rack");
  return b.tilt(0.78, 1).hand(0.9, FORE).done();
}

/** Shotgun: shells one at a time up into the loading port under the receiver, then the pump racked. */
function shellPlan(n: number, pouch: V3, entry: V3, pump: V3, tilt: Plan["tilt"]) {
  const b = new B("shells", tilt, false), gap = 0.55 / n;
  b.p.pouch = pouch;
  b.tilt(0.12, 1).hand(0.12, LOAD, pouch).load(0.12, pouch).show(0.12, true);
  for (let i = 0; i < n; i++) {
    const s = 0.12 + i * gap;
    b.carry(s + 0.02, pouch).carry(s + gap * 0.5, entry).carry(s + gap * 0.75, Z).cue(s + gap * 0.72, "shell").show(s + gap * 0.76, false);
    if (i < n - 1) b.hand(s + gap, LOAD, pouch).load(s + gap, pouch).show(s + gap, true);
  }
  b.hand(0.78, FORE).act(0.8, Z).hand(0.8, FORE).hand(0.85, FORE, pump).act(0.85, pump).cue(0.85, "rack");
  b.hand(0.9, FORE, Z, "out").act(0.9, Z, Z, "out").cue(0.9, "rack");
  return b.tilt(0.84, 1).done();
}

/** Bolt action fed from the top: the right hand opens the bolt, the left presses rounds in one at a time, the bolt closes. */
function roundsPlan(n: number, pouch: V3, above: V3, back: V3, tilt: Plan["tilt"]) {
  const b = new B("rounds", tilt, false), gap = 0.5 / n;
  b.p.pouch = pouch;
  b.tilt(0.1, 1);
  boltOpen(b, 0.04, back).right(0.24, 1).right(0.3, 0);
  b.hand(0.14, FORE).hand(0.3, LOAD, pouch).load(0.3, pouch).show(0.3, true);
  for (let i = 0; i < n; i++) {
    const s = 0.3 + i * gap;
    b.carry(s + 0.02, pouch).carry(s + gap * 0.55, above).carry(s + gap * 0.75, Z).cue(s + gap * 0.74, "shell").show(s + gap * 0.76, false);
    if (i < n - 1) b.hand(s + gap, LOAD, pouch).load(s + gap, pouch).show(s + gap, true);
  }
  b.hand(0.88, FORE).right(0.74, 0).right(0.8, 1);
  boltClose(b, 0.82, back, 0.95);
  return b.tilt(0.86, 1).done();
}

/** Revolver: cylinder out, a speedloader in, cylinder flicked home. `out`: the swung-out cylinder's offset. */
function cylinderPlan(out: V3, turn: V3, pouch: V3, tilt: Plan["tilt"]) {
  const b = new B("cylinder", tilt, false);
  b.p.pouch = pouch;
  b.tilt(0.12, 1).hand(0.12, ACTION).act(0.12, Z).rack(0.2, out, turn).cue(0.2, "out");
  b.hand(0.36, LOAD, pouch).load(0.36, pouch).show(0.36, true).carry(0.38, pouch).carry(0.54, add(out, [0, 0, 0.05])).carry(0.6, out).cue(0.6, "in");
  b.show(0.64, false).hand(0.64, LOAD, out).hand(0.7, ACTION, out).act(0.7, out, turn).rack(0.78, Z, Z, "out").cue(0.78, "rack");
  b.p.rackSide = true;
  return b.tilt(0.8, 1).hand(0.95, FORE).done();
}

// Tilts: canted clockwise (left side up, the well toward the left hand), muzzle a little up and in toward the centre.
const T_LONG: Plan["tilt"] = { pos: [-0.07, 0.06, 0.02], rot: [0.22, 0.35, -0.5] };
const T_PISTOL: Plan["tilt"] = { pos: [-0.06, 0.05, 0.02], rot: [0.3, 0.3, -0.45] };
const POUCH: V3 = [-0.05, -0.36, 0.16];

/** Per weapon (guns.ts gunMesh makes the parts these move). */
const PLANS: Record<string, () => Plan> = {
  pip: () => dropPlan([0, -0.09, 0.023], POUCH, T_PISTOL),
  needle: () => cylinderPlan([-0.045, -0.03, 0], [0, 0, 0.5], POUCH, { pos: [-0.06, 0.05, 0.02], rot: [0.35, 0.3, -0.35] }),
  hornet: () => magPlan({ pull: [0, -0.15, 0], pouch: POUCH, tilt: T_LONG, at: [0.025, 0.03, -0.06] }),
  wasp: () => magPlan({ pull: [0, -0.14, 0], pouch: POUCH, tilt: T_LONG, at: [0.025, 0.05, -0.06] }),
  ranger: () => magPlan({ pull: [0, -0.19, -0.02], pouch: POUCH, tilt: T_LONG, at: [0.03, 0.09, -0.06] }),
  lancer: () => magPlan({ pull: [0, -0.17, -0.07], pouch: POUCH, tilt: T_LONG, rock: 0.35, at: [0.025, 0.085, -0.1] }),
  halberd: () => magPlan({ pull: [0, -0.17, -0.07], pouch: POUCH, tilt: T_LONG, rock: 0.35, at: [0.025, 0.085, -0.1] }),
  mauler: () => magPlan({ pull: [0, -0.19, -0.08], pouch: POUCH, tilt: T_LONG, rock: 0.35, at: [0.028, 0.095, -0.115] }),
  gale: () => magPlan({ pull: [0, -0.11, 0.01], pouch: [-0.08, -0.34, 0], tilt: { pos: [-0.12, -0.01, -0.1], rot: [0.12, 0.5, -0.65] }, // bullpup: swung left and rolled so its well (behind the grip) faces the eye, clear of the right forearm
    at: [0.025, 0.07, -0.15] }),
  kite: () => magPlan({ pull: [0, -0.07, 0], pouch: POUCH, tilt: T_LONG, bolt: [0, 0, 0.06] }),
  brute: () => shellPlan(3, POUCH, [0, -0.06, 0.05], [0, 0, 0.075], { pos: [-0.06, 0.06, 0], rot: [0.18, 0.35, -0.75] }),
  longbow: () => roundsPlan(2, POUCH, [0.005, 0.06, 0.02], [0, 0, 0.07], { pos: [-0.08, 0.03, -0.03], rot: [0.12, 0.3, -0.15] }),
};
const built = new Map<string, Plan | null>();
/** The reload plan for weapon `id`, or null (the knife). */
export function reloadPlan(id: string): Plan | null {
  let p = built.get(id);
  if (p === undefined) built.set(id, (p = PLANS[id]?.() ?? null));
  return p;
}

/** The weapon `p` holds. */
export const heldWeapon = (p: Player) => (p.slot === "knife" ? "knife" : p.slot === "primary" && p.primary ? p.primary : p.sidearm);
/** Reload progress 0..1, or -1 when not reloading. ponytail: the haste factor is read now, not when the reload began
 * (the rules don't keep the start): a haste running out mid-reload jumps it ahead; keep the start if that shows. */
export function reloadProgress(p: Player, now: number) {
  const w = WEAPONS[heldWeapon(p)];
  if (!w || !(p.reloadUntil > now)) return -1;
  const dur = w.reload * (p.buffs.haste > now ? 0.7 : 1);
  return Math.min(1, Math.max(0, 1 - (p.reloadUntil - now) / dur));
}

/** One moment of a plan: what render.ts applies. Reuse one (newSample()): sampling allocates nothing. */
export interface Sample {
  tilt: number;
  /** A short jolt (0..1) as a magazine seats or the action slams home. */
  bump: number;
  /** The left hand: between anchor handA and handB at handE, plus `hand`. */
  handA: Anchor; handB: Anchor; handE: number; hand: V3;
  /** The right hand: 0 on its grip .. 1 on the action part (where `action` puts it). */
  right: number;
  load: V3; loadRot: V3; show: boolean;
  action: V3; actionRot: V3;
}
export const newSample = (): Sample => ({ tilt: 0, bump: 0, handA: FORE, handB: FORE, handE: 0, hand: [0, 0, 0], right: 0, load: [0, 0, 0], loadRot: [0, 0, 0], show: true, action: [0, 0, 0], actionRot: [0, 0, 0] });

/** The segment k falls in (segI) and how far along it, eased (segE): module scratch, so sampling allocates nothing. */
let segI = 0, segE = 0;
function seg<T>(keys: Key<T>[], k: number) {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1]!.t <= k) i++;
  const a = keys[i]!, b = keys[i + 1];
  segI = i;
  segE = b ? ease(b.e, Math.min(1, Math.max(0, (k - a.t) / (b.t - a.t || 1)))) : 0;
}
function num(keys: Key<number>[], k: number) {
  seg(keys, k);
  const a = keys[segI]!.v;
  return a + ((keys[segI + 1] ?? keys[segI]!).v - a) * segE;
}
function v3(keys: Key<V3>[], k: number, out: V3) {
  seg(keys, k);
  const a = keys[segI]!.v, b = (keys[segI + 1] ?? keys[segI]!).v;
  for (let j = 0; j < 3; j++) out[j] = a[j]! + (b[j]! - a[j]!) * segE;
}

export function samplePlan(p: Plan, k: number, out: Sample) {
  out.tilt = num(p.tiltK, k);
  out.right = num(p.right, k);
  seg(p.hand, k);
  const a = p.hand[segI]!.v, b = (p.hand[segI + 1] ?? p.hand[segI]!).v;
  out.handA = a.a; out.handB = b.a; out.handE = segE;
  for (let j = 0; j < 3; j++) out.hand[j] = a.off[j]! + (b.off[j]! - a.off[j]!) * segE;
  v3(p.load, k, out.load); v3(p.loadRot, k, out.loadRot);
  v3(p.action, k, out.action); v3(p.actionRot, k, out.actionRot);
  out.show = p.show[0]!.on;
  for (const s of p.show) if (s.t <= k) out.show = s.on;
  out.bump = 0;
  for (const c of p.cues) if ((c.cue === "in" || c.cue === "rack") && c.t <= k) out.bump = Math.max(out.bump, Math.exp(-(k - c.t) * 60));
  return out;
}

const CUES: Cue[] = [];
/** The cues of weapon `id`'s plan in (k0, k1], in order (one reused array: read it before the next call). */
export function reloadCues(id: string, k0: number, k1: number) {
  const p = reloadPlan(id);
  CUES.length = 0;
  if (p) for (const c of p.cues) if (c.t > k0 && c.t <= k1) CUES.push(c.cue);
  return CUES;
}

/**
 * Moves a gun's load and action parts (guns.ts gunMesh: userData.load / userData.action, each with its seat in
 * userData.seat and seatRot) to a sample. `third`: someone else's gun, seen from outside: their hand doesn't carry
 * it, so a load away from its seat is hidden.
 */
export function poseParts(gun: THREE.Object3D, s: Sample, third = false) {
  const load = gun.userData.load as THREE.Object3D | undefined, act = gun.userData.action as THREE.Object3D | undefined;
  if (load) {
    place(load, s.load, s.loadRot);
    load.visible = s.show && (!third || Math.abs(s.load[0]) + Math.abs(s.load[1]) + Math.abs(s.load[2]) < 0.03);
  }
  if (act) place(act, s.action, s.actionRot);
}
function place(o: THREE.Object3D, off: V3, rot: V3) {
  const seat = o.userData.seat as THREE.Vector3, r = o.userData.seatRot as number;
  o.position.set(seat.x + off[0], seat.y + off[1], seat.z + off[2]);
  o.rotation.set(r + rot[0], rot[1], rot[2]);
}

const TP = newSample();
/** Third person: someone's gun mid-reload (k -1: not reloading, every part home). */
export function reloadAvatarGun(gun: THREE.Object3D | undefined, id: string, k: number) {
  const p = gun && reloadPlan(id);
  if (p) poseParts(gun, samplePlan(p, k < 0 ? 1 : k, TP), true);
}

const HOLD = { thumb: [30, 40, 30], index: [60, 70, 50], middle: [60, 70, 50], ring: [60, 70, 50], pinky: [60, 70, 50] } as const satisfies Grip["curl"];
const FLAT = { thumb: [10, 20, 10], index: [10, 15, 10], middle: [10, 15, 10], ring: [15, 20, 15], pinky: [15, 20, 15] } as const satisfies Grip["curl"];
const PINCH = { thumb: [30, 40, 30], index: [50, 60, 40], middle: [70, 80, 60], ring: [80, 90, 70], pinky: [80, 90, 70] } as const satisfies Grip["curl"];
const RG_P = new THREE.Vector3();
/** A part's box (its own frame) and a point of it in gun space at its seat: fx, fy, fz pick the point (0 min .. 1 max). */
function partPoint(o: THREE.Mesh, fx: number, fy: number, fz: number): [number, number, number] {
  const b = o.geometry.boundingBox!, seat = o.userData.seat as THREE.Vector3;
  RG_P.set(b.min.x + (b.max.x - b.min.x) * fx, b.min.y + (b.max.y - b.min.y) * fy, b.min.z + (b.max.z - b.min.z) * fz);
  return RG_P.applyAxisAngle(X_AXIS, o.userData.seatRot as number).add(seat).toArray();
}
const X_AXIS = new THREE.Vector3(1, 0, 0);
/**
 * The hands' anchors on `gun` for weapon `id`, as GripPoses: the left hand's [its own grip (`fore`), round the load's
 * base, on the action (beside a revolver's cylinder, or round a charging handle from below)] and the right hand's on a bolt's knob (null: no bolt). Made once per hero and gun.
 */
export function reloadGrips(gun: THREE.Object3D, id: string, rigs: [HandRig, HandRig], scale: number, fore: GripPose) {
  const plan = reloadPlan(id), load = gun.userData.load as THREE.Mesh | undefined, act = gun.userData.action as THREE.Mesh | undefined;
  let hold = fore, work = fore, bolt: GripPose | null = null;
  if (load) {
    // palm up under its base, fingers forward round its front: the load stays in sight above the hand
    const b = load.geometry.boundingBox!, tall = b.max.y - b.min.y > 0.06;
    // a shell or round lies along the flat fingers, its back end in the palm
    const grip: Grip = tall ? { at: partPoint(load, 0.5, 0, 0.5), r: 0.012, palm: [0.25, 1, 0], index: [-1, 0.25, 0], curl: HOLD }
      : { at: partPoint(load, 0.5, 0, 0.85), r: 0.012, palm: [0.25, 1, 0], index: [-1, 0.25, 0], curl: FLAT };
    hold = gripPose(rigs[1], grip, scale);
  }
  if (act && act.geometry.boundingBox!.max.x > 0.02) bolt = gripPose(rigs[0], { at: partPoint(act, 1, 0.5, 0.5), r: 0.02, palm: [-1, 0, 0], index: [0, 0, 1], curl: PINCH }, scale); // the knob sticks out right: taken from beside it, fingers over it
  else if (act && plan?.rackSide) work = gripPose(rigs[1], { at: partPoint(act, 0, 0.5, 0.5), r: 0.016, palm: [1, 0, 0], index: [0, 1, -0.3], curl: PINCH }, scale);
  // from under the gun: palm toward it on its right side, fingers up round the handle
  if (plan?.rackAt) work = gripPose(rigs[1], { at: plan.rackAt, r: 0.016, palm: [-1, 0, 0], index: [0, 0, -1], curl: PINCH }, scale);
  return { left: [fore, hold, work] as const, bolt };
}
