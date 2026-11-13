// The Charge detonating: a white-orange flash, a fireball that rolls up into a dark smoke column with a mushroom cap,
// a shockwave ring racing across the floor, sparks, debris, a dust ring, embers and a scorch mark that stays for the
// rest of the round. The camera shakes (falloff with distance, arriving with the shock) and the screen whites out
// when close. Fixed pools, everything built in the constructor and in the scene from the start (warm() compiles and
// uploads it); per frame only buffers, uniforms and transforms change. No light of its own: it borrows the camera's
// muzzle-flash PointLight for the first instants (a new light would change every shader program).
import * as THREE from "three";
import type { Vec } from "@breachline/game";
import type { Settings } from "@/lib/storage";

export const BLAST_R = 8; // match.ts: the detonation hurts everyone within 8 m (2D)
const SHAKE_T = 1.6, FLASH_T = 0.7, LIGHT_T = 0.6, RING_T = 0.7, SCORCH_GLOW_T = 5;

/** Camera shake amplitude (radians) `age` s after a detonation `dist` m away: arrives with the shock (343 m/s), fades out. */
export function shakeAt(dist: number, age: number) {
  const t = age - dist / 343;
  if (t < 0 || t > SHAKE_T) return 0;
  return (0.06 / (1 + (dist / 14) ** 2)) * (1 - t / SHAKE_T) ** 2; // full at the Charge, half at 14 m, a tremor at 40 m
}
/** White screen flash (0..1) `age` s after a detonation `dist` m away: only up close, gone in FLASH_T. */
export function whiteoutAt(dist: number, age: number) {
  if (age < 0 || age > FLASH_T) return 0;
  return 0.85 * Math.max(0, 1 - dist / 28) ** 2 * (1 - age / FLASH_T) ** 2;
}

// ---------- puffs: textured soft points, premultiplied so additive fire and dark smoke share one draw call ----------

const VS = /* glsl */ `
attribute float size;
attribute vec4 rgba;
attribute vec2 extra; // spin, opaque (0 = additive glow, 1 = smoke)
uniform float scale;
varying vec4 vRgba;
varying vec2 vExtra;
void main() {
  vRgba = rgba; vExtra = extra;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float px = size * scale / max(0.1, -mv.z);
  gl_PointSize = min(px, 480.0);
  vRgba.a *= clamp(2.0 - px / 480.0, 0.0, 1.0); // fade the ones too close to draw at full size
  gl_Position = projectionMatrix * mv;
}`;
const FS = /* glsl */ `
uniform sampler2D map;
varying vec4 vRgba;
varying vec2 vExtra;
void main() {
  float c = cos(vExtra.x), s = sin(vExtra.x);
  vec2 p = mat2(c, -s, s, c) * (gl_PointCoord - 0.5) + 0.5;
  vec4 t = texture2D(map, p);
  float a = vRgba.a * t.a;
  gl_FragColor = vec4(vRgba.rgb * t.rgb * a, a * vExtra.y);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Puff {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number;
  s0: number; s1: number; r0: number; g0: number; b0: number; r1: number; g1: number; b1: number; cool: number;
  a: number; fadeIn: number; fadeOut: number; grav: number; drag: number; spin: number; spinV: number; opaque: number; bounce: boolean;
}

/** Lumpy soft puff: a few overlapping blobs, lighter on top (reads as lit smoke, or flame texture when added). */
function puffTexture() {
  const S = 128, cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d")!;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * S * 0.17, r = S * (0.13 + Math.random() * 0.13);
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, v = Math.round(255 * (0.62 + 0.38 * (1 - (y - S * 0.3) / (S * 0.45))));
    const l = Math.min(255, Math.max(120, v)), grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${l},${l},${l},0.5)`); grad.addColorStop(1, `rgba(${l},${l},${l},0)`);
    g.fillStyle = grad; g.fillRect(0, 0, S, S);
  }
  // keep it inside a circle, so a spun sprite never shows its square corners
  g.globalCompositeOperation = "destination-in";
  const mask = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
  mask.addColorStop(0, "rgba(0,0,0,1)"); mask.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = mask; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Burnt floor: a dark irregular disc with soot streaks thrown out from the middle. */
function scorchTexture() {
  const S = 256, cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d")!, c = S / 2;
  const disc = g.createRadialGradient(c, c, 0, c, c, c);
  disc.addColorStop(0, "rgba(6,5,4,0.95)"); disc.addColorStop(0.35, "rgba(10,8,7,0.85)"); disc.addColorStop(0.6, "rgba(18,15,12,0.45)"); disc.addColorStop(1, "rgba(20,16,12,0)");
  g.fillStyle = disc; g.fillRect(0, 0, S, S);
  g.lineCap = "round";
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI * 2, r0 = c * (0.15 + Math.random() * 0.2), r1 = c * (0.5 + Math.random() * 0.42);
    g.strokeStyle = `rgba(8,6,5,${0.15 + Math.random() * 0.3})`;
    g.lineWidth = 2 + Math.random() * 7;
    g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Glowing cinders on the scorch: sparse hot spots, brightest toward the middle. */
function emberTexture() {
  const S = 128, cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d")!, c = S / 2;
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * c * 0.75, x = c + Math.cos(a) * d, y = c + Math.sin(a) * d, r = 2 + Math.random() * 6;
    const k = 1 - d / c, grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(255,255,255,${0.4 + 0.6 * k})`); grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, S, S);
  }
  return new THREE.CanvasTexture(cv);
}

/** Flat floor geometry with a radial grey ramp in its vertex colours (additive: black = clear). */
function radial(inner: number, k: (r: number) => number) {
  const g = (inner > 0 ? new THREE.RingGeometry(inner, 1, 64, 2) : new THREE.CircleGeometry(1, 48)).rotateX(-Math.PI / 2);
  const p = g.attributes.position!, out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = k(Math.hypot(p.getX(i), p.getZ(i)));
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

const rnd = (k: number) => (Math.random() * 2 - 1) * k;
const COOL = new THREE.Color("#ffd48a"); // the muzzle light's own colour, put back after the blast borrows it

export class ChargeBlast {
  readonly group = new THREE.Group();
  private scale = { value: 400 };
  private puffs: Puff[] = [];
  private n = 0;
  private cap: number;
  private k: number; // particle count multiplier (low preset: fewer)
  private pts: THREE.Points;
  private pos: THREE.BufferAttribute;
  private rgba: THREE.BufferAttribute;
  private size: THREE.BufferAttribute;
  private extra: THREE.BufferAttribute;
  private attrs: THREE.BufferAttribute[];
  private age = 99;
  private at = new THREE.Vector3();
  private clock = 0;
  private floor = 0;
  private addMat = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  private ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; // the shockwave on the floor
  private glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; // fireball light pooled on the floor
  private scorch: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private embers: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private whiteout: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; // full-screen quad on the camera
  private lit = false;
  private v = new THREE.Vector3();
  private c0 = new THREE.Color();
  private c1 = new THREE.Color();

  /** `light`: the camera's muzzle-flash light (a child of the camera); borrowed for the blast's first instants. */
  constructor(scene: THREE.Scene, private settings: Pick<Settings, "preset" | "reducedFlash">, private light: THREE.PointLight) {
    this.k = settings.preset === "low" ? 0.55 : 1;
    this.cap = Math.ceil(300 * this.k);
    for (let i = 0; i < this.cap; i++) this.puffs.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 0, s1: 0, r0: 0, g0: 0, b0: 0, r1: 0, g1: 0, b1: 0, cool: 1, a: 0, fadeIn: 0, fadeOut: 0.5, grav: 0, drag: 0, spin: 0, spinV: 0, opaque: 0, bounce: false });
    const geo = new THREE.BufferGeometry();
    const attr = (k: number) => new THREE.BufferAttribute(new Float32Array(this.cap * k), k).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", (this.pos = attr(3)));
    geo.setAttribute("rgba", (this.rgba = attr(4)));
    geo.setAttribute("size", (this.size = attr(1)));
    geo.setAttribute("extra", (this.extra = attr(2)));
    this.attrs = [this.pos, this.rgba, this.size, this.extra];
    geo.setDrawRange(0, 1); // one zero-size point so warm()'s render uploads the buffers
    this.pts = new THREE.Points(geo, new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, uniforms: { scale: this.scale, map: { value: puffTexture() } }, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 4;

    this.ring = new THREE.Mesh(radial(0.45, (r) => THREE.MathUtils.smoothstep(r, 0.45, 0.93) * (1 - THREE.MathUtils.smoothstep(r, 0.93, 1))), this.addMat());
    this.glow = new THREE.Mesh(radial(0, (r) => (1 - r) ** 2), this.addMat());
    this.ring.renderOrder = this.glow.renderOrder = 3;
    const disc = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
    this.scorch = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.embers = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ map: emberTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
    this.scorch.renderOrder = 1; this.embers.renderOrder = 2;
    this.whiteout = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: "#fff6e8", transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    this.whiteout.position.z = -0.1; // just past the near plane, wide enough for any FOV
    this.whiteout.renderOrder = 999;
    this.whiteout.frustumCulled = false;
    (light.parent ?? scene).add(this.whiteout);
    this.group.add(this.pts, this.ring, this.glow, this.scorch, this.embers);
    scene.add(this.group);
    this.reset();
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, c0: THREE.Color, c1: THREE.Color, cool: number, a: number, o: { opaque?: number; fadeIn?: number; fadeOut?: number; grav?: number; drag?: number; delay?: number; bounce?: boolean } = {}) {
    if (this.n >= this.cap) return;
    const p = this.puffs[this.n++]!;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.age = -(o.delay ?? 0); p.life = life; p.s0 = s0; p.s1 = s1;
    p.r0 = c0.r; p.g0 = c0.g; p.b0 = c0.b; p.r1 = c1.r; p.g1 = c1.g; p.b1 = c1.b; p.cool = cool; p.a = a;
    p.opaque = o.opaque ?? 0; p.fadeIn = o.fadeIn ?? 0; p.fadeOut = o.fadeOut ?? 0.5; p.grav = o.grav ?? 0; p.drag = o.drag ?? 0; p.bounce = o.bounce ?? false;
    p.spin = Math.random() * Math.PI * 2; p.spinV = rnd(1.2);
  }

  /** The Charge goes off at `p` (its floor point). */
  fire(p: Vec) {
    this.reset();
    this.age = 0; this.at.set(p.x, p.y, p.z); this.floor = p.y;
    const x = p.x, y = p.y, z = p.z, c0 = this.c0, c1 = this.c1, K = this.k, n = (k: number) => Math.round(k * K);
    // Draw order is emit order (no depth sort): smoke first, so the fire glows through it, not under it.
    // smoke column, rising out of the fireball and darkening as it cools
    for (let i = 0; i < n(36); i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * 1.4;
      this.emit(x + Math.cos(a) * d, y + 0.8 + Math.random() * 1.5, z + Math.sin(a) * d, Math.cos(a) * 0.6, 1.2 + Math.random() * 4.5, Math.sin(a) * 0.6,
        5 + Math.random() * 3, 1.6, 4.2 + Math.random() * 1.5, c0.setRGB(0.75, 0.32, 0.12), c1.setRGB(0.085, 0.08, 0.075), 0.2, 0.92,
        { opaque: 1, fadeIn: 0.12, fadeOut: 0.5, grav: -0.35, drag: 0.6, delay: 0.08 + Math.random() * 1.1 });
    }
    // the mushroom cap: thrown higher and out, spreads at the top
    for (let i = 0; i < n(18); i++) {
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 2;
      this.emit(x + rnd(0.6), y + 1.6, z + rnd(0.6), Math.cos(a) * s, 8 + Math.random() * 2.5, Math.sin(a) * s,
        5 + Math.random() * 2.5, 2.4, 6 + Math.random() * 2, c0.setRGB(0.9, 0.4, 0.14), c1.setRGB(0.08, 0.075, 0.07), 0.2, 0.95,
        { opaque: 1, fadeIn: 0.1, fadeOut: 0.55, grav: -0.25, drag: 0.85, delay: 0.12 + Math.random() * 0.25 });
    }
    // low smoke rolling over the site and hanging there
    for (let i = 0; i < n(18); i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 3.5;
      this.emit(x + Math.cos(a) * 0.8, y + 0.6, z + Math.sin(a) * 0.8, Math.cos(a) * s, 0.25, Math.sin(a) * s,
        5.5 + Math.random() * 2.5, 2.5, 6.5, c0.setRGB(0.34, 0.3, 0.26), c1.setRGB(0.22, 0.21, 0.2), 0.3, 0.68,
        { opaque: 1, fadeIn: 0.4, fadeOut: 0.35, drag: 0.9, delay: 0.25 + Math.random() * 0.6 });
    }
    // dust ring kicked up by the shockwave
    for (let i = 0, N = n(40); i < N; i++) {
      const a = (i / N) * Math.PI * 2 + rnd(0.08), s = 15 + Math.random() * 6;
      this.emit(x + Math.cos(a) * 0.6, y + 0.25, z + Math.sin(a) * 0.6, Math.cos(a) * s, 0.4 + Math.random() * 0.9, Math.sin(a) * s,
        2 + Math.random() * 1.2, 1, 3.4, c0.setRGB(0.52, 0.47, 0.4), c1.setRGB(0.38, 0.35, 0.31), 1, 0.5,
        { opaque: 1, fadeIn: 0.04, fadeOut: 0.3, drag: 2.4 });
    }
    // debris: dark chunks thrown out, bouncing on the floor
    for (let i = 0; i < n(26); i++) {
      const a = Math.random() * Math.PI * 2, s = 5 + Math.random() * 10, up = 0.4 + Math.random() * 1.1;
      this.emit(x, y + 0.4, z, Math.cos(a) * s, up * s, Math.sin(a) * s, 1.4 + Math.random() * 1.2, 0.1 + Math.random() * 0.12, 0.1, c0.setRGB(0.05, 0.045, 0.04), c1.setRGB(0.05, 0.045, 0.04), 1, 1,
        { opaque: 1, grav: 14, drag: 0.3, fadeOut: 0.8, bounce: true });
    }
    // fireball: hot white-yellow puffs bursting out, cooling to deep orange as they roll up
    for (let i = 0; i < n(28); i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2 - 0.15, s = 5 + Math.random() * 6;
      this.emit(x, y + 0.7, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 1.5, Math.sin(a) * Math.cos(e) * s,
        0.8 + Math.random() * 0.8, 1.2, 3.6 + Math.random() * 1.4, c0.setRGB(6, 4, 2), c1.setRGB(1.6, 0.38, 0.08), 0.55, 1,
        { grav: -3, drag: 3.6, fadeOut: 0.35 });
    }
    // the rising core: fire carried up into the cap
    for (let i = 0; i < n(12); i++) {
      this.emit(x + rnd(0.5), y + 0.8, z + rnd(0.5), rnd(1), 7 + Math.random() * 4, rnd(1),
        1.1 + Math.random() * 0.6, 1.6, 3.8, c0.setRGB(5, 2.8, 1.1), c1.setRGB(1.2, 0.25, 0.05), 0.6, 1,
        { grav: -1, drag: 1.2, fadeOut: 0.3, delay: Math.random() * 0.12 });
    }
    // sparks: fast and bright, falling, bouncing
    for (let i = 0; i < n(50); i++) {
      const a = Math.random() * Math.PI * 2, s = 9 + Math.random() * 15, up = 0.15 + Math.random() * 0.9;
      this.emit(x, y + 0.6, z, Math.cos(a) * s, up * s, Math.sin(a) * s, 0.5 + Math.random() * 0.9, 0.16 + Math.random() * 0.1, 0.06,
        c0.setRGB(7, 4.5, 1.8), c1.setRGB(3, 0.7, 0.1), 1, 1, { grav: 9.8, drag: 1, fadeOut: 0.6, bounce: true });
    }
    // embers drifting up off the scorch for a few seconds
    for (let i = 0; i < n(22); i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * 2.2;
      this.emit(x + Math.cos(a) * d, y + 0.1, z + Math.sin(a) * d, rnd(0.4), 0.8 + Math.random() * 1.4, rnd(0.4), 1.4 + Math.random() * 1.2, 0.09, 0.05,
        c0.setRGB(5, 2, 0.5), c1.setRGB(2.5, 0.5, 0.08), 1, 1, { fadeIn: 0.2, fadeOut: 0.5, drag: 0.5, delay: 0.3 + Math.random() * 3 });
    }
    // the flash: blinding white core first (last in the buffer: drawn on top of everything)
    this.emit(x, y + 1, z, 0, 0, 0, 0.22, 7, 11, c0.setRGB(9, 8, 7), c1.setRGB(6, 3.5, 1.5), 1, 1, { fadeOut: 0.2 });
    this.emit(x, y + 0.7, z, 0, 0.5, 0, 0.45, 3.5, 6, c0.setRGB(7, 5, 3), c1.setRGB(3, 1.2, 0.3), 1, 1, { fadeOut: 0.1 });
    for (const o of [this.scorch, this.embers, this.ring, this.glow]) { o.position.set(x, y + 0.03, z); o.visible = true; }
    this.scorch.scale.setScalar(2.7); this.embers.scale.setScalar(2.2);
    this.scorch.rotation.y = this.embers.rotation.y = Math.random() * Math.PI * 2;
    this.ring.position.y = y + 0.06; this.glow.position.y = y + 0.05;
    this.pts.visible = true;
  }

  /** Camera shake for an eye at `eye`: adds the jitter to `rot` (after the view sets it), returns the amplitude. */
  shake(eye: Vec, rot?: THREE.Euler) {
    const a = shakeAt(Math.hypot(eye.x - this.at.x, eye.z - this.at.z), this.age);
    if (a > 0 && rot) {
      const t = this.clock;
      rot.x += a * (Math.sin(t * 47) * 0.6 + Math.sin(t * 83) * 0.4);
      rot.y += a * (Math.sin(t * 39 + 1.3) * 0.6 + Math.sin(t * 71) * 0.4);
      rot.z += a * 0.5 * Math.sin(t * 57 + 2.1);
    }
    return a;
  }

  /** Per frame, after the camera is placed: moves everything on. */
  update(dt: number, camera: THREE.PerspectiveCamera, heightPx: number) {
    this.clock += dt;
    if (this.age > 30) return;
    this.age += dt;
    const t = this.age;
    this.scale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    this.updatePuffs(dt);
    // shockwave: out past the blast radius in RING_T, thinning and fading
    const r = t / RING_T;
    this.ring.visible = r < 1;
    if (this.ring.visible) {
      this.ring.scale.setScalar(0.5 + BLAST_R * 1.6 * (1 - (1 - r) ** 2.2));
      this.ring.material.color.setRGB(3, 2.5, 2).multiplyScalar((1 - r) ** 1.3);
    }
    const g = Math.max(0, 1 - t / 1.4);
    this.glow.visible = g > 0;
    if (this.glow.visible) { this.glow.scale.setScalar(BLAST_R * (0.6 + 0.4 * Math.min(1, t * 6))); this.glow.material.color.setRGB(1.1, 0.5, 0.18).multiplyScalar(g * g * (0.85 + 0.15 * Math.sin(t * 40))); }
    const e = Math.max(0, 1 - t / SCORCH_GLOW_T);
    this.embers.visible = e > 0;
    if (this.embers.visible) this.embers.material.color.setRGB(2.2, 0.75, 0.18).multiplyScalar(e * e * (0.8 + 0.2 * Math.sin(t * 9)));
    // the light on the surroundings: the camera's flash light moved to the fireball, warm, wide, fading with a flicker
    if (t < LIGHT_T) {
      this.lit = true;
      const l = this.light, k = (1 - t / LIGHT_T) ** 2;
      camera.updateMatrixWorld();
      l.position.copy(camera.worldToLocal(this.v.set(this.at.x, this.at.y + 2.2, this.at.z)));
      l.distance = 28;
      l.color.setRGB(1, 0.55 + 0.3 * k, 0.25 + 0.3 * k);
      l.intensity = 280 * k * (0.85 + 0.15 * Math.sin(t * 50));
    } else if (this.lit) this.unlight();
    const w = whiteoutAt(Math.hypot(camera.position.x - this.at.x, camera.position.z - this.at.z), t) * (this.settings.reducedFlash ? 0.4 : 1);
    this.whiteout.material.opacity = w;
    this.whiteout.visible = w > 0.002;
  }

  private updatePuffs(dt: number) {
    if (!this.n) return;
    const P = this.pos.array as Float32Array, C = this.rgba.array as Float32Array, S = this.size.array as Float32Array, E = this.extra.array as Float32Array;
    const smooth = THREE.MathUtils.smoothstep;
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      const p = this.puffs[i]!;
      p.age += dt;
      const alive = p.age >= 0 && p.age < p.life;
      if (p.age < p.life) live++;
      if (!alive) { C[i * 4 + 3] = 0; S[i] = 0; continue; } // kept in place (draw order is emit order)
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.bounce && p.y < this.floor + 0.03) { p.y = this.floor + 0.03; p.vy = Math.abs(p.vy) * 0.3; p.vx *= 0.5; p.vz *= 0.5; }
      p.spin += p.spinV * dt;
      const t = p.age / p.life, cool = smooth(t, 0, p.cool);
      const a = p.a * (p.fadeIn ? Math.min(1, p.age / p.fadeIn) : 1) * (1 - smooth(t, p.fadeOut, 1));
      P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z;
      C[i * 4] = p.r0 + (p.r1 - p.r0) * cool; C[i * 4 + 1] = p.g0 + (p.g1 - p.g0) * cool; C[i * 4 + 2] = p.b0 + (p.b1 - p.b0) * cool; C[i * 4 + 3] = a;
      S[i] = p.s0 + (p.s1 - p.s0) * (1 - (1 - t) ** 3); // swells fast, then slowly
      E[i * 2] = p.spin; E[i * 2 + 1] = p.opaque;
    }
    for (const b of this.attrs) { b.clearUpdateRanges(); b.addUpdateRange(0, this.n * b.itemSize); b.needsUpdate = true; }
    this.pts.geometry.setDrawRange(0, this.n);
    if (!live) { this.n = 0; this.pts.visible = false; }
  }

  private unlight() {
    this.lit = false;
    this.light.intensity = 0; this.light.distance = 6; this.light.color.copy(COOL);
  }

  /** New round: the scorch and any smoke go. */
  reset() {
    this.age = 99; this.n = 0;
    this.pts.geometry.setDrawRange(0, 1);
    this.pts.visible = false;
    for (const o of [this.scorch, this.embers, this.ring, this.glow, this.whiteout]) o.visible = false;
    if (this.lit) this.unlight();
  }
}
