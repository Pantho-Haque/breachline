// Three.js view of a Match. Reads match state; never changes it.
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { HEROES, TALONS, WEAPONS, heroById, type Gesture, type GameEvent, type GameMap, type Match, type Player, type Seen, type Vec, type Wound } from "@tokkor/game";
import { Solid } from "./solid";
import { bodyOf, hitBody, type Body, type Part } from "./body";
import type { Assets, ClipName } from "./assets";
import { GRIP_SHIFT, KNIFE_LEFT_WRIST, SUPPRESSED, adsPose, sightGlass, VIEW_BODY, VIEW_CHARGE, VIEW_ELBOW, VIEW_MOTION, VIEW_POSE, VIEW_REACH, VIEW_SCALE, gripPose, grips, gunMesh, handRig, holdClip, holdKind, measureHolds, viewArms, type GripPose, type HandRig, type Holds } from "./guns";
import { aim, armIK, holdGun, stand, stanceOf, tpGrip, turnWorld, unbend, type Arm, type Stance, type TpGrip } from "./stance";
import { blobShadow, buildWorld } from "./world";
import type { Traffic } from "./traffic";
import { ARM_BONES, fpArms, twistArm, type ArmChain } from "./fparms";
import { CAST_FX, Fx, auraOf, noAura, rimLight } from "./fx";
import { ChargeBlast } from "./blast";
import { animateProp, propMesh, setBlades, type PropLook } from "./props";
import { ChargeModel, PLANT_HOLD, chargeWork, workProgress } from "./charge";
import type { SiteSigns } from "./sites";
import type { Settings } from "@/lib/storage";
import { teamColors } from "@/lib/team";
import { isTouch } from "../lib/touch"; // relative: unit tests load this file without the @ alias
import { RETICLE_DEG, makeReticle, setReticle } from "./reticle";
import { ACTION, LOAD, heldWeapon, newSample, poseParts, reloadAvatarGun, reloadGrips, reloadPlan, reloadProgress, samplePlan, type Anchor, type Sample } from "./reload";

interface Avatar {
  root: THREE.Group;
  clips: Map<ClipName, THREE.AnimationClip>;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>; // clip name, or "name/legs" / "name/upper" for the split halves
  current: string | null;
  over: Pose | null; // upper-body clip layered over `current` (reload, fire on the move, the knife held ready)
  gun: THREE.Group;
  marker: THREE.Sprite;
  glow: THREE.Sprite | null;
  /** Allies only: name + chevron over the head, [in sight, through walls (faint)]. */
  tags: [THREE.Sprite, THREE.Sprite] | null;
  /** The tag's two looks: plain, and with the gold ◆ while this ally carries the Charge. */
  tagMaps: [THREE.Texture, THREE.Texture] | null;
  lastFire: number;
  knifeAt: number;
  /** What a shot is tested against: the skin as posed (body.ts). */
  body: Body;
  /** Struck: when, how strongly, and the way the body is thrown (flinch()); `bones` are put back before the next pose. */
  hit: { at: number; k0: number; force: number; part: Part; d: THREE.Vector3; twist: number; turn: number; bones: THREE.Object3D[]; rest: THREE.Quaternion[]; bent: boolean };
  death: ClipName;
  /** Delivery Bhai's cloak: its bone chain top → bottom and each bone's length (world metres); hung by hangCloak(). */
  cloak: { bones: THREE.Object3D[]; lens: number[] } | null;
  /** Planting / defusing the Charge: bones the pose bends, its blend (0..1) and the hands' last targets (kept while it fades out). */
  work: { spine: THREE.Object3D[]; right: Arm; left: Arm } | null;
  workW: number;
  workKind: "plant" | "defuse";
  workL: THREE.Vector3;
  workR: THREE.Vector3;
  /** Casting: the hands' prop holders (scale undone like the gun's), the props in them by look, the cast being shown. */
  hands: [THREE.Group, THREE.Group] | null; // left, right
  props: Map<string, THREE.Object3D>;
  castAt: number;
  phase: number; // where in a loop this body starts
  /** The gun held properly (stance.ts); null on a model without finger bones. */
  stance: Stance | null;
}

type Kind = ReturnType<typeof holdKind>;
const KINDS: Kind[] = ["long", "pistol", "knife"];
/**
 * First-person body: a second copy of a hero under the gun camera, so the arms are its own. The body is posed by
 * the hold clip and anchored by the neck (VIEW_BODY); the gun sits at VIEW_POSE and both arms reach it by IK.
 * Each hand takes the weapon's grip (guns.ts grips(): where the palm closes, which way it faces, how the fingers
 * curl). Reloading, reloadHands() takes the hands off the grips (reload.ts: the magazine swap, the action worked).
 * With ikW < 1 the IK and the curls fade toward the clip's own pose and the gun follows the clip's right hand.
 */
interface FpBody {
  root: THREE.Group; // child of the viewmodel, untransformed: holds the body and the gun
  body: THREE.Group; // the model, turned to face -z (and VIEW_BODY's turn) with its neck at VIEW_BODY's
  mixer: THREE.AnimationMixer;
  actions: Map<ClipName, THREE.AnimationAction>;
  current: THREE.AnimationAction | null;
  necks: Record<Kind, THREE.Vector3>; // neck bone in model space, per hold pose
  reach: number; // shoulder → wrist, metres: shorter arms stand the body further forward
  gunScale: number; // undoes the hand's world scale (one hero's bones are 10x the others)
  right: Arm;
  left: Arm | null;
  guns: Map<string, THREE.Object3D>;
  hold: THREE.Matrix4; // the current gun in right-hand space
  wrist: THREE.Vector3; // the right hand in gun space (palm on the grip)
  rigs: [HandRig, HandRig | null]; // right, left: finger bones for the grips
  twist: [ArmChain | null, ArmChain | null]; // right, left: the forearm twist rigs (fparms.ts)
  ik: { wrist: THREE.Vector3; elbow: THREE.Vector3; turn: THREE.Quaternion | null }; // left hand on the current gun, gun-local
  curlBones: THREE.Object3D[]; // both hands' finger bones and their turns on the current gun
  curlQ: THREE.Quaternion[];
  ikW: number; // IK blend (1: the arms on the gun)
}

const ONE_SHOT = new Set<Pose>(["death-front", "death-back", "death-right", "death-backward", "knife", "throw", "hit", "jump"]);
/** Cast gestures shown with the throw clip on the upper body, and those shown kneeling (the rest: the effect alone). */
const THROWS = new Set<Gesture>(["sidearm", "underarm", "overarm", "flick", "twist", "palmUp", "wristShot", "tossKick", "heave", "scatter", "punch", "fan", "raise", "palmOut"]);
const KNEELS = new Set<Gesture>(["kneelPress", "kneelHammer", "kneelChannel", "slam"]);
/** The body motion a cast plays right now: the throw clip, a kneel, or nothing. */
function castGesture(m: Match, p: Player): "throw" | "kneel" | null {
  const c = p.cast;
  if (!c || m.time >= c.end) return null;
  const g = heroById(p.hero).abilities[c.key].cast.gesture;
  return THROWS.has(g) ? "throw" : KNEELS.has(g) ? "kneel" : null;
}
const CAST_V = new THREE.Vector3(), CAST_C = new THREE.Color();
/** The throw clip lets go about this far in (s, at 1x): the windup plays it fast enough to let go on the release. */
const THROW_RELEASE = 0.62;
const DEATHS: ClipName[] = ["death-front", "death-back", "death-right", "death-backward"];
// Ground speed (m/s) the stance foot covers at 1x in each locomotion clip, measured on the hero rigs. Playing at
// speed / stride keeps feet planted instead of skating. ponytail: hand-measured; measure at load if the clips change.
// strafe-right is strafe-left mirrored at load (assets.ts: its own source clip was a slow side-step that slid).
const STRIDE: Partial<Record<ClipName, number>> = { "run-forward": 3.43, "walk-forward": 1.78, "walk-back": 1.0, "strafe-left": 1.32, "strafe-right": 1.32, "crouch-walk": 0.59 };
// pickClip() returns the clip name and leaves its speed here: no [clip, speed] array per avatar per frame.
let clipSpeed = 1;
const clip = <T extends Pose>(name: T, speed = 1) => { clipSpeed = speed; return name; };
const stride = (name: ClipName, s: number) => clip(name, Math.max(0.5, Math.min(2.5, s / (STRIDE[name] ?? 2))));
/** Knife held ready (third person): the slash clip's first frames as a clip of their own, so a slash fades back in. */
const KNIFE_READY = "knife-ready";
type Pose = ClipName | typeof KNIFE_READY;
const readies = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();
const ready = (knife: THREE.AnimationClip | undefined) => {
  if (!knife) return undefined;
  let r = readies.get(knife);
  if (!r) readies.set(knife, (r = THREE.AnimationUtils.subclip(knife, KNIFE_READY, 0, 2)));
  return r;
};
const LEGS = new Map<Pose, string>(); // "<clip>/legs" action keys, built once instead of every frame
const legsKey = (name: Pose) => { let k = LEGS.get(name); if (!k) LEGS.set(name, (k = `${name}/legs`)); return k; };
/** First-person gun: own layer and a narrow camera, so it doesn't stretch at the game FOV. */
const VM_LAYER = 1, VM_FOV = 70; // wider than it was (52): the arms and gun read ~0.7x as big, about a fifth of the view

/**
 * Spent casings from your own gun, in first person: a pool of 12 brass cases (one draw call, the viewmodel's camera
 * space) flung out of the receiver's right side with a tumble, gone in 0.7 s.
 */
class Casings {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private items = Array.from({ length: 12 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: new THREE.Vector3(), age: 9 }));
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private one = new THREE.Vector3(1, 1, 1); private zero = new THREE.Vector3();
  constructor(layer: number) {
    const geo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.03, 8).rotateZ(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: "#d4a548", metalness: 0.9, roughness: 0.32 }), 12);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(layer);
    for (let i = 0; i < 12; i++) this.mesh.setMatrixAt(i, this.m4.makeScale(0, 0, 0));
  }
  /** One case from `at` (camera space). */
  eject(at: THREE.Vector3) {
    const c = this.items[this.n++ % this.items.length]!, r = Math.random;
    c.p.copy(at); c.v.set(0.65 + r() * 0.3, 0.85 + r() * 0.35, 0.15 + r() * 0.2); // this close to the eye, slow reads right c.s.set((r() - 0.5) * 30, (r() - 0.5) * 30, 18 + r() * 12); c.r.set(0, r() * 3, 0); c.age = 0;
  }
  update(dt: number) {
    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i]!;
      if (c.age > 0.7) continue;
      c.age += dt;
      c.v.y -= 9.8 * dt;
      c.p.addScaledVector(c.v, dt);
      c.r.set(c.r.x + c.s.x * dt, c.r.y + c.s.y * dt, c.r.z + c.s.z * dt);
      this.mesh.setMatrixAt(i, this.m4.compose(c.p, this.q.setFromEuler(c.r), c.age > 0.7 ? this.zero : this.one));
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/**
 * Where the eye goes when aiming (render.ts gunTarget): a red-dot's window centre, the eye right on it; otherwise the
 * gun's top edge (iron sights) and the gun's ADS pose. A red-dot also gets its tinted glass (first person only).
 */
function aimThrough(gun: THREE.Object3D, id: string) {
  const sight = gun.userData.sight as THREE.Vector3 | undefined;
  gun.userData.top = sight ? sight.y : new THREE.Box3().setFromObject(gun).max.y;
  gun.userData.ads = sight ? { ...adsPose(id), below: 0 } : adsPose(id);
  if (sight) gun.add(sightGlass(sight));
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private avatars = new Map<string, Avatar>();
  private viewmodel = new THREE.Group();
  private vmCamera = new THREE.PerspectiveCamera(VM_FOV, 1, 0.01, 5);
  private guns = new Map<string, THREE.Object3D>();
  private bodies = new Map<string, FpBody | null>();
  private kick = 0;
  private kickE = 0; // kick eased: a fast rise and a smooth settle instead of a one-frame jump
  private reticle = makeReticle(VM_LAYER); // the aimed sight (reticle.ts)
  private casings = new Casings(VM_LAYER);
  private ejectedAt = -1; // a shotgun blast is many pellet events in one step: one case
  private sight = false; // the gun in hand has one
  private sway = { x: 0, y: 0, yaw: NaN, pitch: 0, side: 0 }; // the gun trailing a turn; `side`: trailing a strafe (eased m/s)
  private flash: THREE.PointLight;
  private charge = new ChargeModel();
  sites: SiteSigns;
  private barrier: THREE.Group;
  private worldReady: Promise<void>;
  private clock = 0;
  private fx: Fx;
  private blast: ChargeBlast;

  constructor(canvas: HTMLCanvasElement, map: GameMap, private assets: Assets, private localId: string, private settings: Settings) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.preset !== "low" || isTouch(), stencil: true, powerPreference: "high-performance" });
    this.baseRatio = Math.min(settings.preset === "high" ? 2 : settings.preset === "medium" || isTouch() ? 1.5 : 1, devicePixelRatio); // 1 looks blurred on a phone or a sharp laptop screen; adaptResolution lowers it if it's slow
    if (isTouch()) { this.minRatio = Math.min(1.25, devicePixelRatio); this.fastest = 1000 / 60; }
    this.renderer.setPixelRatio(this.baseRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Khronos PBR Neutral: keeps hero and site colours true (ACES skewed reds and clipped fire/flash highlights)
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = settings.preset !== "low";
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // static map shadows, baked once below; players get blob shadows
    this.camera = new THREE.PerspectiveCamera(verticalFov(settings.fov), 1, 0.05, 400);
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera);
    // The first-person gun has its own narrow camera, drawn last on layer 1: at the game FOV a gun this close
    // to the eye stretches into a steep diagonal.
    this.vmCamera.layers.set(VM_LAYER);
    this.camera.add(this.vmCamera);
    this.vmCamera.add(this.viewmodel);
    this.viewmodel.add(this.reticle);
    this.vmCamera.add(this.casings.mesh);
    const glass = sightGlass(new THREE.Vector3()); // a red-dot's glass: hidden here so warm() compiles it before the first rifle
    glass.visible = false; glass.layers.set(VM_LAYER);
    this.viewmodel.add(glass);
    // first-person cast props: one of each, beside the viewmodel (so they don't dip with the gun), hidden until used
    for (const look of ["shard", "ironBall", "clayPot", "capsule", "orb", "moth", "seeds", "vial", "blades", "wristBow", "rivetGun", "turret", "guard"] as PropLook[]) {
      const o = propMesh(look);
      o.visible = false;
      o.traverse((x) => x.layers.set(VM_LAYER));
      this.castView.add(o);
      this.castProps.set(look, o);
    }
    this.vmCamera.add(this.castView);
    this.flash = new THREE.PointLight("#ffd48a", 0, 6);
    this.camera.add(this.flash); // not under the viewmodel: hiding that (scope) would change the light count = new shaders
    const world = buildWorld(this.scene, map, settings);
    this.renderer.toneMappingExposure = world.exposure; // per-map grade (world.ts THEMES)
    this.barrier = world.barrier;
    this.worldReady = world.ready;
    this.traffic = world.traffic;
    this.fx = new Fx(this.scene, map, settings.preset);
    this.blast = new ChargeBlast(this.scene, settings, this.flash);
    this.scene.traverse((o) => { if ((o as THREE.Light).isLight) o.layers.enable(VM_LAYER); });

    this.sites = world.sites;
    this.scene.add(this.charge.group); // hidden until needed; warm() compiles it
    this.charge.held.traverse((o) => o.layers.set(VM_LAYER));
    this.viewmodel.add(this.charge.held); // the planter's own view of it (hidden until then; warm() compiles it too)
  }

  /** Off = fixed pixel ratio (screenshots). */
  adaptive = true;
  private baseRatio: number;
  /** Never blurrier than this: enemies have to stay readable, even at a lower frame rate. */
  private minRatio = 0.6;
  /** The shortest frame worth chasing (ms). A phone aims for a steady 60: on its 120 Hz screen a 60 fps game used to
   *  count as "too slow", and gave up half its sharpness for frames it could never reach. */
  private fastest = 1000 / 120;
  private before = 0; // frame time when the ratio started going down; 0: not going down
  private frameMs = 16;
  private adaptT = 0;
  private upWait = 8; // seconds of smooth frames before trying a sharper step
  private steppedUp = false;
  /** The display's frame interval (ms): the shortest frame seen lately, 8.3-16.7. Faster screens (144, 240 Hz) aim for
   * 120 fps too: chasing 240 would blur the picture, and an uncapped browser would chase nothing. */
  private vsyncMs = 1000 / 60;
  /**
   * Drops the pixel ratio a step when frames miss the display's refresh, raises it back after a stretch of smooth
   * frames. The budget follows the display: on a 120 Hz screen a 12 ms frame is a dropped frame (a visible hitch),
   * though it would be fine at 60 Hz, which is all this used to aim for. rAF can't show headroom above the display
   * rate, so a step up is a guess: one that turns out too slow is dropped again and the next try waits twice as long
   * (8 s, 16 s … 2 min). Retrying every 8 s made a hitch (a canvas resize, then slow frames until the drop) every
   * ~10 s on a GPU at its limit.
   */
  private adaptResolution(dt: number) {
    if (!this.adaptive) return;
    const ms = dt * 1000;
    this.vsyncMs = Math.min(1000 / 60, Math.max(this.fastest, ms < this.vsyncMs ? ms : this.vsyncMs + (ms - this.vsyncMs) * 0.002)); // creeps back up: one short frame doesn't stick
    this.frameMs += (ms - this.frameMs) * 0.05;
    this.adaptT += dt;
    const pr = this.renderer.getPixelRatio();
    if (this.before && this.adaptT > 1.5) {
      if (this.frameMs < this.vsyncMs * 1.2) this.before = 0; // a lower step did it
      else if (pr <= this.minRatio && this.frameMs > this.before * 0.9 && !isTouch()) { // as low as it goes and no faster: the processor is the slow part, so take the sharpness back
        this.before = 0; this.renderer.setPixelRatio(this.baseRatio); this.adaptT = -60;
        return;
      }
    }
    let next = pr;
    if (this.frameMs > this.vsyncMs * 1.2 && this.adaptT > 1.5) {
      next = Math.max(this.minRatio, pr - 0.1);
      if (next !== pr) this.before ||= this.frameMs; // judged at the bottom, not per step: a screen shows 60 or 30 fps and nothing between
      if (this.steppedUp && this.adaptT < this.upWait) this.upWait = Math.min(120, this.upWait * 2); // the last step up didn't hold
      this.steppedUp = false;
    } else if (this.frameMs < this.vsyncMs * 1.05 && this.adaptT > this.upWait) { next = Math.min(this.baseRatio, pr + 0.1); this.steppedUp = next !== pr; }
    if (next !== pr) { this.renderer.setPixelRatio(next); this.adaptT = 0; }
  }

  /**
   * Loading-screen work that would otherwise freeze the first seconds of play: wait for textures and the sky,
   * build every avatar, compile every shader (in parallel where the GPU driver allows), upload the textures.
   */
  async warm(m: Match) {
    await this.worldReady;
    const shown = this.scene.children.filter((o) => o.userData.solid) as THREE.Mesh[];
    if (shown.length) this.fx.solid = this.solid = new Solid(shown);
    // Bake the shadow map now: the map's model has arrived, and no avatar or gun exists yet, so only the map is in it.
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    this.localTeam = m.players.find((p) => p.id === this.localId)?.team ?? 0;
    this.ffa = m.mode === "deathmatch";
    for (const p of m.players) this.avatar(p); // ally name tags too: their sprite program is the pings'
    // both looks uploaded now (the one not on show would upload mid-game: in sight, or when the carrier plants)
    for (const a of this.avatars.values()) if (a.tagMaps) for (const t of a.tagMaps) this.renderer.initTexture(t);
    this.setViewmodel(m.players.find((p) => p.id === this.localId));
    // first-person bodies for the whole team (shown when spectating a teammate): in the scene while compiling,
    // so their materials (not the avatars' rim-lit copies) are ready for the gun pass
    const spare: THREE.Object3D[] = [];
    for (const p of m.players) {
      const b = p.team === this.localTeam ? this.fpBody(p.hero) : null;
      if (b && b !== this.vmBody && !b.root.parent) { this.viewmodel.add(b.root); spare.push(b.root); }
    }
    // practice range: any agent can be picked mid-game (P), so every first-person body is compiled now
    if (m.mode === "practice") for (const h of HEROES) { const b = this.fpBody(h.id); if (b && b !== this.vmBody && !b.root.parent) { this.viewmodel.add(b.root); spare.push(b.root); } }
    const samples = this.pickupSamples(); // guns on the floor, Cells and pings: compiled now, not at the first one
    this.scene.add(samples);
    const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [];
    // everything drawn once, out of view too: compiling doesn't upload geometry, a first draw mid-game would
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } singlePass(o); });
    await this.renderer.compileAsync(this.scene, this.camera);
    await this.renderer.compileAsync(this.scene, this.vmCamera); // the gun pass's light set
    this.renderer.render(this.scene, this.camera);
    this.renderer.render(this.scene, this.vmCamera);
    hidden.forEach((o) => { o.visible = false; });
    culled.forEach((o) => { o.frustumCulled = true; });
    samples.removeFromParent();
    spare.forEach((o) => o.removeFromParent());
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.outlinePx.value.set(1 / w, 1 / h).multiplyScalar(outlineWidth(h, isTouch()));
    this.camera.aspect = this.vmCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.updateProjectionMatrix();
  }

  private traffic!: Traffic;
  private outlinePx = { value: new THREE.Vector2() }; // the enemy outline's width as a share of the screen

  private avatar(p: Player): Avatar | null {
    let a = this.avatars.get(p.id);
    if (a) return a;
    const asset = this.assets.heroes.get(p.hero);
    if (!asset) return null;
    const model = cloneSkinned(asset.model);
    model.scale.setScalar(asset.scale);
    const enemy = this.localTeam !== null && (this.ffa ? p.id !== this.localId : p.team !== this.localTeam);
    const team = teamColors(this.settings);
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const tint = (m: THREE.Material) => teamMaterial(m, enemy, team);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
      mesh.castShadow = false; // shadow map is static; blobShadow() stands in
    });
    const body = bodyOf(model); // before the outline adds its own skinned meshes
    if (enemy) outline(model, team.enemy, this.outlinePx, this.settings.preset !== "low" && !isTouch());
    const root = new THREE.Group();
    root.add(model);
    // The gun rides the right hand; its holder undoes the skeleton's scale (one hero's bones are 10x the others).
    const gun = new THREE.Group();
    let hand: THREE.Object3D | undefined;
    model.traverse((o) => { if (!hand && /RightHand$/.test(o.name)) hand = o; });
    let left: THREE.Object3D | undefined;
    model.traverse((o) => { if (!left && /LeftHand$/.test(o.name)) left = o; });
    let hands: Avatar["hands"] = null;
    if (hand && left) { // what a cast holds rides the hand, 9 cm out along the fingers
      hands = [new THREE.Group(), new THREE.Group()];
      left.add(hands[0]); hand.add(hands[1]);
      for (const h of hands) h.scale.setScalar(1 / h.parent!.getWorldScale(new THREE.Vector3()).x);
    }
    if (hand) { gun.scale.setScalar(1 / hand.getWorldScale(new THREE.Vector3()).x); hand.add(gun); }
    else { gun.position.set(-0.16, 1.32, 0.3); gun.rotation.y = Math.PI; root.add(gun); }
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({ color: team.enemy, depthTest: false, transparent: true }));
    marker.scale.set(0.35, 0.35, 1);
    marker.position.y = 2.25;
    marker.renderOrder = 10;
    root.add(marker, blobShadow());
    const glow = enemy && (isTouch() || this.ffa) ? halo(team.enemy) : null; // not in 3v3 on a computer: it would show round a corner
    if (glow) root.add(glow);
    let tags: Avatar["tags"] = null, tagMaps: Avatar["tagMaps"] = null;
    if (!enemy && p.id !== this.localId) {
      tagMaps = [tagTexture(p.name, team.ally, false), tagTexture(p.name, team.ally, true)];
      const map = tagMaps[0];
      // same settings as the pings (map, fixed screen size, fog): no new shader program; the colour is in the texture
      tags = [true, false].map((depthTest) => {
        const t = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: "#ffffff", depthTest, depthWrite: false, sizeAttenuation: false, transparent: true }));
        t.center.set(0.5, 0); // the chevron's tip sits on the anchor
        t.scale.set(TAG_W, TAG_W / 4, 1);
        t.position.y = 2.05;
        t.renderOrder = depthTest ? 10 : 9;
        root.add(t);
        return t;
      }) as [THREE.Sprite, THREE.Sprite];
    }
    this.scene.add(root);
    let hash = 0;
    for (const ch of p.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    a = { root, clips: this.assets.clipsFor(p.hero), mixer: new THREE.AnimationMixer(model), actions: new Map(), current: null, over: null, gun, marker, glow, tags, tagMaps, lastFire: -9, knifeAt: -9, body, hit: flinchBones(model), death: DEATHS[hash % DEATHS.length]!, cloak: cloakChain(model),
      work: workBones(model), workW: 0, workKind: "plant", workL: new THREE.Vector3(), workR: new THREE.Vector3(), hands, props: new Map(), castAt: -1, phase: (hash % 997) / 997, stance: null };
    this.avatars.set(p.id, a);
    if (a.work) a.stance = stanceOf(p.hero, model, a.work.right, a.work.left, a.work.spine[1]!, a.mixer, a.clips); // first: it reads the rest pose
    if (hand) gun.userData.holds = measureHolds(hand, a.mixer, a.clips);
    return a;
  }
  localTeam: number | null = null;
  /** The rules' eyes on the screen (Match.seen): shots start where the camera is and meet the bodies as last drawn. */
  readonly seen: Seen = {
    cover: (b, o, d, t) => (this.solid ? this.solid.meets(b, o, d, t) : t),
    eye: (p) => (p.id === this.eyeOwner && this.camera.position.distanceTo(SEEN.set(p.pos.x, p.pos.y + 1.4, p.pos.z)) < 1.2 ? { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z } : null),
    hit: (q, o, d, maxT) => {
      const a = this.avatars.get(q.id);
      if (!a || SEEN.setFromMatrixPosition(a.root.matrixWorld).distanceTo(q.pos as THREE.Vector3) > 1) return undefined; // not drawn yet, or moved since (a new round)
      const x = o.x - SEEN.x, y = o.y - SEEN.y - 0.9, z = o.z - SEEN.z, t = -(x * d.x + y * d.y + z * d.z);
      return Math.hypot(x + d.x * t, y + d.y * t, z + d.z * t) > 1.6 ? null : hitBody(a.body, o, d, maxT, this.drawn);
    },
  };
  private solid: Solid | null = null; // a map model's own shape (the plain maps are drawn as their boxes)
  private drawn = 0; // pictures so far
  private eyeOwner = ""; // whose eyes the camera is at ("" while it looks from elsewhere)
  private ffa = false; // deathmatch: everyone else is an enemy
  /** Practice range agent swap: drop this player's avatar; the next frame builds it with the new hero. */
  forgetAvatar(id: string) { const a = this.avatars.get(id); if (a) { a.root.removeFromParent(); this.avatars.delete(id); } }

  /** `name` on the whole body, or on the legs only with `over` on the upper body; both crossfade. */
  private play(a: Avatar, name: Pose, speed = 1, over: Pose | null = null) {
    const key = over ? legsKey(name) : name;
    if (a.current !== key) {
      const next = this.action(a, name, over ? "legs" : null);
      if (!next) return;
      const prev = a.current ? a.actions.get(a.current) : null;
      next.reset().setEffectiveWeight(1).fadeIn(0.15).play();
      if (!over && /idle|forward|back$|strafe/.test(key) && !ONE_SHOT.has(name)) next.time = a.phase * next.getClip().duration; // nobody breathes or steps in time with the others
      prev?.fadeOut(0.15);
      a.current = key;
    }
    a.actions.get(key)?.setEffectiveTimeScale(speed);
    if (a.over !== over) {
      if (a.over) a.actions.get(`${a.over}/upper`)?.fadeOut(0.15);
      if (over) this.action(a, over, "upper")?.reset().setEffectiveWeight(1).fadeIn(0.15).play();
      a.over = over;
    }
  }

  private action(a: Avatar, name: Pose, part: "legs" | "upper" | null) {
    const key = part ? `${name}/${part}` : name;
    let act = a.actions.get(key);
    if (act) return act;
    const clip = name === KNIFE_READY ? ready(a.clips.get("knife")) : a.clips.get(name);
    if (!clip) return null;
    act = a.mixer.clipAction(part ? half(clip, part) : clip);
    if (ONE_SHOT.has(name)) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
    a.actions.set(key, act);
    return act;
  }

  /** Upper-body clip layered over the legs: reloading, or firing on the move (else the legs' clip is whole-body). */
  private overlay(m: Match, p: Player, a: Avatar): Pose | null {
    if (p.alive && castGesture(m, p) === "throw") return "throw";
    if (!p.alive || p.acting || p.crouching || !p.onGround || m.time - a.knifeAt < 0.6) return null;
    if (p.reloadUntil > m.time) return "reload-walk";
    const f = -p.vel.x * Math.sin(p.yaw) - p.vel.z * Math.cos(p.yaw);
    const moving = Math.hypot(p.vel.x, p.vel.z) > 0.4;
    if (p.slot === "knife") return moving ? KNIFE_READY : null; // the walks carry a rifle: keep the knife held ready on every hero
    return m.time - a.lastFire < 0.25 && moving && f > 0 ? "fire-walk" : null;
  }

  private pickClip(m: Match, p: Player, a: Avatar): Pose {
    if (!p.alive) return clip(a.death);
    if (p.acting || castGesture(m, p) === "kneel") return clip("kneel-idle");
    if (m.time - a.knifeAt < 0.6) return clip("knife", 1.4);
    if (!p.onGround) return clip("jump");
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const f = p.vel.x * fx + p.vel.z * fz, r = p.vel.x * rx + p.vel.z * rz, s = Math.hypot(p.vel.x, p.vel.z);
    const firing = m.time - a.lastFire < 0.25, reloading = p.reloadUntil > m.time;
    if (p.crouching) {
      if (reloading) return clip("reload-crouch");
      if (s > 0.4) return stride(f < -0.3 ? "crouch-walk-back" : "crouch-walk", s);
      return clip(firing ? "crouch-fire" : "crouch-idle");
    }
    // standing reloads and fire on the move: overlay() layers the upper body over these
    if (s > 3.6 && f > s * 0.5) return stride("run-forward", s);
    if (s > 0.4) {
      if (Math.abs(r) > Math.abs(f)) return stride(r > 0 ? "strafe-right" : "strafe-left", s);
      return stride(f >= 0 ? "walk-forward" : "walk-back", s);
    }
    return clip(p.slot === "knife" ? KNIFE_READY : p.primary && p.slot === "primary" ? "rifle-aim-idle" : "pistol-idle");
  }

  /**
   * After the clip (kneel-idle): planting, the body kneels just behind the spot (the rules put the Charge at the
   * planter's feet; the rules' position stays there) and both hands carry it down and press it in; defusing, the body turns to
   * the Charge and the hands work on it, tapping in time with the defuse ticks. The spine leans over it, further the
   * further away it is. `k` is the progress, null while the pose fades out (the hands keep their last targets).
   */
  private workPose(a: Avatar, bones: NonNullable<Avatar["work"]>, k: number | null, at: Vec, now: number) {
    const w = THREE.MathUtils.smoothstep(a.workW, 0, 1), c = this.charge.group.position, defuse = a.workKind === "defuse";
    if (defuse) { // face the Charge
      const face = Math.atan2(c.x - at.x, c.z - at.z), d = face - a.root.rotation.y;
      a.root.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * w;
    }
    const ry = a.root.rotation.y, fx = Math.sin(ry), fz = Math.cos(ry); // the body's forward; right is (-fz, fx)
    // ponytail: render-only shuffles (the player's position stays; shots meet the body as
    // drawn): planting, behind the spot; defusing from up to 1.6 m (bots use it from 1.2), up to 35 cm closer.
    if (!defuse) a.root.position.add(WK_A.set(-fx * PLANT_HOLD.back + fz * PLANT_HOLD.left, 0, -fz * PLANT_HOLD.back - fx * PLANT_HOLD.left).multiplyScalar(w));
    else a.root.position.add(WK_A.set(fx, 0, fz).multiplyScalar(THREE.MathUtils.clamp(Math.hypot(c.x - at.x, c.z - at.z) - 0.6, 0, 0.35) * w));
    a.root.updateMatrixWorld(true);
    if (k !== null) {
      if (defuse) {
        // at the Charge's near side, the hands taking turns (each at 2 Hz: together the 4 Hz defuse tick)
        const dx = at.x - c.x, dz = at.z - c.z, l = Math.hypot(dx, dz) || 1, tap = Math.sin(now * Math.PI * 4) * 0.03;
        WK_A.set(c.x + (dx / l) * 0.12, c.y + 0.52, c.z + (dz / l) * 0.12); // wrists over the panel, palms on it
        a.workR.copy(WK_A).add(WK_B.set(-fz * 0.08, tap, fx * 0.08));
        a.workL.copy(WK_A).add(WK_B.set(fz * 0.08, -tap, -fx * 0.08));
      } else {
        // wrists over the side grips while it goes down, then both palms on the cap, pressing on each plant tick
        const press = THREE.MathUtils.smoothstep(k, 0.2, 0.4), push = this.charge.flash * 0.03;
        const g = this.charge.group;
        a.workR.lerpVectors(g.localToWorld(WK_A.set(0.2, 0.32, 0.02)), g.localToWorld(WK_B.set(0.08, 0.55 - push, 0.05)), press);
        a.workL.lerpVectors(g.localToWorld(WK_A.set(-0.2, 0.32, 0.02)), g.localToWorld(WK_B.set(-0.08, 0.55 - push, 0.05)), press);
      }
    }
    // lean over it: the two upper spine bones, about the body's left (forward = down); then the shoulders levelled
    // (kneel-idle aims a pistol, its right shoulder 15-20 cm up and out of reach of the floor)
    WK_AX.set(fz, 0, -fx);
    const far = THREE.MathUtils.clamp(Math.hypot(c.x - a.root.position.x, c.z - a.root.position.z) - 0.5, 0, 0.7);
    for (const s of bones.spine) turnWorld(s, WK_AX, (0.34 + far * 0.4) * w);
    const r = bones.right[0].getWorldPosition(WK_A), l = bones.left[0].getWorldPosition(WK_B);
    turnWorld(bones.spine[1]!, WK_AX.set(fx, 0, fz), Math.atan2(r.y - l.y, Math.hypot(r.x - l.x, r.z - l.z)) * w);
    // elbows out to the sides and a little back
    armIK(bones.right, WK_T.copy(a.workR), WK_P.copy(a.workR).add(WK_B.set(-fz * 0.4 - fx * 0.2, -0.25, fx * 0.4 - fz * 0.2)), w);
    armIK(bones.left, WK_T.copy(a.workL), WK_P.copy(a.workL).add(WK_B.set(fz * 0.4 - fx * 0.2, -0.25, -fx * 0.4 - fz * 0.2)), w);
  }

  /**
   * A cast in third person: the prop in the hand from the press until it's thrown (held props: the whole cast; Talon
   * Fan's blades: the whole special), the throw clip timed to let go on the release, Solar Lance's palm aglow.
   * Returns whether the gun shows (not while both hands cast, nor during a special).
   */
  private castHands(m: Match, p: Player, a: Avatar): boolean {
    const c = p.cast, now = m.time, sp = p.alive ? p.special : null;
    let look: PropLook | null = null, right = false, both = false;
    if (p.alive && c && now < c.end) {
      const spec = heroById(p.hero).abilities[c.key].cast;
      if (c.start !== a.castAt) {
        a.castAt = c.start;
        if (castGesture(m, p) === "throw") a.actions.get("throw/upper")?.reset().setEffectiveTimeScale(THREE.MathUtils.clamp(THROW_RELEASE / Math.max(0.05, c.release - c.start), 1, 3.5)).play();
      }
      // the throw clip throws right-handed (the rules let go right of the eye too): the gun goes for the throw
      const throwing = castGesture(m, p) === "throw";
      if (spec.prop && (now < c.release || !spec.flight)) { look = spec.prop; right = spec.hand === "right" || throwing; }
      both = (spec.hand === "both" || throwing) && now < c.release + 0.25;
    }
    if (sp?.kind === "talons") { look = "blades"; right = true; }
    if (a.hands) {
      for (const [k, o] of a.props) o.visible = k === look && o.parent === a.hands[right ? 1 : 0];
      if (look && !a.props.get(look)?.visible) {
        const o = propMesh(look);
        o.position.set(0, 0.09, 0.02);
        a.hands[right ? 1 : 0].add(o);
        a.props.get(look)?.removeFromParent();
        a.props.set(look, o);
      }
      const held = look && a.props.get(look);
      if (held) { animateProp(held, now); if (look === "blades") setBlades(held, sp?.left ?? 5); }
      if (sp?.kind === "lance" && a.root.visible) {
        a.hands[1].getWorldPosition(CAST_V);
        this.fx.glow.emit(CAST_V.x, CAST_V.y, CAST_V.z, 0, 0.3, 0, 0.15, 0.25, CAST_C.setRGB(3, 2.7, 1.2), 1);
      }
    }
    return !both && !sp;
  }

  /** A player's position by id (living players only), for effects that follow one: the turret's aim. */
  private whereM: Match | null = null;
  private whereFn = (id: string) => { for (const q of this.whereM!.players) if (q.id === id) return q.alive ? q.pos : undefined; return undefined; };
  private where(m: Match) { this.whereM = m; return this.whereFn; }

  private auraS = noAura();
  /** Every living body's statuses as a look (Fx.aura): the viewer's own round the eye. */
  private auras(m: Match, view: { eye: Vec; yaw: number; target: string }, dt: number) {
    const now = m.time, A = this.auraS;
    for (let i = 0; i < m.players.length; i++) {
      const p = m.players[i]!;
      if (!auraOf(p, now, A)) continue;
      const self = p.id === view.target, at = this.avatars.get(p.id)?.root.position ?? p.pos; // drawn where the body is drawn
      A.x = self ? view.eye.x : at.x; A.y = at.y; A.z = self ? view.eye.z : at.z; A.yaw = self ? view.yaw : p.yaw;
      this.fx.aura(i, A, dt, self, view.eye.y);
    }
  }

  /** The placement ghost of an aimed ability (Fx.preview); null hides it. */
  preview(p: Parameters<Fx["preview"]>[0]) { this.fx.preview(p); }

  /** Called once per sim step with that step's events. */
  onEvents(m: Match, events: GameEvent[], viewer: string) {
    for (const e of events) {
      if (e.t === "kill") this.traffic.kill();
      if (e.t === "shot") {
        const a = this.avatars.get(e.id);
        if (a) {
          if (e.weapon !== "knife") a.lastFire = m.time;
          else { a.knifeAt = m.time; if (a.current === "knife") a.actions.get("knife")?.reset(); } // every swing restarts the clip
        }
        if (e.weapon === "knife") { if (e.id === viewer) this.kick = 0.6; continue; }
        if (!SUPPRESSED.has(e.weapon) && e.weapon !== "talons") this.traffic.shot(e.from); // a quiet gun stays quiet
        let from = SHOT_FROM.set(e.from.x, e.from.y - 0.1, e.from.z); // scratch: Fx.shot copies what it keeps
        if (e.weapon === "talons") { // a blade leaves the throwing hand: no muzzle, no flash, a light flick
          if (e.id === viewer) {
            this.kick = 0.35;
            const p = this.camera.worldToLocal(this.castView.localToWorld(SHOT_FROM.copy(this.castAt)));
            const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(VM_FOV / 2));
            from = this.camera.localToWorld(p.set(p.x * k, p.y * k, p.z));
          } else if (a?.root.visible && a.hands) from = a.hands[1].getWorldPosition(SHOT_FROM);
          this.fx.shot(from, e, e.id === viewer, m.time);
          continue;
        }
        if (e.id === viewer) {
          this.kick = 1;
          this.flash.intensity = SUPPRESSED.has(e.weapon) ? 1.2 : 6;
          const gun = this.vmGun;
          if (gun && this.viewmodel.visible) { // scoped: the gun is hidden, the tracer starts at the eye
            // The gun is drawn by the narrow camera: move the muzzle to where it shows up through the game camera.
            const p = this.camera.worldToLocal(gun.localToWorld(SHOT_FROM.copy(gun.userData.muzzle as THREE.Vector3)));
            this.flash.position.copy(p);
            const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(VM_FOV / 2));
            from = this.camera.localToWorld(p.set(p.x * k, p.y * k, p.z));
            if (this.ejectedAt !== m.time) { // the ejection port: right side of the receiver, behind the muzzle
              this.ejectedAt = m.time;
              const mz = gun.userData.muzzle as THREE.Vector3, can = (gun.userData.can as number | undefined) ?? 0;
              this.casings.eject(this.vmCamera.worldToLocal(gun.localToWorld(EJECT.set(0.02, mz.y + 0.012, (mz.z + can) * 0.3))));
            }
          }
        } else if (a?.root.visible && a.gun.children[0]) {
          const gun = a.gun.children[0];
          from = gun.localToWorld(SHOT_FROM.copy(gun.userData.muzzle as THREE.Vector3));
        }
        this.fx.shot(from, e, e.id === viewer, m.time);
      } else if (e.t === "hit") {
        const a = this.avatars.get(e.id);
        const p = m.players.find((q) => q.id === e.id);
        if (a && p && e.wound) struck(a, p, e.wound, e.dmg, m.time);
      } else if (e.t === "flash") this.fx.flash(e.pos);
      else if (e.t === "burst") this.fx.burst(e.kind, e.pos, e.radius, e.part, e.to);
      else if (e.t === "broken") this.fx.broken(e.pos);
      else if (e.t === "cast" && e.stage === "release" && CAST_FX.has(e.kind)) {
        // on the target for Salve / Graft (an ally, or the caster), the caster's feet for the rest
        const who = m.players.find((q) => q.id === ((e.kind === "heal" || e.kind === "shield") && e.target ? e.target : e.id));
        // the wall's seam along the wall as placed (its yaw is snapped to the map axes), not the caster's raw facing
        const wall = e.kind === "wall" ? m.effects.find((x) => x.kind === "wall" && x.owner === e.id && x.start > m.time - 0.05) : undefined;
        if (who) this.fx.castFx(e.kind, wall ? wall.pos : who.pos, wall?.yaw ?? who.yaw);
      }
      else if (e.t === "explode") this.blast.fire(e.pos);
      else if (e.t === "phase" && e.phase === "buy") { this.fx.reset(); this.blast.reset(); }
    }
  }

  /** The viewed hero's first-person body, built once per hero; null without a model (procedural arms then). */
  private fpBody(heroId: string): FpBody | null {
    const cached = this.bodies.get(heroId);
    if (cached !== undefined) return cached;
    const asset = this.assets.heroes.get(heroId);
    let b: FpBody | null = null;
    const model = asset && cloneSkinned(asset.model);
    const bones: Record<string, THREE.Object3D> = {};
    model?.traverse((o) => {
      const m = /(Head|Neck|(Left|Right)(Arm|ForeArm|Hand))$/.exec(o.name);
      if (m) bones[m[1]!] ??= o;
    });
    const { RightArm, RightForeArm, RightHand: hand, Head: head, Neck: neck, LeftArm, LeftForeArm, LeftHand } = bones;
    const rig = hand && handRig(hand, "Right"); // rest pose: before any clip runs
    if (asset && model && hand && head && RightArm && RightForeArm && rig) {
      model.scale.setScalar(asset.scale * (VIEW_SCALE[heroId] ?? 1));
      const clips = this.assets.clipsFor(heroId), mixer = new THREE.AnimationMixer(model);
      const necks = {} as Record<Kind, THREE.Vector3>;
      const handScale = hand.getWorldScale(new THREE.Vector3()).x;
      for (const kind of KINDS) {
        const clip = clips.get(holdClip(kind));
        mixer.stopAllAction();
        if (clip) { mixer.clipAction(clip).play(); mixer.update(0); }
        necks[kind] = (neck ?? head).getWorldPosition(new THREE.Vector3());
      }
      mixer.stopAllAction();
      const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
      const reach = at(RightArm).distanceTo(at(RightForeArm)) + at(RightForeArm).distanceTo(at(hand));
      // Only the arms (closed at the cut, with forearm twist bones): the head (the camera is inside it), torso and legs
      // would fill the view.
      const chains = fpArms(model, ARM_BONES);
      const twist: FpBody["twist"] = [chains.find((c) => c.side === "Right") ?? null, chains.find((c) => c.side === "Left") ?? null];
      const actions = new Map<ClipName, THREE.AnimationAction>();
      for (const name of [...new Set(KINDS.map(holdClip)), "reload-walk"] as ClipName[]) {
        const clip = clips.get(name);
        if (clip) actions.set(name, mixer.clipAction(clip));
      }
      const body = new THREE.Group();
      body.rotation.y = Math.PI;
      body.add(model);
      const root = new THREE.Group();
      root.add(body);
      root.traverse((o) => o.layers.set(VM_LAYER));
      b = {
        root, body, mixer, actions, current: null, necks, reach, gunScale: 1 / handScale,
        right: [RightArm, RightForeArm, hand], left: LeftArm && LeftForeArm && LeftHand ? [LeftArm, LeftForeArm, LeftHand] : null,
        guns: new Map(), hold: new THREE.Matrix4(), wrist: new THREE.Vector3(), rigs: [rig, LeftHand ? handRig(LeftHand, "Left") : null], twist,
        ik: { wrist: new THREE.Vector3(), elbow: new THREE.Vector3(), turn: null }, curlBones: [], curlQ: [], ikW: 1,
      };
    }
    this.bodies.set(heroId, b);
    return b;
  }

  private playFp(b: FpBody, name: ClipName) {
    const next = b.actions.get(name);
    if (!next || next === b.current) return;
    next.reset().setEffectiveWeight(1).fadeIn(0.15).play();
    b.current?.fadeOut(0.15);
    b.current = next;
  }

  /** After the clip: place the gun (VIEW_POSE, or the clip's right hand while the IK is off) and IK the arms to it. */
  private poseFp(b: FpBody, gun: THREE.Object3D, kind: Kind) {
    // the body stands bladed for the grips, square for the reload clip (its hands stay in view)
    const v = VIEW_BODY[kind], turn = Math.PI - v.turn * b.ikW;
    b.body.rotation.y = turn;
    b.body.position.set(v.neck[0], v.neck[1], v.neck[2] + b.reach - VIEW_REACH).sub(FP_P.copy(b.necks[kind]).applyAxisAngle(UP, turn));
    b.root.updateWorldMatrix(true, true);
    FP_M.copy(b.root.matrixWorld).invert().multiply(b.right[2].matrixWorld).multiply(b.hold).decompose(FP_P, FP_Q, FP_S);
    this.gunTarget(kind, gun);
    gun.position.lerpVectors(FP_P, GUN_P, b.ikW);
    gun.quaternion.slerpQuaternions(FP_Q, GUN_Q, b.ikW);
    gun.updateMatrixWorld();
    // Out of the arm's reach (short arms aiming a pistol): pull the gun straight back toward the eye until the wrist
    // reaches its grip, so the hand never stops short of it. Back along the view axis: the sights stay centred.
    const sh = b.root.worldToLocal(b.right[0].getWorldPosition(FP_A)), w = b.root.worldToLocal(gun.localToWorld(FP_B.copy(b.wrist)));
    const dx = w.x - sh.x, dy = w.y - sh.y, reach = b.reach * 0.998;
    const pull = sh.z - w.z - Math.sqrt(Math.max(0, reach * reach - dx * dx - dy * dy));
    if (pull > 0) { gun.position.z += pull; gun.updateMatrixWorld(); }
    const pole = VIEW_ELBOW[kind];
    armIK(b.right, gun.localToWorld(IK_T.copy(b.wrist)), gun.localToWorld(IK_P.fromArray(pole.right).lerp(IK_C.fromArray(pole.rightAds), this.adsE)), 1);
    // right hand turned to hold the gun: hand = gun × hold⁻¹
    const hand = b.right[2];
    hand.parent!.getWorldQuaternion(FP_Q).invert();
    hand.quaternion.copy(FP_Q.multiply(gun.getWorldQuaternion(FP_R)).multiply(FP_R.setFromRotationMatrix(FP_M.extractRotation(b.hold)).invert()));
    if (b.twist[0]) twistArm(b.twist[0]); else hand.updateWorldMatrix(false, true);
    if (b.left && b.ikW > 0) {
      IK_T.copy(b.ik.wrist); // aimed too: dropped under the sights it let go of the gun (a loose fist under a pistol)
      // no grip (knife): wrist and elbow are viewmodel-space, so the slash doesn't swing that arm into view
      const space = b.ik.turn ? gun : b.root;
      armIK(b.left, space.localToWorld(IK_T), space.localToWorld(IK_P.copy(b.ik.elbow)), b.ikW);
      // the left hand keeps its grip's turn on the gun wherever the gun goes (ADS, recoil)
      const left = b.left[2], turn = b.ik.turn;
      if (turn) {
        gun.getWorldQuaternion(FP_R).multiply(turn);
        left.getWorldQuaternion(FP_Q).slerp(FP_R, b.ikW);
        left.parent!.getWorldQuaternion(FP_R).invert();
        left.quaternion.copy(FP_R.multiply(FP_Q));
      }
      if (b.twist[1]) twistArm(b.twist[1]); else left.updateWorldMatrix(false, true);
    }
    // fingers round the grips (the clip's own fingers while it reloads)
    for (let i = 0; i < b.curlBones.length; i++) b.curlBones[i]!.quaternion.slerp(b.curlQ[i]!, b.ikW);
  }

  /**
   * First person planting: both hands on the held Charge's side grips.
   * Defusing: the hands go to where the Charge shows on screen (a point on that ray within arm's reach: the arms are
   * drawn over the world), taking turns in time with the 4 Hz defuse tick; low in the middle when it's out of view.
   */
  private workHands(b: FpBody, now: number) {
    const w = this.workE, vm = this.viewmodel;
    if (this.workKind === "plant") { // on the side grips (render() pushes the Charge down on each tick)
      const held = this.charge.held;
      held.updateMatrixWorld();
      vm.worldToLocal(held.localToWorld(WK_R.set(0.2, 0.2, 0.05)));
      vm.worldToLocal(held.localToWorld(WK_L.set(-0.2, 0.2, 0.05)));
    } else {
      const c = this.charge.group.position, p = this.camera.worldToLocal(WK_A.set(c.x, c.y + 0.12, c.z)); // its foot: the hands on either side keep the cap and lights in sight
      // camera tangent space → the gun camera's (narrower FOV), at 0.42 m
      const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(VM_FOV / 2)), d = 0.42;
      if (p.z < -0.2) WK_A.set(THREE.MathUtils.clamp((p.x / -p.z) * k, -0.5, 0.5) * d, THREE.MathUtils.clamp((p.y / -p.z) * k, -0.9, -0.1) * d, -d);
      else WK_A.set(0, -0.3, -d);
      const tap = Math.sin(now * Math.PI * 4) * 0.02;
      WK_R.copy(WK_A).add(WK_B.set(0.1, tap, 0));
      WK_L.copy(WK_A).add(WK_B.set(-0.1, -tap, 0));
    }
    // an arm too short for its grip: the (unseen) body comes closer
    for (const [arm, to] of [[b.right, WK_R], [b.left, WK_L]] as const) if (arm) {
      vm.localToWorld(WK_T.copy(to)); arm[0].getWorldPosition(WK_P);
      const reach = 0.99 * (arm[1].getWorldPosition(WK_B).distanceTo(WK_P) + arm[2].getWorldPosition(WK_AX).distanceTo(WK_B)), short = WK_T.distanceTo(WK_P) - reach;
      if (short > 0) { b.root.worldToLocal(WK_T); b.root.worldToLocal(WK_P); b.body.position.addScaledVector(WK_T.sub(WK_P).normalize(), short * w); b.body.updateWorldMatrix(false, true); }
    }
    armIK(b.right, vm.localToWorld(WK_T.copy(WK_R)), vm.localToWorld(WK_P.set(0.5, -0.7, 0.1)), w);
    if (b.left) armIK(b.left, vm.localToWorld(WK_T.copy(WK_L)), vm.localToWorld(WK_P.set(-0.5, -0.7, 0.1)), w);
  }

  /**
   * Third person reload, after the clip: the left arm does what the plan says (reload.ts), as in first person. On the
   * load its hand takes the magazine (shell, round, speedloader) out of the gun, down to the belt and back up into the
   * well, and the load stays in that hand instead of vanishing; on the action it pulls the handle, racks the pump or
   * swings the cylinder. Its own grip (FORE) is the clip's pose.
   */
  private avatarReload(a: Avatar, left: Arm, id: string, k: number) {
    const gun = a.gun.children[0], plan = reloadPlan(id);
    if (!gun || !plan) return;
    const s = samplePlan(plan, k, TPS);
    poseParts(gun, s); // a dropped magazine falls in sight; the load shows wherever the plan has it
    const wl = anchorW(s, LOAD);
    const wt = Math.min(1, k / 0.06, (1 - k) / 0.06); // the whole reload, eased in from the clip and back out to it
    if (wt < 1e-3) return;
    a.root.updateMatrixWorld(true); // this frame's clip pose (the bones' world matrices are last frame's until now)
    const load = gun.userData.load as THREE.Object3D | undefined, act = gun.userData.action as THREE.Object3D | undefined;
    // the plan's hand path in gun space, as in first person: its anchor (the load's seat, the action) plus its offset;
    // its own grip is wherever the clip holds it
    const base = (x: Anchor, out: THREE.Vector3) => {
      if (x === LOAD && load) return out.copy(load.userData.seat as THREE.Vector3);
      if (x === ACTION) return plan.rackAt ? out.fromArray(plan.rackAt) : act ? out.copy(act.userData.seat as THREE.Vector3) : out.set(0, 0, 0);
      // its own grip: under a pistol's grip (cupping it), on a long gun's handguard halfway to the muzzle
      const mz = gun.userData.muzzle as THREE.Vector3 | undefined;
      if (WEAPONS[id]?.slot !== "primary" && load) return out.copy(load.userData.seat as THREE.Vector3).add(TP_F.set(-0.02, -0.05, 0.01));
      return mz ? out.set(mz.x, mz.y - 0.05, mz.z * 0.5) : out.set(0, -0.03, -0.25);
    };
    base(s.handA, TP_L); base(s.handB, TP_A);
    TP_L.lerp(TP_A, s.handE).add(RL_O.fromArray(s.hand));
    gun.localToWorld(TP_L);
    const ry = a.root.rotation.y, fx = Math.sin(ry), fz = Math.cos(ry); // body forward; its left is (fz, -fx)
    // fetching a new one: the gun-local pouch is wherever the clip points the gun; on a body it's the belt, left front
    const pu = plan.pouch, pk = pu ? THREE.MathUtils.clamp(1 - Math.hypot(s.hand[0] - pu[0], s.hand[1] - pu[1], s.hand[2] - pu[2]) / 0.12, 0, 1) * wl : 0;
    if (pk > 0) { const r = a.root.position; TP_L.lerp(TP_A.set(r.x + fx * 0.22 + fz * 0.12, r.y + 0.98, r.z + fz * 0.22 - fx * 0.12), pk); }
    // carried (the plan moves hand and load as one): the load sits in that hand
    if (load && s.show && wl > 0.5 && Math.hypot(s.load[0] - s.hand[0], s.load[1] - s.hand[1], s.load[2] - s.hand[2]) < 0.02) {
      load.position.copy(load.parent!.worldToLocal(TP_A.copy(TP_L)));
      load.visible = true;
    }
    IK_T.copy(TP_L);
    IK_T.y -= 0.05; // the wrist under what the palm holds
    IK_P.copy(IK_T).add(WK_B.set(fz * 0.35 - fx * 0.15, -0.3, -fx * 0.35 - fz * 0.15)); // elbow down, out to the left and back
    armIK(left, IK_T, IK_P, wt);
  }

  private tpGrips = new Map<string, TpGrip>(); // per hero and weapon
  /** Both hands on the gun, easing off for what the clip does with them (a cast, a slash, planting) and lowering it to run. */
  private holdPose(a: Avatar, s: Stance, p: Player, name: Pose, rk: number, dt: number, now: number) {
    const grip = a.gun.userData.grip as TpGrip | undefined, gun = a.gun.children[0];
    if (!grip || !gun) return;
    let casting = false;
    for (const o of a.props.values()) casting ||= o.visible;
    const ease = (v: number, on: boolean, rate = 7) => THREE.MathUtils.clamp(v + (on ? dt : -dt) * rate, 0, 1);
    s.w = ease(s.w, a.gun.visible && a.workW === 0 && (grip.kind === "knife" || name !== "knife"));
    s.wl = ease(s.wl, !casting && !(p.cast && now < p.cast.end));
    s.low = ease(s.low, name === "run-forward" && now - a.lastFire > 0.4 && rk < 0, 5);
    if (!s.bent || !a.gun.visible || s.w === 0) return;
    holdGun(s, grip, gun, a.root, p.pitch);
  }

  /** First-person reload, after poseFp: the left hand between its grip, the load and the action (reload.ts sample). */
  private reloadHands(b: FpBody, gun: THREE.Object3D, id: string, s: Sample) {
    const rig = b.rigs[1], fp = gun.userData.fp as { right: GripPose; left: GripPose | null } | undefined;
    if (!b.left || !rig || !fp?.left) return;
    let rl = gun.userData.reloadGrips as ReturnType<typeof reloadGrips> | undefined;
    if (!rl) gun.userData.reloadGrips = rl = reloadGrips(gun, id, [b.rigs[0], rig], 1 / b.gunScale, fp.left);
    const A = rl.left[s.handA], B = rl.left[s.handB];
    reach(b.left, rig, gun, IK_T.lerpVectors(A.wrist, B.wrist, s.handE).add(RL_O.fromArray(s.hand)), IK_P.copy(b.ik.elbow), A, B, s.handE);
    if (rl.bolt && s.right > 0) { // the right hand leaves its grip to work the bolt
      IK_T.copy(rl.bolt.wrist).add(RL_O.fromArray(s.action)).lerp(b.wrist, 1 - s.right);
      reach(b.right, b.rigs[0], gun, IK_T, IK_P.fromArray(VIEW_ELBOW[this.vmKind].right), fp.right, rl.bolt, s.right);
    }
  }

  private swing = 0; // knife slash, 0..1..0
  private dip = 0; // reload tilt, 0..1, already eased (reload.ts)
  private tiltPose: { pos: readonly number[]; rot: readonly number[] } = VIEW_MOTION.reload; // the gun at full reload tilt
  private adsT = 0; // aim down sights, 0 hip .. 1 aimed
  private adsE = 0; // adsT eased
  private workT = 0; // first person planting / defusing, 0 .. 1 (blend)
  private workE = 0; // workT eased
  private workKind: "plant" | "defuse" = "plant";
  private workK = 0; // its progress, kept while the blend fades out
  private castT = 0; // first person casting, 0 .. 1 (blend)
  private castE = 0; // castT eased
  private castView = new THREE.Group(); // under the gun camera: the prop in the casting hand
  private castProps = new Map<PropLook, THREE.Object3D>();
  private castAt = new THREE.Vector3(); // where the casting hand is (gun camera space)

  /**
   * Your own cast in first person: the gun dips out of the way (all the way for two-handed casts and specials), the
   * prop rises into the left hand from below and is cocked (high for an overarm lob, low for an underarm one), then
   * flung forward on the release, where the thrown one in the world takes over. Talon Fan: the blades in the hand,
   * flicked on each throw. Solar Lance: an open, glowing palm. Sets castE and castAt; castHand() moves the arm there.
   */
  private castPose(p: Player | undefined, now: number, dt: number) {
    const c = p?.alive ? p.cast : null, sp = p?.alive ? p.special : null;
    const spec = c && now < c.end ? heroById(p!.hero).abilities[c.key].cast : null;
    this.castT = THREE.MathUtils.clamp(this.castT + (spec || sp ? dt : -dt) * 6, 0, 1);
    this.castE = THREE.MathUtils.smoothstep(this.castT, 0, 1);
    let look: PropLook | null = null;
    const P = this.castAt;
    if (spec && c) {
      const g = spec.gesture, cock = CAST_COCK[g] ?? CAST_COCK.default!;
      if (now < c.release) {
        const k = THREE.MathUtils.smoothstep((now - c.start) / Math.max(0.01, c.release - c.start), 0, 1);
        P.fromArray(CAST_LOW).lerp(CF_V.fromArray(cock), k);
      } else {
        const k = THREE.MathUtils.smoothstep((now - c.release) / Math.max(0.05, Math.min(0.25, c.end - c.release)), 0, 1);
        P.fromArray(cock).lerp(CF_V.fromArray(CAST_OUT), k);
      }
      if (spec.prop && (now < c.release || !spec.flight)) look = spec.prop;
    } else if (sp?.kind === "talons") { // the fan held up; each throw draws back past the ear and whips forward
      look = "blades";
      const since = now - (sp.next - TALONS.every), k = since >= 0 && since < 0.3 ? since / 0.3 : 1;
      const whip = k < 0.25 ? -k / 0.25 : k < 1 ? Math.sin(((k - 0.25) / 0.75) * Math.PI) * (1 - k) * 2.2 : 0; // back, then out past the rest and home
      P.fromArray(CAST_BLADES);
      P.x += whip > 0 ? 0.05 * whip : -0.03 * whip; P.y += whip > 0 ? 0.02 * whip : 0.06 * -whip; P.z += whip > 0 ? -0.16 * whip : 0.1 * -whip;
    }
    else if (sp) P.fromArray(CAST_PALM);
    const held = look ? this.castProps.get(look) : null, show = this.castE > 0.05;
    for (const o of this.castProps.values()) o.visible = show && o === held; // values(): no [key, value] array per prop per frame
    if (held) {
      held.position.copy(P);
      held.scale.setScalar(look === "turret" || look === "anvil" ? 0.45 : 0.75); // this close a life-size prop fills the view
      animateProp(held, now);
      if (look === "blades") setBlades(held, sp?.left ?? 5);
    }
    if (sp?.kind === "lance" && this.castE > 0.5) { // the palm aglow, in the world in front of the eye
      this.camera.localToWorld(CF_W.set(P.x * 1.2, P.y * 1.2, P.z * 1.2));
      this.fx.glow.emit(CF_W.x, CF_W.y, CF_W.z, 0, 0.1, 0, 0.08, 0.12, CAST_C.setRGB(3, 2.7, 1.2), 1);
    }
    // the gun dips out of the way: right out for two-handed casts and specials, partly for one-handed ones
    const out = this.castE * (sp || spec?.hand === "both" ? 1 : 0.4);
    this.viewmodel.position.y -= out * 0.32;
    this.viewmodel.rotation.x -= out * 0.55;
  }

  /** The left arm reaches for the cast prop (after the gun pose has placed it on the grip). */
  private castHand(b: FpBody) {
    if (!b.left) return;
    const vm = this.castView;
    armIK(b.left, vm.localToWorld(WK_T.copy(this.castAt).add(CF_V.set(0.01, -0.03, 0.07))), vm.localToWorld(WK_P.set(-0.5, -0.7, 0.1)), this.castE);
  }
  /** VIEW_POSE for `kind` plus the slash and reload motions, blended to the gun's adsPose(), into GUN_P / GUN_Q (viewmodel space). */
  private gunTarget(kind: Kind, gun: THREE.Object3D) {
    const { pos, rot } = VIEW_POSE[kind], { swing: s, work: k } = VIEW_MOTION, d = this.tiltPose, ads = gun.userData.ads as ReturnType<typeof adsPose>;
    const e = (this.adsE = this.adsT * this.adsT * (3 - 2 * this.adsT)), hip = 1 - e; // smoothstep
    const dp = this.dip;
    const wk = this.workE; // planting / defusing: the gun goes down out of view
    GUN_P.set(
      (pos[0] + s.pos[0] * this.swing + d.pos[0] * dp) * hip + k.pos[0] * wk,
      (pos[1] + s.pos[1] * this.swing + d.pos[1] * dp) * hip - ((gun.userData.top as number) + ads.below) * e + k.pos[1] * wk,
      (pos[2] + s.pos[2] * this.swing + d.pos[2] * dp) * hip - ads.dist * e + k.pos[2] * wk,
    );
    GUN_Q.setFromEuler(GUN_E.set((rot[0] + s.rot[0] * this.swing + d.rot[0] * dp) * hip + k.rot[0] * wk, (rot[1] + s.rot[1] * this.swing + d.rot[1] * dp) * hip + k.rot[1] * wk, (rot[2] + s.rot[2] * this.swing + d.rot[2] * dp) * hip + k.rot[2] * wk));
  }

  private viewmodelKey = "";
  private vmShown: THREE.Object3D | null = null; // body root or procedural arms group, child of viewmodel
  private vmGun: THREE.Object3D | null = null; // its gun (muzzle in userData.muzzle)
  private vmBody: FpBody | null = null;
  private vmKind: Kind = "long";
  private equipT = 1;
  /** The aimed sight is up (the HUD crosshair steps aside for it). */
  get sighted() { return this.reticle.visible && this.adsE > 0.5; }
  private setViewmodel(p: Player | undefined) {
    const id = !p || !p.alive ? "" : p.slot === "knife" ? "knife" : p.slot === "primary" && p.primary ? p.primary : p.sidearm;
    const key = id && p ? `${p.hero}:${id}` : "";
    if (key === this.viewmodelKey) return;
    this.vmShown?.removeFromParent();
    this.vmShown = this.vmGun = this.vmBody = null;
    this.viewmodelKey = key;
    this.sight = !!id && setReticle(this.reticle, id);
    (this.reticle.material as THREE.MeshBasicMaterial).color.set(this.settings.crosshair?.color ?? "#7dffd0");
    if (!key || !p) return;
    const kind = holdKind(id), b = this.fpBody(p.hero);
    this.vmKind = kind;
    this.equipT = 0;
    if (b) {
      let gun = b.guns.get(id);
      if (!gun) {
        gun = gunMesh(id, this.assets.guns, heroById(p.hero).color);
        aimThrough(gun, id);
        gun.traverse((o) => o.layers.set(VM_LAYER));
        b.guns.set(id, gun);
      }
      let fp = gun.userData.fp as { right: GripPose; left: GripPose | null } | undefined;
      if (!fp) { // once per hero and weapon
        const g = grips(id), s = 1 / b.gunScale, inset = GRIP_SHIFT[p.hero] ?? 0; // per-hero palm offset: Bus Helper's hand sat behind the grip
        gun.userData.fp = fp = { right: gripPose(b.rigs[0], g.right, s, inset), left: b.rigs[1] && g.left ? gripPose(b.rigs[1], g.left, s, inset) : null };
      }
      // the gun in right-hand space: (hand in gun space)⁻¹, scaled into the hand's units
      FP_Q.copy(fp.right.rot).invert();
      b.hold.compose(FP_P.copy(fp.right.wrist).applyQuaternion(FP_Q).negate(), FP_Q, FP_S.setScalar(1)).premultiply(FP_M.makeScale(b.gunScale, b.gunScale, b.gunScale));
      b.wrist.copy(fp.right.wrist);
      b.curlBones.length = b.curlQ.length = 0;
      b.curlBones.push(...b.rigs[0].bones); b.curlQ.push(...fp.right.fingers);
      if (fp.left && b.rigs[1]) { b.curlBones.push(...b.rigs[1].bones); b.curlQ.push(...fp.left.fingers); }
      b.root.clear();
      b.root.add(b.body, gun);
      b.ikW = 1;
      // no left grip (knife): that hand hangs down out of view in the clip's own turn
      if (fp.left) b.ik.wrist.copy(fp.left.wrist); else b.ik.wrist.set(...KNIFE_LEFT_WRIST);
      b.ik.turn = fp.left?.rot ?? null;
      b.ik.elbow.set(...VIEW_ELBOW[kind].left);
      this.playFp(b, holdClip(kind));
      b.mixer.update(0);
      this.vmShown = b.root; this.vmGun = gun; this.vmBody = b;
      this.viewmodel.add(b.root);
      this.poseFp(b, gun, kind);
    } else {
      let g = this.guns.get(key);
      if (!g) {
        g = new THREE.Group();
        const gun = gunMesh(id, this.assets.guns, heroById(p.hero).color);
        g.userData.muzzle = gun.userData.muzzle; g.userData.can = gun.userData.can;
        aimThrough(gun, id);
        g.userData.top = gun.userData.top; g.userData.ads = gun.userData.ads;
        g.add(gun, viewArms(kind, gun.userData.muzzle as THREE.Vector3, heroById(p.hero).color));
        g.traverse((o) => o.layers.set(VM_LAYER));
        this.guns.set(key, g);
      }
      const pose = VIEW_POSE[kind];
      g.position.set(...pose.pos);
      g.rotation.set(...pose.rot);
      this.vmShown = this.vmGun = g;
    }
    this.viewmodel.add(this.vmShown);
  }

  render(m: Match, view: { eye: Vec; yaw: number; pitch: number; target: string; scoped: boolean; zoom?: number }, dt: number, pose: (p: Player) => Vec & { yaw: number }, orbiting = false) {
    this.drawn++;
    this.eyeOwner = orbiting ? "" : view.target;
    this.clock += dt;
    const viewer = m.players.find((p) => p.id === view.target);
    if (this.localTeam === null) this.localTeam = m.players.find((p) => p.id === this.localId)?.team ?? 0;
    const now = m.time;
    // the Charge first: the planter's and defuser's hands reach for where it is this frame
    const c = m.charge;
    let carrier: Player | null = null; // a loop, not find(): no closure per frame
    if (c.state === "carried") for (const p of m.players) if (p.id === c.carrier) carrier = p;
    this.charge.update(m, view.target, carrier ? pose(carrier) : null, dt);
    this.charge.group.updateMatrixWorld();
    this.sites.update(!!carrier && carrier.id === this.localId, dt);
    for (const p of m.players) {
      const a = this.avatar(p);
      if (!a) continue;
      a.root.visible = p.id !== view.target;
      const at = pose(p);
      a.root.position.set(at.x, at.y, at.z);
      a.root.rotation.y = at.yaw + Math.PI;
      if (!p.alive && Math.abs(p.diedAt - a.hit.at) < 0.05) a.root.rotation.y += a.hit.turn * THREE.MathUtils.smoothstep(now - p.diedAt, 0, 0.35); // the shot spins it as it drops
      const name = this.pickClip(m, p, a);
      this.play(a, name, clipSpeed, this.overlay(m, p, a));
      if (a.stance) unbend(a.stance); // last on, first off
      if (a.hit.bent) { a.hit.bones.forEach((b, i) => b.quaternion.copy(a.hit.rest[i]!)); a.hit.bent = false; } // the mixer skips a bone whose pose didn't change
      a.mixer.update(dt);
      if (p.alive && a.root.visible) flinch(a, now);
      const work = chargeWork(m, p);
      a.workW = THREE.MathUtils.clamp(a.workW + (work ? dt : -dt) * 5, 0, 1);
      if (work) a.workKind = work;
      if (a.workW > 0 && a.work && a.root.visible) this.workPose(a, a.work, work && workProgress(p, work), at, now);
      if (a.cloak && a.root.visible) hangCloak(a.cloak, at.y);
      if (a.glow) a.glow.visible = p.alive;
      a.marker.visible = p.alive && p.team !== this.localTeam && p.buffs.revealed > now;
      if (a.tags) {
        // full in sight, faint through walls; both fade with distance
        const k = THREE.MathUtils.clamp(1.25 - Math.hypot(at.x - view.eye.x, at.z - view.eye.z) / 60, 0.45, 1);
        a.tags[0].visible = a.tags[1].visible = p.alive;
        a.tags[0].material.opacity = k;
        a.tags[1].material.opacity = k * 0.5;
        const map = a.tagMaps![m.charge.state === "carried" && m.charge.carrier === p.id ? 1 : 0];
        if (a.tags[0].material.map !== map) a.tags[0].material.map = a.tags[1].material.map = map; // same program, a uniform swap
      }
      const w = p.slot === "knife" ? "knife" : p.slot === "primary" && p.primary ? p.primary : p.sidearm;
      const e = this.camera.matrixWorld.elements, dx = at.x - e[12]!, dz = at.z - e[14]!; // behind the camera, the plain clip will do
      const seen = a.root.visible && (dx * dx + dz * dz < 9 || dx * e[8]! + dz * e[10]! < 0);
      if (a.stance && seen) { // falling, or on the Charge: the clip alone
        a.stance.up = THREE.MathUtils.clamp(a.stance.up + (name.startsWith("death") ? -dt : dt) * 5, 0, 1);
        const k = a.stance.up * (1 - a.workW);
        if (k > 0) { a.root.updateMatrixWorld(true); stand(a.stance, a.root, k); }
      }
      if (a.gun.userData.id !== w) {
        a.gun.clear();
        const g = gunMesh(w, this.assets.guns, heroById(p.hero).color), hold = (a.gun.userData.holds as Holds | undefined)?.[holdKind(w)];
        if (hold) { g.position.copy(hold.pos); g.quaternion.copy(hold.rot); }
        if (a.stance) {
          const key = `${p.hero}:${w}`;
          let grip = this.tpGrips.get(key);
          if (!grip) this.tpGrips.set(key, (grip = tpGrip(a.stance, w, grips(w), g)));
          a.gun.userData.grip = grip;
          if (grip.kind !== "knife") { g.quaternion.copy(grip.right.rot).invert(); g.position.copy(grip.right.wrist).applyQuaternion(g.quaternion).negate(); }
        }
        a.gun.add(g);
        a.gun.userData.id = w;
      }
      a.gun.visible = p.alive && a.workW < 0.35 && this.castHands(m, p, a); // slung while both hands are on the Charge, or casting with both
      if (a.root.visible) {
        const rk = reloadProgress(p, now);
        if (a.stance && seen) this.holdPose(a, a.stance, p, name, rk, dt, now);
        reloadAvatarGun(a.gun.children[0], w, rk); // the magazine out of the gun mid-reload
        if (rk >= 0 && a.gun.visible && a.work && a.workW === 0) this.avatarReload(a, a.work.left, w, rk);
      }
    }

    this.syncPickups(m);

    // effects
    this.fx.syncEffects(m.effects, m.time, dt, this.where(m));
    this.auras(m, view, dt);

    this.barrier.visible = m.phase === "buy";
    if (this.barrier.visible) (this.barrier.userData.tex as THREE.Texture).offset.x = (this.clock * 0.25) % 1; // the hatching drifts: a live gate

    // camera + viewmodel
    this.camera.position.set(view.eye.x, view.eye.y, view.eye.z);
    this.camera.rotation.set(view.pitch + (viewer?.recoilP ?? 0), view.yaw + (viewer?.recoilY ?? 0), 0);
    this.blast.shake(view.eye, this.camera.rotation);
    // aim-down-sights zoom: divide the view's tangent, ease in quickly (a sniper scope snaps)
    const zoom = view.zoom ?? (view.scoped ? 2.5 : 1), deg = THREE.MathUtils.degToRad;
    // Stoke widens the view a touch while it burns: the run feels faster, not just reads faster
    const hip = verticalFov(this.settings.fov), base = hip * (viewer && viewer.buffs.haste > m.time && zoom === 1 ? 1.07 : 1);
    const fov = zoom === 1 ? base : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(deg(hip / 2)) / zoom));
    if (this.camera.fov !== fov) {
      const d = fov - this.camera.fov;
      this.camera.fov = view.scoped || Math.abs(d) < 0.05 ? fov : this.camera.fov + d * Math.min(1, dt * (zoom === 1 && Math.abs(d) < 8 ? 6 : 25));
      this.camera.updateProjectionMatrix();
    }
    this.declutterTags(m, view.eye, view.target);
    this.setViewmodel(viewer);
    this.viewmodel.visible = !view.scoped;
    this.kick = Math.max(0, this.kick - dt * 12);
    this.kickE += (this.kick - this.kickE) * Math.min(1, dt * 45);
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 80);
    this.adsT = THREE.MathUtils.clamp(this.adsT + (viewer?.ads && !view.scoped ? dt : -dt) / 0.15, 0, 1);
    const speed = viewer ? Math.hypot(viewer.vel.x, viewer.vel.z) : 0;
    const bob = Math.sin(this.clock * 9) * 0.006 * Math.min(1, speed / 3) * (1 - this.adsT * 0.7);
    // equip: the new weapon comes up from below
    this.equipT = Math.min(1, this.equipT + dt * 4);
    const lower = (1 - this.equipT) ** 2;
    // sway: the gun trails a turn and settles back; a third as much aimed, so the sight stays near the centre
    const sw = this.sway, rate = 1 / Math.max(dt, 1 / 240), dYaw = Number.isNaN(sw.yaw) ? 0 : Math.atan2(Math.sin(view.yaw - sw.yaw), Math.cos(view.yaw - sw.yaw));
    const swayK = 0.004 * (1 - this.adsT * 0.7), ease = Math.min(1, dt * 12);
    sw.x += (THREE.MathUtils.clamp(dYaw * rate * swayK, -0.02, 0.02) - sw.x) * ease;
    sw.y += (THREE.MathUtils.clamp(-(view.pitch - sw.pitch) * rate * swayK, -0.015, 0.015) - sw.y) * ease;
    sw.yaw = view.yaw; sw.pitch = view.pitch;
    // strafing: the gun lags the move (≈2 cm at a run) and rolls into it (≈1.5°), a third as much aimed
    const side = viewer ? viewer.vel.x * Math.cos(view.yaw) - viewer.vel.z * Math.sin(view.yaw) : 0; // speed to the right, m/s
    sw.side += (side - sw.side) * Math.min(1, dt * 8);
    const move = sw.side * (1 - this.adsT * 0.7);
    this.viewmodel.position.set(bob + sw.x - move * 0.004, Math.abs(bob) * 0.6 - this.kickE * 0.01 - lower * 0.25 + sw.y, this.kickE * 0.05);
    this.viewmodel.rotation.x = this.kickE * 0.06 - lower * 0.6;
    this.viewmodel.rotation.z = sw.x * 1.5 - move * 0.005;
    this.castPose(viewer, now, dt);
    const b = this.vmBody, gun = this.vmGun;
    const work = viewer ? chargeWork(m, viewer) : null;
    this.workT = THREE.MathUtils.clamp(this.workT + (work && !view.scoped ? dt : -dt) * 4, 0, 1);
    this.workE = THREE.MathUtils.smoothstep(this.workT, 0, 1);
    if (work) { this.workKind = work; this.workK = workProgress(viewer!, work); }
    const held = this.charge.held;
    held.visible = this.workKind === "plant" && this.workE > 0 && !!gun;
    if (held.visible) { // brought up from below, lowered as it's pressed in
      const { from, to, tilt, scale } = VIEW_CHARGE, k = THREE.MathUtils.smoothstep(this.workK, 0.1, 0.9), up = (1 - this.workE) * 0.35;
      held.position.set(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k - up - this.charge.flash * 0.02, from[2] + (to[2] - from[2]) * k); // pushed down on each plant tick
      held.rotation.set(tilt, 0, 0);
      held.scale.setScalar(scale);
    }
    if (gun) gun.visible = this.workE < 0.9;
    if (gun && viewer) {
      const slash = (now - (this.avatars.get(viewer.id)?.knifeAt ?? -9)) / 0.4;
      // a fast cut right to left (the first 30 %), then a slower recovery
      const cut = slash < 0.3 ? slash / 0.3 : 1 - (slash - 0.3) / 0.7;
      this.swing = slash >= 0 && slash < 1 ? cut * cut * (3 - 2 * cut) : 0;
      // reloads play reload.ts's choreography: the gun turns to the work, the left hand swaps the load and works the action
      const id = heldWeapon(viewer), plan = reloadPlan(id), rk = plan ? reloadProgress(viewer, now) : -1;
      if (plan) samplePlan(plan, rk < 0 ? 1 : rk, RL);
      this.dip = rk >= 0 ? RL.tilt : 0;
      this.tiltPose = plan?.tilt ?? VIEW_MOTION.reload;
      if (rk >= 0) this.viewmodel.position.y -= RL.bump * 0.008; // the jolt as a magazine seats or the action slams home
      if (b) {
        this.playFp(b, holdClip(this.vmKind));
        b.mixer.update(dt);
        b.ikW = THREE.MathUtils.clamp(b.ikW + dt * 7, 0, 1);
        this.poseFp(b, gun, this.vmKind);
        if (rk >= 0) this.reloadHands(b, gun, id, RL);
        if (this.workE > 0) this.workHands(b, now);
        if (this.castE > 0 && this.workE === 0) this.castHand(b);
      } else {
        this.gunTarget(this.vmKind, gun);
        gun.position.copy(GUN_P);
        gun.quaternion.copy(GUN_Q);
      }
      if (plan) poseParts(gun.userData.load || gun.userData.action ? gun : gun.children[0] ?? gun, RL); // procedural arms: the gun is the group's first child
    }
    // the sight, on the line from the eye through the gun's sights (GUN_P, this frame's pose): it rises with the gun
    // and rides its sway and recoil, centred once aimed
    const ret = this.reticle;
    ret.visible = this.sight && !!gun && !!viewer && this.adsE > 0.02 && this.workE < 0.5;
    if (ret.visible) {
      const ads = gun!.userData.ads as ReturnType<typeof adsPose>, k = 1 / Math.max(0.05, -GUN_P.z);
      ret.position.set(GUN_P.x * k, (GUN_P.y + (gun!.userData.top as number) + ads.below) * k, -1);
      ret.scale.setScalar(2 * Math.tan(THREE.MathUtils.degToRad(RETICLE_DEG / 2)));
      (ret.material as THREE.MeshBasicMaterial).opacity = this.adsE * this.adsE;
    }

    this.casings.update(dt);
    this.traffic.update(dt, this.camera);
    this.fx.update(dt, this.camera, this.renderer.domElement.height);
    this.blast.update(dt, this.camera, this.renderer.domElement.height);
    this.adaptResolution(dt);
    this.renderer.render(this.scene, this.camera);
    if (!this.viewmodel.visible || !this.viewmodelKey) return;
    // Gun pass: keep the frame, clear depth (the gun never clips into walls), skip the sky.
    const sky = this.scene.background;
    this.scene.background = null;
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    // nothing moved since the first pass: don't recompute ~1,000 world matrices (bones, props, effects) a second time
    this.scene.matrixWorldAutoUpdate = false;
    this.renderer.render(this.scene, this.vmCamera);
    this.scene.matrixWorldAutoUpdate = true;
    this.renderer.autoClear = true;
    this.scene.background = sky;
  }

  private tagV = new THREE.Vector3();
  private headV = new THREE.Vector3();
  /** An ally's tag over a closer player's head reads as that player's (an enemy in front, allies in a line): fade it. */
  private declutterTags(m: Match, eye: Vec, target: string) {
    this.camera.updateMatrixWorld();
    const el = this.renderer.domElement, W = el.clientWidth / 2, H = el.clientHeight / 2;
    const top = (TAG_W / 4) * this.camera.projectionMatrix.elements[5]!; // the tag's height on screen, in NDC
    for (const p of m.players) {
      const a = this.avatars.get(p.id);
      if (!a?.tags || !p.alive || p.id === target) continue;
      const r = a.root.position, far = (r.x - eye.x) ** 2 + (r.z - eye.z) ** 2;
      const t = this.tagV.set(r.x, r.y + 2.05, r.z).project(this.camera);
      if (t.z > 1) continue;
      for (const q of m.players) {
        const b = q === p || !q.alive || q.id === target ? undefined : this.avatars.get(q.id);
        if (!b) continue;
        const o = b.root.position;
        if ((o.x - eye.x) ** 2 + (o.z - eye.z) ** 2 >= far) continue;
        const h = this.headV.set(o.x, o.y + 1.7, o.z).project(this.camera);
        if (h.z < 1 && Math.abs(h.x - t.x) * W < 30 && h.y > t.y - 30 / H && h.y < t.y + top) {
          a.tags[0].material.opacity *= 0.15; a.tags[1].material.opacity *= 0.15;
          break;
        }
      }
    }
  }

  // Guns on the floor, Cells, pings: by numeric id, one map each. `pickupFrame` marks what is still live this frame.
  private dropObjs = new Map<number, THREE.Object3D>();
  private orbObjs = new Map<number, THREE.Object3D>();
  private pingObjs = new Map<number, THREE.Object3D>();
  private pickupFrame = 0;
  private orbMat = new THREE.MeshStandardMaterial({ color: "#b98cff", emissive: "#7a3cff", emissiveIntensity: 1.4, roughness: 0.3 });
  private pingMats: Partial<Record<"mark" | "enemy", THREE.SpriteMaterial>> = {};

  private makeDrop(weapon: string, id: number) {
    const g = new THREE.Group(), gun = gunMesh(weapon, this.assets.guns, "#9aa3ad");
    gun.rotation.z = Math.PI / 2; // lying on its side
    g.add(gun);
    g.rotation.y = id * 2.4;
    return g;
  }
  private makeOrb() { return makeOrb(this.orbMat); }
  private makePing(kind: "mark" | "enemy") {
    let mat = this.pingMats[kind];
    if (!mat) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const x = c.getContext("2d")!;
      x.fillStyle = "#fff"; x.strokeStyle = "rgba(0,0,0,0.6)"; x.lineWidth = 5;
      x.beginPath(); x.moveTo(32, 4); x.lineTo(60, 32); x.lineTo(32, 60); x.lineTo(4, 32); x.closePath(); x.stroke(); x.fill();
      const map = this.pingMats.mark?.map ?? this.pingMats.enemy?.map ?? new THREE.CanvasTexture(c);
      mat = this.pingMats[kind] = new THREE.SpriteMaterial({ map, color: kind === "enemy" ? teamColors(this.settings).enemy : "#ffffff", depthTest: false, sizeAttenuation: false, transparent: true });
    }
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.045, 0.045, 1); // fixed size on screen, seen through walls
    sprite.renderOrder = 11;
    return sprite;
  }
  /** One of every pickup look (every gun on the floor, a Cell, both pings), for warm() to compile before play. */
  private pickupSamples() {
    const g = new THREE.Group();
    for (const id of Object.keys(WEAPONS)) g.add(this.makeDrop(id, 0));
    g.add(this.makeOrb(), this.makePing("mark"), this.makePing("enemy"));
    g.position.copy(this.camera.position);
    return g;
  }

  /** Guns on the floor, Cells (ult orbs) and our team's pings, kept in step with the match. */
  /** No allocations per frame: map lookups by id, objects made only when they first appear. */
  private syncPickups(m: Match) {
    const f = ++this.pickupFrame;
    for (const d of m.drops) {
      let o = this.dropObjs.get(d.id);
      if (!o) { o = this.makeDrop(d.weapon, d.id); o.position.set(d.pos.x, d.pos.y + 0.05, d.pos.z); this.scene.add(o); this.dropObjs.set(d.id, o); }
      o.userData.seen = f;
    }
    for (const orb of m.orbs) {
      if (orb.taken) continue;
      let o = this.orbObjs.get(orb.id);
      if (!o) { o = this.makeOrb(); o.position.set(orb.pos.x, 0, orb.pos.z); this.scene.add(o); this.orbObjs.set(orb.id, o); }
      o.userData.seen = f;
      o.children[0]!.position.y = 0.9 + Math.sin(this.clock * 2) * 0.08;
      o.children[0]!.rotation.y = this.clock * 1.5;
    }
    for (const g of m.pings) {
      if (g.team !== this.localTeam) continue;
      let o = this.pingObjs.get(g.id);
      if (!o) { o = this.makePing(g.kind); o.position.set(g.pos.x, g.pos.y + 0.25, g.pos.z); this.scene.add(o); this.pingObjs.set(g.id, o); }
      o.userData.seen = f;
    }
    this.dropObjs.forEach(this.unseen); this.orbObjs.forEach(this.unseen); this.pingObjs.forEach(this.unseen);
  }
  /** forEach callback, made once: removes what syncPickups didn't see this frame (deleting while iterating is safe). */
  private unseen = (o: THREE.Object3D, id: number, map: Map<number, THREE.Object3D>) => {
    if (o.userData.seen !== this.pickupFrame) { o.removeFromParent(); map.delete(id); }
  };

  dispose() {
    this.renderer.dispose();
  }
}

const IK_T = new THREE.Vector3(), IK_P = new THREE.Vector3(), IK_A = new THREE.Vector3(), IK_B = new THREE.Vector3(), IK_C = new THREE.Vector3();
/** The bones the plant/defuse pose bends (Mixamo names); null on a rig without them. */
const TPS = newSample(), TP_L = new THREE.Vector3(), TP_A = new THREE.Vector3(), TP_F = new THREE.Vector3(); // third person reload scratch
/** How much the left hand is at anchor `x` in a reload sample (0..1). */
const anchorW = (s: Sample, x: Anchor) => (s.handA === x ? 1 - s.handE : 0) + (s.handB === x ? s.handE : 0);
const SEEN = new THREE.Vector3(), FL = new THREE.Vector3();
function flinchBones(model: THREE.Object3D): Avatar["hit"] {
  const at = (name: RegExp) => { let f: THREE.Object3D | undefined; model.traverse((o) => { if (!f && (o as THREE.Bone).isBone && name.test(o.name)) f = o; }); return f; };
  const bones = [/Spine1$/, /Spine2$/, /Head$/, /LeftUpLeg$/, /RightUpLeg$/].map(at);
  const all = bones.every(Boolean) ? (bones as THREE.Object3D[]) : [];
  return { at: -9, k0: 0, force: 0, part: 1, d: new THREE.Vector3(), twist: 0, turn: 0, bones: all, rest: all.map(() => new THREE.Quaternion()), bent: false };
}
/** How far into a flinch: snaps in over 40 ms, settles over about a quarter of a second. */
export const flinchAt = (age: number, k0 = 0) => (age < 0 ? 0 : age < 0.04 ? k0 + (1 - k0) * (age / 0.04) : age > 0.6 ? 0 : Math.exp(-9 * (age - 0.04)));

/** A shot landed: note which way it throws the body, and pick the fall that matches if this was the last one. */
function struck(a: Avatar, p: Player, w: Wound, dmg: number, now: number) {
  const h = a.hit, l = Math.hypot(w.d.x, w.d.z) || 1, dx = w.d.x / l, dz = w.d.z / l;
  h.k0 = flinchAt(now - h.at, h.k0) * h.force; h.at = now; h.part = w.part;
  h.force = Math.min(1, 0.45 + dmg / 90); h.k0 = Math.min(1, h.k0 / h.force);
  h.d.set(dx, 0, dz);
  h.twist = THREE.MathUtils.clamp(((w.at.z - p.pos.z) * dx - (w.at.x - p.pos.x) * dz) / 0.2, -1, 1); // off centre: that shoulder is thrown back
  ({ clip: a.death, turn: h.turn } = fallFor(Math.atan2(-dx, -dz) - p.yaw));
}
/** Which way each death clip drops the head, as a turn (radians, left positive) from the way the body faces: measured. */
const FALLS: [ClipName, number][] = [["death-backward", 2.75], ["death-back", 0.2], ["death-right", 1.29]];
/** The fall for a shot going `way` (a turn from the way the body faces), and how far the body spins to drop along it. */
export function fallFor(way: number): { clip: ClipName; turn: number } {
  let clip: ClipName = "death-backward", turn = Infinity;
  for (const [c, f] of FALLS) { const t = Math.atan2(Math.sin(way - f), Math.cos(way - f)); if (Math.abs(t) < Math.abs(turn)) { clip = c; turn = t; } }
  return { clip, turn: THREE.MathUtils.clamp(turn, -1.2, 1.2) };
}
/** Throws the struck part along the shot, over whatever the body is doing. */
function flinch(a: Avatar, now: number) {
  const h = a.hit, k = flinchAt(now - h.at, h.k0) * h.force;
  if (k < 0.01 || !h.bones.length) return;
  h.bones.forEach((b, i) => h.rest[i]!.copy(b.quaternion)); h.bent = true;
  a.root.updateMatrixWorld(true);
  const [s1, s2, head, left, right] = h.bones as [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D];
  FL.crossVectors(UP, h.d); // turning about this moves what is above along the shot
  if (h.part === 2) {
    const side = SEEN.setFromMatrixPosition(left.matrixWorld).sub(a.root.position).cross(h.d).y * h.twist > 0 ? left : right;
    turnWorld(side, FL, -0.3 * k); turnWorld(s1, FL, -0.12 * k);
  } else {
    const lean = h.part === 0 ? 0.08 : 0.15;
    turnWorld(s1, FL, lean * k); turnWorld(s2, FL, lean * k);
    if (h.part === 1) turnWorld(s2, UP, h.twist * 0.3 * k);
    turnWorld(head, FL, (h.part === 0 ? 0.55 : -0.12) * k); // a body shot leaves the head behind
  }
}
function workBones(model: THREE.Object3D) {
  const b: Record<string, THREE.Object3D> = {};
  model.traverse((o) => { const m = /(Spine1|Spine2|(Left|Right)(Arm|ForeArm|Hand))$/.exec(o.name); if (m) b[m[1]!] ??= o; });
  const { Spine1, Spine2, RightArm, RightForeArm, RightHand, LeftArm, LeftForeArm, LeftHand } = b;
  if (!Spine1 || !Spine2 || !RightArm || !RightForeArm || !RightHand || !LeftArm || !LeftForeArm || !LeftHand) return null;
  return { spine: [Spine1, Spine2], right: [RightArm, RightForeArm, RightHand] as Arm, left: [LeftArm, LeftForeArm, LeftHand] as Arm };
}
/** First person cast hand spots (gun camera space: x right, y up, -z ahead): rising from below, cocked per gesture, flung out. */
// The gun camera's view is ±35° high: |y / z| under ~0.6 is on screen. Every cocked spot is in view.
const CAST_LOW = [-0.16, -0.42, -0.34], CAST_OUT = [-0.03, -0.02, -0.66], CAST_BLADES = [-0.11, -0.15, -0.38], CAST_PALM = [-0.07, -0.08, -0.44];
const CAST_COCK: Partial<Record<Gesture | "default", number[]>> = {
  overarm: [-0.15, 0.03, -0.36], heave: [-0.06, 0.02, -0.38], flick: [-0.14, -0.02, -0.36], raise: [-0.12, 0.02, -0.4],
  underarm: [-0.15, -0.19, -0.38], scatter: [-0.15, -0.17, -0.38], tossKick: [-0.1, -0.21, -0.4],
  pushDown: [-0.05, -0.24, -0.44], kneelPress: [-0.05, -0.25, -0.44], slam: [-0.05, -0.25, -0.44], kneelHammer: [-0.07, -0.21, -0.44], kneelChannel: [-0.05, -0.23, -0.46],
  palmOut: CAST_PALM, punch: [-0.06, -0.1, -0.52], default: [-0.15, -0.13, -0.38],
};
const CF_V = new THREE.Vector3(), CF_W = new THREE.Vector3();
const WK_L = new THREE.Vector3(), WK_R = new THREE.Vector3(), WK_A = new THREE.Vector3(), WK_B = new THREE.Vector3(), WK_T = new THREE.Vector3(), WK_P = new THREE.Vector3(), WK_AX = new THREE.Vector3();

const FP_M = new THREE.Matrix4(), FP_P = new THREE.Vector3(), FP_S = new THREE.Vector3();
const FP_Q = new THREE.Quaternion(), FP_R = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const FP_A = new THREE.Vector3(), FP_B = new THREE.Vector3();
const SHOT_FROM = new THREE.Vector3();
const EJECT = new THREE.Vector3(); // scratch: a casing's start
const GUN_P = new THREE.Vector3(), GUN_Q = new THREE.Quaternion(), GUN_E = new THREE.Euler();
const RL = newSample(), RL_O = new THREE.Vector3();
/** A first-person hand on `gun` by IK: wrist at `wrist`, elbow toward `pole` (gun-local; both overwritten), turned and
 * its fingers closed between grips `a` and `b` at `e`. */
function reach(arm: Arm, rig: HandRig, gun: THREE.Object3D, wrist: THREE.Vector3, pole: THREE.Vector3, a: GripPose, b: GripPose, e: number) {
  armIK(arm, gun.localToWorld(wrist), gun.localToWorld(pole), 1);
  const hand = arm[2];
  gun.getWorldQuaternion(FP_R).multiply(FP_Q.slerpQuaternions(a.rot, b.rot, e));
  hand.parent!.getWorldQuaternion(FP_Q).invert();
  hand.quaternion.copy(FP_Q.multiply(FP_R));
  hand.updateWorldMatrix(false, true);
  for (let i = 0; i < rig.bones.length; i++) rig.bones[i]!.quaternion.slerpQuaternions(a.fingers[i]!, b.fingers[i]!, e);
}

const UPPER_BONE = /(Spine|Neck|Head|Shoulder|Arm|Hand)/;
const halves = new WeakMap<THREE.AnimationClip, Record<"legs" | "upper", THREE.AnimationClip>>();
/** The clip's tracks for the bones from the spine up ("upper") or the hips and legs ("legs"); shared per clip. */
function half(clip: THREE.AnimationClip, part: "legs" | "upper") {
  let h = halves.get(clip);
  if (!h) {
    const split = (upper: boolean) => new THREE.AnimationClip(`${clip.name}/${upper ? "upper" : "legs"}`, clip.duration,
      clip.tracks.filter((t) => UPPER_BONE.test(t.name.split(".")[0]!) === upper));
    h = { legs: split(false), upper: split(true) };
    halves.set(clip, h);
  }
  return h[part];
}

/** Ally tag width, in the fixed-size sprite units the pings use (the tag is 4:1). */
const TAG_W = 0.3;
/** An ally's name over a down chevron in the ally colour on a dark outline; `carrier` adds the Charge's gold ◆. */
function tagTexture(name: string, color: string, carrier: boolean) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 64;
  const x = c.getContext("2d")!;
  x.font = "800 30px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round";
  x.lineWidth = 6; x.strokeStyle = "rgba(0,0,0,0.8)"; x.fillStyle = color;
  const label = name.length > 14 ? `${name.slice(0, 13)}…` : name, w = x.measureText(label).width;
  const tx = carrier ? 128 + 14 : 128;
  x.strokeText(label, tx, 19); x.fillText(label, tx, 19);
  x.beginPath(); x.moveTo(108, 38); x.lineTo(128, 62); x.lineTo(148, 38); x.lineTo(128, 48); x.closePath();
  x.lineWidth = 4; x.stroke(); x.fill();
  if (carrier) { // the Charge's gold diamond before the name
    const dx = Math.max(14, tx - w / 2 - 16);
    x.beginPath(); x.moveTo(dx, 5); x.lineTo(dx + 12, 19); x.lineTo(dx, 33); x.lineTo(dx - 12, 19); x.closePath();
    x.lineWidth = 5; x.stroke(); x.fillStyle = "#ffcf5a"; x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; // the colours are drawn in: decode them like any other sRGB image
  return t;
}

/** The settings' field of view is across a 16:9 screen, as in other shooters; three.js wants it top to bottom. A wider
 *  screen sees more at the sides, and an enemy is the same size on all of them. */
export const verticalFov = (across: number) => THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(across / 2)) * 9 / 16));

/**
 * A soft light in the enemy colour behind an enemy, never smaller on the screen than at 18 m: on a phone the line alone
 * was lost against Dhaka's signs beyond 15 m. Walls hide it. One quad each.
 */
let haloMap: THREE.Texture | undefined;
function halo(color: string) {
  haloMap ??= (() => {
    const c = document.createElement("canvas"), g = (c.width = c.height = 64, c.getContext("2d")!), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "#fff"); r.addColorStop(0.45, "rgba(255,255,255,0.75)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloMap, color, transparent: true, opacity: 0.7, depthWrite: false, fog: false, toneMapped: false }));
  s.scale.set(1.7, 2.7, 1); s.position.y = 0.95;
  s.onBeforeRender = (_r, _s, cam) => { // a step behind the body, so it shows round the edge and not over it
    HALO_V.setFromMatrixPosition(s.matrixWorld);
    const d = HALO_V.distanceTo(HALO_C.setFromMatrixPosition(cam.matrixWorld)), k = Math.max(1, d / 18), e = s.matrixWorld.elements;
    HALO_V.addScaledVector(HALO_C.sub(HALO_V).normalize(), -0.35);
    for (let i = 0; i < 8; i++) e[i] = e[i]! * k;
    s.matrixWorld.setPosition(HALO_V);
  };
  return s;
}
const HALO_V = new THREE.Vector3(), HALO_C = new THREE.Vector3();

/** The line's width in CSS pixels, at every distance: thinner on a small screen. */
export const outlineWidth = (h: number, touch = false) => touch ? 2.4 : Math.min(2.2, Math.max(1.3, h / 420)); // a phone is small and held far away
/**
 * An enemy's edge: a fine line of the team colour with a soft fall-off, round the silhouette and nowhere else. Each
 * body marks its own pixels (stencil) and the line, the same skin pushed out by a set number of pixels, is drawn only
 * outside them. Without the marks it filled every thin or folded piece: caps, collars and a saree's end went solid pink.
 */
let marks = 0;
function outline(model: THREE.Object3D, color: string, px: { value: THREE.Vector2 }, soft: boolean) {
  marks = (marks % 255) + 1; // its own mark: another body behind it keeps its line
  const bodies: THREE.SkinnedMesh[] = [];
  model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) bodies.push(o as THREE.SkinnedMesh); });
  const line = (b: THREE.SkinnedMesh, wide: number, opacity: number, order: number) => {
    const skin = (Array.isArray(b.material) ? b.material[0] : b.material) as THREE.MeshStandardMaterial;
    const m = new THREE.MeshBasicMaterial({
      color, map: skin.map, alphaTest: skin.alphaTest, side: THREE.DoubleSide, fog: false, toneMapped: false, transparent: opacity < 1, opacity, depthWrite: false, forceSinglePass: true,
      stencilWrite: true, stencilRef: marks, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp, // drawn once per pixel, the soft edge outside the line
    });
    m.customProgramCacheKey = () => `edge${wide}`;
    m.onBeforeCompile = (s) => {
      s.uniforms.uPx = px;
      s.vertexShader = "uniform vec2 uPx;\n" + s.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
        #ifdef USE_SKINNING
          vec2 edge = (projectionMatrix * vec4(transformedNormal, 0.0)).xy;
          gl_Position.xy += normalize(edge / uPx + 1e-6) * uPx * ${wide.toFixed(1)} * gl_Position.w; // the same width all round, whatever the screen's shape
        #endif`);
      s.fragmentShader = s.fragmentShader.replace("#include <alphatest_fragment>", "#include <alphatest_fragment>\n  diffuseColor = vec4(diffuse, opacity);"); // the picture only cuts the hair's shape
    };
    const l = new THREE.SkinnedMesh(b.geometry, m);
    l.bind(b.skeleton, b.bindMatrix);
    l.position.copy(b.position); l.quaternion.copy(b.quaternion); l.scale.copy(b.scale);
    l.frustumCulled = b.frustumCulled; l.boundingSphere = b.boundingSphere; l.renderOrder = order;
    b.parent!.add(l);
  };
  for (const b of bodies) {
    for (const m of [b.material].flat()) { m.stencilWrite = true; m.stencilRef = marks; m.stencilZPass = THREE.ReplaceStencilOp; }
    line(b, 2, 1, 1);
    if (soft) line(b, 4.5, 0.3, 2);
  }
}

/**
 * An avatar's material in its team's look (a copy). Enemies keep their own colours, lit a little more than the street
 * so they stand out of the shade: the edge (outline()) says whose side they are on. A tint or a rim here painted whole
 * heads at a distance, where a head is all rim. Allies get a faint rim (the name tag says who is an ally). Avatars are
 * built inside warm(), so this program variant compiles before play.
 */
export function teamMaterial(m: THREE.Material, enemy: boolean, team: { enemy: string; ally: string }) {
  const s = (m as THREE.MeshStandardMaterial).clone();
  s.emissive = new THREE.Color(enemy ? team.enemy : team.ally); s.emissiveIntensity = 0;
  if (enemy) s.emissiveMap = null;
  rimLight(s, enemy ? team.enemy : team.ally, enemy ? 0 : 0.3, enemy ? 0.5 : 0);
  singleSided(s);
  return s;
}

/**
 * A see-through double-sided material is drawn twice a frame by default (back faces, then front), and three.js
 * switches its shader program between the passes: a program lookup each time, ~25 KB of garbage per object per
 * frame (the avatars' hair and cloth, every glow ring), so regular GC pauses. One pass instead: additive glows don't
 * care about order and cloth barely shows it.
 */
function singleSided(m: THREE.Material) { if (m.transparent && m.side === THREE.DoubleSide) m.forceSinglePass = true; }
/** singleSided() for an object's materials (warm() runs it over the whole scene; clones copy the flag). */
export function singlePass(o: THREE.Object3D) {
  const m = (o as THREE.Mesh).material;
  if (Array.isArray(m)) m.forEach(singleSided); else if (m) singleSided(m);
}

// A Cell's (ult orb's) shape and floor disc, shared by every orb: new orbs each round allocate nothing to dispose.
const ORB_GEO = new THREE.OctahedronGeometry(0.22);
const ORB_DISC_GEO = new THREE.CylinderGeometry(0.5, 0.5, 0.06, 32);
const ORB_DISC_MAT = new THREE.MeshBasicMaterial({ color: "#b98cff", transparent: true, opacity: 0.25, depthWrite: false });
/** A Cell: the spinning octahedron (child 0) over its disc. */
export function makeOrb(mat: THREE.Material) {
  const g = new THREE.Group(), disc = new THREE.Mesh(ORB_DISC_GEO, ORB_DISC_MAT);
  disc.position.y = 0.04;
  g.add(new THREE.Mesh(ORB_GEO, mat), disc);
  return g;
}

/** A cloak's bone chain (bones named Cloak1, Cloak2, … each a child of the last), top first; null without one. */
export function cloakChain(model: THREE.Object3D) {
  const bones: THREE.Object3D[] = [];
  model.traverse((o) => { if (/Cloak\d+$/.test(o.name)) bones.push(o); }); // depth first: parents before children
  if (!bones.length) return null;
  model.updateWorldMatrix(true, true);
  // each bone's child sits along its +y; the last bone's tip is taken as long as that bone's own offset
  const lens = bones.map((b, i) => (bones[i + 1] ?? b).position.length() * b.getWorldScale(CL_P).x);
  return { bones, lens };
}
/** Most a cloak segment leans from straight down, radians (standing it hangs at about 0.3). */
const CLOAK_LEAN = 0.4;
/** How far over the floor a cloak segment's end stays, metres: the sheet is about 12 cm thick at its hem. */
const CLOAK_FLOOR = 0.07;
/** Half the cloak's width, metres (Delivery Bhai's sheet: ±0.27 m round its bones): a tilted hem's low corner. */
const CLOAK_HALF_W = 0.27;
const CL_P = new THREE.Vector3(), CL_D = new THREE.Vector3(), CL_T = new THREE.Vector3(), CL_Q = new THREE.Quaternion();
/**
 * After the clip: the clips hold the cloak rigid on the spine, so crouched it stuck out a metre behind like a board
 * and kneeling it went 45 cm into the floor. Top to bottom, each segment (along its bone's +y, the sheet's width
 * along its +x) hinges round its width so it leans at most CLOAK_LEAN from straight down and ends above the floor
 * at `floorY` (folding back along the floor instead). A hinge, not a free turn: the sheet's width stays level.
 * No allocations.
 */
export function hangCloak(cloak: { bones: THREE.Object3D[]; lens: number[] }, floorY: number) {
  const minDown = Math.cos(CLOAK_LEAN);
  for (let i = 0; i < cloak.bones.length; i++) {
    const b = cloak.bones[i]!, len = cloak.lens[i]!;
    b.getWorldPosition(CL_P);
    b.getWorldQuaternion(CL_Q);
    CL_D.set(0, 1, 0).applyQuaternion(CL_Q).normalize(); // the segment
    CL_T.set(1, 0, 0).applyQuaternion(CL_Q); // the width: the hinge doesn't change its tilt, so its low corner sits this much lower
    const corner = CLOAK_HALF_W * Math.abs(CL_T.y);
    CL_T.cross(CL_D).normalize(); // square to the segment and its width: where the hinge turns it
    // turned θ round the width, the segment's height is D.y cos θ + N.y sin θ = r cos(θ - φ)
    const r = Math.hypot(CL_D.y, CL_T.y);
    if (r < 1e-4) continue;
    let ty = Math.min(CL_D.y, -minDown); // hang
    ty = Math.max(ty, Math.min(0, (floorY + CLOAK_FLOOR + corner - CL_P.y) / len)); // floor
    ty = THREE.MathUtils.clamp(ty, -r, r);
    if (Math.abs(ty - CL_D.y) < 1e-3) continue;
    const phi = Math.atan2(CL_T.y, CL_D.y), s = Math.acos(ty / r);
    const t1 = wrapAngle(phi + s), t2 = wrapAngle(phi - s), th = Math.abs(t1) < Math.abs(t2) ? t1 : t2; // the smaller turn
    CL_T.multiplyScalar(Math.sin(th)).addScaledVector(CL_D, Math.cos(th));
    aim(b, CL_D, CL_T);
  }
}
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
