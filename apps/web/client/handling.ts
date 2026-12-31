// How the guns are handled: the same holds, reloads, bolts and recoil as in the Blender files (tools/guns/show.py), played from
// their keys instead of from baked frames. handling.json (tools/cast/handling.py) has, per gun, when its parts move and what
// each hand holds when; and per hero, each hold worked out on that hero's own hands. One small file does first person, other
// players and the menu, for every hero.
//
// Inside this file everything is in the guns' own space as they were modelled: metres, x right, y forward (the barrel), z up.
// The game's gun space (barrel along -z) is that turned by C; hands leave this file already turned.
import * as THREE from "three";
import raw from "./handling.json";

type Ease = "io" | "in" | "out" | "lin";
export type Side = "Right" | "Left";
/** [time, ...values, the ease into it] */
type Key = (number | string)[];
interface Hold { part: string | null; w: number[]; q: number[]; f: number[] }
interface Show {
  clips: Record<string, [number, number]>; cues: [number, string][]; tilt: Key[]; press: Key[]; parts: Record<string, Key[]>;
  home: Record<string, number[]>; up: Record<string, string | null>; vis: Record<string, [number, number][]>; bumps: number[][]; shots: number[];
  at: Record<string, number[] | null>; kick: [number, number, number, number]; rate: number; reload: number;
}
interface Own { holds: Record<string, Hold> & { pull?: number[] }; look?: number[]; level?: number; butt?: number[]; sight?: number[]; elbow?: Record<Side, number[]>; elbows?: Record<Side, number[]> }
interface HandAxes { f: number[]; p: number[]; bend: number[]; thumb: number[]; s: number }
type Plan = Record<Side, [number, number, string, number, number, number][]>;
const DATA = raw as unknown as {
  guns: Record<string, Show & { plan: Plan }>;
  who: Record<string, { hands: Record<Side, HandAxes>; guns: Record<string, Own & { plan?: Plan }> }>;
};
export const HANDLED = Object.keys(DATA.guns);
export const gunData = (id: string) => DATA.guns[id];

const V = () => new THREE.Vector3(), Qn = () => new THREE.Quaternion(), M4 = () => new THREE.Matrix4();
const vec = (a: ArrayLike<number>, i = 0) => new THREE.Vector3(a[i], a[i + 1], a[i + 2]);
/** Blender's quaternions are written w first. */
const quat = (a: number[]) => new THREE.Quaternion(a[1], a[2], a[3], a[0]);
/** The guns' space → the game's: a quarter turn about x. */
export const C = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), Ci = C.clone().invert();
const R = Math.PI / 180;

export const smooth = (x: number) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * x * (x * (6 * x - 15) + 10); };
const EASE: Record<Ease, (x: number) => number> = { io: smooth, in: (x) => x * x, out: (x) => 1 - (1 - x) ** 3, lin: (x) => x };
/** A track's `n` values at `t`, into `out`: held before its first key (at zero) and after its last. */
function track(keys: Key[] | undefined, t: number, n: number, out: number[]) {
  let i = -1;
  if (keys) while (i + 1 < keys.length && (keys[i + 1]![0] as number) <= t) i++;
  const a = i >= 0 ? keys![i]! : null, b = keys && i >= 0 && i + 1 < keys.length ? keys[i + 1]! : null;
  const k = b ? EASE[b[n + 1] as Ease]((t - (a![0] as number)) / ((b[0] as number) - (a![0] as number))) : 0;
  for (let j = 0; j < n; j++) { const u = a ? (a[j + 1] as number) : 0; out[j] = b ? u + ((b[j + 1] as number) - u) * k : u; }
  return out;
}

/** How far each gun's slide or bolt travels with a shot (mm); the rest are worked by hand or have a cylinder. */
const TRAVEL: Record<string, number> = { pip: -42, hornet: -50, wasp: -46, ranger: -62, lancer: -72, halberd: -72, mauler: -72, gale: -58 };
/** Guns whose action is worked by hand after each shot: the "fire" clip has it. */
export const BY_HAND = new Set(["kite", "longbow", "brute"]);

/** What a gun is doing: a time in its own clips, how long ago it last fired, and whether it is being reloaded. */
export interface Doing { T: number; since: number; busy?: boolean }
/** Into clip `n`, `t` seconds after it started: false once it is over. */
function into(g: Show, n: string, t: number, out: Doing) { const c = g.clips[n]; if (!c || t < 0 || t >= c[1] - c[0]) return false; out.T = c[0] + t; return true; }
/** Seconds from the start of a clip to its shot. */
const lead = (g: Show, n: string) => { const c = g.clips[n]!, s = g.shots.find((x) => x >= c[0] - 1e-6 && x < c[1]); return s === undefined ? 0 : s - c[0]; };
/**
 * Reload progress `k` (-1: none; `empty`: the magazine was) and seconds since the last shot (-1: none) → what it is doing. A gun worked by hand goes through its bolt or pump after each shot.
 */
export function doing(id: string, k: number, empty: boolean, since: number, out: Doing, aimed = false): Doing {
  const g = DATA.guns[id]!, r = (empty && g.clips["reload-empty"]) || g.clips.reload, shot = aimed ? "aim-fire" : "fire";
  out.since = since; out.busy = k >= 0 && !!r;
  if (out.busy) out.T = r![0] + Math.min(k, 0.9999) * (r![1] - r![0]);
  else if (!(BY_HAND.has(id) && since >= 0 && into(g, shot, since + lead(g, shot), out))) out.T = g.clips.idle![0] + 0.45;
  return out;
}

const P6 = [0, 0, 0, 0, 0, 0], E = new THREE.Euler(0, 0, 0, "ZYX"), LQ = Qn(), LV = V(), ONE = new THREE.Vector3(1, 1, 1);
/** Part `k`'s move at `d`, into P6: mm and degrees. */
function move(id: string, g: Show, k: string, d: Doing) {
  track(g.parts[k], d.T, 6, P6);
  const s = d.since;
  if (s >= 0 && s < 0.3) {
    if ((k === "slide" || k === "bolt") && TRAVEL[id]) { const len = Math.min(0.075, 0.82 / g.rate), x = s / len; if (x < 1) P6[1]! += TRAVEL[id]! * (x < 0.35 ? smooth(x / 0.35) : 1 - smooth((x - 0.35) / 0.65)); }
    if (k === "trigger") P6[3]! -= 13 * (1 - smooth((s - 0.05) / 0.05));
    if (k === "hammer" && id === "pip") P6[3]! += 34 * (1 - smooth((s - 0.03) / 0.045));
    if (k === "cyl") P6[4]! -= 45 * (1 - smooth(s / 0.12)); // the next chamber comes round
  }
  return P6;
}
const shown = (g: Show, k: string, t: number) => { const v = g.vis[k]; if (!v) return true; let on = v[0]![0] <= 0 ? !!v[0]![1] : true; for (const [a, b] of v) if (a <= t + 1e-6) on = !!b; return on; };
/** Part `k` in its parent. */
function local(id: string, g: Show, k: string, d: Doing, out: THREE.Matrix4) {
  const v = move(id, g, k, d), h = g.home[k]!;
  return out.compose(LV.set(h[0]! + v[0]! / 1000, h[1]! + v[1]! / 1000, h[2]! + v[2]! / 1000), LQ.setFromEuler(E.set(v[3]! * R, v[4]! * R, v[5]! * R, "ZYX")), ONE);
}
/** Part `k` on the gun. */
function onGun(id: string, g: Show, k: string, d: Doing, out: THREE.Matrix4): THREE.Matrix4 {
  out.identity();
  for (let p: string | null | undefined = k; p && p !== "root"; p = g.up[p]) out.premultiply(local(id, g, p, d, LM));
  return out;
}
const LM = M4();

/** One hero's hands: rest turns of its bones and the axes its fingers bend about, read from the model once, in its rest pose. */
export interface HandRest {
  side: Side; hand: THREE.Object3D; bones: THREE.Object3D[]; // the finger bones, index to thumb, three each
  r0: THREE.Quaternion; rest: THREE.Quaternion[]; before: THREE.Quaternion[]; // their rest turns, and each one's parent's, turned back
  f: THREE.Vector3; p: THREE.Vector3; bend: THREE.Vector3; thumb: THREE.Vector3; t: THREE.Vector3; pg: THREE.Vector3; fg: THREE.Vector3; s: number; // f: along the fingers, p: the way the palm looks, t: toward the thumb; pg, fg: the same in the guns' space
}
const NAMES = ["Index", "Middle", "Ring", "Pinky", "Thumb"] as const;
/** `model`: in its rest pose, facing +z, unturned. Null without finger bones or for a hero nobody has worked out. */
export function handRest(who: string, model: THREE.Object3D, side: Side): HandRest | null {
  const a = DATA.who[who]?.hands[side], find = (n: string) => { let f: THREE.Object3D | undefined; model.traverse((o) => { if (!f && o.name.endsWith(n)) f = o; }); return f; };
  const hand = find(`${side}Hand`), bones = NAMES.flatMap((n) => [1, 2, 3].map((i) => find(`${side}Hand${n}${i}`)));
  if (!a || !hand || bones.some((b) => !b)) return null;
  model.updateWorldMatrix(true, true);
  const wq = (o: THREE.Object3D) => o.getWorldQuaternion(Qn()), list = bones as THREE.Object3D[], to = (v: number[]) => vec(v).applyQuaternion(C);
  return { side, hand, bones: list, r0: wq(hand), rest: list.map(wq), before: list.map((_, i) => wq(i % 3 ? list[i - 1]! : hand).invert()), f: to(a.f), p: to(a.p), bend: to(a.bend), thumb: to(a.thumb), t: list[0]!.getWorldPosition(V()).sub(list[9]!.getWorldPosition(V())).projectOnPlane(to(a.f)).normalize(), pg: vec(a.p), fg: vec(a.f), s: a.s };
}
const J = Qn(), J2 = Qn();
/** Bends one hand's fingers: 20 numbers (radians), four a finger: spread, then its three joints. `w`: how much of it. */
export function bendFingers(h: HandRest, a: ArrayLike<number>, w = 1) {
  for (let i = 0; i < 15; i++) {
    const n = (i / 3) | 0, j = i % 3, axis = n === 4 ? h.thumb : h.bend;
    J.setFromAxisAngle(axis, a[n * 4 + 1 + j]!);
    if (j === 0) J.premultiply(J2.setFromAxisAngle(n === 4 ? h.f : h.p, a[n * 4]! * h.s));
    J.premultiply(h.before[i]!).multiply(h.rest[i]!);
    if (w >= 1) h.bones[i]!.quaternion.copy(J); else h.bones[i]!.quaternion.slerp(J, w);
  }
}

/** Where one hand is, on the gun (the game's gun space): the wrist, the hand's turn from its rest, the fingers. */
export interface HandAt { wrist: THREE.Vector3; turn: THREE.Quaternion; fingers: number[]; elbow: THREE.Vector3 }
export const handAt0 = (): HandAt => ({ wrist: V(), turn: Qn(), fingers: new Array(20).fill(0), elbow: V() });

const RELAX = [0.04, 0.22, 0.30, 0.18, 0, 0.30, 0.36, 0.22, -0.03, 0.36, 0.40, 0.25, -0.08, 0.42, 0.42, 0.26, 0.35, 0.05, 0.15, 0.15];
export const OPENED = [0.09, 0.06, 0.16, 0.08, 0.02, 0.08, 0.18, 0.1, -0.05, 0.12, 0.2, 0.1, -0.14, 0.16, 0.2, 0.1, 0.15, -0.12, 0.0, 0.05];
const LATE = [0, 0.015, 0.03, 0.045, 0];
/** A load, the hold on it, and how far aside (mm) it is when it is fetched. */
const FETCH: [string, string, number][] = [["mag", "Lm", 60], ["shell", "Ls", 120], ["loader", "Ll", 90]];
/** First person: a hand with nothing to do waits here, below the picture (before the eye, the guns' axes). */
const AWAY = new THREE.Vector3(-0.26, 0.24, -0.52);

const A0 = V(), A1 = V(), B0 = Qn(), B1 = Qn(), OFF = V(), PM = M4(), PQ = Qn(), D2: Doing = { T: 0, since: -1 }, F1 = V(), F2 = V(), F3 = V(), FQ = Qn(), FB = Qn(), MB = M4(), T3 = V(), S3 = V();
/** The turn that points the fingers along f with the palm looking along p. */
function turnTo(h: HandRest, f: THREE.Vector3, p: THREE.Vector3, out: THREE.Quaternion) {
  p = p.clone().addScaledVector(f, -p.dot(f)).normalize();
  const m = M4().makeBasis(f, p, V().crossVectors(f, p)), r = M4().makeBasis(h.fg, h.pg, V().crossVectors(h.fg, h.pg));
  return out.setFromRotationMatrix(m.multiply(r.transpose()));
}

/** One gun in one hero's hands. */
export class Handling {
  readonly g: Show & { plan: Plan }; readonly own: Own & { plan?: Plan };
  /** Where a free hand waits and where loads come from, on the gun: other players' belt. Null: first person (below the picture). */
  belt: THREE.Matrix4 | null = null;
  eye: THREE.Matrix4 | null = null; // first person: the eye's space on the gun
  private pouch = Qn();
  constructor(readonly id: string, readonly who: string, readonly hands: Record<Side, HandRest>) {
    this.g = DATA.guns[id]!; this.own = DATA.who[who]!.guns[id]!;
    turnTo(hands.Left, V().set(0.30, 0.45, -0.85).normalize(), V().set(0.85, -0.45, 0.05), this.pouch);
  }
  /** Part `k` on the gun, for the hand on it. A new load comes from the belt on a whole body. */
  part(k: string, d: Doing, out: THREE.Matrix4) {
    onGun(this.id, this.g, k, d, out);
    if (!this.belt) return out;
    const L = FETCH.find(([n]) => n === k), g = this.g, a0 = g.clips.reload?.[0] ?? 1e9;
    if (!L || d.T < a0 || (k === "loader" && d.T > a0 + 0.62 * g.reload)) return out;
    const h = this.own.holds[L[1]], v = move(this.id, g, k, d), x = ((k === "shell" ? -g.at.shell_seat![0]! : 0) * -1 - v[0]!) / L[2];
    const falls = this.id === "pip" && d.T > a0 + 0.05 * g.reload && d.T < a0 + 0.368 * g.reload, m = falls ? 1 : smooth((x - 0.12) / 0.8);
    if (m <= 0 || !h) return out;
    out.decompose(F1, FQ, S3); this.belt.decompose(F2, FB, S3);
    const hq = quat(h.q), now = FQ.clone().multiply(hq), q = Qn();
    if (k === "loader") q.setFromUnitVectors(V().copy(this.hands.Left.fg).applyQuaternion(now), V().set(0.30, 0.45, -0.85).normalize().applyQuaternion(FB)).multiply(now); // half a turn away: only the fingers are pointed down, or it would flip over
    else q.copy(now).slerp(FB.clone().multiply(this.pouch), 0.55);
    const to = q.clone().multiply(hq.clone().invert()), at = F3.set(-0.23, 0.15, 0.11).applyMatrix4(this.belt).sub(vec(h.w).applyQuaternion(to));
    return out.compose(F1.lerp(at, m), FQ.slerp(to, m), ONE);
  }
  private place(name: string, d: Doing, w: THREE.Vector3, q: THREE.Quaternion) {
    const h = this.own.holds[name]!;
    w.fromArray(h.w); q.set(h.q[1]!, h.q[2]!, h.q[3]!, h.q[0]!);
    if (h.part === "body" || h.part === null) {
      if (this.belt) { w.applyMatrix4(this.belt); q.premultiply(PQ.setFromRotationMatrix(this.belt)); }
      else if (this.eye) { w.copy(AWAY).applyMatrix4(this.eye); q.premultiply(PQ.setFromRotationMatrix(this.eye)); }
    } else if (h.part !== "root") { this.part(h.part, d, PM).decompose(T3, PQ, S3); w.applyQuaternion(PQ).add(T3); q.premultiply(PQ); }
  }
  private fingers(name: string, side: Side, d: Doing, last: boolean, out: number[]) {
    const f = this.own.holds[name]!.f;
    for (let i = 0; i < 20; i++) out[i] = f[i]!;
    if (side === "Right" && name === "R" && last && this.own.holds.pull && d.since >= 0 && d.since < 0.12) { const k = 1 - smooth((d.since - 0.05) / 0.05); for (let i = 0; i < 4; i++) out[i]! += (this.own.holds.pull[i]! - out[i]!) * k; }
    return out;
  }
  private fa: number[] = []; private fb: number[] = [];
  /** `side`'s hand at `d`. */
  hand(side: Side, d: Doing, out: HandAt): HandAt {
    const plan = (this.own.plan ?? this.g.plan)[side], t = d.T, h = this.hands[side];
    let i = 0;
    while (i + 1 < plan.length && plan[i + 1]![0] <= t) i++;
    const a = plan[i]!, b = plan[i + 1];
    if (t <= a[1] || !b || a[2] === b[2]) { this.place(a[2], d, A0, B0); this.fingers(a[2], side, d, true, out.fingers); }
    else {
      const x = (t - a[1]) / Math.max(1e-6, b[0] - a[1]), ha = this.own.holds[a[2]]!, hb = this.own.holds[b[2]]!;
      D2.since = -1;
      // from where it let go to where the part will be: parts move, and new ones appear, meanwhile
      D2.T = a[1]; this.place(a[2], ha.part === "spin" ? d : D2, A0, B0); D2.T = b[0]; this.place(b[2], hb.part === "spin" ? d : D2, A1, B1); // "spin": what a hand holds still while the weapon twirls, so where that is now
      const fa = this.fingers(a[2], side, d, false, this.fa), fb = this.fingers(b[2], side, d, false, this.fb);
      if (ha.part === hb.part && Math.hypot(ha.w[0]! - hb.w[0]!, ha.w[1]! - hb.w[1]!, ha.w[2]! - hb.w[2]!) < 1e-5) { const k = smooth(x); for (let j = 0; j < 20; j++) out.fingers[j] = fa[j]! + (fb[j]! - fa[j]!) * k; } // only a finger moves
      else { // the fingers open, the palm backs off, the hand travels, comes down on the new hold and closes
        const lift = Math.min(0.05, A0.distanceTo(A1) * 0.35), k = smooth((x - 0.1) / 0.8), free = (n: string | null) => !n || n === "body";
        A0.add(OFF.copy(h.pg).applyQuaternion(B0).multiplyScalar(-lift * (free(ha.part) ? 0 : smooth(x / 0.35))));
        A1.add(OFF.copy(h.pg).applyQuaternion(B1).multiplyScalar(-lift * (free(hb.part) ? 0 : 1 - smooth((x - 0.62) / 0.36))));
        A0.lerp(A1, k).addScaledVector(OFF.set(b[3], b[4], b[5]), Math.sin(Math.PI * k));
        B0.slerp(B1, smooth((x - 0.12) / 0.74));
        const go2 = smooth((x - 0.25) / 0.4);
        for (let j = 0; j < 20; j++) {
          const late = LATE[(j / 4) | 0]!, go = smooth(x / (0.2 + late)), take = smooth((x - 0.74 - late) / (0.26 - late)), u = fa[j]!, v = fb[j]!, o = OPENED[j]!;
          out.fingers[j] = (u + (o - u) * go * 0.6) * (1 - go2) + (v + (o - v) * 0.5 * (1 - take)) * go2; // half open on the way, shaped for what it goes to
        }
      }
    }
    out.wrist.copy(A0).applyQuaternion(C);
    out.turn.copy(C).multiply(B0).multiply(Ci);
    const r = this.g.clips.reload, e = this.own.elbows?.[side];
    if (r && e && t >= r[0] && t < (this.g.clips["reload-empty"] ?? r)[1] + 0.01) { // where the elbow is meanwhile
      const c = t < r[1] ? r : this.g.clips["reload-empty"]!, u = THREE.MathUtils.clamp((t - c[0]) / (c[1] - c[0]), 0, 1) * (e.length / 3 - 1), n = Math.min(e.length / 3 - 2, Math.floor(u));
      out.elbow.set(e[n * 3]!, e[n * 3 + 1]!, e[n * 3 + 2]!).lerp(OFF.set(e[n * 3 + 3]!, e[n * 3 + 4]!, e[n * 3 + 5]!), u - n);
    } else if (this.own.elbow) out.elbow.fromArray(this.own.elbow[side]);
    out.elbow.applyQuaternion(C);
    return out;
  }
  /** The gun's own movement while it is worked on, into `out`: mm-free metres and degrees (x right, y forward, z up). */
  tilt(d: Doing, out: number[]) {
    track(this.g.tilt, d.T, 6, out);
    for (const b of this.g.bumps) { const s = d.T - b[0]!; if (s >= 0 && s < 0.6) { const k = (1 - Math.exp(-s * 90)) * Math.exp(-s * 13) * Math.cos(s * 26) * 1.25; for (let j = 0; j < 6; j++) out[j]! += b[j + 1]! * k; } }
    return out;
  }
}
export { RELAX };

/** The last few shots of one gun, felt as recoil: each a fast blow that settles with a small swing back. */
export class Recoil {
  private at = [-9, -9, -9, -9]; private n = 0;
  shot(now: number) { if (now !== this.last) this.at[this.n++ % 4] = now; }
  get last() { return this.n ? this.at[(this.n - 1) % 4]! : -9; }
  /** Metres and degrees added to `out`; `soft`: how much of it (less when aimed). */
  add(id: string, now: number, soft: number, out: number[]) {
    const [back, climb, roll, settle] = DATA.guns[id]!.kick;
    for (let i = 0; i < 4; i++) {
      const d = now - this.at[i]!;
      if (d < 0 || d > 1.6) continue;
      const r = (k: number) => { const x = Math.sin((this.at[i]! + k) * 1234.5) * 43758.5; return (x - Math.floor(x)) * 2 - 1; };
      const e = (1 - Math.exp(-d * 130)) * Math.exp(-d * settle), sw = (1 - Math.exp(-d * 60)) * Math.exp(-d * settle * 0.62) * Math.cos(d * settle * 0.95), z = r(3);
      out[0]! += r(1) * back * 0.12 * e * soft; out[1]! -= back * e * soft; out[2]! += back * 0.1 * sw * soft;
      out[3]! += climb * sw * soft; out[4]! += roll * Math.sign(z) * (0.5 + Math.abs(z) * 0.5) * sw * soft; out[5]! += climb * 0.35 * r(5) * sw * soft;
    }
    return out;
  }
}

/** Moves `gun`'s parts (guns.ts gunMesh: userData.parts) to `d`. `h`: whose hands (another player's load comes from the belt). */
export function poseGun(gun: THREE.Object3D, id: string, d: Doing, h?: Handling) {
  const parts = gun.userData.parts as Record<string, THREE.Object3D> | undefined, g = DATA.guns[id];
  if (!parts || !g) return;
  for (const k in parts) {
    const o = parts[k]!;
    o.visible = shown(g, k, d.T);
    if (!o.visible) continue;
    local(id, g, k, d, MB);
    if (h?.belt && FETCH.some(([n]) => n === k) && !(id === "pip" && d.T < (g.clips.reload![0] + 0.368 * g.reload))) { // in the hand that carries it; the pistol's empty one drops by itself
      h.part(k, d, MB); const up = g.up[k]; if (up && up !== "root") MB.premultiply(onGun(id, g, up, d, PM).invert());
    }
    MB.decompose(o.position, o.quaternion, S3);
  }
}

/** The sounds in Blender's clips → the game's. */
const SOUND: Record<string, "out" | "in" | "rack" | "shell"> = { "mag-out": "out", "cylinder-out": "out", "mag-in": "in", "rounds-in": "in", "mag-slap": "in", "shell-in": "shell", "rack-back": "rack", "rack-home": "rack", "slide-home": "rack", "bolt-home": "rack", "pump-back": "rack", "pump-home": "rack", "cylinder-in": "rack" };
/** Reload sounds of `id`: [progress 0..1, sound]. */
export function cues(id: string, empty = false): [number, "out" | "in" | "rack" | "shell"][] {
  const g = DATA.guns[id], c = g && ((empty && g.clips["reload-empty"]) || g.clips.reload);
  return g && c ? g.cues.filter(([t, n]) => t >= c[0] && t < c[1] && SOUND[n]).map(([t, n]) => [(t - c[0]) / (c[1] - c[0]), SOUND[n]!]) : [];
}
