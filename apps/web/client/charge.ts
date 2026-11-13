// The Charge: a compact canister with a glowing core, a cage, handles and a status panel. Three draw calls at most:
// the body (legs fold out through a morph target), the lights (pulse with the fuse) and a glow (beacon when
// dropped, ring when planted, white while being defused). A fourth, the 8 m blast ring, shows only in the last 5 s
// (same material parameters as the glow, so the same shader program). All are in the scene from the start, so
// warm() compiles them; per frame only uniforms and transforms change.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TIMINGS, type Match, type Player, type Vec } from "@breachline/game";
import { FUSE_WHINE } from "./audio";

const LEG_R0 = 0.17, LEG_R1 = 0.34; // folded against the canister / feet out on the floor
const ENERGY = new THREE.Color("#efe6ff"), STATUS = new THREE.Color("#ff3d2e");
const AMBER = new THREE.Color("#ffd05a"), RED = new THREE.Color("#ff4b3a"), DEFUSE = new THREE.Color("#ffffff"); // not cyan: that reads as the defender colour
const BLAST_R = 8; // match.ts: the detonation hurts everyone within 8 m (2D)
const BLAST = new THREE.Color("#ff8f78"); // pale red: additive pure red vanishes on warm floors
// Planting: the Charge goes down where the rules put it (the planter's feet), so render.ts kneels the planter's body
// this far behind it (metres) and this far left, clear of the raised knee (kneel-idle); it starts this high in their
// hands and is pressed down to the floor.
export const PLANT_HOLD = { back: 0.32, left: 0.12 };
const HOLD_LIFT = 0.3;
const smooth = THREE.MathUtils.smoothstep;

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
/** At plant progress `k`: how high the Charge still is in the planter's hands (metres), and how far its legs are out (0..1). */
export const plantLift = (k: number) => HOLD_LIFT * (1 - smooth(k, 0.1, 0.45));
export const plantLegs = (k: number) => smooth(k, 0.55, 0.95);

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
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);

/** A thin box from a to b (a leg). */
function strut(a: THREE.Vector3, b: THREE.Vector3, w: number) {
  const len = a.distanceTo(b), g = new THREE.BoxGeometry(w, len, w);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
}

function bodyGeometry() {
  const shell = [
    tint(at(new THREE.BoxGeometry(0.44, 0.05, 0.44), 0, 0.025, 0), "#262a31"), // base plate
    tint(at(new THREE.CylinderGeometry(0.15, 0.15, 0.3, 14), 0, 0.22, 0), "#4b525d"), // canister
    tint(at(new THREE.CylinderGeometry(0.168, 0.168, 0.045, 14), 0, 0.08, 0), "#1f2329"), // lower collar
    tint(at(new THREE.CylinderGeometry(0.168, 0.168, 0.045, 14), 0, 0.37, 0), "#1f2329"), // upper collar
    tint(at(new THREE.CylinderGeometry(0.1, 0.12, 0.05, 10), 0, 0.415, 0), "#353a43"), // cap
    tint(at(new THREE.BoxGeometry(0.13, 0.13, 0.05), 0, 0.22, 0.165), "#2c3139"), // status panel
    tint(new THREE.TorusGeometry(0.075, 0.014, 6, 12, Math.PI).translate(0, 0.44, 0), "#16191d"), // carry handle
    tint(new THREE.TorusGeometry(0.06, 0.012, 6, 10, Math.PI).rotateZ(Math.PI / 2).translate(0.18, 0.22, 0), "#16191d"), // side grips
    tint(new THREE.TorusGeometry(0.06, 0.012, 6, 10, Math.PI).rotateZ(-Math.PI / 2).translate(-0.18, 0.22, 0), "#16191d"),
  ];
  for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) // cage ribs
    shell.push(tint(at(new THREE.BoxGeometry(0.025, 0.32, 0.025), Math.cos(a) * 0.162, 0.22, Math.sin(a) * 0.162), "#8a929d"));
  // Four legs between the ribs: folded upright against the canister, deployed splayed out to the floor.
  const legs = (deployed: boolean) => [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((a) => {
    const c = Math.cos(a), s = Math.sin(a);
    const top = new THREE.Vector3(c * LEG_R0, 0.3, s * LEG_R0);
    const foot = deployed ? new THREE.Vector3(c * LEG_R1, 0.01, s * LEG_R1) : new THREE.Vector3(c * LEG_R0, 0.09, s * LEG_R0);
    return tint(strut(top, foot, 0.028), "#a2a9b2");
  });
  const folded = mergeGeometries([...shell.map((g) => g.clone()), ...legs(false)])!;
  const deployed = mergeGeometries([...shell, ...legs(true)])!;
  folded.morphAttributes.position = [deployed.attributes.position!];
  folded.morphAttributes.normal = [deployed.attributes.normal!];
  return folded;
}

function lightsGeometry() {
  return mergeGeometries([
    tint(at(new THREE.CylinderGeometry(0.153, 0.153, 0.07, 14, 1, true), 0, 0.22, 0), ENERGY), // core window band
    tint(at(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8), 0, 0.445, 0), ENERGY), // cap lens
    ...[-0.035, 0, 0.035].map((x) => tint(at(new THREE.BoxGeometry(0.022, 0.022, 0.012), x, 0.25, 0.192), STATUS)),
    tint(at(new THREE.BoxGeometry(0.09, 0.012, 0.012), 0, 0.2, 0.192), ENERGY), // progress strip
  ])!;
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

export class ChargeModel {
  readonly group = new THREE.Group();
  private model = new THREE.Group(); // body + lights, scaled down on a carrier's back
  private body: THREE.Mesh;
  private lights: THREE.Mesh;
  private glow: THREE.Mesh; // dropped: the amber beacon
  private halo: THREE.Mesh; // planted: the ring on the floor (its own mesh, not a geometry swap: in the scene at warm-up, so its geometry uploads then, not at the first plant)
  private lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false });
  private beacon = beaconGeometry();
  private ring = ringGeometry();
  private blastMat = this.glowMat.clone(); // identical parameters: shares the glow's program, own colour
  private blast = new THREE.Mesh(blastGeometry(), this.blastMat);
  private clock = 0;
  flash = 0; // 1 on each fuse beep (and plant tick), fades out; render.ts pushes the planter's hands down with it
  private nextBeep = 0;
  private wasPlanted = false;
  /** First-person copy (body + lights, same geometry and materials) for the planter's hands; render.ts places it. */
  readonly held = new THREE.Group();
  private heldBody: THREE.Mesh;
  private placedAt = -9; // clock of the last frame a plant was in progress
  private placed = false; // planted from the hands: its legs are already out
  private plantStep = -1; // plant tick (audio.ts: 3 across the plant) the lights last flashed for

  constructor() {
    this.body = new THREE.Mesh(bodyGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42 }));
    this.lights = new THREE.Mesh(lightsGeometry(), this.lightMat);
    this.glow = new THREE.Mesh(this.beacon, this.glowMat);
    this.glow.renderOrder = 2;
    this.halo = new THREE.Mesh(this.ring, this.glowMat);
    this.halo.renderOrder = 2;
    this.halo.visible = false;
    this.model.add(this.body, this.lights);
    this.blast.renderOrder = 2;
    this.blast.visible = false;
    this.group.add(this.model, this.glow, this.halo, this.blast);
    this.group.visible = false;
    this.heldBody = new THREE.Mesh(this.body.geometry, this.body.material);
    this.held.add(this.heldBody, new THREE.Mesh(this.lights.geometry, this.lightMat));
    this.held.visible = false;
  }

  /** Planting, progress `k`: lowered into place at the planter's feet, legs out, a flash on each tick. */
  private place(at: Vec & { yaw: number }, k: number, dt: number) {
    const legs = plantLegs(k);
    this.placedAt = this.clock;
    this.group.position.set(at.x, at.y + plantLift(k), at.z);
    this.group.rotation.set(0, at.yaw, 0); // status panel (+z) toward the planter
    this.model.scale.setScalar(1);
    this.body.morphTargetInfluences![0] = this.heldBody.morphTargetInfluences![0] = legs;
    const step = Math.min(2, Math.floor(k * 3));
    if (step > this.plantStep) { this.plantStep = step; this.flash = 1; }
    this.flash = Math.max(0, this.flash - dt * 5);
    this.glow.visible = false;
    this.lightMat.color.setScalar(0.3 + 0.5 * k + 0.9 * this.flash);
    this.wasPlanted = false;
  }

  /** `carrier` is the carrier's interpolated pose, or null when nobody carries it. */
  update(m: Match, viewTarget: string, carrier: (Vec & { yaw: number }) | null, dt: number) {
    this.clock += dt;
    this.blast.visible = this.halo.visible = false;
    const c = m.charge, planted = c.state === "planted";
    const carriedBy = c.state === "carried" ? c.carrier : null;
    this.group.visible = c.pos.y > -10 && c.state !== "exploded" && (!carriedBy || (!!carrier && carriedBy !== viewTarget));
    let k = -1; // plant progress while the carrier plants (posed even unseen: the planter's own view shares its lights)
    if (carriedBy && carrier) for (const p of m.players) if (p.id === carriedBy && chargeWork(m, p) === "plant") k = workProgress(p, "plant");
    if (k >= 0) { this.place(carrier!, k, dt); return; }
    this.plantStep = -1;
    if (!this.group.visible) { this.wasPlanted = false; return; }
    const lights = this.lightMat.color, glow = this.glowMat.color;
    if (carriedBy && carrier) {
      // on the carrier's back: behind the shoulders, turned with them
      const yaw = carrier.yaw;
      this.group.position.set(carrier.x + Math.sin(yaw) * 0.24, carrier.y + 0.98, carrier.z + Math.cos(yaw) * 0.24);
      this.group.rotation.set(0.12, yaw, 0);
      this.model.scale.setScalar(0.8);
      this.body.morphTargetInfluences![0] = 0;
      this.glow.visible = false;
      lights.setScalar(0.55 + 0.25 * Math.sin(this.clock * 2.4));
      this.wasPlanted = false;
      return;
    }
    this.group.position.set(c.pos.x, c.pos.y, c.pos.z);
    this.model.scale.setScalar(1);
    if (!planted) {
      this.group.rotation.set(0, 0, 0);
      this.body.morphTargetInfluences![0] = c.state === "defused" ? 1 : 0;
      this.wasPlanted = false;
      if (c.state === "defused") { this.glow.visible = false; lights.setScalar(0.12); return; }
      // dropped: a slow amber beacon so it reads from across the map
      this.glow.visible = true;
      glow.copy(AMBER).multiplyScalar(0.75 + 0.25 * Math.sin(this.clock * 3));
      lights.setScalar(0.4 + 0.3 * Math.sin(this.clock * 3));
      return;
    }
    // planted: legs deploy over 0.6 s (already out when the planter's hands put it there, facing them), lights flash
    // on each beep (same schedule as LocalGame's beeper)
    if (!this.wasPlanted) {
      this.wasPlanted = true; this.nextBeep = 0;
      this.placed = this.clock - this.placedAt < 0.5;
      if (!this.placed) this.group.rotation.set(0, Math.random() * Math.PI * 2, 0);
    }
    if (this.clock >= this.nextBeep) { this.flash = 1; this.nextBeep = this.clock + Math.max(0.15, m.phaseT * 0.033); }
    this.flash = Math.max(0, this.flash - dt * 7);
    const deploy = Math.min(1, (m.time - c.plantedAt) / 0.6);
    this.body.morphTargetInfluences![0] = this.placed ? 1 : 1 - (1 - deploy) ** 3;
    let defuse = 0;
    for (const p of m.players) if (p.alive && p.acting && p.defuse > 0) defuse = Math.max(defuse, p.defuse / TIMINGS.defuse);
    // armed: the lights and ring power up over the first 0.6 s; the last FUSE_WHINE s: solid, climbing with the whine
    const arm = 1 - Math.min(1, (m.time - c.plantedAt) / 0.6), end = chargeUp(m.phaseT);
    if (end > 0) this.flash = 1;
    lights.setScalar(0.35 + 0.9 * this.flash + 1.2 * arm + 2.5 * end);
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
