// The end of a match, in 3D: the winning (or losing) heroes walk out of the dark and stand in a row before one huge word.
// Drawn by the match's own renderer in place of the map: no second WebGL context, no extra download, lighter than play.
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Assets, ClipName } from "./assets";
import { gunMesh } from "./guns";
import { FONT, posterFont } from "./poster";
import type { ResultRow } from "./results";
import { carryGun, poseCarry, turnWorld, unbend, type Carry } from "./stance";

export type Outcome = "win" | "loss" | "draw";
export const WORD: Record<Outcome, [bn: string, en: string]> = { win: ["বিজয়", "VICTORY"], loss: ["পরাজয়", "DEFEAT"], draw: ["সমতা", "DRAW"] };
/** The word's top and bottom colour, the backdrop's middle and edge, the light behind the heroes. */
const LOOK: Record<Outcome, [string, string, string, string, string]> = {
  win: ["#ffe9b0", "#c98f2e", "#14614c", "#041512", "#ffcf7a"],
  loss: ["#ff7a63", "#8e1a1f", "#5a1518", "#120405", "#ff5a4a"],
  draw: ["#f2f1ee", "#7f858c", "#3a424b", "#0b0d10", "#c8d4e0"],
};
/** One hero's column on screen, CSS px. victory.css lays the cards out by the same sum (--lu-col). */
export const columnOf = (w: number, h: number, n: number) => Math.min((w * 0.94) / n, h * 0.46);

const FOV = 22, TALL = 1.98, LOW = 0.14; // metres of the row seen top to bottom, and where the picture's lower edge cuts it
const WALK = 1.15, FAR = 2.1, NEAR = 0.42; // seconds of walking in, from how far back; how much nearer the best stands
const X = new THREE.Vector3(1, 0, 0);
const ease = (k: number) => 1 - (1 - Math.min(1, Math.max(0, k))) ** 3;

interface One { id: string; root: THREE.Group; mixer: THREE.AnimationMixer; idle: THREE.AnimationAction; walk: THREE.AnimationAction | null; carry: Carry | null; head: THREE.Object3D | null; at: number; z: number; slot: number; stood: boolean }

/** The word, filled top to bottom, on its own strip. */
function wordTexture(word: string, latin: boolean, [top, foot]: readonly string[]) {
  const c = document.createElement("canvas"), W = (c.width = 2048), H = (c.height = 860), x = c.getContext("2d")!;
  const family = latin ? getComputedStyle(document.documentElement).getPropertyValue("--display") || "sans-serif" : FONT;
  x.font = `900 400px ${family}`;
  const m = x.measureText(word), size = 400 * Math.min((W - 60) / m.width, (H - 60) / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent));
  x.font = `900 ${size}px ${family}`;
  const n = x.measureText(word), up = n.actualBoundingBoxAscent, down = n.actualBoundingBoxDescent, g = x.createLinearGradient(0, H / 2 - (up + down) / 2, 0, H / 2 + (up + down) / 2);
  g.addColorStop(0, top!); g.addColorStop(1, foot!);
  x.fillStyle = g; x.textAlign = "center"; x.textBaseline = "alphabetic";
  x.fillText(word, W / 2, H / 2 + (up - down) / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { t, tall: (up + down) / H, wide: Math.min(1, n.width / W), ratio: W / H };
}

function backdrop([, , mid, edge]: readonly string[]) {
  const c = document.createElement("canvas"), W = (c.width = 512), H = (c.height = 288), x = c.getContext("2d")!;
  x.fillStyle = edge!; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, W * 0.6);
  g.addColorStop(0, mid!); g.addColorStop(1, edge!);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Lineup {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40);
  private ones: One[] = [];
  private word: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private wordAt: { tall: number; wide: number; ratio: number };
  private wordFit = 1;
  private dust: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private dist = 5;
  private col = 0.8; // metres between two heroes
  private t = 0;
  private talker = "";
  private talkT = 0;
  private push = 0; // the camera leaning to whoever speaks
  private pushX = 0;

  private constructor(private assets: Assets, rows: ResultRow[], private out: Outcome, bangla: boolean, private still: boolean) {
    const look = LOOK[out], { t, ...at } = wordTexture(WORD[out][bangla ? 0 : 1], !bangla, look);
    this.wordAt = at;
    this.scene.background = backdrop(look);
    this.word = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: false, toneMapped: false, depthWrite: false }));
    this.word.position.z = -3;
    const hemi = new THREE.HemisphereLight("#dfe8ff", look[2], 1.9), key = new THREE.DirectionalLight("#fff4e4", 3.1), rim = new THREE.DirectionalLight(look[4], 4.2), rim2 = new THREE.DirectionalLight(look[4], 2.4);
    key.position.set(1.6, 2.6, 4); rim.position.set(-3, 2.4, -3); rim2.position.set(3, 2, -3);
    this.scene.add(this.word, hemi, key, rim, rim2);
    const spots = new Float32Array(70 * 3);
    for (let i = 0; i < spots.length; i += 3) { spots[i] = (Math.random() - 0.5) * 7; spots[i + 1] = Math.random() * 2.6; spots[i + 2] = -2.6 + Math.random() * 3.6; }
    this.dust = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(spots, 3)), new THREE.PointsMaterial({ color: look[0], size: 0.016, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.scene.add(this.dust);
    const best = rows.findIndex((r) => r.mvp) < 0 ? Math.floor(rows.length / 2) : rows.findIndex((r) => r.mvp);
    let turn = 0;
    rows.forEach((r, i) => this.stand(r, i - (rows.length - 1) / 2, i === best ? rows.length - 1 : turn++, i === best));
  }

  /** The word's lettering first, then everyone. */
  static async make(assets: Assets, rows: ResultRow[], out: Outcome, bangla: boolean) {
    if (bangla) await posterFont();
    return new Lineup(assets, rows, out, bangla, matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  private stand(r: ResultRow, slot: number, turn: number, best: boolean) {
    const asset = this.assets.heroes.get(r.hero);
    if (!asset) return;
    const model = cloneSkinned(asset.model), clips = this.assets.clipsFor(r.hero), root = new THREE.Group(), mixer = new THREE.AnimationMixer(model);
    model.scale.setScalar(asset.scale);
    model.updateMatrixWorld(true); // the hold is measured unturned, before it joins the turning root
    const gun = gunMesh(r.weapon, this.assets.guns, true), carry = carryGun(r.hero, model, r.weapon, gun);
    if (carry) root.add(gun);
    root.add(model);
    root.traverse((o) => { o.frustumCulled = false; });
    let head: THREE.Object3D | null = null;
    model.traverse((o) => { if (/Head$/.test(o.name)) head ??= o; });
    const act = (n: ClipName) => { const c = clips.get(n); return c ? mixer.clipAction(c) : null; };
    const idle = act("rifle-idle")!, walk = this.still ? null : act("walk-forward");
    idle.time = slot * 0.9 + 2; // nobody breathes in step
    (walk ?? idle).play();
    root.rotation.y = -slot * 0.16 - (best ? 0.12 : 0.2); // turned a little to the middle, and off the line of the gun
    this.scene.add(root);
    this.ones.push({ id: r.id, root, mixer, idle, walk, carry, head, at: this.still ? -9 : 0.25 + turn * 0.28, z: best ? NEAR : 0, slot, stood: !walk });
  }

  /** Lines the heroes up with their cards (columnOf) and fits the word to the width. */
  resize(w: number, h: number) {
    const px = columnOf(w, h, Math.max(1, this.ones.length)), tall = Math.max(TALL, (0.78 * h) / px); // a narrow screen: everyone further away, not into each other
    const c = this.camera;
    this.dist = tall / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.col = (px * tall) / h;
    c.aspect = w / h;
    c.near = 0.5; c.far = this.dist + 8;
    c.position.set(0, LOW + tall / 2, this.dist);
    c.updateProjectionMatrix();
    this.scene.fog = new THREE.Fog(LOOK[this.out][3], this.dist + 0.35, this.dist + FAR + 0.2);
    const far = (this.dist - this.word.position.z) / this.dist, W = tall * far * c.aspect, H = tall * far, { wide, tall: used, ratio } = this.wordAt;
    this.wordFit = Math.min((W * 0.88) / (wide * ratio), (H * 0.6) / used); // the strip's height
    this.word.position.y = c.position.y + H * 0.42 - (this.wordFit * used) / 2;
  }

  /** This hero is speaking: a nod, half a step out, the camera leans in. */
  talk(id: string) { this.talker = id; this.talkT = 0; }

  draw(renderer: THREE.WebGLRenderer, dt: number) {
    const t = (this.t += dt), said = (this.talkT += dt);
    if (said > 2.8) this.talker = "";
    const w = this.still ? 1 : (t - 0.1) / 0.3; // the word lands, then drifts nearer
    this.word.material.opacity = Math.min(1, Math.max(0, w));
    const s = this.wordFit * (1 + (1 - ease(w)) * 0.7 + (this.still ? 0 : Math.min(t, 20) * 0.0025));
    this.word.scale.set(s * this.wordAt.ratio, s, 1);
    const up = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    if (!this.still) { for (let i = 0; i < up.count; i++) { const y = up.getY(i) + dt * (this.out === "loss" ? -0.07 : 0.1); up.setY(i, y > 2.6 ? 0 : y < 0 ? 2.6 : y); } up.needsUpdate = true; }
    let lean = 0, leanX = this.pushX;
    for (const o of this.ones) {
      const k = (t - o.at) / WALK, talking = o.id === this.talker;
      if (!o.stood && k > 0.8) { o.stood = true; o.idle.play(); o.idle.crossFadeFrom(o.walk!, 0.35, false); }
      if (o.carry) unbend(o.carry.s);
      o.mixer.update(dt);
      const kk = ease(k), out = talking ? Math.sin(Math.min(1, said / 0.5) * Math.PI / 2) * 0.12 : 0;
      o.root.userData.out = (o.root.userData.out ?? 0) + (out - (o.root.userData.out ?? 0)) * Math.min(1, dt * 5);
      const z = o.z - (1 - kk) * FAR + o.root.userData.out;
      o.root.position.set(o.slot * this.col * (1 - z / this.dist) * (0.75 + 0.25 * kk), 0, z); // under its card at any depth
      if (o.carry) poseCarry(o.carry, o.root);
      if (o.head) turnWorld(o.head, X, (this.out === "loss" && !talking ? 0.26 * kk : 0) + (talking ? Math.sin(said * 8) * 0.05 * Math.min(1, 2.8 - said) : 0));
      if (talking) { lean = 1; leanX = o.root.position.x; }
    }
    const e = Math.min(1, dt * 2.5);
    this.push += ((this.still ? 0 : lean) - this.push) * e; this.pushX += (leanX - this.pushX) * e;
    this.camera.position.x = this.pushX * this.push * 0.06;
    this.camera.position.z = this.dist * (1 - this.push * 0.025);
    renderer.render(this.scene, this.camera);
  }

  /** Only what is ours: the heroes' and guns' shapes and pictures belong to the loaded files. */
  dispose() {
    this.word.material.map?.dispose(); this.word.material.dispose(); this.word.geometry.dispose();
    this.dust.geometry.dispose(); this.dust.material.dispose();
    (this.scene.background as THREE.Texture).dispose();
    for (const o of this.ones) { o.mixer.stopAllAction(); o.root.traverse((x) => (x as THREE.SkinnedMesh).skeleton?.dispose()); }
  }
}
