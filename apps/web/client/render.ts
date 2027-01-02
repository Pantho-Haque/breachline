// Three.js view of a Match. Reads match state; never changes it.
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { HEROES, TAKE_REACH, TALONS, WEAPONS, heroById, nearestDrop, type Gesture, type GameEvent, type GameMap, type Match, type Player, type Seen, type Vec, type Wound } from "@tokkor/game";
import { Solid } from "./solid";
import { bodyOf, hitBody, type Body, type Part } from "./body";
import { WORK_CLIPS, isFar, type Assets, type ClipName } from "./assets";
import { SUPPRESSED, VIEW_WORK, gunMesh, holdKind, nearGun, picturesOf, sightGlass, viewOf } from "./guns";
import { BY_HAND, C, Ci, Handling, OPENED, smooth, bendFingers, doing, gunData, handAt0, handRest, poseGun, Recoil, type Doing, type HandAt } from "./handling";
import { aim, armIK, armRest, fpArm, holdGun, rollSkin, stand, stanceOf, turnWorld, unbend, type Arm, type FpArm, type Stance } from "./stance";
import { blobShadow, buildWorld } from "./world";
import type { Traffic } from "./traffic";
import { ARM_BONES, fpArms, squareElbow, twistArm, type ArmChain } from "./fparms";
import { CAST_FX, Fx, auraOf, noAura, rimLight } from "./fx";
import { ChargeBlast } from "./blast";
import { animateProp, propMesh, setBlades, type PropLook } from "./props";
import { ChargeModel, KNEEL, chargeWork } from "./charge";
import type { SiteSigns } from "./sites";
import type { Settings } from "@/lib/storage";
import { teamColors } from "@/lib/team";
import { isTouch } from "../lib/touch"; // relative: unit tests load this file without the @ alias
import { RETICLE_DEG, makeReticle, setReticle } from "./reticle";
import { heldWeapon, reloadProgress, wasEmpty } from "./reload";
import { Drops, REACH, type Hand } from "./drops";
import { Lineup, type Outcome } from "./lineup";
import type { ResultRow } from "./results";
import { getLang } from "../lib/lang";

/** From letting the old gun go to the new one held (seconds): the hand reaches for REACH of it. */
const GRAB = 0.58, HALF = new THREE.Quaternion(0, 1, 0, 0);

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
  /** Planting / defusing the Charge: the arms, the blend (0..1) and the hands' last places (kept while it fades out). */
  work: { spine: THREE.Object3D[]; right: Arm; left: Arm; foot: FrontFoot | null } | null;
  workW: number;
  workKind: "plant" | "defuse";
  workAt: [WorkHand, WorkHand]; // right, left
  /** Casting: the hands' prop holders (scale undone like the gun's), the props in them by look, the cast being shown. */
  hands: [THREE.Group, THREE.Group] | null; // left, right
  props: Map<string, THREE.Object3D>;
  castAt: number;
  phase: number; // where in a loop this body starts
  /** The gun held properly (stance.ts); null on a model without finger bones. `holds`: this hero with this gun. */
  stance: Stance | null;
  holds: Handling | null;
  doing: Doing;
  /** The full skin and the light one further off (assets.ts), each with its outline. */
  near: THREE.Object3D[]; far: THREE.Object3D[];
}

interface WorkHand { size: number; wrist: THREE.Vector3; turn: THREE.Quaternion }
/** `size`: the hand on the model as scaled, wrist to the index finger's knuckle (metres). */
const workHand = (hand?: THREE.Object3D): WorkHand => {
  const k = hand?.children.find((c) => /Index1$/.test(c.name));
  return { size: k ? k.getWorldPosition(new THREE.Vector3()).distanceTo(hand!.getWorldPosition(new THREE.Vector3())) : 0.116, wrist: new THREE.Vector3(), turn: new THREE.Quaternion() };
};

/**
 * First-person body: a second copy of a hero under the gun camera, so the arms are its own. The gun sits before the eye as
 * it was posed in Blender (guns.ts viewOf), and both arms come from below the picture to where the hands are on it right now
 * (handling.ts: held, reloaded, its bolt worked). The clips move only the body planting and defusing.
 */
interface FpBody {
  root: THREE.Group; // child of the viewmodel, untransformed: holds the body and the gun
  body: THREE.Group; // the model, turned to face -z, its neck under the eye
  mixer: THREE.AnimationMixer;
  actions: Map<ClipName, THREE.AnimationAction>;
  current: THREE.AnimationAction | null;
  neck: THREE.Vector3; // in the model's rest pose
  right: Arm; left: Arm;
  arms: [FpArm, FpArm]; // right, left
  guns: Map<string, { gun: THREE.Object3D; near: THREE.Object3D | null; h: Handling }>;
  twist: [ArmChain | null, ArmChain | null]; // right, left: the forearm twist rigs (fparms.ts)
  work: [WorkHand, WorkHand]; // right, left: on the Charge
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
const VM_LAYER = 1, VM_FOV = 60; // Blender's is 54; a little wider, so the gun leaves more of the street in view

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

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private avatars = new Map<string, Avatar>();
  private viewmodel = new THREE.Group();
  private vmCamera = new THREE.PerspectiveCamera(VM_FOV, 1, 0.01, 5);
  private guns = new Map<string, THREE.Object3D>();
  private bodies = new Map<string, FpBody | null>();
  private kick = 0; // a thrown blade's flick; guns have their own recoil (handling.ts)
  private recoil = new Recoil();
  private kickE = 0; // kick eased: a fast rise and a smooth settle instead of a one-frame jump
  private reticle = makeReticle(VM_LAYER); // the aimed sight (reticle.ts)
  private casings = new Casings(VM_LAYER);
  private ejectAt = Infinity; // when the next case leaves the gun: at once, or when its bolt or pump is worked
  private sight = false; // the gun in hand has one
  private sway = { x: 0, y: 0, yaw: NaN, pitch: 0, side: 0 }; // the gun trailing a turn; `side`: trailing a strafe (eased m/s)
  private flash: THREE.PointLight;
  private charge: ChargeModel;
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
    if (isTouch() || settings.preset === "low") this.nearTo = 3 * 0.6;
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
    const gl = this.renderer.getContext(), card = String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
    const world = buildWorld(this.scene, map, settings, settings.preset !== "low" && !isTouch() && !/swiftshader|llvmpipe|basic render/i.test(card)); // the detailed maps need a real graphics card
    this.renderer.toneMappingExposure = world.exposure; // per-map grade (world.ts THEMES)
    this.barrier = world.barrier;
    this.worldReady = world.ready;
    this.traffic = world.traffic;
    this.fx = new Fx(this.scene, map, settings.preset);
    this.blast = new ChargeBlast(this.scene, settings, this.flash);
    this.scene.traverse((o) => { if ((o as THREE.Light).isLight) o.layers.enable(VM_LAYER); });

    this.sites = world.sites;
    this.charge = new ChargeModel(assets.charge);
    this.scene.add(this.charge.group); // hidden until needed; warm() compiles it
    this.drops = new Drops(this.scene, assets.guns);
    this.drops.landed = (at) => this.gunLanded?.(at);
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
    const me = m.players.find((p) => p.id === this.localId);
    await this.bringGuns(me);
    this.setViewmodel(me);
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
    this.lineup?.resize(w, h);
    this.outlinePx.value.set(1 / w, 1 / h).multiplyScalar(outlineWidth(h, isTouch()));
    this.camera.aspect = this.vmCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.updateProjectionMatrix();
  }

  /** The end of the match (lineup.ts), drawn instead of the map once it is ready: until then the map stays on screen. */
  private lineup: Lineup | null = null;
  private gone = false;
  /** Resolves once it is on screen (its clock starts then), or could not be: the page waits in the dark (Victory.tsx). */
  async lineUp(rows: ResultRow[], out: Outcome) {
    try {
      const l = await Lineup.make(this.assets, rows, out, getLang() === "bn"), el = this.renderer.domElement;
      if (this.gone) return l.dispose();
      l.resize(el.clientWidth, el.clientHeight);
      l.scene.traverse(singlePass);
      await this.renderer.compileAsync(l.scene, l.camera);
      if (this.gone) return l.dispose();
      this.renderer.toneMappingExposure = 1;
      this.lineup = l;
    } catch (e) { console.error(e); } // the cards and the scores still show, over the map
  }
  lineupTalk(id: string) { this.lineup?.talk(id); }
  get linedUp() { return !!this.lineup; }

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
    const near: THREE.Object3D[] = [], far: THREE.Object3D[] = [];
    model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (isFar(o) ? far : near).push(o); });
    if (near.length === 1 && far.length === 1) (far[0] as THREE.SkinnedMesh).bind((near[0] as THREE.SkinnedMesh).skeleton, (far[0] as THREE.SkinnedMesh).bindMatrix); // one skeleton to keep up to date
    if (enemy) for (const l of [near, far]) l.push(...outline(l as THREE.SkinnedMesh[], team.enemy, this.outlinePx, this.settings.preset !== "low" && !isTouch()));
    for (const o of far) o.visible = !near.length;
    const root = new THREE.Group();
    root.add(model);
    const stance = stanceOf(p.hero, model); // it reads the rest pose
    // The gun hangs on the body, not on a hand: either hand may leave it to work it (stance.ts holdGun).
    const gun = new THREE.Group();
    root.add(gun);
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
      work: workBones(model), workW: 0, workKind: "plant", workAt: [workHand(hand), workHand(left)], hands, props: new Map(), castAt: -1, phase: (hash % 997) / 997, stance, holds: null, doing: { T: 0, since: -1 }, near, far };
    this.avatars.set(p.id, a);
    return a;
  }
  localTeam: number | null = null;
  /** Bodies nearer than about 10 m (3 m on a phone or in the low setting) are drawn in full, the others light: metres times half the view's height. */
  private nearTo = 10 * 0.6;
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

  /** Upper-body clip layered over the legs: firing on the move (else the legs' clip is whole-body; reloads are the hands': stance.ts). */
  private overlay(m: Match, p: Player, a: Avatar): Pose | null {
    if (p.alive && !p.acting && castGesture(m, p) === "throw") return "throw"; // planting straight after a throw: the whole body kneels
    if (!p.alive || p.acting || p.crouching || !p.onGround || m.time - a.knifeAt < 0.6) return null;
    const f = -p.vel.x * Math.sin(p.yaw) - p.vel.z * Math.cos(p.yaw);
    const moving = Math.hypot(p.vel.x, p.vel.z) > 0.4;
    if (p.slot === "knife") return moving ? KNIFE_READY : null; // the walks carry a rifle: keep the knife held ready on every hero
    return m.time - a.lastFire < 0.25 && moving && f > 0 ? "fire-walk" : null;
  }

  private pickClip(m: Match, p: Player, a: Avatar): Pose {
    if (!p.alive) return clip(a.death);
    const work = chargeWork(m, p);
    if (work) return clip(work, 0); // on the rules' clock: render() sets its time
    if (p.acting || castGesture(m, p) === "kneel") return clip("kneel-idle");
    if (m.time - a.knifeAt < 0.6) return clip("knife", 1.4);
    if (!p.onGround) return clip("jump");
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const f = p.vel.x * fx + p.vel.z * fz, r = p.vel.x * rx + p.vel.z * rz, s = Math.hypot(p.vel.x, p.vel.z);
    const firing = m.time - a.lastFire < 0.25;
    if (p.crouching) {
      if (s > 0.4) return stride(f < -0.3 ? "crouch-walk-back" : "crouch-walk", s);
      return clip(firing ? "crouch-fire" : "crouch-idle");
    }
    // fire on the move: overlay() layers the upper body over these
    if (s > 3.6 && f > s * 0.5) return stride("run-forward", s);
    if (s > 0.4) {
      if (Math.abs(r) > Math.abs(f)) return stride(r > 0 ? "strafe-right" : "strafe-left", s);
      return stride(f >= 0 ? "walk-forward" : "walk-back", s);
    }
    return clip(p.slot === "knife" ? KNIFE_READY : p.primary && p.slot === "primary" ? "rifle-aim-idle" : "pistol-idle");
  }

  /**
   * After the clip ("plant" / "defuse"): the body kneels where the clip has it, KNEEL from the Charge, and both hands go
   * exactly where the Charge's own clip says (charge.ts hand()), whatever this hero's height and arms. Planting, the rules
   * put the Charge at the player's feet, so the body is drawn that far behind it; defusing, it turns to the Charge and
   * comes up to it. `on`: at work now (else the pose fades out and the hands keep their last places).
   */
  private workPose(a: Avatar, bones: NonNullable<Avatar["work"]>, on: boolean, at: Vec) {
    const w = THREE.MathUtils.smoothstep(a.workW, 0, 1), c = this.charge.group.position;
    if (a.workKind === "defuse") {
      const face = Math.atan2(c.x - at.x, c.z - at.z), d = face - a.root.rotation.y;
      a.root.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * w;
    }
    const ry = a.root.rotation.y, fx = Math.sin(ry), fz = Math.cos(ry); // the body's forward
    // ponytail: render-only shuffle (the player's position stays; shots meet the body as drawn). Defusing from the full
    // 1.6 m, the last 30 cm are the arms'; planting with a wall behind, the body stops at the wall.
    let by = a.workKind === "defuse" ? THREE.MathUtils.clamp(Math.hypot(c.x - at.x, c.z - at.z) - KNEEL, -0.3, 0.8) : -KNEEL;
    if (by < 0 && this.solid) by = -Math.max(0, Math.min(-by, (this.solid.cast({ x: at.x, y: at.y + 0.6, z: at.z }, { x: -fx, y: 0, z: -fz }, 0, -by + 0.2) ?? 9) - 0.2));
    a.root.position.x += fx * by * w; a.root.position.z += fz * by * w;
    a.root.updateMatrixWorld(true);
    let short = 0; // arms shorter than the clip's: the body comes that much closer
    for (let i = 0; i < 2; i++) {
      const arm = i ? bones.left : bones.right, h = a.workAt[i]!;
      if (on) this.charge.hand(i ? "Left" : "Right", h.size, h.wrist, h.turn);
      const s = arm[0].getWorldPosition(WK_A), e = arm[1].getWorldPosition(WK_B), t = WK_T.subVectors(h.wrist, s), reach = 0.995 * (e.distanceTo(s) + e.distanceTo(arm[2].getWorldPosition(WK_P)));
      const f = t.x * fx + t.z * fz, side = t.lengthSq() - f * f; // ahead, and all the rest
      if (t.length() > reach) short = Math.max(short, f - Math.sqrt(Math.max(0, reach * reach - side)));
    }
    if (short > 0) { short = Math.min(short, 0.3) * w; a.root.position.x += fx * short; a.root.position.z += fz * short; a.root.updateMatrixWorld(true); }
    if (bones.foot) { // legs differ in length: the front sole goes flat on the floor, the knee the clip's way
      const { leg, toe, toeRest, ankle, up } = bones.foot, t = leg[2].getWorldPosition(WK_T);
      t.y = at.y + ankle;
      armIK(leg, t, leg[1].getWorldPosition(WK_P), w);
      const now = WK_A.copy(up).applyQuaternion(leg[2].getWorldQuaternion(WK_Q));
      aim(leg[2], now, WK_B.copy(now).lerp(WK_P.set(0, 1, 0), w));
      toe.quaternion.slerp(toeRest, w);
    }
    for (let i = 0; i < 2; i++) {
      const arm = i ? bones.left : bones.right, h = a.workAt[i]!;
      armIK(arm, WK_T.copy(h.wrist), arm[1].getWorldPosition(WK_P), w); // the elbow goes the clip's way
      turnHand(arm[2], h.turn, w);
      arm[2].updateWorldMatrix(false, true);
    }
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
      this.drops.event(e);
      if (e.t === "pickup" && e.id === viewer && WEAPONS[e.item]) this.grabT = 0;
      if (e.t === "kill") this.traffic.kill();
      if (e.t === "shot") {
        const a = this.avatars.get(e.id);
        if (a) {
          if (e.weapon !== "knife") { a.lastFire = m.time; a.stance?.recoil.shot(m.time); }
          else { a.knifeAt = m.time; if (a.current === "knife") a.actions.get("knife")?.reset(); } // every swing restarts the clip
        }
        if (e.weapon === "knife") continue;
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
          this.recoil.shot(m.time);
          if (e.weapon !== "needle") this.ejectAt = m.time + ejectDelay(e.weapon); // a revolver keeps its cases
          this.flash.intensity = SUPPRESSED.has(e.weapon) ? 1.2 : 6;
          const gun = this.vmGun;
          if (gun && this.viewmodel.visible) { // scoped: the gun is hidden, the tracer starts at the eye
            // The gun is drawn by the narrow camera: move the muzzle to where it shows up through the game camera.
            const p = this.camera.worldToLocal(gun.localToWorld(SHOT_FROM.copy(gun.userData.muzzle as THREE.Vector3)));
            this.flash.position.copy(p);
            const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(VM_FOV / 2));
            from = this.camera.localToWorld(p.set(p.x * k, p.y * k, p.z));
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
    const { RightArm, RightForeArm, RightHand, Neck, LeftArm, LeftForeArm, LeftHand } = bones;
    if (asset && model && Neck && RightArm && RightForeArm && RightHand && LeftArm && LeftForeArm && LeftHand) {
      model.scale.setScalar(asset.scale);
      const right: Arm = [RightArm, RightForeArm, RightHand], left: Arm = [LeftArm, LeftForeArm, LeftHand], R = handRest(heroId, model, "Right"), L = handRest(heroId, model, "Left"); // the rest pose, unturned
      const arm = (side: "Right" | "Left"): FpArm => { const bs = side === "Right" ? right : left; return { rest: armRest(bs), bones: bs, hand: (side === "Right" ? R : L)!, side, fore: new THREE.Vector3(), upper: new THREE.Vector3(), set: false }; };
      if (R && L) {
        const clips = this.assets.clipsFor(heroId), mixer = new THREE.AnimationMixer(model), arms: FpBody["arms"] = [arm("Right"), arm("Left")], neck = Neck.getWorldPosition(new THREE.Vector3());
        // Only the arms (closed at the cut, with forearm twist bones): the head (the camera is inside it), torso and legs
        // would fill the view.
        const work: FpBody["work"] = [workHand(RightHand), workHand(LeftHand)], chains = fpArms(model, ARM_BONES);
        const twist: FpBody["twist"] = [chains.find((c) => c.side === "Right") ?? null, chains.find((c) => c.side === "Left") ?? null];
        const actions = new Map<ClipName, THREE.AnimationAction>();
        for (const name of WORK_CLIPS) { const clip = clips.get(name); if (clip) actions.set(name, mixer.clipAction(clip)); }
        const body = new THREE.Group(), root = new THREE.Group();
        body.rotation.y = Math.PI;
        body.add(model);
        root.add(body);
        root.traverse((o) => o.layers.set(VM_LAYER));
        b = { root, body, mixer, actions, current: null, neck, right, left, arms, guns: new Map(), twist, work };
      }
    }
    this.bodies.set(heroId, b);
    return b;
  }

  /** The body's clip while planting or defusing; none otherwise. */
  private playFp(b: FpBody, name: ClipName | null) {
    const next = (name && b.actions.get(name)) || null;
    if (next === b.current) return;
    next?.reset().setEffectiveWeight(1).fadeIn(0.15).play();
    b.current?.fadeOut(0.15);
    b.current = next;
  }

  private fpHand = handAt0();
  private fpDoing: Doing = { T: 0, since: -1 };
  /** The gun before the eye, its parts, and both arms reaching to where the hands are on it. */
  private poseFp(b: FpBody, id: string, now: number, dt: number) {
    const { gun, h } = b.guns.get(id)!, H = this.fpHand;
    b.body.position.set(0, -0.3, 0.02).sub(FP_P.copy(b.neck).applyAxisAngle(UP, Math.PI));
    this.gunTarget(id, h, now);
    h.eye = FP_M.compose(GUN_P, GUN_Q, FP_S.setScalar(1)).invert();
    gun.position.copy(GUN_P).applyQuaternion(C);
    gun.quaternion.copy(C).multiply(GUN_Q).multiply(Ci);
    b.root.updateWorldMatrix(true, true);
    poseGun(gun, id, this.fpDoing, h);
    for (let i = 0; i < 2; i++) {
      const f = b.arms[i]!, chain = b.twist[i];
      h.hand(f.side, this.fpDoing, H);
      if (this.grabT < GRAB) this.grabHand(f.side, H);
      const L = this.lookHand[i]!, k = smooth(this.lookEnd);
      if (this.lookT < 99 || this.drawing) { L.wrist.copy(H.wrist); L.turn.copy(H.turn); for (let j = 0; j < 20; j++) L.fingers[j] = H.fingers[j]!; }
      else if (k > 0) { H.wrist.lerp(L.wrist, k); H.turn.slerp(L.turn, k); for (let j = 0; j < 20; j++) H.fingers[j]! += (L.fingers[j]! - H.fingers[j]!) * k; }
      fpArm(f, b.root, id, FP_P.copy(H.wrist).applyQuaternion(gun.quaternion).add(gun.position), FP_Q.copy(gun.quaternion).multiply(H.turn), this.adsE, dt);
      bendFingers(f.hand, H.fingers, 1 - this.workE); // on the Charge: the clip's fingers
      if (chain) twistArm(chain); else f.bones[2].updateWorldMatrix(false, true);
    }
  }

  private grabE = 0; // how far out the arms are
  /** Taking a gun off the floor: the right hand reaches open and closes on it as it comes, the left one joins on the way back. */
  private grabHand(side: "Right" | "Left", H: HandAt) {
    const t = this.grabT, right = side === "Right", k = right ? smooth((t - REACH * 0.7) / 0.12) : smooth((t - REACH) / (GRAB - REACH - 0.04));
    for (let j = 0; j < 20; j++) H.fingers[j] = OPENED[j]! + (H.fingers[j]! - OPENED[j]!) * k;
    if (!right) H.wrist.add(FP_A.set(-0.06, -0.2, 0.05).multiplyScalar(1 - k));
  }

  /** First person planting / defusing: the arms rise from below to the held Charge, each hand where its clip has it. */
  private workHands(b: FpBody) {
    const w = this.workE, vm = this.viewmodel, held = this.charge.held;
    held.updateMatrixWorld(true);
    { // the (unseen) shoulders to where the clip was made for
      const mid = b.right[0].getWorldPosition(WK_A).add(b.left[0].getWorldPosition(WK_B)).multiplyScalar(0.5);
      held.localToWorld(WK_T.fromArray(VIEW_WORK.shoulders));
      b.body.position.addScaledVector(b.root.worldToLocal(WK_T).sub(b.root.worldToLocal(mid)), w);
      b.body.updateWorldMatrix(false, true);
    }
    for (let i = 0; i < 2; i++) {
      const arm = i ? b.left : b.right, h = b.work[i]!, chain = b.twist[i];
      this.charge.hand(i ? "Left" : "Right", h.size, h.wrist, h.turn, true);
      armIK(arm, WK_T.copy(h.wrist), vm.localToWorld(WK_P.set(i ? -0.6 : 0.6, -0.7, -0.1)), w);
      if (chain) squareElbow(chain, w);
      turnHand(arm[2], h.turn, w);
      if (chain) twistArm(chain); else arm[2].updateWorldMatrix(false, true);
    }
  }

  /** Both hands on the gun, easing off for what the clip does with them (a cast, a slash, planting) and lowering it to run. */
  private holdPose(a: Avatar, s: Stance, p: Player, name: Pose, rk: number, dt: number, now: number) {
    const h = a.holds, gun = a.gun.children[0], knife = p.slot === "knife";
    if (!h || !gun) return;
    let casting = false;
    for (const o of a.props.values()) casting ||= o.visible;
    const ease = (v: number, on: boolean, rate = 7) => THREE.MathUtils.clamp(v + (on ? dt : -dt) * rate, 0, 1);
    s.w = ease(s.w, a.gun.visible && a.workW === 0 && (knife || name !== "knife"));
    s.wl = ease(s.wl, !casting && !(p.cast && now < p.cast.end));
    s.low = ease(s.low, name === "run-forward" && now - a.lastFire > 0.4 && rk < 0, 5);
    if (!s.bent || !a.gun.visible) return;
    const w = heldWeapon(p), since = now - a.lastFire;
    doing(w, rk, wasEmpty(p, w), since < 4 ? since : -1, a.doing);
    holdGun(s, h, gun, a.root, p.pitch, a.doing, now);
    poseGun(gun, w, a.doing, h);
  }

  private equipT = 9; // seconds into the draw; past its end: not
  private outAt = -9; // the clock when this gun came out: a shot before that was another's
  private grabT = 9; // seconds since one was taken off the floor
  private lookT = 99; // seconds into looking it over; past the end of the clip: not
  private lookEnd = 0; // how much of `lookV` and `lookHand`, where that or a draw cut short left the gun and the hands on it, is still to settle
  private lookV = [0, 0, 0, 0, 0, 0];
  private lookHand = [handAt0(), handAt0()];
  private drawing = false; // the weapon is coming to hand
  /** A weapon starts to come to hand, `null`: cut short (its sound goes with it). */
  drew?: (weapon: string | null) => void;
  /** Look the gun over (a key or a button); shooting, aiming, reloading and the rest end it. */
  inspect() { if (gunData(this.vmId)?.clips.inspect && this.lookT > 1 && this.adsT === 0) this.lookT = 0; }
  private slashes = 0; // cuts so far: they go right to left, then back
  private slashAt = -9;
  private adsT = 0; // aim down sights, 0 hip .. 1 aimed
  private adsE = 0; // adsT eased
  private workT = 0; // first person planting / defusing, 0 .. 1 (blend)
  private workE = 0; // workT eased
  private workKind: "plant" | "defuse" = "plant";
  private workAt = 0; // seconds into it, kept while the blend fades out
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
    const vm = this.castView;
    armIK(b.left, vm.localToWorld(WK_T.copy(this.castAt).add(CF_V.set(0.01, -0.03, 0.07))), vm.localToWorld(WK_P.set(-0.5, -0.7, 0.1)), this.castE);
  }
  /**
   * Where the gun is before the eye, into GUN_P / GUN_Q (the eye at 0; x right, y forward, z up: tools/guns/show.py gun_at()): held at
   * the hip or, aimed, its sight straight ahead; tilted to what the hands do on it, knocked back by its shots, breathing.
   */
  private gunTarget(id: string, h: Handling, now: number) {
    const { pos, rot, dist } = viewOf(id), x = (this.adsE = this.adsT * this.adsT * (3 - 2 * this.adsT)), hip = 1 - x, t = this.clock, i = hip * 0.9 + 0.02; // smoothstep
    const v = h.tilt(this.fpDoing, FP_V), wk = this.workE;
    if (this.lookT < 99 || this.drawing) for (let j = 0; j < 6; j++) this.lookV[j] = j < 3 ? v[j]! : v[j]! - 360 * Math.round(v[j]! / 360); // whole turns of a twirl are not undone
    else if (this.lookEnd > 0) for (let j = 0; j < 6; j++) v[j]! += (this.lookV[j]! - v[j]!) * smooth(this.lookEnd);
    this.recoil.add(id, now, 1 - x * (holdKind(id) === "pistol" ? 0.3 : 0.45), v);
    const deg = Math.PI / 180, S = Math.sin;
    GUN_P.set(pos[0] * hip + v[0]! + S(t * 1.3) * 0.0016 * i + 0.08 * wk, pos[1] * hip + v[1]! - 0.1 * wk, pos[2] * hip + v[2]! + S(t * 2.1) * 0.0024 * i - 0.42 * wk); // planting / defusing: down out of view
    GUN_Q.setFromEuler(GUN_E.set((rot[0] * hip + v[3]! + S(t * 1.7) * 0.25 * i - 63 * wk) * deg, (rot[1] * hip + v[4]! + S(t * 1.1) * 0.35 * i) * deg, (rot[2] * hip + v[5]! + S(t * 0.9) * 0.3 * i) * deg, "ZXY"));
    const g = this.grabE; // taking one off the floor: arms and gun out to it, and back
    if (g > 0) { GUN_P.x -= 0.05 * g; GUN_P.y += 0.17 * g; GUN_P.z -= 0.13 * g; GUN_Q.multiply(FP_Q.setFromEuler(GUN_E.set(-26 * g * deg, 24 * g * deg, 0, "ZXY"))); }
    const sight = h.g.at.sight;
    if (!x || !sight) return;
    const c = FP_A.set(sight[0]! / 1000, sight[1]! / 1000, sight[2]! / 1000); // the sight's middle ahead of the eye, and the gun turning about it, not about the grip
    GUN_P.x -= c.x * x; GUN_P.y += ((h.g.at.scope ? 0.058 : dist) - c.y) * x; GUN_P.z -= c.z * x;
    const b = FP_B.copy(c).applyQuaternion(GUN_Q).sub(c);
    GUN_P.x -= b.x * 0.9 * x; GUN_P.y -= b.y * x; GUN_P.z -= b.z * 0.9 * x;
    const bow = S(Math.PI * x); // on the way up the gun dips in and settles
    GUN_P.z -= 0.036 * bow * hip;
    GUN_Q.multiply(FP_Q.setFromAxisAngle(FP_A.set(0, 1, 0), 6 * deg * bow));
  }

  private viewmodelKey = "";
  private vmShown: THREE.Object3D | null = null; // body root or procedural arms group, child of viewmodel
  private vmGun: THREE.Object3D | null = null; // its gun (muzzle in userData.muzzle)
  private vmId = "";
  private vmBody: FpBody | null = null;
  /** The aimed sight is up (the HUD crosshair steps aside for it). */
  get sighted() { return this.reticle.visible && this.adsE > 0.5; }
  private carried = "";
  private waited = 0;
  private onCard = new Map<string, THREE.Object3D>(); // near guns whose pictures are on the graphics card
  /** The full guns of whoever we look through, unpacked as soon as they are bought or picked up, before they are drawn. */
  private bringGuns(p: Player | undefined, reach?: string) { // `reach`: one on the floor that may be taken next
    const key = p ? `${p.primary ?? ""}:${p.sidearm}:${reach ?? ""}` : this.carried;
    if (key === this.carried) return;
    this.carried = key;
    return Promise.all(["knife", p!.sidearm, p!.primary, reach].map(async (id) => {
      if (!id) return;
      await nearGun(id, this.assets.guns);
      const near = this.assets.guns.get(id)?.near;
      if (!near) return;
      for (const t of picturesOf(near)) { this.renderer.initTexture(t); await new Promise((r) => setTimeout(r, 30)); } // one at a time: no hitch
      this.onCard.set(id, near);
    })).catch((e: unknown) => console.warn("gun not loaded", e)); // the light one stays in hand
  }
  private setViewmodel(p: Player | undefined) {
    const id = !p || !p.alive ? "" : p.slot === "knife" ? "knife" : p.slot === "primary" && p.primary ? p.primary : p.sidearm;
    const key = id && p ? `${p.hero}:${id}` : "";
    let near = this.assets.guns.get(id)?.near ?? null;
    if (near !== this.onCard.get(id)) near = null;
    const same = key === this.viewmodelKey;
    if (same && this.vmBody?.guns.get(id)?.near === near) return;
    if (same && !this.vmBody) return;
    this.vmShown?.removeFromParent();
    this.vmShown = this.vmGun = this.vmBody = null;
    this.viewmodelKey = key;
    this.sight = !!id && setReticle(this.reticle, id);
    (this.reticle.material as THREE.MeshBasicMaterial).color.set(this.settings.crosshair?.color ?? "#7dffd0");
    if (!key || !p) return;
    const b = this.fpBody(p.hero);
    this.vmId = id;
    if (!same) { this.equipT = this.waited = 0; this.outAt = this.clock; this.lookT = 99; this.lookEnd = 0; if (this.drawing) { this.drawing = false; this.drew?.(null); } } // the full gun taking the light one's place isn't drawn again
    if (!b) return;
    let g = b.guns.get(id);
    if (!g || g.near !== near) { // once per hero and weapon
      const gun = gunMesh(id, this.assets.guns, true);
      gun.traverse((o) => o.layers.set(VM_LAYER));
      b.guns.set(id, (g = { gun, near, h: new Handling(id, p.hero, { Right: b.arms[0].hand, Left: b.arms[1].hand }) }));
    }
    b.root.clear();
    b.root.add(b.body, g.gun);
    b.arms[0].set = b.arms[1].set = false; // the elbows start where they belong
    this.vmShown = b.root; this.vmGun = g.gun; this.vmBody = b;
    this.viewmodel.add(b.root);
    doing(id, -1, false, -1, this.fpDoing);
    this.poseFp(b, id, 0, 0);
  }

  render(m: Match, view: { eye: Vec; yaw: number; pitch: number; target: string; scoped: boolean; zoom?: number }, dt: number, pose: (p: Player) => Vec & { yaw: number }, orbiting = false) {
    this.drawn++;
    if (this.lineup) { this.adaptResolution(dt); this.lineup.draw(this.renderer, dt); return; }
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
      const work = chargeWork(m, p);
      if (work) a.actions.get(work)!.time = p[work];
      a.mixer.update(dt);
      if (p.alive && a.root.visible) flinch(a, now);
      a.workW = THREE.MathUtils.clamp(a.workW + (work ? dt : -dt) * 5, 0, 1);
      if (work) a.workKind = work;
      if (a.workW > 0 && a.work && a.root.visible) this.workPose(a, a.work, !!work, at);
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
        const g = gunMesh(w, this.assets.guns);
        if (a.stance) a.holds = new Handling(w, p.hero, a.stance.hands);
        else { g.position.set(-0.16, 1.32, 0.3); g.rotation.y = Math.PI; }
        if (a.gun.userData.id) a.lastFire = -9; // the other gun's shot
        a.gun.add(g);
        a.gun.userData.id = w;
      }
      a.gun.visible = p.alive && a.workW < 0.35 && this.castHands(m, p, a); // slung while both hands are on the Charge, or casting with both
      if (a.root.visible) {
        if (a.stance && seen) this.holdPose(a, a.stance, p, name, reloadProgress(p, now), dt, now);
        if (a.stance) rollSkin(a.stance);
        const full = Math.sqrt(dx * dx + dz * dz) * this.camera.projectionMatrix.elements[5]! ** -1 < this.nearTo; // through a scope, far is near
        if (a.far.length && a.near[0]!.visible !== full) { for (const o of a.near) o.visible = full; for (const o of a.far) o.visible = !full; }
      }
    }

    this.syncPickups(m);
    const reach = viewer?.alive && !orbiting ? nearestDrop(m, viewer, TAKE_REACH) : null;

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
    this.drops.near = reach?.id ?? -1;
    this.drops.update(m, dt, this.clock, this.camera.position, this.handOf);
    this.declutterTags(m, view.eye, view.target);
    void this.bringGuns(viewer, reach?.weapon);
    this.setViewmodel(viewer);
    this.viewmodel.visible = !view.scoped;
    this.kick = Math.max(0, this.kick - dt * 12);
    this.kickE += (this.kick - this.kickE) * Math.min(1, dt * 45);
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 80);
    this.adsT = THREE.MathUtils.clamp(this.adsT + (viewer?.ads && !view.scoped ? dt : -dt) / 0.15, 0, 1);
    const speed = viewer ? Math.hypot(viewer.vel.x, viewer.vel.z) : 0;
    const bob = Math.sin(this.clock * 9) * 0.006 * Math.min(1, speed / 3) * (1 - this.adsT * 0.7);
    // the full gun is unpacked in the blink before it comes up; the light one never fills the view, unless it takes too long
    if (this.vmGun && !this.vmBody!.guns.get(this.vmId)!.near && this.waited < 0.8) this.waited += dt; else this.equipT += dt;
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
    this.viewmodel.position.set(bob + sw.x - move * 0.004, Math.abs(bob) * 0.6 - this.kickE * 0.01 + sw.y, this.kickE * 0.05);
    this.viewmodel.rotation.x = this.kickE * 0.06;
    this.viewmodel.rotation.z = sw.x * 1.5 - move * 0.005;
    this.castPose(viewer, now, dt);
    const b = this.vmBody, gun = this.vmGun;
    const work = viewer ? chargeWork(m, viewer) : null;
    this.workT = THREE.MathUtils.clamp(this.workT + (work && !view.scoped ? dt : -dt) * 4, 0, 1);
    this.workE = THREE.MathUtils.smoothstep(this.workT, 0, 1);
    if (work) { this.workKind = work; this.workAt = viewer![work]; }
    const held = this.charge.held;
    held.visible = this.workE > 0 && !!gun;
    if (held.visible) { // brought up from below; the clip does the rest
      const { eye, down, drop } = VIEW_WORK, sin = Math.sin(down), cos = Math.cos(down);
      this.charge.hold(this.workKind, this.workAt);
      held.rotation.set(down, 0, 0);
      held.position.set(0, -eye[1] * cos + eye[2] * sin - drop - (1 - this.workE) * 0.5, -eye[1] * sin - eye[2] * cos);
    }
    const vmFov = THREE.MathUtils.lerp(VM_FOV * (1 - 0.17 * this.adsE), VIEW_WORK.fov, this.workE); // closer on the sight, and on the hands, the gun already out of view
    if (this.vmCamera.fov !== vmFov) { this.vmCamera.fov = vmFov; this.vmCamera.updateProjectionMatrix(); }
    this.grabT = work || this.adsT > 0 ? 9 : this.grabT + dt;
    this.grabE = this.grabT < REACH ? smooth(this.grabT / REACH) : 1 - smooth((this.grabT - REACH) / (GRAB - REACH));
    if (gun) gun.visible = this.workE < 0.9 && this.grabT >= REACH; // until then the one from the floor is on its way
    if (gun && viewer) {
      const me = this.avatars.get(viewer.id), id = this.vmId, ago = now - (me?.lastFire ?? -9), since = ago < 4 && ago <= this.clock - this.outAt ? ago : -1, knifeAt = me?.knifeAt ?? -9, d = this.fpDoing;
      doing(id, reloadProgress(viewer, now), wasEmpty(viewer, id), since, d, this.adsT > 0.5);
      const clips = gunData(id)!.clips, look = clips.inspect, draw = clips.draw!;
      if (this.equipT < draw[1] - draw[0]) { // coming to hand; whatever you do with it cuts that short, for good
        const shot = since >= 0;
        if (d.busy || shot || now - knifeAt < Math.min(0.6, this.equipT) || this.adsT > 0 || work || this.grabT < GRAB) {
          this.equipT = 99;
          if (this.drawing) { this.lookEnd = shot ? 0.45 : 1; this.drew?.(null); }
          this.drawing = false;
        } else {
          if (!this.drawing && this.equipT > 0) { this.drawing = true; this.drew?.(id); }
          d.T = draw[0] + this.equipT; d.since = -1;
        }
      } else this.drawing = false;
      if (this.lookT < 99) {
        this.lookT += dt;
        if (!look || this.lookT >= look[1] - look[0] || d.busy || (since >= 0 && since < 1.3) || now - knifeAt < 0.6 || this.adsT > 0 || work || this.castT > 0 || this.grabT < GRAB || this.drawing) { this.lookT = 99; this.lookEnd = 1; }
        else { d.T = look[0] + this.lookT; d.since = -1; }
      } else this.lookEnd = Math.max(0, this.lookEnd - dt * 7);
      if (id === "knife" && now - knifeAt < 0.6) { // a cut one way, then back; it lands at once, so the wind-up is skipped
        if (knifeAt !== this.slashAt) { this.slashAt = knifeAt; this.slashes++; }
        d.T = gunData(id)!.clips[this.slashes % 2 ? "slash" : "slash-back"]![0] + 0.1 + now - knifeAt;
      }
      if (now >= this.ejectAt) {
        this.ejectAt = Infinity;
        const at = gun.userData.eject as THREE.Vector3 | undefined;
        if (at && this.viewmodel.visible) this.casings.eject(this.vmCamera.worldToLocal(gun.localToWorld(EJECT.copy(at))));
      }
      if (b) {
        this.playFp(b, this.workE > 0 ? this.workKind : null);
        for (const n of WORK_CLIPS) { const act = b.actions.get(n); if (act) act.setEffectiveTimeScale(0).time = this.workAt; }
        b.mixer.update(dt);
        this.poseFp(b, id, now, dt);
        if (this.workE > 0) this.workHands(b);
        if (this.castE > 0 && this.workE === 0) this.castHand(b);
      }
    }
    // the sight, on the line from the eye through the gun's sights (GUN_P, this frame's pose): it rises with the gun
    // and rides its sway and recoil, centred once aimed
    const ret = this.reticle;
    if (gun?.userData.window) gun.userData.window.visible = this.adsE > 0.6;
    ret.visible = this.sight && !!gun?.userData.sight && !!viewer && this.adsE > 0.02 && this.workE < 0.5;
    if (ret.visible) {
      const s = FP_A.copy(gun!.userData.sight as THREE.Vector3).applyQuaternion(gun!.quaternion).add(gun!.position);
      ret.position.copy(s.multiplyScalar(1 / Math.max(0.05, -s.z)));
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
  private orbObjs = new Map<number, THREE.Object3D>();
  private pingObjs = new Map<number, THREE.Object3D>();
  private pickupFrame = 0;
  private orbMat = new THREE.MeshStandardMaterial({ color: "#b98cff", emissive: "#7a3cff", emissiveIntensity: 1.4, roughness: 0.3 });
  private pingMats: Partial<Record<"mark" | "enemy", THREE.SpriteMaterial>> = {};

  /** Called where a gun hits the floor (game.ts plays the sound). */
  gunLanded?: (at: Vec) => void;
  private drops!: Drops;
  /** Where a player's weapon hand is, for a gun that leaves it or comes to it. */
  private handOf = (id: string, out: Hand) => {
    if (id === this.eyeOwner) { // your own: before the camera, where the gun is held
      this.camera.updateMatrixWorld();
      this.camera.localToWorld(out.at.set(0.13, -0.24, -0.5)); this.camera.getWorldQuaternion(out.turn);
      return true;
    }
    const a = this.avatars.get(id);
    if (!a) return false;
    out.at.set(0, 1.2, 0.35).applyQuaternion(a.root.quaternion).add(a.root.position);
    out.turn.copy(a.root.quaternion).multiply(HALF);
    return true;
  };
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
    for (const id of Object.keys(WEAPONS)) g.add(this.drops.make(id).root);
    g.add(this.makeOrb(), this.makePing("mark"), this.makePing("enemy"));
    g.position.copy(this.camera.position);
    return g;
  }

  /** Guns on the floor, Cells (ult orbs) and our team's pings, kept in step with the match. */
  /** No allocations per frame: map lookups by id, objects made only when they first appear. */
  private syncPickups(m: Match) {
    const f = ++this.pickupFrame;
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
    this.orbObjs.forEach(this.unseen); this.pingObjs.forEach(this.unseen);
  }
  /** forEach callback, made once: removes what syncPickups didn't see this frame (deleting while iterating is safe). */
  private unseen = (o: THREE.Object3D, id: number, map: Map<number, THREE.Object3D>) => {
    if (o.userData.seen !== this.pickupFrame) { o.removeFromParent(); map.delete(id); }
  };

  dispose() {
    this.gone = true;
    this.lineup?.dispose();
    this.renderer.dispose();
  }
}

/** Turns a hand to `turn` (world), by weight `w`. */
function turnHand(hand: THREE.Object3D, turn: THREE.Quaternion, w: number) {
  hand.getWorldQuaternion(FP_Q).slerp(turn, w);
  hand.quaternion.copy(hand.parent!.getWorldQuaternion(FP_R).invert().multiply(FP_Q));
}
const IK_T = new THREE.Vector3(), IK_P = new THREE.Vector3(), IK_A = new THREE.Vector3(), IK_B = new THREE.Vector3(), IK_C = new THREE.Vector3();
/** The bones the plant/defuse pose bends (Mixamo names); null on a rig without them. */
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
  model.traverse((o) => { const m = /(Spine1|Spine2|(Left|Right)(Arm|ForeArm|Hand)|Left(UpLeg|Leg|Foot|ToeBase))$/.exec(o.name); if (m) b[m[1]!] ??= o; });
  const { Spine1, Spine2, RightArm, RightForeArm, RightHand, LeftArm, LeftForeArm, LeftHand } = b;
  if (!Spine1 || !Spine2 || !RightArm || !RightForeArm || !RightHand || !LeftArm || !LeftForeArm || !LeftHand) return null;
  return { spine: [Spine1, Spine2], right: [RightArm, RightForeArm, RightHand] as Arm, left: [LeftArm, LeftForeArm, LeftHand] as Arm, foot: frontFoot(model, b) };
}
/** The foot that stands flat while its owner kneels on the other knee. Read from the rest pose, where both soles are on the floor. */
interface FrontFoot { leg: Arm; toe: THREE.Object3D; toeRest: THREE.Quaternion; ankle: number; up: THREE.Vector3 } // ankle: above the floor; up: the floor's up, in the foot bone's space
function frontFoot(model: THREE.Object3D, b: Record<string, THREE.Object3D>): FrontFoot | null {
  const { LeftUpLeg, LeftLeg, LeftFoot, LeftToeBase } = b;
  if (!LeftUpLeg || !LeftLeg || !LeftFoot || !LeftToeBase) return null;
  model.updateWorldMatrix(true, true);
  const floor = model.getWorldPosition(new THREE.Vector3()).y;
  return { leg: [LeftUpLeg, LeftLeg, LeftFoot], toe: LeftToeBase, toeRest: LeftToeBase.quaternion.clone(), ankle: LeftFoot.getWorldPosition(new THREE.Vector3()).y - floor,
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(LeftFoot.getWorldQuaternion(new THREE.Quaternion()).invert()) };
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
const WK_Q = new THREE.Quaternion(), WK_A = new THREE.Vector3(), WK_B = new THREE.Vector3(), WK_T = new THREE.Vector3(), WK_P = new THREE.Vector3(), WK_AX = new THREE.Vector3();

const FP_M = new THREE.Matrix4(), FP_P = new THREE.Vector3(), FP_S = new THREE.Vector3();
const FP_Q = new THREE.Quaternion(), FP_R = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const FP_A = new THREE.Vector3(), FP_B = new THREE.Vector3();
const SHOT_FROM = new THREE.Vector3();
const EJECT = new THREE.Vector3(); // scratch: a casing's start
const GUN_P = new THREE.Vector3(), GUN_Q = new THREE.Quaternion(), GUN_E = new THREE.Euler();
const FP_V = [0, 0, 0, 0, 0, 0];
/** Seconds from a shot to its case: at once, or when the bolt or pump comes back. */
function ejectDelay(id: string) {
  const g = gunData(id), c = BY_HAND.has(id) && g?.clips.fire, shot = c && g.shots.find((t) => t >= c[0]), back = c && g.cues.find(([t, n]) => t >= c[0] && /-back$/.test(n));
  return shot && back ? back[0] - shot : 0;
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
function outline(bodies: THREE.SkinnedMesh[], color: string, px: { value: THREE.Vector2 }, soft: boolean) {
  marks = (marks % 255) + 1; // its own mark: another body behind it keeps its line
  const lines: THREE.Object3D[] = [];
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
    lines.push(l);
  };
  for (const b of bodies) {
    for (const m of [b.material].flat()) { m.stencilWrite = true; m.stencilRef = marks; m.stencilZPass = THREE.ReplaceStencilOp; }
    line(b, 2, 1, 1);
    if (soft) line(b, 4.5, 0.3, 2);
  }
  return lines;
}

/**
 * An avatar's material in its team's look (a copy). Enemies keep their own colours, lit a little more than the street
 * so they stand out of the shade: the edge (outline()) says whose side they are on. A tint or a rim here painted whole
 * heads at a distance, where a head is all rim. Allies stay just as they were made (the name tag says who is one; a blue rim washed over their clothes). Avatars are
 * built inside warm(), so this program variant compiles before play.
 */
export function teamMaterial(m: THREE.Material, enemy: boolean, team: { enemy: string; ally: string }) {
  const s = (m as THREE.MeshStandardMaterial).clone();
  s.emissive = new THREE.Color(enemy ? team.enemy : team.ally); s.emissiveIntensity = 0;
  if (enemy) s.emissiveMap = null;
  if (enemy) rimLight(s, team.enemy, 0, 0.5);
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
