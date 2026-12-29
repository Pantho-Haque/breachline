// The Charge: a steel tiffin carrier in a clamp frame with a glowing core (tools/charge/, baked to charge.glb). Its parts
// (T-handle and core, keypad, legs, stakes) are bones, and its clips "plant" and "defuse" run on the rules' clock, so what
// it shows is always where the plant or the defuse really is. The same clips say where each hand is (hand()). Three draw
// calls at most: the body, its lights (violet safe, red armed, white dying; they pulse with the fuse) and a glow (beacon
// when dropped, ring when planted, white while being defused). A fourth, the 8 m blast ring, shows only in the last 5 s
// (same material parameters as the glow, so the same shader program). All are in the scene from the start, so
// warm() compiles them; per frame only bones, uniforms and transforms change.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { TIMINGS, type Match, type Player, type Vec } from "@tokkor/game";
import { FUSE_WHINE } from "./audio";
import type { Assets } from "./assets";

const HEAT = [new THREE.Color(0.34, 0.16, 1), new THREE.Color(1, 0.05, 0.025), new THREE.Color(1, 0.92, 0.85)]; // the lights: safe, armed, dying
const AMBER = new THREE.Color("#ffd05a"), RED = new THREE.Color("#ff4b3a"), DEFUSE = new THREE.Color("#ffffff"); // not cyan: that reads as the defender colour
const BLAST_R = 8; // match.ts: the detonation hurts everyone within 8 m (2D)
const BLAST = new THREE.Color("#ff8f78"); // pale red: additive pure red vanishes on warm floors
/** How far from the Charge the body kneels in the clips (metres): render.ts puts the planter and the defuser there. */
export const KNEEL = 0.51;
const OUT = 0.7; // s after the plant or the defuse is done, the clips go on: the hands leave
type Work = "plant" | "defuse";
const ramp = THREE.MathUtils.smoothstep;

/** What `p` is doing with the Charge right now: planting it, defusing it, or neither (a Cell pickup is acting too). */
export function chargeWork(m: Match, p: Player): "plant" | "defuse" | null {
  if (!p.alive || !p.acting) return null;
  const c = m.charge;
  if (c.state === "carried" && c.carrier === p.id && p.plant > 0) return "plant";
  if (c.state === "planted" && c.defuser === p.id) return "defuse";
  return null;
}
/** 0..1 through the plant or the defuse. */
export const workProgress = (p: Player, kind: "plant" | "defuse") => Math.min(1, kind === "plant" ? p.plant / TIMINGS.plant : p.defuse / TIMINGS.defuse);
/** The lights' colour `t` seconds into a clip: 0 violet .. 1 red .. 2 white (the same moments as in animate.py). */
export const heat = (kind: Work, t: number) => (kind === "plant" ? ramp(t, 3.06, 3.3) : 1 + ramp(t, 5.55, 5.68));
const lightColor = (out: THREE.Color, h: number) => (h <= 1 ? out.lerpColors(HEAT[0]!, HEAT[1]!, h) : out.lerpColors(HEAT[1]!, HEAT[2]!, h - 1));

/** 0 until the last FUSE_WHINE s of the fuse, then 0..1 up to the detonation (lights solid and climbing, with the whine). */
export const chargeUp = (phaseT: number) => Math.min(1, Math.max(0, 1 - phaseT / FUSE_WHINE));

/** Paints every vertex of `g` one colour (non-indexed attribute layout kept as is). */
function tint(g: THREE.BufferGeometry, color: string | THREE.Color, alpha?: (y: number) => number) {
  const c = new THREE.Color(color), p = g.attributes.position!, out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = alpha ? alpha(p.getY(i)) : 1;
    out[i * 3] = c.r * k; out[i * 3 + 1] = c.g * k; out[i * 3 + 2] = c.b * k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g.index ? g.toNonIndexed() : g;
}
/** Additive glow: a vertical beam (dropped) or a floor ring (planted). Vertex colour fades to black = transparent. */
function beaconGeometry() {
  const h = 3.2;
  const beam = tint(new THREE.CylinderGeometry(0.2, 0.32, h, 16, 8, true).translate(0, h / 2, 0), "#ffffff", (y) => Math.min(1, 0.25 + y / 0.8) * (1 - y / h) ** 2 * 0.6);
  const pool = tint(new THREE.CircleGeometry(0.7, 20).rotateX(-Math.PI / 2).translate(0, 0.02, 0), "#ffffff", () => 0.16);
  return mergeGeometries([beam, pool])!;
}
function ringGeometry() {
  const g = new THREE.RingGeometry(0.42, 0.95, 32, 2).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  const p = g.attributes.position!, out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i)), k = Math.max(0, 1 - Math.abs(r - 0.55) / 0.4) ** 1.5;
    out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g.toNonIndexed();
}

/** Flat ring on the floor at the blast radius: a bright edge band and a faint fill toward the centre. */
function blastGeometry() {
  const band = (r0: number, r1: number, k: (r: number) => number) => {
    const g = new THREE.RingGeometry(r0, r1, 64, 1).rotateX(-Math.PI / 2).translate(0, 0.04, 0);
    const p = g.attributes.position!, out = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = k(Math.hypot(p.getX(i), p.getZ(i)));
    g.setAttribute("color", new THREE.BufferAttribute(out, 3));
    return g.toNonIndexed();
  };
  return mergeGeometries([
    band(1.1, BLAST_R - 0.5, (r) => 0.14 * (r / BLAST_R) ** 2),
    band(BLAST_R - 0.5, BLAST_R, () => 1),
  ])!;
}

/** One copy of the Charge on its bones. Its own +z side (the keypad) faces whoever works on it. */
class Rig {
  readonly root = new THREE.Group();
  readonly bones: Record<string, THREE.Object3D> = {};
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  constructor(asset: Assets["charge"], lights: THREE.Material) {
    const o = cloneSkinned(asset.scene);
    o.rotation.y = Math.PI; // the clips are made with the player on the other side
    o.traverse((x) => {
      this.bones[x.name] = x;
      const mesh = x as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned bounds don't follow the bones
      if (mesh.name === "charge_lights") mesh.material = lights;
    });
    this.mixer = new THREE.AnimationMixer(o);
    for (const c of asset.clips) this.actions.set(c.name, this.mixer.clipAction(c).play().setEffectiveTimeScale(0).setEffectiveWeight(0));
    this.root.add(o);
  }
  pose(name: string, t: number) {
    for (const [n, a] of this.actions) { a.setEffectiveWeight(n === name ? 1 : 0); if (n === name) a.time = Math.min(t, a.getClip().duration - 1e-4); }
    this.mixer.update(0);
  }
}

export class ChargeModel {
  readonly group = new THREE.Group();
  private rig: Rig;
  /** First-person copy for the hands of whoever we look through (same geometry and materials); render.ts places it. */
  private near: Rig;
  readonly held: THREE.Group;
  private glow: THREE.Mesh; // dropped: the amber beacon
  private halo: THREE.Mesh; // planted: the ring on the floor (its own mesh, not a geometry swap: in the scene at warm-up, so its geometry uploads then, not at the first plant)
  private lightMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false });
  private beacon = beaconGeometry();
  private ring = ringGeometry();
  private blastMat = this.glowMat.clone(); // identical parameters: shares the glow's program, own colour
  private blast = new THREE.Mesh(blastGeometry(), this.blastMat);
  private clock = 0;
  flash = 0; // 1 on each fuse beep and plant tick, fades out
  private nextBeep = 0;
  private wasPlanted = false;
  private placedAt = -9; // clock of the last frame a plant was in progress
  private plantStep = -1; // plant tick (audio.ts: 3 across the plant) the lights last flashed for
  private undo = 0; // s into the defuse shown: the defuser's own, or running back after they let go

  constructor(asset: Assets["charge"]) {
    asset.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.map) this.lightMat.map = m.map; }); // its lights are white on the same picture, the core with its bright threads
    this.rig = new Rig(asset, this.lightMat);
    this.near = new Rig(asset, this.lightMat);
    this.held = this.near.root;
    this.held.visible = false;
    this.glow = new THREE.Mesh(this.beacon, this.glowMat);
    this.glow.renderOrder = 2;
    this.halo = new THREE.Mesh(this.ring, this.glowMat);
    this.halo.renderOrder = 2;
    this.halo.visible = false;
    this.blast.renderOrder = 2;
    this.blast.visible = false;
    this.group.add(this.rig.root, this.glow, this.halo, this.blast);
    this.group.visible = false;
  }

  /** The first-person copy at `t` seconds of a clip. */
  hold(kind: Work, t: number) { this.near.pose(kind, t); }

  /**
   * Where a hand of world size `size` (wrist to knuckle, metres) goes, world space: its wrist and its turn. The clips'
   * hand is HAND_SIZE; a smaller one comes nearer, so its palm (or its fingertip, on a key) still meets the same spot.
   */
  hand(side: "Left" | "Right", size: number, wrist: THREE.Vector3, turn: THREE.Quaternion, near = false) {
    const b = (near ? this.near : this.rig).bones, w = b["wrist" + side]!;
    b["touch" + side]!.getWorldPosition(wrist).lerp(w.getWorldPosition(HAND_V), size / HAND_SIZE);
    w.getWorldQuaternion(turn);
  }

  /** Planting, progress `k`: at the planter's feet, in their hands (the clip lowers it), a flash on each tick. */
  private place(at: Vec & { yaw: number }, k: number, dt: number) {
    const t = k * TIMINGS.plant;
    this.placedAt = this.clock;
    this.group.position.set(at.x, at.y, at.z);
    this.group.rotation.set(0, at.yaw, 0); // keypad (+z) toward the planter
    this.rig.root.scale.setScalar(1);
    this.rig.pose("plant", t);
    const step = Math.min(2, Math.floor(k * 3));
    if (step > this.plantStep) { this.plantStep = step; this.flash = 1; }
    this.flash = Math.max(0, this.flash - dt * 5);
    this.glow.visible = false;
    lightColor(this.lightMat.color, heat("plant", t)).multiplyScalar(0.6 + 0.5 * k + 0.8 * this.flash);
    this.wasPlanted = false;
  }

  /** `carrier` is the carrier's interpolated pose, or null when nobody carries it. */
  update(m: Match, viewTarget: string, carrier: (Vec & { yaw: number }) | null, dt: number) {
    this.clock += dt;
    this.blast.visible = this.halo.visible = false;
    this.rig.root.visible = true;
    const c = m.charge, planted = c.state === "planted";
    const carriedBy = c.state === "carried" ? c.carrier : null;
    this.group.visible = c.pos.y > -10 && c.state !== "exploded" && (!carriedBy || (!!carrier && carriedBy !== viewTarget));
    let k = -1; // plant progress while the carrier plants (posed even unseen: the planter's own view shares its lights)
    if (carriedBy && carrier) for (const p of m.players) if (p.id === carriedBy && chargeWork(m, p) === "plant") k = workProgress(p, "plant");
    if (k >= 0) { this.place(carrier!, k, dt); return; }
    this.plantStep = -1;
    if (!this.group.visible) { this.wasPlanted = false; return; }
    const lights = this.lightMat.color, glow = this.glowMat.color;
    if (!planted) {
      this.wasPlanted = false;
      this.glow.visible = false;
      this.rig.root.scale.setScalar(1);
      if (carriedBy && carrier) {
        // on the carrier's back: behind the shoulders, turned with them
        const yaw = carrier.yaw;
        this.group.position.set(carrier.x + Math.sin(yaw) * 0.24, carrier.y + 0.98, carrier.z + Math.cos(yaw) * 0.24);
        this.group.rotation.set(0.12, yaw, 0);
        this.rig.root.scale.setScalar(0.8);
        this.rig.pose("folded", 0);
        lightColor(lights, 0).multiplyScalar(0.8 + 0.3 * Math.sin(this.clock * 2.4));
        return;
      }
      this.group.position.set(c.pos.x, c.pos.y, c.pos.z);
      if (c.state === "defused") { this.rig.pose("defuse", TIMINGS.defuse); lights.setScalar(0.06); return; } // where it was, its core out and dark
      this.group.rotation.set(0, 0, 0);
      this.rig.pose("folded", 0);
      // dropped: a slow amber beacon so it reads from across the map
      this.glow.visible = true;
      glow.copy(AMBER).multiplyScalar(0.75 + 0.25 * Math.sin(this.clock * 3));
      lightColor(lights, 0).multiplyScalar(0.7 + 0.4 * Math.sin(this.clock * 3));
      return;
    }
    this.group.position.set(c.pos.x, c.pos.y, c.pos.z);
    this.rig.root.scale.setScalar(1);
    // planted: it stands as the planter's hands left it, facing them; the lights flash on each beep (same schedule as
    // LocalGame's beeper)
    if (!this.wasPlanted) {
      this.wasPlanted = true; this.nextBeep = 0; this.undo = 0;
      if (this.clock - this.placedAt >= 0.5) this.group.rotation.set(0, Math.random() * Math.PI * 2, 0); // nobody was seen planting it
    }
    if (this.clock >= this.nextBeep) { this.flash = 1; this.nextBeep = this.clock + Math.max(0.15, m.phaseT * 0.033); }
    this.flash = Math.max(0, this.flash - dt * 7);
    let by: Player | null = null;
    for (const p of m.players) if (chargeWork(m, p) === "defuse") by = p;
    const defuse = by ? workProgress(by, "defuse") : 0;
    // let go: the core drops back in place, down to the half that stays saved
    this.undo = by ? by.defuse : Math.max(c.saved, this.undo - dt * 6);
    const since = m.time - c.plantedAt;
    if (this.undo > 0) this.rig.pose("defuse", this.undo);
    else this.rig.pose("plant", TIMINGS.plant + Math.min(OUT, since));
    if (by) { // turned so its keypad faces the defuser, whichever side they came from
      this.rig.root.visible = by.id !== viewTarget; // in their own hands then (held)
      const d = Math.atan2(by.pos.x - c.pos.x, by.pos.z - c.pos.z) - this.group.rotation.y;
      this.group.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 10);
    }
    // armed: the lights and ring power up over the first 0.6 s; the last FUSE_WHINE s: solid, climbing with the whine
    const arm = 1 - Math.min(1, since / 0.6), end = chargeUp(m.phaseT);
    if (end > 0) this.flash = 1;
    lightColor(lights, this.undo > 0 ? heat("defuse", this.undo) : 1).multiplyScalar(0.45 + 0.9 * this.flash + 1.2 * arm + 2.5 * end);
    this.glow.visible = false;
    this.halo.visible = true;
    if (m.phaseT < 5) { this.blast.visible = true; this.blastMat.color.copy(BLAST).multiplyScalar(0.5 + 0.5 * this.flash); } // pulses with the beeps
    if (defuse > 0) {
      glow.copy(DEFUSE).multiplyScalar(0.35 + 0.55 * defuse);
      this.halo.scale.setScalar(0.7 + defuse * 0.4);
    } else {
      glow.copy(RED).multiplyScalar(0.25 + 0.8 * this.flash + arm + 1.5 * end);
      this.halo.scale.setScalar(1 + this.flash * 0.15 + arm * (1 - arm) * 2.4 + end * 0.6);
    }
  }
}
const HAND_SIZE = 0.116, HAND_V = new THREE.Vector3(); // the clips' hand: wrist to the first knuckle of its index finger
