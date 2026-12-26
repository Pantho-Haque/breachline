// Agent select (and the practice P sheet): a looping 3.6 s demo of one ability on a small training floor. It is drawn
// by the match's own Fx (fx.ts) from Effects shaped like the rules' (thrown props on their real arcs, landings,
// bursts, area looks, body auras), so what you see here is what that ability looks like in a match. Two training
// dummies (a hero model tinted in the enemy colour, sharing that model's program) show what it does to an enemy:
// slowed in a puddle, blinded, dragged by a whirlpool, lit up through cover, pinned by a wire, and a tag over each says
// so with the real numbers. Menu only: nothing here runs in a match. The hero model, its mixer and the camera belong
// to HeroStage.
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { CLUSTER, EXPOSED, LANCE, TALONS, TURRET, flightAt, type Ability, type AbilityKey, type AbilityKind, type Effect, type GameMap, type Hero, type Vec } from "@tokkor/game";
import type { ClipName } from "./assets";
import { Fx, noAura, type Aura } from "./fx";
import { FLIGHT_PROP, animateProp, propMesh, setBlades, type PropLook } from "./props";
import { fileUrl } from "./store";

export const LOOP = 3.6;
const ENEMY = "#ff3b6b"; // lib/team.ts default enemy highlight (relative import breaks the vitest-free alias)
/** Hero spot and landing spot: the hero (right, big in frame) throws to the left, seen from the side. */
const H = new THREE.Vector3(0.95, 0, 0.4), T = new THREE.Vector3(-0.8, 0, 0);
const FOES = [new THREE.Vector3(-1.3, 0, -0.8), new THREE.Vector3(-2.05, 0, 0.3)]; // apart on screen, so their tags don't meet
/** Behind cover (reveals, Sunstroke, Solar Lance): a wall section set back on the left, the dummies wholly hidden behind it. */
const WALL = { x: -1.75, z: -1.3, w: 1.9 };
const HID = [new THREE.Vector3(-2.35, 0, -2.05), new THREE.Vector3(-1.55, 0, -1.9)];
const LANTERN = new THREE.Vector3(-0.55, 0, -0.55);
const BLAST = new THREE.Vector3(-1.95, 0, -1.95); // Sunstroke goes off behind the wall, among them
const YAW = Math.atan2(T.x - H.x, T.z - H.z);
const HEAD = 1.55; // a dummy's eye height, for sight lines and tags
const TO_RADIUS = 1.5; // Pulses rings grow on (1 - (1 - k)^3): a reveal ping's reach at time s is ring(s / PING)
const PING = 1.1;

/** How the hero moves: a throw (the throw clip), a kneel, a self cast standing, a run, a jump, a channel then a jump to the target. */
type Plan = "throw" | "kneel" | "self" | "run" | "jump" | "shift";
export function planOf(a: Ability): Plan {
  switch (a.kind) {
    case "wall": case "trap": case "revive": return "kneel";
    case "shift": return "shift";
    case "haste": case "dash": return "run";
    case "launch": return "jump";
    case "heal": case "shield": case "furnace": case "talons": case "lance": return "self";
    default: return "throw";
  }
}
const CLIP: Record<Plan, ClipName> = { throw: "throw", kneel: "kneel-idle", self: "rifle-aim-idle", run: "run-forward", jump: "jump", shift: "kneel-idle" };
/** When it leaves the hands, per plan (the throw clip lets go ~0.62 s in). */
const RELEASE: Record<Plan, number> = { throw: 0.62, kneel: 0.45, self: 0.4, run: 0.3, jump: 0.3, shift: 2 };
/** Real radii (up to 20 m, or the whole map) squeezed onto a 5 m floor; bigger still reads bigger. */
const squeeze = (r: number, max: number) => max * (1 - Math.exp(-r / 3));
/** Kinds whose demo puts the dummies behind cover. */
const COVER = new Set<AbilityKind>(["reveal", "concuss", "lance"]);
/** Kinds with no enemy in the demo (they act on the caster). */
const SOLO = new Set<AbilityKind>(["heal", "shield", "haste", "dash", "launch", "shift"]);

export interface DemoUi { hud: HTMLElement | null; flash: HTMLElement | null; tags?: (HTMLElement | null)[] }

interface Dummy {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  clips: Map<ClipName, THREE.AnimationClip>;
  mats: THREE.MeshStandardMaterial[];
  base: THREE.Color[]; // each material's tinted colour
  xray: THREE.Mesh[]; // the same skinned meshes again in xmat: an enemy-colour rim seen through cover
  xmat: THREE.MeshStandardMaterial;
  cur: THREE.AnimationAction | null;
  curName: string;
  tag: string;
  half: number; // the tag's half width, % of the stage: measured when its text changes
  aura: Aura;
}

export class AbilityDemo {
  readonly group = new THREE.Group();
  private fx: Fx;
  private effects: Effect[] = [];
  private nextId = 1;
  private start = 0;
  private loopN = -1;
  private t0 = 0; // this loop's start, on the clock update() is given
  private done = new Set<string>();
  private ab: Ability | null = null;
  private plan: Plan = "throw";
  private yaw = YAW;
  private home = new THREE.Vector3(); // where the hero stands: H, or centre stage when there is no one to aim at
  private color = new THREE.Color();
  private c = new THREE.Color();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private from = new THREE.Vector3();
  private arc: THREE.Line; // the throw's path, hand → landing spot, drawn at release and faded
  private sight: THREE.Line; // a dummy's line of sight to the hero: red, cut grey by smokes and walls
  private dummies: Dummy[] = [];
  private cover: THREE.Group; // behind-cover demos: the dummies stand behind it, so "through walls" is something you see
  private aim = new THREE.Vector3(); // the landing spot
  private hudText = "";
  private hand: THREE.Object3D | null = null;
  private held = new THREE.Group(); // rides the hero's hand: the prop of the cast (scale undone like the gun's)
  private props = new Map<PropLook, THREE.Object3D>();
  private gun: THREE.Object3D | null = null;
  private pivot: THREE.Object3D | null = null;
  private play: (clip: ClipName, once?: boolean) => void = () => {};
  private heroAura = noAura();
  private where = (id: string): Vec | undefined => this.dummies[id === "d1" ? 1 : 0]?.root.position;

  constructor(scene: THREE.Scene, private ui: DemoUi) {
    this.fx = new Fx(scene, { boxes: [] } as unknown as GameMap, "medium");
    this.fx.group.visible = false;
    this.fx.propScale = 2.4;
    this.group.visible = false;
    scene.add(this.group);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3.8, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: floorTexture(), transparent: true, depthWrite: true }));
    floor.position.set(-0.3, 0, -0.2);
    floor.renderOrder = -1;
    const line = (n: number, color: string) => new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3)), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
    this.arc = line(ARC_N, "#ffffff");
    this.sight = line(2, ENEMY);
    (this.sight.material as THREE.LineBasicMaterial).opacity = 0.9;
    this.arc.frustumCulled = this.sight.frustumCulled = false;
    this.cover = brickCover();
    this.cover.position.set(WALL.x, 0, WALL.z);
    this.group.add(floor, this.arc, this.sight, this.cover);
    // the stage's key light is far brighter than a map's: a greyer, thinner smoke reads as a cloud, not a white ball
    const looks = (this.fx as unknown as { looks: Record<string, { mat: THREE.MeshStandardMaterial }> }).looks;
    if (looks.smoke) { looks.smoke.mat.color.set("#7d858f"); looks.smoke.mat.opacity = 0.88; }
  }

  get active() { return !!this.ab; }

  /**
   * The two training dummies: clones of a loaded hero model (sharing its geometry and textures; the tinted material
   * copies keep the same program, so nothing new compiles), posed by that hero's own clips.
   */
  setDummies(model: THREE.Object3D, scale: number, clips: Map<ClipName, THREE.AnimationClip>) {
    for (const d of this.dummies) d.root.removeFromParent();
    this.dummies = FOES.map(() => {
      const m = cloneSkinned(model);
      m.scale.setScalar(scale);
      const mats: THREE.MeshStandardMaterial[] = [], base: THREE.Color[] = [], meshes: THREE.Mesh[] = [], xmat = xrayMaterial();
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const tint = (src: THREE.Material) => {
          const s = (src as THREE.MeshStandardMaterial).clone();
          s.color.lerp(TINT.set(ENEMY), 0.55);
          s.emissive.set(ENEMY); s.emissiveIntensity = 0.22;
          mats.push(s); base.push(s.color.clone());
          return s;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
        mesh.frustumCulled = false;
        meshes.push(mesh);
      });
      // a second copy of each mesh, same geometry and skeleton (so it moves with the clip), drawn after the cover
      const xray = meshes.map((mesh) => {
        const x = mesh.clone(false);
        x.material = xmat;
        x.renderOrder = 5;
        x.visible = false;
        mesh.parent!.add(x);
        return x;
      });
      const root = new THREE.Group();
      root.add(m);
      root.visible = false;
      this.group.add(root);
      return { root, mixer: new THREE.AnimationMixer(m), clips, mats, base, xray, xmat, cur: null, curName: "", tag: "", half: 10, aura: noAura() };
    });
  }

  /** Starts looping `key` of `hero` on the model under `pivot` (HeroStage's turning group); `gun` is hidden while casting. */
  begin(hero: Hero, key: AbilityKey, now: number, pivot: THREE.Object3D, hand: THREE.Object3D | null, play: (clip: ClipName, once?: boolean) => void, gun: THREE.Object3D | null = null) {
    this.ab = hero.abilities[key];
    this.plan = planOf(this.ab);
    this.color.set(hero.color);
    (this.arc.material as THREE.LineBasicMaterial).color.copy(this.color);
    const kind = this.ab.kind, cover = COVER.has(kind);
    this.cover.visible = cover;
    this.aim.copy(kind === "reveal" ? LANTERN : kind === "concuss" ? BLAST : T);
    // behind cover: the rim only where the wall hides them; a pinned or exposed one: over their own body
    for (const d of this.dummies) d.xmat.depthFunc = cover ? THREE.GreaterDepth : THREE.LessEqualDepth;
    this.pivot = pivot; this.play = play;
    if (this.hand !== hand) {
      this.held.removeFromParent();
      if (hand) { hand.add(this.held); this.held.scale.setScalar(1 / hand.getWorldScale(this.v).x); }
    }
    this.hand = hand;
    if (this.gun && this.gun !== gun) this.gun.visible = true;
    this.gun = gun;
    this.start = now; this.loopN = -1;
    this.group.visible = this.fx.group.visible = true;
    this.home.copy(H);
    this.yaw = cover ? Math.atan2(WALL.x - H.x, WALL.z - H.z) : YAW;
    if (SOLO.has(kind) && kind !== "dash" && kind !== "shift") { this.home.x = -0.45; this.yaw = -0.5; } // three-quarter view, like the idle
    for (const d of this.dummies) d.root.visible = !SOLO.has(kind) || kind === "shift";
    if (kind === "shift") for (const d of this.dummies) d.root.visible = false;
  }

  end() {
    this.ab = null;
    this.reset();
    this.group.visible = this.fx.group.visible = false;
    if (this.gun) this.gun.visible = true;
    this.showProp(null);
    if (this.pivot) this.pivot.position.y = 0;
    this.hud(null);
  }

  private reset() {
    this.effects.length = 0;
    this.fx.syncEffects(this.effects, 0, 0);
    this.fx.reset();
    this.done.clear();
    this.sight.visible = false;
    (this.arc.material as THREE.LineBasicMaterial).opacity = 0;
    const kind = this.ab?.kind;
    this.dummies.forEach((d, i) => {
      const at = (kind && COVER.has(kind) ? HID : FOES)[i]!;
      this.xrayK(d, 0);
      Object.assign(d.aura, noAura());
      // walkers cross the floor (slows, thorns, the wire); a flash: the second one looks away (and is spared)
      const walker = kind === "slow" || kind === "thorns" || (kind === "trap" && i === 0);
      d.root.position.set(at.x, 0, walker ? -1.9 + (kind === "slow" ? i * 0.55 : 0) : at.z);
      d.root.rotation.y = walker ? 0 : kind === "flash" && i === 1 ? Math.atan2(at.x - T.x, at.z - T.z) : Math.atan2(H.x - at.x, H.z - at.z);
      if (kind === "revive" && i === 0) { d.root.position.set(this.home.x - 1.05, 0, this.home.z + 0.15); d.root.rotation.y = 1.2; }
      this.paint(d, null, 0);
      d.curName = "";
      this.pose(d, kind === "revive" && i === 0 ? "death-front" : kind === "smoke" || kind === "wall" ? "rifle-aim-idle" : "rifle-idle", kind === "revive");
      if (kind === "revive" && i === 0) d.cur?.reset().play(); // lying there already
      this.say(i, "");
    });
    if (kind === "revive" && this.dummies[0]) { const a = this.dummies[0].cur; if (a) a.time = a.getClip().duration; this.dummies[1]!.root.visible = false; }
    if (this.ui.flash) this.ui.flash.style.opacity = "0";
    if (this.pivot) this.pivot.position.y = 0;
    this.hud(null);
  }

  /** A dummy's clip (a one-shot holds its last frame), at `speed`. */
  private pose(d: Dummy, name: ClipName, once = false, speed = 1) {
    if (d.curName !== name) {
      const clip = d.clips.get(name);
      if (!clip) return;
      const a = d.mixer.clipAction(clip);
      a.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = once;
      a.play();
      if (d.cur && d.cur !== a) a.crossFadeFrom(d.cur, 0.15, false);
      d.cur = a; d.curName = name;
    }
    d.cur?.setEffectiveTimeScale(speed);
  }

  /** Tints a dummy: `look` null = the plain enemy tint; `k` blends toward it. */
  private paint(d: Dummy, look: string | null, k: number, glow = 0.22) {
    d.mats.forEach((m, i) => {
      m.color.copy(d.base[i]!);
      if (look) m.color.lerp(TINT.set(look), k);
      m.emissive.set(look && k > 0.5 ? look : ENEMY);
      m.emissiveIntensity = glow;
    });
  }

  /** The x-ray rim on dummy `d`, 0 (off) .. 1. */
  private xrayK(d: Dummy, k: number) {
    d.xmat.opacity = k;
    for (const x of d.xray) x.visible = k > 0;
  }

  /** The tag over dummy `i` ("" hides it); placed every frame by update(). The second never repeats the first. */
  private say(i: number, text: string) {
    const d = this.dummies[i], el = this.ui.tags?.[i];
    if (i > 0 && text === this.dummies[0]?.tag) text = "";
    if (!d || !el || d.tag === text) return;
    d.tag = text;
    el.textContent = text;
    el.style.opacity = text ? "1" : "0";
    if (text && el.parentElement) d.half = Math.min(45, (50 * el.offsetWidth) / Math.max(1, el.parentElement.clientWidth) + 1);
  }

  private once(id: string, at: number, age: number) {
    if (age < at || this.done.has(id)) return false;
    this.done.add(id);
    return true;
  }

  /** An effect like the rules make, times as ages in this loop. */
  private push(kind: AbilityKind, pos: THREE.Vector3, start: number, until: number, extra: Partial<Effect> = {}) {
    const e: Effect = { id: this.nextId++, kind, owner: "demo", team: 0, pos: { x: pos.x, y: pos.y, z: pos.z }, radius: 1, start: this.t0 + start, until: this.t0 + until, amount: this.ab?.amount ?? 0, ...extra };
    this.effects.push(e);
    return e;
  }

  /** Thrown from the hand at `rel`, landing at `pos` after the ability's real flight time, on its real arc. */
  private toss(kind: AbilityKind, pos: THREE.Vector3, rel: number, until: number, extra: Partial<Effect> = {}) {
    const spec = this.ab!.cast, flight = spec.flight ?? 0.5;
    if (this.hand) this.hand.getWorldPosition(this.from); else this.from.set(this.home.x, 1.5, this.home.z);
    const e = this.push(kind, pos, rel + flight, until, { thrown: this.t0 + rel, from: { x: this.from.x, y: this.from.y, z: this.from.z }, arc: spec.arc ?? 1, ...extra });
    this.drawArc(e);
    return e;
  }

  /** HP / shield readout under the stage: written only when it changes; emptied (not just hidden) when off. */
  private hud(text: string | null, k = 0) {
    const el = this.ui.hud;
    if (!el) return;
    const key = text === null ? "" : `${text}|${k.toFixed(2)}`;
    if (key === this.hudText) return;
    this.hudText = key;
    el.style.opacity = text === null ? "0" : "1";
    el.firstChild!.textContent = text ?? "";
    (el.lastChild as HTMLElement).style.transform = `scaleX(${text === null ? 0 : k})`;
  }

  /** The throw's whole path as a faint line (the rules' own flightAt), hand → landing spot. */
  private drawArc(e: Effect) {
    const a = this.arc.geometry.getAttribute("position") as THREE.BufferAttribute, p: Vec = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < ARC_N; i++) {
      flightAt(e, e.thrown! + ((e.start - e.thrown!) * i) / (ARC_N - 1) - (i === ARC_N - 1 ? 1e-4 : 0), p);
      a.setXYZ(i, p.x, p.y, p.z);
    }
    a.needsUpdate = true;
  }

  /** The first dummy's sight line to the hero's head, ending `cut` (0..1) of the way when something blocks it. */
  private drawSight(cut: number, blocked: boolean) {
    const d = this.dummies[0];
    if (!d || !this.pivot) return;
    const a = this.sight.geometry.getAttribute("position") as THREE.BufferAttribute, p = d.root.position, h = this.pivot.position;
    a.setXYZ(0, p.x, HEAD - 0.1, p.z);
    a.setXYZ(1, p.x + (h.x - p.x) * cut, HEAD - 0.1 + 0.05 * cut, p.z + (h.z - p.z) * cut);
    a.needsUpdate = true;
    this.sight.visible = true;
    (this.sight.material as THREE.LineBasicMaterial).color.set(blocked ? "#8a929c" : ENEMY);
  }

  /** What the hero's hand holds (null: nothing). */
  private showProp(look: PropLook | null) {
    for (const [k, o] of this.props) o.visible = k === look;
    if (!look || this.props.has(look)) return;
    const o = propMesh(look);
    o.position.set(0, 0.09, 0.02);
    this.held.add(o);
    this.props.set(look, o);
  }

  update(now: number, dt: number, camera: THREE.PerspectiveCamera, heightPx: number) {
    const ab = this.ab;
    if (!ab || !this.pivot) return;
    // rAF time can trail the performance.now() that begin() was given: clamp, or the old ability's effects survive a frame
    const t = Math.max(0, now - this.start), n = Math.floor(t / LOOP), age = t - n * LOOP;
    this.t0 = this.start + n * LOOP;
    const plan = this.plan, kind = ab.kind, spec = ab.cast;
    if (n !== this.loopN) { this.loopN = n; this.reset(); this.play(CLIP[plan], plan === "throw" || plan === "kneel" || plan === "jump"); }
    const glow = this.fx.glow, c = this.c, r = ab.radius ?? 0, rel = RELEASE[plan];
    const flight = spec.flight ?? 0, landed = rel + (FLIGHT_PROP[kind] && spec.flight ? flight : 0);
    const d0 = this.dummies[0], d1 = this.dummies[1], home = this.home, target = this.aim, A = this.heroAura;
    Object.assign(A, noAura());

    // the hero: stands at `home` facing the target; a dash carries them ~3 m forward, Tide Shift moves them to the target
    this.pivot.rotation.y = this.yaw;
    const dashK = kind === "dash" ? THREE.MathUtils.smoothstep(age, 0.7, 0.95) : 0;
    this.pivot.position.set(home.x + (T.x - H.x) * 0.75 * dashK, 0, home.z + (T.z - H.z) * 0.75 * dashK);
    if (kind === "shift" && age >= rel) this.pivot.position.set(target.x + 0.3, 0, target.z + 0.4);
    if (kind === "launch") { // 9.5 m/s up in the rules (apex 2.65 m): squeezed to ~1.2 m here
      const s = Math.max(0, age - rel), v = 4.5, y = v * s - 8.5 * s * s;
      this.pivot.position.y = Math.max(0, y);
    }
    if ((plan === "throw" || plan === "kneel" || plan === "shift") && this.once("idle", plan === "shift" ? 2.3 : 1.7, age)) this.play("rifle-idle");
    if (kind === "launch" && this.once("land", rel + 0.75, age)) this.play("rifle-idle");
    if (kind === "dash" && this.once("idle", 1.25, age)) this.play("rifle-idle");

    // what the hand holds: the prop from the press until it's thrown (held ones: the whole cast)
    const thrown = !!FLIGHT_PROP[kind] && !!spec.flight;
    let look: PropLook | null = null;
    if (spec.prop && age > 0.1 && (thrown ? age < rel : age < rel + 0.9)) look = spec.prop;
    if (kind === "talons" && age > 0.25 && age < 2.4) look = "blades";
    this.showProp(look);
    const heldProp = look ? this.props.get(look) : null;
    if (heldProp) animateProp(heldProp, now);
    if (this.gun) this.gun.visible = !(look || spec.hand === "both" || kind === "lance") || age > rel + 1.1;

    // thrown: off the hand on the real arc (the line shows the whole path, then fades)
    const arcMat = this.arc.material as THREE.LineBasicMaterial;
    arcMat.opacity = thrown && age >= rel ? 0.4 * (1 - THREE.MathUtils.smoothstep(age, landed, landed + 0.8)) : 0;
    const big = (max: number) => squeeze(r, max);

    switch (kind) {
      case "flash": {
        if (this.once("e", rel, age)) this.toss("flash", this.w.set(target.x, 1.3, target.z), rel, landed + 0.25, { amount: ab.duration ?? 1.8, popAt: this.t0 + landed });
        const pop = landed, dur = ab.duration ?? 1.8;
        if (this.once("pop", pop, age)) {
          this.fx.flash({ x: target.x, y: 1.3, z: target.z });
          if (d0) this.pose(d0, "hit", true, 0.6);
          // the viewer's own flash: a soft bloom round the pop, not a white sheet over the stage
          const el = this.ui.flash;
          if (el) {
            this.w.set(target.x, 1.3, target.z).project(camera);
            el.style.setProperty("--fx", `${((this.w.x + 1) / 2) * 100}%`);
            el.style.setProperty("--fy", `${((1 - this.w.y) / 2) * 100}%`);
          }
        }
        const k = age < pop ? 0 : age < pop + 0.12 ? 1 : Math.max(0, 1 - (age - pop - 0.12) / 0.5);
        if (this.ui.flash) this.ui.flash.style.opacity = String(0.9 * k);
        const blind = Math.max(0, dur - Math.max(0, age - pop)), on = age > pop && blind > 0;
        if (d0) this.paint(d0, "#ffffff", on ? Math.min(1, blind / dur + 0.3) : 0, on ? 0.9 * blind / dur : 0.22);
        this.say(0, on ? `BLINDED ${blind.toFixed(1)} s` : "");
        this.say(1, age > pop ? "LOOKED AWAY · NOT BLINDED" : "");
        break;
      }
      case "cluster": {
        const R = big(2), pop = rel + 1.2, arm = pop + CLUSTER.bomblets;
        if (this.once("e", rel, age)) this.toss("cluster", target, rel, arm + 0.3, { radius: R, bounce: true, yaw: 0.9, popAt: this.t0 + pop, armAt: this.t0 + arm });
        if (this.once("pop", pop, age)) {
          this.fx.burst("cluster", target, R, 0);
          for (const d of this.dummies) if (d.root.position.distanceTo(target) < R + 0.2) this.pose(d, "hit", true);
        }
        if (this.once("arm", arm, age)) for (let i = 0; i < 3; i++) {
          const a = 0.9 + (i * Math.PI * 2) / 3;
          this.fx.burst("cluster", this.w.set(target.x - Math.sin(a) * CLUSTER.out, 0, target.z - Math.cos(a) * CLUSTER.out), CLUSTER.smallR, i + 1);
        }
        this.say(0, age > pop ? `−${ab.amount} HP AT THE CENTRE` : age > landed ? "FUSE TICKING" : "");
        this.say(1, age > arm ? `3 BOMBLETS  ·  −${CLUSTER.small} HP EACH` : "");
        break;
      }
      case "slow": case "fire": case "thorns": {
        const R = big(2), on = age > landed;
        if (this.once("e", rel, age)) this.toss(kind, target, rel, LOOP + 1, { radius: R });
        if (kind === "slow") {
          this.dummies.forEach((d, i) => {
            const p = d.root.position, inside = on && Math.hypot(p.x - target.x, p.z - target.z) < R + 0.1;
            const v = age < 0.3 || p.z > 2 ? 0 : inside ? 1.25 * 0.5 : 1.25; // mired: half speed
            p.z += v * dt;
            this.pose(d, v ? "walk-forward" : "rifle-idle", false, inside ? 0.5 : 1);
            d.aura.mired = inside;
            this.say(i, inside ? "SLOWED −50%  ·  NO JUMP" : "");
          });
        } else if (kind === "thorns") { // one runs through and is cut, one crouch-walks through untouched
          this.dummies.forEach((d, i) => {
            const p = d.root.position, inside = on && Math.hypot(p.x - target.x, p.z - target.z) < R;
            const v = age < 0.5 || p.z > 2 ? 0 : i ? 0.9 : 2.4;
            p.z += v * dt;
            this.pose(d, v ? (i ? "crouch-walk" : "run-forward") : "rifle-idle");
            if (!i) this.paint(d, "#ff2a2a", inside ? 0.45 : 0, inside ? 0.6 : 0.22);
            this.say(i, inside ? (i ? "CROUCHED  ·  NO DAMAGE" : `RUNNING  ·  −${ab.amount} HP PER METRE`) : "");
          });
          if (d0 && on && Math.hypot(d0.root.position.x - target.x, d0.root.position.z - target.z) < R && Math.random() < 14 * dt) glow.emit(d0.root.position.x, 0.4, d0.root.position.z, (Math.random() - 0.5) * 2, 1.5, (Math.random() - 0.5) * 2, 0.3, 0.05, c.setRGB(2.6, 0.4, 0.3), 1, 0, 6);
        } else {
          if (d0) { this.paint(d0, "#ff8a3d", on ? 0.35 : 0, on ? 0.5 : 0.22); if (on && this.once("ouch", landed + 0.2, age)) this.pose(d0, "hit", true); }
          this.say(0, on ? `BURNING −${ab.amount} HP/s` : "");
          this.say(1, on ? "STAYS OUT" : "");
        }
        break;
      }
      case "pull": {
        const R = big(2), arm = landed + 0.8, until = arm + (ab.duration ?? 1.5);
        if (this.once("e", rel, age)) this.toss("pull", target, rel, until, { radius: R, armAt: this.t0 + arm });
        if (this.once("arm", arm, age)) this.fx.burst("pull", target, R);
        const on = age > arm && age < until;
        this.dummies.forEach((d, i) => {
          const p = d.root.position, dx = target.x - p.x, dz = target.z - p.z, l = Math.hypot(dx, dz);
          if (on && l > 0.45) { p.x += (dx / l) * 1.3 * dt; p.z += (dz / l) * 1.3 * dt; }
          d.aura.pulled = on;
          this.pose(d, on ? "walk-back" : "rifle-idle", false, on ? 0.6 : 1);
          this.say(i, on ? (i ? "STRAFING OUT STILL ESCAPES" : `DRAGGED TO THE CENTRE  ·  ${ab.amount} m/s`) : age > landed && age < arm ? (i ? "" : "0.8 s TO STEP OUT") : "");
        });
        break;
      }
      case "smoke": { // no throw: Fog Bank rolls up at the aim point as the hand closes
        const R = big(1.5);
        if (this.once("e", rel, age)) this.push("smoke", target, rel, LOOP + 1, { radius: R });
        const up = age > rel + 0.3;
        this.drawSight(up ? 0.12 : 1, up);
        this.say(0, up ? "NO LINE OF SIGHT" : "");
        this.say(1, up ? `BLOCKED ${ab.duration} s` : "");
        break;
      }
      case "moth": {
        const e = this.effects[0];
        if (this.once("e", rel, age)) this.toss("moth", target, rel, LOOP + 1, { radius: 3, hp: 1, yaw: this.yaw });
        if (e && d0 && age > landed && !e.done) { // crawls to the nearest enemy (6 m/s in the rules: slower on this small floor)
          const p = d0.root.position, dx = p.x - e.pos.x, dz = p.z - e.pos.z, l = Math.hypot(dx, dz);
          if (l < 0.35) {
            e.done = true; e.until = now;
            this.fx.burst("moth", e.pos, 1);
            this.pose(d0, "hit", true);
          } else { const s = Math.min(l, 2.2 * dt); e.pos.x += (dx / l) * s; e.pos.z += (dz / l) * s; }
        }
        const exposed = !!e?.done;
        if (d0) { d0.aura.exposed = exposed; this.paint(d0, "#ffe14a", exposed ? 0.35 : 0, exposed ? 0.5 : 0.22); }
        this.say(0, exposed ? `EXPOSED  ·  +${Math.round((EXPOSED - 1) * 100)}% DAMAGE  ·  ${ab.duration} s` : age > landed ? "HUNTED" : "");
        break;
      }
      case "reveal": { // a lamp-dart sticks by the wall and pings twice: everyone it can see lights up through it
        const R = squeeze(r, 2.6), second = landed + 1.6;
        if (this.once("e", rel, age)) this.toss("reveal", target, rel, LOOP + 1, { radius: R, hp: 1, armAt: this.t0 + second });
        if (this.once("p0", landed, age)) this.fx.burst("reveal", target, R, 0);
        if (this.once("p1", second, age)) this.fx.burst("reveal", target, R, 1);
        const since = age - landed, s = since >= 1.6 ? since - 1.6 : since, reached = since > 0 ? 0.2 + (R - 0.2) * (1 - (1 - Math.min(1, s / PING)) ** 3) : 0;
        let seen = false;
        for (const d of this.dummies) {
          const p = d.root.position, k = since > 0 && since < 1.6 + (ab.duration ?? 2) ? THREE.MathUtils.clamp((reached - Math.hypot(p.x - target.x, p.z - target.z)) / 0.5 + (since > 1.6 ? 1 : 0), 0, 1) : 0;
          this.xrayK(d, k);
          seen ||= k > 0;
        }
        this.say(0, seen ? `REVEALED ${ab.amount ?? ab.duration} s` : "BEHIND COVER");
        break;
      }
      case "concuss": { // a punch: a hot circle burns through behind the wall for 1 s, then it goes off among them
        const R = squeeze(r, 1.4), arm = rel + 1;
        if (this.once("e", rel, age)) this.push("concuss", target, rel, arm + 0.3, { radius: R, armAt: this.t0 + arm });
        if (this.once("arm", arm, age)) { this.fx.burst("concuss", target, R); for (const d of this.dummies) this.pose(d, "hit", true, 0.7); }
        const on = age > arm && age < arm + (ab.duration ?? 2.5);
        for (const d of this.dummies) { d.aura.concussed = on; this.xrayK(d, age > rel && age < arm + 0.4 ? 0.7 : on ? 0.5 : 0); }
        this.dummies.forEach((_, i) => this.say(i, on ? (i ? "−15 HP  ·  THROUGH THE WALL" : `−15 HP  ·  DAZED ${ab.duration} s  ·  NO AIM`) : age > rel ? (i ? "" : "1 s TO STEP OFF") : ""));
        this.hud(age > rel ? "FLUSHES A CORNER  ·  GOES THROUGH COVER" : null, 1);
        if (this.once("hand", rel - 0.3, age) || (age > rel - 0.3 && age < rel)) this.handGlow(c.setRGB(3, 2.8, 1.4), 0.2);
        break;
      }
      case "lance": { // three beams through the wall: an aim line for 0.6 s (the dodge window), then the beam
        for (let b = 0; b < 3; b++) {
          const at = rel + b * 0.85, d = this.dummies[b % 2];
          if (!d) continue;
          if (this.once(`b${b}`, at, age)) {
            if (this.hand) this.hand.getWorldPosition(this.from); else this.from.set(home.x, 1.35, home.z);
            this.v.set(d.root.position.x, 1.2, d.root.position.z).sub(this.from).normalize().multiplyScalar(7).add(this.from);
            this.push("lance", this.from, at, at + LANCE.warn + LANCE.show, { radius: 0.18, armAt: this.t0 + at + LANCE.warn, to: { x: this.v.x, y: this.v.y, z: this.v.z } });
          }
          if (this.once(`f${b}`, at + LANCE.warn, age)) {
            const e = this.effects.find((x) => x.kind === "lance" && Math.abs(x.start - (this.t0 + at)) < 1e-6);
            if (e) this.fx.burst("lance", e.pos, e.radius, 0, e.to);
            this.pose(d, "hit", true);
            this.paint(d, "#ffe14a", 0.6, 0.9);
          }
        }
        for (const d of this.dummies) this.xrayK(d, age > rel ? 0.8 : 0);
        if (age > 0.2 && age < rel + 2.3) this.handGlow(c.setRGB(3, 2.7, 1.2), 0.22);
        this.say(0, age > rel + LANCE.warn ? `−${ab.amount} HP  ·  PIERCES WALLS` : age > rel ? "AIM LINE · 0.6 s TO DODGE" : "");
        this.hud(age > rel ? `${LANCE.beams} BEAMS  ·  ${ab.duration} s` : null, 1);
        break;
      }
      case "turret": { // lands, unfolds (amber, squeezed from 1.5 s), arms red, locks on and fires; the other one shoots it down
        const at = this.v.set(target.x + 0.7, 0, target.z - 0.9), popAt = landed + 0.8, lock = popAt + TURRET.lock; // back from the camera: above the caption
        if (this.once("e", rel, age)) this.toss("turret", at, rel, LOOP + 1, { yaw: this.yaw, hp: TURRET.hp, popAt: this.t0 + popAt, target: null, radius: 25 });
        const e = this.effects[0];
        if (e && age > popAt) e.target = "d0";
        if (e && d0 && age > lock) { // 5 shots a second at the one in its arc
          const k = Math.floor((age - lock) / TURRET.every);
          if (this.once(`s${k}`, lock + k * TURRET.every, age)) {
            this.w.set(e.pos.x, 0.4, e.pos.z);
            this.fx.shot(this.w, { from: this.w, to: { x: d0.root.position.x + (Math.random() - 0.5) * 0.3, y: 1 + Math.random() * 0.5, z: d0.root.position.z + (Math.random() - 0.5) * 0.3 }, hit: true, id: "turret", weapon: "" }, false, now);
            if (k % 3 === 0) this.pose(d0, "hit", true);
          }
        }
        if (e && d1 && age > lock + 0.4) { // the second dummy fights back: every bullet takes a chunk off its health bar
          const k = Math.floor((age - lock - 0.4) / 0.18);
          if (this.once(`h${k}`, lock + 0.4 + k * 0.18, age) && (e.hp ?? 0) > 0) {
            this.w.set(d1.root.position.x, 1.45, d1.root.position.z);
            this.fx.shot(this.w, { from: this.w, to: { x: e.pos.x, y: 0.55, z: e.pos.z }, hit: true, id: "d1", weapon: "" }, false, now);
            e.hp = Math.max(0, (e.hp ?? TURRET.hp) - 38);
            if (e.hp <= 0) { this.fx.broken(e.pos); this.effects.splice(this.effects.indexOf(e), 1); }
          }
        }
        this.say(0, age > lock ? `−${ab.amount} HP PER SHOT  ·  ${Math.round(1 / TURRET.every)} SHOTS/s` : age > popAt ? "ARMED  ·  LOCKING ON" : age > landed ? "UNFOLDING · 1.5 s" : "");
        this.say(1, e && age > lock + 0.4 ? `SHOOTING IT  ·  ${Math.max(0, e.hp ?? 0)} / ${TURRET.hp} HP` : "");
        break;
      }
      case "detain": { // the anvil lands in a red ring; the rules wait 4 s (the dodge window), squeezed to 1.4 s here
        const R = big(2), arm = landed + 1.4;
        if (this.once("e", rel, age)) this.toss("detain", target, rel, arm + 0.6, { radius: R, hp: 200, armAt: this.t0 + arm });
        if (this.once("arm", arm, age)) this.fx.burst("detain", target, R);
        const on = age > arm;
        this.dummies.forEach((d, i) => { d.aura.detained = on; this.paint(d, "#ff4a4a", on ? 0.35 : 0); this.say(i, on ? `⊘ DETAINED ${ab.duration} s  ·  NO GUNS` : age > landed ? (i ? "" : "SHOOT THE ANVIL IN 4 s") : ""); });
        break;
      }
      case "trap": { // a wire across their path, rivets at each end; the first to cross is pinned
        const z = -1.25, snapAt = 2.1; // far enough back to show above the caption
        if (this.once("e", rel, age)) {
          this.push("trap", this.w.set(-2.1, 0, z), rel, LOOP + 1, { to: { x: -0.5, y: 0, z }, hp: 20, radius: 0.2, amount: ab.duration ?? 2, target: null });
          this.fx.land("trap", this.w, 1); this.fx.land("trap", { x: -0.5, y: 0, z }, 1);
        }
        const e = this.effects[0];
        if (d0) {
          const p = d0.root.position, caught = !!e?.done;
          if (!caught && age > 0.5) p.z = Math.min(z, p.z + 1.25 * dt);
          if (e && !caught && p.z >= z - 1e-3 && age > snapAt - 0.2) { e.done = true; e.target = "d0"; this.fx.burst("trap", p, 0.2); this.pose(d0, "hit", true); }
          if (!caught) this.pose(d0, age > 0.5 ? "walk-forward" : "rifle-idle");
          d0.aura.tethered = caught;
          this.xrayK(d0, caught ? 0.8 : 0);
          this.say(0, caught ? `PINNED ${ab.duration} s  ·  SPOTTED` : age > rel ? "WALKING INTO THE WIRE…" : "");
        }
        this.hud(age > rel ? "TRIPWIRE  ·  PINS THE FIRST ENEMY" : null, 1);
        break;
      }
      case "wall": {
        const len = Math.min(ab.amount ?? 6, 3.4), h = 2.6, half = len / 2;
        if (this.once("seam", rel, age)) this.fx.castFx("wall", target, this.yaw);
        if (this.once("e", rel, age)) this.push("wall", target, rel + 0.3, LOOP + 1, { box: { min: [target.x - 0.1, 0, target.z - half], max: [target.x + 0.1, h, target.z + half], kind: "ability" }, hp: 600 });
        const up = age > rel + 0.35;
        this.drawSight(up ? 0.17 : 1, up);
        this.say(0, up ? "SIGHT BLOCKED  ·  600 HP" : "");
        break;
      }
      case "revive": { // kneeling over a fallen teammate: green light gathers, then they stand
        const body = this.w.set(home.x - 1.05, 0, home.z + 0.15);
        if (this.once("e", 0.15, age)) this.push("revive", body, 0.15, rel + 1.05, { radius: 0.9, armAt: this.t0 + rel + 0.9 });
        if (this.once("up", rel + 0.9, age)) {
          this.fx.burst("revive", body, 1);
          if (d0) { this.paint(d0, "#7be36b", 0.85, 0.6); d0.curName = ""; this.pose(d0, "rifle-idle"); } // a teammate: green, not the enemy red
        }
        if (d0) { d0.root.position.copy(body); this.say(0, age > rel + 0.9 ? `BACK UP  ·  ${ab.amount} HP` : "FALLEN"); }
        if (this.dummies[1]) this.dummies[1].root.visible = false;
        this.hud(age > rel + 0.9 ? `REVIVED  ·  ${ab.amount} HP  ·  ONCE A ROUND` : `CHANNEL ${ab.cast.windup} s`, Math.min(1, age / (rel + 0.9)));
        break;
      }
      case "shift": { // sinks into the floor (2 s in the rules), a shade rises at the target, then he comes up there
        if (this.once("e", 0.2, age)) this.push("shift", target, 0.2, rel + 0.4, { radius: 1, armAt: this.t0 + rel });
        if (this.once("go", rel, age)) { this.fx.burst("shift", target, 1); this.fx.burst("shift", home, 1); }
        if (age > 0.2 && age < rel && Math.random() < 30 * dt) glow.emit(home.x + (Math.random() - 0.5) * 0.6, 0.05, home.z + (Math.random() - 0.5) * 0.6, 0, 0.6, 0, 0.6, 0.06, c.setRGB(1.1, 1, 2.8), 1);
        this.hud(age < rel ? `SINKING  ·  ${Math.max(0, rel - age).toFixed(1)} s` : `RESURFACED  ·  UP TO ${ab.range} m AWAY`, Math.min(1, age / rel));
        break;
      }
      case "heal": {
        if (this.once("cast", rel, age)) this.fx.castFx("heal", home, this.yaw);
        const on = age > rel && age < rel + (ab.duration ?? 3);
        A.healing = on;
        const self = (ab.amount ?? 60) / 2, hp = Math.min(40 + self, 40 + Math.max(0, age - rel) * self / (ab.duration ?? 3));
        this.hud(`HP ${Math.floor(hp)}  ·  +${self} SELF (+${ab.amount} ON AN ALLY) OVER ${ab.duration} s`, hp / 100);
        break;
      }
      case "shield": {
        if (this.once("cast", rel, age)) this.fx.castFx("shield", home, this.yaw);
        const k = THREE.MathUtils.clamp((age - rel) / 0.3, 0, 1);
        A.shield = k;
        this.hud(`HP 100  +  SHIELD ${Math.round((ab.amount ?? 50) * k)}  ·  ${ab.duration} s`, k);
        break;
      }
      case "furnace": {
        if (this.once("cast", rel, age)) this.fx.castFx("furnace", home, this.yaw);
        A.furnace = age > rel;
        // a kill inside the window refills health and ammo
        const kill = 1.6;
        if (d0 && this.once("kill", kill, age)) {
          this.pose(d0, "death-front", true);
          for (let i = 0; i < 24; i++) glow.emit(d0.root.position.x, 1, d0.root.position.z, rnd(2.5), rnd(2.5), rnd(2.5), 0.5, 0.07, c.setRGB(2.6, 0.6, 0.6), 1, 0, 2);
        }
        this.say(0, age > kill ? "ELIMINATED" : "");
        this.hud(age < kill ? "HP 35  ·  AMMO 4 / 25" : "KILL  →  HP 100  ·  AMMO 25 / 25  ·  +4 s", age < kill ? 0.35 : 1);
        break;
      }
      case "haste": case "dash": {
        if (this.once("cast", kind === "dash" ? 0.65 : rel, age)) this.fx.castFx(kind, this.pivot.position, this.yaw);
        if (kind === "haste") { A.haste = age > rel; this.hud(age > rel ? `RUN +20%  ·  RELOAD & SWAP 30% FASTER  ·  ${ab.duration} s` : null, 1); }
        else { A.dash = age > 0.65 && age < 0.95; this.hud(age > 0.6 ? `DASH ${ab.range} m IN ${ab.duration} s  ·  2 KILLS RECHARGE IT` : null, 1); }
        break;
      }
      case "launch": {
        if (this.once("cast", rel, age)) this.fx.castFx("launch", home, this.yaw);
        if (age > rel && age < rel + 0.5 && Math.random() < 40 * dt) glow.emit(this.pivot.position.x + rnd(0.2), this.pivot.position.y + Math.random() * 1.2, this.pivot.position.z + rnd(0.2), 0, -2, 0, 0.3, 0.05, c.setRGB(0.6, 2.4, 1.8), 1);
        this.hud(age > rel ? `LAUNCH  ·  ${ab.amount} m/s STRAIGHT UP  ·  ONTO HIGH COVER` : null, 1);
        break;
      }
      case "talons": { // five blades drawn, thrown one by one; a kill refills them
        if (this.once("cast", 0.3, age)) this.fx.castFx("talons", home, this.yaw);
        let left = TALONS.blades;
        for (let b = 0; b < 4; b++) {
          const at = 0.7 + b * TALONS.every, d = this.dummies[b < 2 ? 0 : 1];
          if (age > at) left--;
          if (!d || !this.once(`t${b}`, at, age)) continue;
          if (this.hand) this.hand.getWorldPosition(this.from); else this.from.set(home.x, 1.4, home.z);
          this.fx.shot(this.from, { from: this.from, to: { x: d.root.position.x, y: 1.3, z: d.root.position.z }, hit: true, id: "hero", weapon: "talons" }, false, now);
          this.pose(d, b === 1 ? "death-front" : "hit", true);
        }
        if (age > 0.7 + TALONS.every) left = TALONS.blades - (age > 0.7 + 2 * TALONS.every ? 1 : 0) - (age > 0.7 + 3 * TALONS.every ? 1 : 0); // the kill refilled them
        if (heldProp) setBlades(heldProp, left);
        this.say(0, age > 0.7 + TALONS.every ? "ELIMINATED  →  BLADES REFILLED" : "");
        this.hud(age > 0.3 ? `${left} BLADES  ·  HEAD ${TALONS.damage[0]}  ·  BODY ${TALONS.damage[1]}` : null, left / TALONS.blades);
        break;
      }
    }

    // the hero's own auras, then each dummy's: the same looks a match shows on bodies
    A.x = this.pivot.position.x; A.y = this.pivot.position.y; A.z = this.pivot.position.z; A.yaw = this.yaw + Math.PI;
    this.fx.syncEffects(this.effects, now, dt, this.where);
    this.fx.aura(0, A, dt);
    for (let i = 0; i < this.dummies.length; i++) {
      const d = this.dummies[i]!, el = this.ui.tags?.[i];
      if (!d.root.visible) continue;
      d.aura.x = d.root.position.x; d.aura.y = 0; d.aura.z = d.root.position.z;
      this.fx.aura(i + 1, d.aura, dt);
      d.mixer.update(dt);
      if (el && d.tag) {
        this.w.set(d.root.position.x, HEAD + 0.45 + i * 0.32, d.root.position.z).project(camera); // stacked: close dummies never share a line
        // kept inside the stage: the tag hangs above its point (translate -100%), so its top needs room
        el.style.left = `${THREE.MathUtils.clamp(((this.w.x + 1) / 2) * 100, d.half, 100 - d.half)}%`;
        el.style.top = `${THREE.MathUtils.clamp(((1 - this.w.y) / 2) * 100, 9, 90)}%`;
      }
    }
    this.fx.update(dt, camera, heightPx);
  }

  /** A glow in the hero's casting hand (Sunstroke's fist, Solar Lance's palm). */
  private handGlow(c: THREE.Color, size: number) {
    if (!this.hand) return;
    this.hand.getWorldPosition(this.from);
    this.fx.glow.emit(this.from.x, this.from.y, this.from.z, 0, 0.2, 0, 0.12, size, c, 1);
  }

  /** Compiles every effect material once (a hidden copy of each look and prop, and the dummies), so the first click doesn't hitch. */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const was = [this.group.visible, this.fx.group.visible], shown = this.dummies.map((d) => d.root.visible);
    this.group.visible = this.fx.group.visible = true;
    const proto = this.fx.group.children[0];
    if (proto) proto.visible = true;
    for (const d of this.dummies) { d.root.visible = true; for (const x of d.xray) x.visible = true; }
    this.sight.visible = this.cover.visible = true;
    renderer.compile(scene, camera);
    // and draws it once into one pixel (the next frame repaints it): uploads geometry and textures and finishes the
    // programs, which compile() can leave pending; otherwise the first click waits on them
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 1, 1);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    if (proto) proto.visible = false;
    this.sight.visible = this.cover.visible = false;
    this.dummies.forEach((d, i) => { d.root.visible = shown[i]!; this.xrayK(d, 0); });
    [this.group.visible, this.fx.group.visible] = was as [boolean, boolean];
  }
}

const ARC_N = 24;
const TINT = new THREE.Color();
const rnd = (k: number) => (Math.random() * 2 - 1) * k;
void TO_RADIUS;

/** A short Kiln wall (world.ts's look: concrete plinth, brick, a lipped cap), local origin at its foot, centred. */
function brickCover() {
  const g = new THREE.Group(), loader = new THREE.TextureLoader();
  const tex = (dir: string, name: string, size: number, srgb = false) => {
    const t = loader.load(fileUrl(`/textures/${dir}/${name}.webp`));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(1 / size);
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  // brick pulled toward brown, as on the map: red brick reads as the enemy colour
  const brick = new THREE.MeshStandardMaterial({ map: tex("brick", "color", 1.4, true), normalMap: tex("brick", "normal", 1.4), color: new THREE.Color(0.6, 0.54, 0.51), roughness: 0.95 });
  const trim = new THREE.MeshStandardMaterial({ map: tex("cap", "color", 2.5, true), color: new THREE.Color(0.68, 0.68, 0.7), roughness: 0.9 });
  const part = (m: THREE.Material, x: number, y0: number, y1: number, z: number) => {
    const geo = new THREE.BoxGeometry(x, y1 - y0, z).translate(0, (y0 + y1) / 2, 0), p = geo.attributes.position!, n = geo.attributes.normal!, uv = geo.attributes.uv!;
    // UVs in metres, so the bricks keep their size on every face
    for (let i = 0; i < p.count; i++) {
      const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
      if (ny >= nx && ny >= nz) uv.setXY(i, p.getX(i), p.getZ(i));
      else if (nx >= nz) uv.setXY(i, p.getZ(i), p.getY(i));
      else uv.setXY(i, p.getX(i), p.getY(i));
    }
    g.add(new THREE.Mesh(geo, m));
  };
  const w = WALL.w, d = 0.3;
  part(trim, w, 0, 0.3, d);
  part(brick, w, 0.3, 1.9, d);
  part(trim, w + 0.1, 1.9, 2.02, d + 0.1);
  g.visible = false;
  return g;
}

/** Seen through walls: the enemy colour, faint inside and bright at the silhouette's edge (fresnel), added on top. */
function xrayMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: ENEMY, emissiveIntensity: 1.4, roughness: 1, metalness: 0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\tfloat rim = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));\n\ttotalEmissiveRadiance *= 0.22 + 2.4 * pow(rim, 2.2);");
  };
  return m;
}

/** A dark training floor: a faint 0.5 m grid fading out at the edge. */
function floorTexture() {
  const s = 512, cv = document.createElement("canvas");
  cv.width = cv.height = s;
  const x = cv.getContext("2d")!;
  x.fillStyle = "#0f141b";
  x.fillRect(0, 0, s, s);
  x.strokeStyle = "rgba(160,180,210,0.07)";
  x.lineWidth = 2;
  for (let i = 0; i <= 20; i++) { const p = (i / 20) * s; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, s); x.moveTo(0, p); x.lineTo(s, p); x.stroke(); }
  x.globalCompositeOperation = "destination-in";
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(0,0,0,0.9)"); g.addColorStop(0.45, "rgba(0,0,0,0.6)"); g.addColorStop(1, "rgba(0,0,0,0)"); // no hard edge at the canvas sides
  x.fillStyle = g;
  x.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
