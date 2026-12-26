// Combat effects from fixed pools: tracers, muzzle flashes, sparks, dust, bullet marks, and the look of abilities.
// Nothing here allocates per shot or per frame. Every material exists from the constructor on and sits in the scene
// (hidden), so Renderer.warm() compiles it with the rest: no shader is ever built mid-round.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HEROES, LANCE, TURRET, flightAt, rayBox, type AbilityKind, type Box, type Effect, type GameMap, type Player, type Vec } from "@tokkor/game";
import { FLIGHT_PROP, animateProp, propMesh, propWarmGroup, type PropLook } from "./props";
import { SUPPRESSED } from "./guns";
import type { Solid } from "./solid";
import type { Settings } from "@/lib/storage";

type Preset = Settings["preset"];
const CAPS: Record<Preset, { glow: number; dust: number; tracers: number; marks: number }> = {
  low: { glow: 160, dust: 48, tracers: 24, marks: 24 },
  medium: { glow: 384, dust: 160, tracers: 48, marks: 64 },
  high: { glow: 640, dust: 256, tracers: 64, marks: 128 },
};

// ---------- soft round particles (one draw call per pool) ----------

const POINT_VS = /* glsl */ `
attribute float size;
attribute vec4 rgba;
uniform float scale;
varying vec4 vRgba;
void main() {
  vRgba = rgba;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // GPUs clamp point size (often ~511 px): cap it ourselves and fade the very close ones instead of letting them shrink
  float px = size * scale / max(0.1, -mv.z);
  gl_PointSize = min(px, 480.0);
  vRgba.a *= clamp(2.0 - px / 480.0, 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const POINT_FS = /* glsl */ `
varying vec4 vRgba;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = max(0.0, 1.0 - dot(d, d) * 4.0);
  gl_FragColor = vec4(vRgba.rgb, vRgba.a * a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Sends only the live part of a pooled buffer to the GPU. */
function upload(a: THREE.BufferAttribute, count: number) {
  a.clearUpdateRanges();
  a.addUpdateRange(0, count * a.itemSize);
  a.needsUpdate = true;
}

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; r: number; g: number; b: number; a: number; grav: number; drag: number; fadeIn: number }

class Particles {
  readonly obj: THREE.Points;
  private ps: Particle[] = [];
  private n = 0;
  private pos: THREE.BufferAttribute;
  private rgba: THREE.BufferAttribute;
  private size: THREE.BufferAttribute;

  constructor(private cap: number, blending: THREE.Blending, scale: { value: number }) {
    for (let i = 0; i < cap; i++) this.ps.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0, grow: 0, r: 0, g: 0, b: 0, a: 0, grav: 0, drag: 0, fadeIn: 0 });
    const g = new THREE.BufferGeometry();
    const attr = (k: number) => new THREE.BufferAttribute(new Float32Array(cap * k), k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", (this.pos = attr(3)));
    g.setAttribute("rgba", (this.rgba = attr(4)));
    g.setAttribute("size", (this.size = attr(1)));
    g.setDrawRange(0, 1); // one zero-size, zero-alpha point so warm()'s render uploads the buffers; update() keeps it while empty
    const mat = new THREE.ShaderMaterial({ vertexShader: POINT_VS, fragmentShader: POINT_FS, uniforms: { scale }, transparent: true, depthWrite: false, blending });
    this.obj = new THREE.Points(g, mat);
    this.obj.frustumCulled = false;
    this.obj.visible = false;
    this.obj.renderOrder = 4;
  }

  /** `c` is linear RGB (THREE.Color); a full pool drops the newest particle. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: THREE.Color, a: number, grow = 0, grav = 0, drag = 0, fadeIn = 0) {
    if (this.n >= this.cap) return;
    const p = this.ps[this.n++]!;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.age = 0; p.life = life; p.size = size;
    p.r = c.r; p.g = c.g; p.b = c.b; p.a = a; p.grow = grow; p.grav = grav; p.drag = drag; p.fadeIn = fadeIn;
  }

  update(dt: number) {
    const ps = this.ps, P = this.pos.array as Float32Array, C = this.rgba.array as Float32Array, S = this.size.array as Float32Array;
    const had = this.n;
    let i = 0;
    while (i < this.n) {
      const p = ps[i]!;
      p.age += dt;
      if (p.age >= p.life) { ps[i] = ps[--this.n]!; ps[this.n] = p; continue; } // swap with the last live one
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.age / p.life, fade = (1 - t) * (p.fadeIn ? Math.min(1, p.age / p.fadeIn) : 1);
      P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z;
      C[i * 4] = p.r; C[i * 4 + 1] = p.g; C[i * 4 + 2] = p.b; C[i * 4 + 3] = p.a * fade;
      S[i] = p.size * (1 + p.grow * t);
      i++;
    }
    if (!had) return;
    upload(this.pos, this.n); upload(this.rgba, this.n); upload(this.size, this.n);
    this.obj.geometry.setDrawRange(0, this.n);
    this.obj.visible = this.n > 0;
  }

  clear() { this.n = 0; this.obj.geometry.setDrawRange(0, 0); this.obj.visible = false; }
}

// ---------- tracers: camera-facing ribbons, one draw call for all ----------

interface Tracer { fx: number; fy: number; fz: number; dx: number; dy: number; dz: number; dist: number; age: number; bright: number; talon: boolean }
const TRACER_SPEED = 320, TRACER_LEN = 4.5, BLADE_SPEED = 55;

class Tracers {
  readonly mesh: THREE.Mesh;
  private list: Tracer[] = [];
  private n = 0;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private s = new THREE.Vector3();
  private d = new THREE.Vector3();

  constructor(private cap: number) {
    for (let i = 0; i < cap; i++) this.list.push({ fx: 0, fy: 0, fz: 0, dx: 0, dy: 0, dz: 0, dist: 0, age: 0, bright: 1, talon: false });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", (this.pos = new THREE.BufferAttribute(new Float32Array(cap * 12), 3).setUsage(THREE.DynamicDrawUsage)));
    g.setAttribute("color", (this.col = new THREE.BufferAttribute(new Float32Array(cap * 16), 4).setUsage(THREE.DynamicDrawUsage)));
    const idx: number[] = [];
    for (let i = 0; i < cap; i++) { const v = i * 4; idx.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
    g.setIndex(idx);
    g.setDrawRange(0, 3); // one zero-area, zero-alpha triangle so warm()'s render uploads the buffers; update() keeps it while empty
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
  }

  add(from: THREE.Vector3, to: Vec, bright: number, talon = false) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, dist = Math.hypot(dx, dy, dz);
    if (dist < 0.5) return;
    if (this.n >= this.cap) this.n--; // full: the newest replaces the last slot
    const t = this.list[this.n++]!;
    t.fx = from.x; t.fy = from.y; t.fz = from.z; t.dx = dx / dist; t.dy = dy / dist; t.dz = dz / dist; t.dist = dist; t.age = 0; t.bright = bright; t.talon = talon;
  }

  update(dt: number, cam: THREE.Vector3) {
    const L = this.list, P = this.pos.array as Float32Array, C = this.col.array as Float32Array;
    const had = this.n;
    let i = 0;
    while (i < this.n) {
      const t = L[i]!;
      t.age += dt;
      const head = Math.min(t.dist, t.age * TRACER_SPEED), tail = Math.max(0, t.age * TRACER_SPEED - TRACER_LEN);
      if (tail >= t.dist) { L[i] = L[--this.n]!; L[this.n] = t; continue; }
      this.d.set(t.dx, t.dy, t.dz);
      this.a.set(t.fx + t.dx * tail, t.fy + t.dy * tail, t.fz + t.dz * tail);
      this.b.set(t.fx + t.dx * head, t.fy + t.dy * head, t.fz + t.dz * head);
      // the tail end is transparent; the head is hot
      this.end(i * 4, this.a, cam, 0, t.bright, P, C, t.talon);
      this.end(i * 4 + 2, this.b, cam, 1, t.bright, P, C, t.talon);
      i++;
    }
    if (!had) return;
    upload(this.pos, this.n * 4); upload(this.col, this.n * 4);
    this.mesh.geometry.setDrawRange(0, this.n * 6);
    this.mesh.visible = this.n > 0;
  }

  /** Two vertices across the ribbon at `p`, about 1.5 px wide at any distance. */
  private end(v: number, p: THREE.Vector3, cam: THREE.Vector3, alpha: number, bright: number, P: Float32Array, C: Float32Array, talon: boolean) {
    this.s.subVectors(p, cam);
    const w = (talon ? 2.5 : 1) * (0.008 + this.s.length() * 0.0011); // a blade reads thicker than a bullet
    this.s.cross(this.d).normalize().multiplyScalar(w);
    P[v * 3] = p.x - this.s.x; P[v * 3 + 1] = p.y - this.s.y; P[v * 3 + 2] = p.z - this.s.z;
    P[v * 3 + 3] = p.x + this.s.x; P[v * 3 + 4] = p.y + this.s.y; P[v * 3 + 5] = p.z + this.s.z;
    for (let k = 0; k < 2; k++) { const c = (v + k) * 4; C[c] = (talon ? 0.5 : 1.6) * bright; C[c + 1] = (talon ? 2 : 1.25) * bright; C[c + 2] = (talon ? 1.4 : 0.7) * bright; C[c + 3] = alpha * 0.9; }
  }

  clear() { this.n = 0; this.mesh.geometry.setDrawRange(0, 0); this.mesh.visible = false; }
}

// ---------- bullet marks: one instanced quad ----------

function radialTexture(stops: [number, string][], size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d")!, h = size / 2;
  const g = x.createRadialGradient(h, h, 0, h, h, h);
  for (const [at, col] of stops) g.addColorStop(at, col);
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Which surface a bullet stopped on, and its outward normal; null in the air or on an ability wall. */
/** What a surface is made of, the bullet-hole atlas's column: stone (brick, concrete, plaster, salt), wood, metal. */
export type Material = 0 | 1 | 2;
const STONE = 0, WOOD = 1, METAL = 2;
/** Per map (world.ts themes): what its floor, walls, low cover and high cover are made of. */
export const SURFACES: Record<string, Record<"floor" | "wall" | "low" | "high", Material>> = {
  kiln: { floor: STONE, wall: STONE, low: WOOD, high: METAL }, // concrete, brick, crates, corrugated sheds
  driftyard: { floor: STONE, wall: METAL, low: WOOD, high: METAL }, // asphalt, shipping containers, crates
  saltworks: { floor: STONE, wall: STONE, low: STONE, high: METAL }, // salt crust, plaster, salt blocks, brine tanks
};

/**
 * Bullet holes, one 128 px cell per material: stone a dark pit in a pale chipped crater with hairline cracks; wood a
 * pit with pale splinters torn outward; metal a small punched hole ringed with bright bare steel and a scorched halo.
 */
function holeAtlas() {
  const c = document.createElement("canvas");
  c.width = 384; c.height = 128;
  const x = c.getContext("2d")!;
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const disc = (cx: number, rad: number, stops: [number, string][]) => {
    const g = x.createRadialGradient(cx, 64, 0, cx, 64, rad);
    for (const [at, col] of stops) g.addColorStop(at, col);
    x.fillStyle = g; x.beginPath(); x.arc(cx, 64, rad, 0, Math.PI * 2); x.fill();
  };
  const rays = (cx: number, n: number, r0: number, r1: number, w: number, col: string) => {
    x.strokeStyle = col; x.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.6, l = r0 + r() * (r1 - r0);
      x.lineWidth = w * (0.5 + r());
      x.beginPath(); x.moveTo(cx + Math.cos(a) * 8, 64 + Math.sin(a) * 8); x.lineTo(cx + Math.cos(a) * l, 64 + Math.sin(a) * l); x.stroke();
    }
  };
  // stone
  x.fillStyle = "rgba(190,182,170,0.55)"; x.beginPath(); // the chipped crater: a jagged ring
  for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI * 2, l = 26 + r() * 14; x.lineTo(64 + Math.cos(a) * l, 64 + Math.sin(a) * l); }
  x.fill();
  rays(64, 6, 34, 58, 1.6, "rgba(30,26,22,0.6)");
  disc(64, 24, [[0, "rgba(4,3,2,1)"], [0.6, "rgba(14,12,10,0.92)"], [1, "rgba(40,34,28,0)"]]);
  // wood
  disc(192, 46, [[0, "rgba(40,26,14,0.5)"], [1, "rgba(40,26,14,0)"]]);
  rays(192, 11, 26, 58, 4, "rgba(236,200,146,0.95)");
  disc(192, 21, [[0, "rgba(4,2,1,1)"], [0.7, "rgba(16,10,5,0.92)"], [1, "rgba(30,18,8,0)"]]);
  // metal
  disc(320, 52, [[0, "rgba(20,18,16,0.55)"], [0.5, "rgba(30,26,22,0.25)"], [1, "rgba(30,26,22,0)"]]);
  disc(320, 28, [[0, "rgba(245,247,250,1)"], [0.7, "rgba(200,204,210,0.9)"], [1, "rgba(140,144,150,0)"]]);
  disc(320, 14, [[0, "rgba(2,2,2,1)"], [0.8, "rgba(8,8,8,0.97)"], [1, "rgba(30,30,30,0)"]]);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function surfaceAt(map: GameMap, p: Vec, n: THREE.Vector3): "floor" | "wall" | "low" | "high" | null {
  if (p.y < 0.03) { n.set(0, 1, 0); return "floor"; }
  const E = 0.06;
  let best = E, kind: "wall" | "low" | "high" | null = null;
  for (const b of map.boxes) {
    if (b.kind === "ability") continue;
    if (p.x < b.min[0] - E || p.x > b.max[0] + E || p.y > b.max[1] + E || p.z < b.min[2] - E || p.z > b.max[2] + E) continue;
    const k = b.kind as "wall" | "low" | "high";
    let d = Math.abs(p.x - b.min[0]);
    if (d < best) { best = d; kind = k; n.set(-1, 0, 0); }
    if ((d = Math.abs(p.x - b.max[0])) < best) { best = d; kind = k; n.set(1, 0, 0); }
    if ((d = Math.abs(p.y - b.max[1])) < best) { best = d; kind = k; n.set(0, 1, 0); }
    if ((d = Math.abs(p.z - b.min[2])) < best) { best = d; kind = k; n.set(0, 0, -1); }
    if ((d = Math.abs(p.z - b.max[2])) < best) { best = d; kind = k; n.set(0, 0, 1); }
  }
  return kind;
}

// ---------- pulses: pooled rings, shells and scorch marks that grow and fade ----------

interface Pulse { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; age: number; life: number; r0: number; r1: number; a: number; hold: number; sy: number }

/** A fixed pool of meshes that each grow r0 → r1 (ease out) and fade over `life`; the oldest is reused when full. */
class Pulses {
  private list: Pulse[] = [];
  private i = 0;
  constructor(n: number, geo: THREE.BufferGeometry, base: THREE.MeshBasicMaterial, parent: THREE.Object3D) {
    for (let k = 0; k < n; k++) {
      const mat = base.clone(), m = new THREE.Mesh(geo, mat); // clones share the base's program
      m.visible = false;
      m.renderOrder = 3;
      parent.add(m);
      this.list.push({ m, mat, age: 0, life: 1, r0: 0, r1: 1, a: 1, hold: 0, sy: 1 });
    }
  }
  /** `hold`: the share of its life it stays at full opacity (scorch marks linger, then fade). `sy`: height scale (flat-ish shells). */
  fire(x: number, y: number, z: number, r0: number, r1: number, life: number, c: THREE.Color, a: number, hold = 0, sy = 1) {
    const p = this.list[this.i++ % this.list.length]!;
    p.m.position.set(x, y, z);
    p.mat.color.copy(c);
    p.age = 0; p.life = life; p.r0 = r0; p.r1 = r1; p.a = a; p.hold = hold; p.sy = sy;
    p.m.visible = true;
    this.size(p, 0);
  }
  private size(p: Pulse, k: number) {
    const r = Math.max(0.001, p.r0 + (p.r1 - p.r0) * (1 - (1 - k) ** 3));
    p.m.scale.set(r, r * p.sy, r);
    p.mat.opacity = p.a * (k < p.hold ? 1 : (1 - k) / (1 - p.hold));
  }
  update(dt: number) {
    for (const p of this.list) {
      if (!p.m.visible) continue;
      p.age += dt;
      if (p.age >= p.life) { p.m.visible = false; continue; }
      this.size(p, p.age / p.life);
    }
  }
  clear() { for (const p of this.list) p.m.visible = false; }
}

// ---------- abilities ----------

const Z = new THREE.Vector3(0, 0, 1);
const FL: Vec = { x: 0, y: 0, z: 0 };
/** Each ability kind's hero colour (a kind belongs to one hero). */
const KIND_HEX = {} as Record<AbilityKind, string>;
for (const h of HEROES) for (const k of ["C", "Q", "E", "X"] as const) KIND_HEX[h.abilities[k].kind] = h.color;
/** Spin of a thrown prop, rad/s. */
const SPIN: Partial<Record<PropLook, number>> = { shard: 22, ironBall: 9, clayPot: 7, capsule: 14, orb: 4, lantern: 0, turret: 6, anvil: 5, seeds: 10, moth: 0 };

/** What a body shows this frame: render.ts fills it from a Player, the lobby demo by hand. */
export interface Aura {
  x: number; y: number; z: number; yaw: number; // feet, facing (forward = -sin yaw, -cos yaw)
  haste: boolean; furnace: boolean; healing: boolean; shield: number; // shield 0..1 (how much is left)
  exposed: boolean; concussed: boolean; detained: boolean; tethered: boolean; mired: boolean; pulled: boolean; dash: boolean;
}
/** Fills `a` with `p`'s statuses at `now` (not its position); false when it has none to show. */
export function auraOf(p: Player, now: number, a: Aura): boolean {
  const b = p.buffs;
  a.haste = b.haste > now; a.furnace = b.furnace > now; a.healing = b.healUntil > now; a.dash = b.dash > now;
  a.shield = b.overshield > 0 && b.overshieldUntil > now ? Math.min(1, b.overshield / 50) : 0;
  a.exposed = b.exposed > now; a.concussed = b.concussed > now; a.detained = b.detained > now;
  a.tethered = b.tethered > now; a.mired = b.mired > now; a.pulled = b.pulled > now;
  return p.alive && (a.haste || a.furnace || a.healing || a.dash || a.shield > 0 || a.exposed || a.concussed || a.detained || a.tethered || a.mired || a.pulled);
}
/** Casts with no thrown object or placed effect: Fx.castFx marks the moment they go off. */
export const CAST_FX = new Set<AbilityKind>(["launch", "dash", "haste", "furnace", "heal", "shield", "wall", "talons", "lance"]);
export const noAura = (): Aura => ({ x: 0, y: 0, z: 0, yaw: 0, haste: false, furnace: false, healing: false, shield: 0, exposed: false, concussed: false, detained: false, tethered: false, mired: false, pulled: false, dash: false });

interface Holder {
  body?: THREE.Object3D; // the area look (disc, cloud, wall, dome)
  edge?: THREE.Mesh; // the area's boundary ring: where it reaches, at a glance
  prop?: THREE.Object3D; // what flew, and devices that stay (moth, lantern, turret, anvil)
  bomblets?: THREE.Object3D[];
  beam?: THREE.Mesh; // Solar Lance beam, Rivet wire
  beam2?: THREE.Mesh; // Rivet: the wire's far half once it's wrapped round a body
  bar?: THREE.Group; // a Sentry's health bar (back and fill), shown once it's hurt
  hp?: number; // the hp last drawn: a drop throws sparks
  own: THREE.Material[]; // per-effect material copies (opacity animated), disposed with the holder
  landed: boolean;
  last: THREE.Vector3; // the prop's last world position (moth heading)
  seen: number;
}

type Look = { geo: THREE.BufferGeometry; mat: THREE.Material };
type LookName = "smoke" | "wall" | "slow" | "fire" | "heal" | "swirl" | "bramble" | "spikes" | "edge" | "glowDisc" | "beam" | "wire" | "rivet" | "shade" | "bar";

export class Fx {
  readonly group = new THREE.Group();
  private scale = { value: 400 };
  private time = { value: 0 };
  readonly glow: Particles; // readonly, not private: the agent-select ability preview emits into these pools too
  readonly dust: Particles;
  private tracers: Tracers;
  private marks: THREE.InstancedMesh;
  private markN = 0;
  private surfaces: Record<"floor" | "wall" | "low" | "high", Material>;
  private flashedAt: Record<string, number> = {};
  readonly effects = new Map<number, THREE.Group>(); // effect id → holder
  private frameN = 0;
  private looks: Record<LookName, Look>;
  private rings: Pulses; // floor rings: shockwaves, splashes, pulses
  private wide: Pulses; // the same, thin, for big radii (a 15 m ping): a band 14% of the radius would be metres wide
  private shells: Pulses; // bubbles of light: blasts, pops
  private scorch: Pulses; // burn marks left by blasts
  private bubbles: THREE.Mesh[] = []; // Graft shields, one per body slot
  /** Thrown props and devices drawn this much bigger than life: a 7 cm grenade is a dot at 15 m (the lobby demo's camera is further still). */
  propScale = 1.6;
  private ghost = new THREE.Group(); // placement preview: where an aimed ability will go
  private ghostBox: THREE.Mesh;
  private ghostEdges: THREE.LineSegments;
  private ghostRing: THREE.Mesh;
  private ghostDot: THREE.Mesh;
  private bubbleSeen: number[] = [];
  /** Talon Fan blades in flight (spinning end over end, a green trail) and stuck where they missed: a fixed pool. */
  private blades: { o: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; age: number; dur: number; hit: boolean; stuck: number }[] = [];
  private bladeN = 0;
  private camQ = new THREE.Quaternion(); // the last camera's facing: health bars turn to it
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private n = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private c = new THREE.Color();
  private k = new THREE.Color();

  constructor(scene: THREE.Scene, private map: GameMap, preset: Preset) {
    const cap = CAPS[preset];
    this.glow = new Particles(cap.glow, THREE.AdditiveBlending, this.scale);
    this.dust = new Particles(cap.dust, THREE.NormalBlending, this.scale);
    this.tracers = new Tracers(cap.tracers);
    // bullet holes: one draw call for every material, each instance picking its atlas column (`cell`)
    const holeGeo = new THREE.PlaneGeometry(1, 1);
    holeGeo.setAttribute("cell", new THREE.InstancedBufferAttribute(new Float32Array(cap.marks), 1));
    const holeMat = new THREE.MeshBasicMaterial({ map: holeAtlas(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    holeMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float cell;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv.x = (vMapUv.x + cell) / 3.0;");
    };
    this.marks = new THREE.InstancedMesh(holeGeo, holeMat, cap.marks);
    this.surfaces = SURFACES[map.id] ?? SURFACES.kiln!;
    this.marks.count = 0;
    this.marks.frustumCulled = false;
    this.marks.visible = false;

    const disc = radialTexture([[0, "rgba(255,255,255,0.22)"], [0.72, "rgba(255,255,255,0.32)"], [0.9, "rgba(255,255,255,0.95)"], [0.97, "rgba(255,255,255,0.6)"], [1, "rgba(255,255,255,0)"]], 128);
    const fireTex = radialTexture([[0, "rgba(255,240,200,1)"], [0.35, "rgba(255,150,60,0.85)"], [0.8, "rgba(200,60,20,0.45)"], [1, "rgba(120,30,10,0)"]], 128);
    const soft = radialTexture([[0, "rgba(255,255,255,0.75)"], [0.55, "rgba(255,255,255,0.3)"], [0.88, "rgba(255,255,255,0.55)"], [1, "rgba(255,255,255,0)"]], 128);
    const burn = radialTexture([[0, "rgba(6,5,4,0.92)"], [0.45, "rgba(14,11,8,0.7)"], [0.8, "rgba(24,18,12,0.3)"], [1, "rgba(24,18,12,0)"]], 128);
    const flat = (map: THREE.Texture, color: string, opacity: number, blending: THREE.Blending = THREE.NormalBlending) =>
      new THREE.MeshBasicMaterial({ map, color, opacity, transparent: true, depthWrite: false, blending, polygonOffset: true, polygonOffsetFactor: -2 });
    const glowMat = (color: string, opacity: number, side: THREE.Side = THREE.FrontSide) =>
      new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side, polygonOffset: true, polygonOffsetFactor: -2 });
    const circle = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
    const tube = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2); // along z, length 1, centred
    const steel = new THREE.MeshStandardMaterial({ color: "#c9d2dc", emissive: "#5a6470", emissiveIntensity: 0.6, roughness: 0.35, metalness: 0.8 });
    this.looks = {
      smoke: { geo: new THREE.IcosahedronGeometry(1, 4), mat: smokeMaterial(this.time) },
      wall: { geo: new THREE.BoxGeometry(1, 1, 1), mat: wallMaterial(this.time) },
      slow: { geo: circle, mat: flat(disc, "#c9c7f5", 0.5) }, // a rain puddle: pale violet water
      fire: { geo: circle, mat: flat(fireTex, "#ffffff", 0.9, THREE.AdditiveBlending) },
      heal: { geo: new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat: glowMat("#7be36b", 0.16, THREE.DoubleSide) },
      swirl: { geo: circle, mat: flat(spiralTexture(), "#a9a6ff", 0.8, THREE.AdditiveBlending) },
      bramble: { geo: circle, mat: flat(brambleTexture(), "#ffffff", 0.95) },
      spikes: { geo: spikesGeometry(), mat: new THREE.MeshStandardMaterial({ color: "#3f6b2a", emissive: "#1d4a12", emissiveIntensity: 0.5, roughness: 0.8 }) },
      edge: { geo: new THREE.RingGeometry(0.95, 1, 96).rotateX(-Math.PI / 2), mat: glowMat("#ffffff", 0.5, THREE.DoubleSide) },
      glowDisc: { geo: circle, mat: flat(soft, "#ffffff", 0.6, THREE.AdditiveBlending) },
      beam: { geo: tube, mat: glowMat("#ffe9a0", 0.9, THREE.DoubleSide) },
      wire: { geo: tube, mat: steel },
      rivet: { geo: new THREE.SphereGeometry(0.05, 10, 8), mat: steel },
      shade: { geo: new THREE.CylinderGeometry(0.42, 0.3, 1.8, 20, 1, true).translate(0, 0.9, 0), mat: glowMat("#8f8cff", 0.3, THREE.DoubleSide) },
      bar: { geo: new THREE.PlaneGeometry(1, 1), mat: new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, fog: false }) }, // a device's health bar (normal blend: a dark back must show)
    };
    const ringBase = glowMat("#ffffff", 1, THREE.DoubleSide), shellBase = glowMat("#ffffff", 1), scorchBase = flat(burn, "#ffffff", 1);
    this.rings = new Pulses(preset === "low" ? 12 : 24, new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), ringBase, this.group);
    this.wide = new Pulses(6, new THREE.RingGeometry(0.975, 1, 128).rotateX(-Math.PI / 2), ringBase, this.group);
    this.shells = new Pulses(8, new THREE.SphereGeometry(1, 24, 14), shellBase, this.group);
    this.scorch = new Pulses(8, circle, scorchBase, this.group);
    const bubbleBase = glowMat("#9be88a", 0.14, THREE.DoubleSide), bubbleGeo = new THREE.SphereGeometry(1, 28, 16);
    for (let i = 0; i < 8; i++) { const b = new THREE.Mesh(bubbleGeo, bubbleBase.clone()); b.visible = false; b.renderOrder = 3; this.group.add(b); this.bubbles.push(b); this.bubbleSeen.push(0); }
    // the placement ghost: a see-through box with bright edges (walls), or a ring and a dot (aimed areas, devices)
    const ghostMat = glowMat("#7dffcf", 0.18, THREE.DoubleSide), cube = new THREE.BoxGeometry(1, 1, 1);
    this.ghostBox = new THREE.Mesh(cube, ghostMat);
    this.ghostEdges = new THREE.LineSegments(new THREE.EdgesGeometry(cube), new THREE.LineBasicMaterial({ color: "#7dffcf", transparent: true, opacity: 0.9, depthWrite: false }));
    this.ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2), ghostMat.clone());
    this.ghostDot = new THREE.Mesh(circle, ghostMat.clone());
    for (const o of [this.ghostBox, this.ghostEdges, this.ghostRing, this.ghostDot]) { o.renderOrder = 7; o.frustumCulled = false; this.ghost.add(o); }
    this.ghost.visible = false;
    this.group.add(this.ghost);
    // one hidden copy of each look and prop, so warm() compiles them all before play
    const proto = new THREE.Group();
    // and draws them (not culled under the floor), uploading their geometry and textures before play too
    proto.add(new THREE.LineSegments(this.ghostEdges.geometry, this.ghostEdges.material));
    for (const l of [...Object.values(this.looks), { geo: circle, mat: ghostMat }, { geo: circle, mat: ringBase }, { geo: circle, mat: shellBase }, { geo: circle, mat: scorchBase }, { geo: circle, mat: bubbleBase }]) {
      const o = new THREE.Mesh(l.geo, l.mat); o.frustumCulled = false; proto.add(o);
    }
    proto.add(propWarmGroup());
    for (let i = 0; i < 8; i++) { // Talon Fan blades: the fan never has more than 5 out, plus a few stuck in walls
      const o = propMesh("blade");
      o.scale.setScalar(1.4); o.visible = false; o.frustumCulled = false;
      this.group.add(o);
      this.blades.push({ o, from: new THREE.Vector3(), to: new THREE.Vector3(), age: 0, dur: 1, hit: false, stuck: 0 });
    }
    proto.traverse((o) => { o.frustumCulled = false; });
    proto.visible = false;
    proto.position.y = -50;
    this.group.add(proto, this.glow.obj, this.dust.obj, this.tracers.mesh, this.marks);
    scene.add(this.group);
  }

  /** A shot from `from` to `to`: tracer, muzzle flash (once per shooter per step), and sparks, dust and a mark on a miss. Talon Fan blades fly green, with no muzzle. */
  shot(from: THREE.Vector3, e: { id: string; weapon: string; from: Vec; to: Vec; hit: boolean }, own: boolean, now: number) {
    const { to, hit, weapon, id: shooter } = e;
    const talon = weapon === "talons";
    if (talon) { this.throwBlade(from, to, hit); return; }
    // marks lie on the bullet's own line, from the eye: the muzzle's crosses cover the bullet cleared
    this.tracers.add(from, this.impact(e.from, to, hit, false), own ? 0.7 : 1, talon);
    if (this.flashedAt[shooter] !== now) {
      this.flashedAt[shooter] = now;
      const can = SUPPRESSED.has(weapon) ? 0.3 : 1; // a suppressor all but hides the flash
      this.glow.emit(from.x, from.y, from.z, 0, 0, 0, 0.05, (own ? 0.22 : 0.45) * can, this.c.setRGB(3, 1.9, 0.8), 1);
    }
  }

  /** Where a shot ends: blood-red sparks on a body; sparks, dust and a mark on a surface. A bullet that went through
   *  cover first (rules: traceBullet) leaves its entry hole and a puff there too. Returns where it was seen to land. */
  private impact(from: Vec, to: Vec, hit: boolean, talon: boolean): Vec {
    const n = this.n, c = this.c;
    if (!talon) this.entry(from, to);
    if (hit) {
      // out of the wound, back towards the shooter; a dark puff hangs where the bullet struck
      n.set(from.x - to.x, from.y - to.y, from.z - to.z).normalize();
      for (let i = 0; i < 9; i++) { const s = 1 + Math.random() * 2.2; this.glow.emit(to.x, to.y, to.z, n.x * s + rnd(1.3), n.y * s + rnd(1.3) + 0.8, n.z * s + rnd(1.3), 0.14 + Math.random() * 0.12, 0.045, c.setRGB(2.4, 0.35, 0.25), 1, 0, 9); }
      this.dust.emit(to.x + n.x * 0.04, to.y + n.y * 0.04, to.z + n.z * 0.04, n.x * 0.4, 0.15, n.z * 0.4, 0.35, 0.14, c.setRGB(0.4, 0.03, 0.03), 0.6, 1.4, 0, 3, 0.04);
      if (talon) for (let i = 0; i < 6; i++) this.glow.emit(to.x, to.y, to.z, rnd(3), rnd(3) + 1, rnd(3), 0.18, 0.04, c.setRGB(0.6, 2.6, 1.7), 1, 0, 6);
      return to;
    }
    const kind = surfaceAt(this.map, to, n) ?? this.inside(to);
    if (this.solid && kind) { // onto the drawn surface: a shop's front stands out from its box, online a rickshaw's box is thicker than the rickshaw
      const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1, d = { x: (to.x - from.x) / len, y: (to.y - from.y) / len, z: (to.z - from.z) / len };
      const t = this.solid.cast(from, d, Math.max(0, len - 0.6), kind === "floor" ? len : len + 2.5);
      if (t !== null) { n.copy(this.solid.normal); to = { x: from.x + d.x * t, y: from.y + d.y * t, z: from.z + d.z * t }; }
      else if (kind === "wall") { // between the railings' bars: on to whatever stands behind them, or away
        const far = this.solid.cast(from, d, len, len + 60), end = far ?? len + 60;
        to = { x: from.x + d.x * end, y: from.y + d.y * end, z: from.z + d.z * end };
        if (far === null) return to;
        n.copy(this.solid.normal);
      }
    }
    if (!kind) { n.set(-(to.x - from.x), -(to.y - from.y), -(to.z - from.z)).normalize(); }
    const mat = kind ? this.surfaces[kind] : STONE;
    // metal throws a shower of sparks, stone a few, wood none (it splinters)
    const sparks = talon ? 4 : !kind ? 2 : mat === METAL ? 7 : mat === STONE ? 2 : 0;
    for (let i = 0; i < sparks; i++) {
      const s = 2.5 + Math.random() * 3.5;
      if (talon) c.setRGB(0.6, 2.4, 1.6); else c.setRGB(2.4, 1.5, 0.6);
      this.glow.emit(to.x, to.y, to.z, (n.x + rnd(0.9)) * s, (n.y + rnd(0.9)) * s + 0.5, (n.z + rnd(0.9)) * s, 0.12 + Math.random() * 0.15, 0.035, c, 1, 0, 9, 2);
    }
    if (kind) {
      // a puff in the surface's colour: brick dust on Kiln's walls, sawdust, grey grit off steel, pale stone dust
      if (mat === WOOD) c.setRGB(0.46, 0.33, 0.19); else if (mat === METAL) c.setRGB(0.35, 0.36, 0.36); else if (kind === "wall" && this.map.id === "kiln") c.setRGB(0.42, 0.25, 0.18); else c.setRGB(0.44, 0.42, 0.38);
      for (let i = 0; i < (mat === METAL ? 1 : mat === STONE ? 3 : 2); i++) {
        const s = 0.4 + Math.random() * 0.5;
        this.dust.emit(to.x + n.x * 0.1, to.y + n.y * 0.1, to.z + n.z * 0.1, (n.x + rnd(0.5)) * s, (n.y + rnd(0.5)) * s + 0.25, (n.z + rnd(0.5)) * s, 0.6 + Math.random() * 0.4, mat === STONE ? 0.22 : 0.16, c, 0.55, 1.6, 0, 3, 0.04);
      }
      if (mat === WOOD) for (let i = 0; i < 4; i++) { // splinters: small pale chips thrown out that fall
        const s = 1.5 + Math.random() * 2;
        this.dust.emit(to.x + n.x * 0.03, to.y + n.y * 0.03, to.z + n.z * 0.03, (n.x + rnd(0.8)) * s, (n.y + rnd(0.8)) * s + 1, (n.z + rnd(0.8)) * s, 0.5 + Math.random() * 0.3, 0.025, c.setRGB(0.8, 0.64, 0.42), 1, 0, 9.8, 1);
      }
      this.mark(to, n, mat);
    }
    return to;
  }

  /** A map model's drawn shape, when it has one (Renderer.warm). */
  solid: Solid | null = null;
  /** The kind of cover whose box holds `p`: a bullet that landed on something drawn inside it. */
  private inside(p: Vec) {
    const b = this.solid && this.map.boxes.find((b) => p.x > b.min[0] && p.x < b.max[0] && p.y < b.max[1] && p.z > b.min[2] && p.z < b.max[2]);
    return b && b.kind !== "ability" ? b.kind : null;
  }

  /** The first cover a shot crossed short of where it ended: its hole and a puff of the cover's material. */
  private entry(from: Vec, to: Vec) {
    const d = this.v.set(to.x - from.x, to.y - from.y, to.z - from.z), len = d.length();
    if (len < 0.1) return;
    d.divideScalar(len);
    let best = len - 0.08, box: Box | null = null;
    for (const b of this.map.boxes) { if (b.kind === "ability") continue; let t = rayBox(from, d, b); if (this.solid && t < best) t = this.solid.meets(b, from, d, t) ?? Infinity; if (t > 0.05 && t < best) { best = t; box = b; } }
    if (!box) return;
    const p = { x: from.x + d.x * best, y: from.y + d.y * best, z: from.z + d.z * best }, n = this.n;
    const kind = surfaceAt(this.map, p, n) ?? this.inside(p);
    if (!kind) return;
    if (this.solid?.meets(box, from, d, rayBox(from, d, box)) != null) n.copy(this.solid.normal);
    const mat = this.surfaces[kind];
    this.c.setRGB(mat === WOOD ? 0.46 : mat === METAL ? 0.35 : 0.44, mat === WOOD ? 0.33 : mat === METAL ? 0.36 : 0.42, mat === WOOD ? 0.19 : mat === METAL ? 0.36 : 0.38);
    this.dust.emit(p.x + n.x * 0.1, p.y + n.y * 0.1, p.z + n.z * 0.1, n.x * 0.5, n.y * 0.5 + 0.25, n.z * 0.5, 0.7, 0.18, this.c, 0.5, 1.6, 0, 3, 0.04);
    this.mark(p, n, mat);
  }

  /** A Talon Fan blade: flies from the hand at BLADE_SPEED spinning end over end, a green streak behind; on a miss it
   *  sticks in the surface, quivering, then fades. The hit itself lands when the blade does. */
  private throwBlade(from: THREE.Vector3, to: Vec, hit: boolean) {
    const b = this.blades[this.bladeN++ % this.blades.length]!;
    b.from.copy(from); b.to.set(to.x, to.y, to.z);
    b.age = 0; b.dur = Math.max(0.04, b.from.distanceTo(b.to) / BLADE_SPEED); b.hit = hit; b.stuck = 0;
    b.o.visible = true;
  }

  private updateBlades(dt: number) {
    const g = this.glow, c = this.c;
    for (const b of this.blades) {
      if (!b.o.visible) continue;
      b.age += dt;
      if (b.stuck > 0) { // in the wall: a quiver, then gone
        b.stuck -= dt;
        b.o.rotation.z = Math.sin(b.age * 60) * 0.12 * Math.max(0, b.stuck - 1.6);
        if (b.stuck <= 0) b.o.visible = false;
        continue;
      }
      const k = Math.min(1, b.age / b.dur);
      b.o.position.lerpVectors(b.from, b.to, k);
      b.o.lookAt(b.to);
      if (k < 1) {
        b.o.rotateX(b.age * 38); // end over end
        for (let i = 0; i < 3; i++) { const s = k - (i / 3) * Math.min(k, 1.5 / Math.max(1, b.dur * BLADE_SPEED)); this.v.lerpVectors(b.from, b.to, Math.max(0, s)); g.emit(this.v.x, this.v.y, this.v.z, 0, 0, 0, 0.16, 0.05, c.setRGB(0.5, 2.6, 1.6), 0.9); }
        continue;
      }
      this.impact(b.from, b.to, b.hit, true);
      if (b.hit || !surfaceAt(this.map, b.to, this.n)) { b.o.visible = false; continue; }
      b.o.position.set(b.to.x, b.to.y, b.to.z).addScaledVector(this.n, 0.06); // the tip in, the grip out
      b.stuck = 2;
    }
  }

  private mark(p: Vec, n: THREE.Vector3, mat: Material) {
    const i = this.markN++ % this.marks.instanceMatrix.count;
    const cell = this.marks.geometry.getAttribute("cell") as THREE.InstancedBufferAttribute;
    cell.setX(i, mat); cell.needsUpdate = true;
    this.q.setFromUnitVectors(Z, n);
    this.q2.setFromAxisAngle(Z, Math.random() * Math.PI * 2);
    this.q.multiply(this.q2);
    const s = (mat === METAL ? 0.1 : mat === WOOD ? 0.13 : 0.14) * (0.85 + Math.random() * 0.3);
    this.m4.compose(this.v.set(p.x + n.x * 0.004, p.y + n.y * 0.004, p.z + n.z * 0.004), this.q, this.sc.set(s, s, s));
    this.marks.setMatrixAt(i, this.m4);
    this.marks.instanceMatrix.needsUpdate = true;
    this.marks.count = Math.min(this.markN, this.marks.instanceMatrix.count);
    this.marks.visible = true;
  }

  /** A flash grenade going off: a white bloom, a ring of light and a spray of glints. */
  flash(p: Vec) {
    const c = this.c;
    this.glow.emit(p.x, p.y, p.z, 0, 0, 0, 0.3, 4.5, c.setRGB(3, 3, 3.2), 1, 0.6);
    this.glow.emit(p.x, p.y, p.z, 0, 0, 0, 0.12, 1.6, c.setRGB(3, 3.4, 3.2), 1, 1.5);
    this.shells.fire(p.x, p.y, p.z, 0.1, 2.6, 0.25, c.setRGB(1.6, 1.9, 1.8), 0.5);
    for (let i = 0; i < 18; i++) this.glow.emit(p.x, p.y, p.z, rnd(9), rnd(9), rnd(9), 0.25 + Math.random() * 0.2, 0.06, c.setRGB(2.2, 2.8, 2.6), 1, 0, 0, 3);
  }

  /** The Charge detonating. */
  explode(p: Vec) {
    const c = this.c;
    for (let i = 0; i < 3; i++) this.glow.emit(p.x + rnd(1), 1 + i, p.z + rnd(1), 0, 1.5, 0, 0.7 + i * 0.15, 9 - i * 2, c.setRGB(3, 1.4, 0.45), 1, 0.8);
    for (let i = 0; i < 48; i++) {
      const s = 7 + Math.random() * 12;
      this.glow.emit(p.x, 1, p.z, rnd(1) * s, (0.4 + Math.random()) * s * 0.7, rnd(1) * s, 0.8 + Math.random() * 0.9, 0.22, c.setRGB(2.6, 1.1, 0.35), 1, 0, 9, 0.6);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, s = 5 + Math.random() * 3;
      this.dust.emit(p.x, 0.8, p.z, Math.cos(a) * s, 0.6 + Math.random(), Math.sin(a) * s, 2.2 + Math.random(), 3, c.setRGB(0.46, 0.42, 0.37), 0.45, 1.5, 0, 1.6, 0.1);
    }
  }

  /** A floor ring growing r0 → r1: thin when it gets big. */
  private ring(x: number, y: number, z: number, r0: number, r1: number, life: number, c: THREE.Color, a: number, hold = 0, sy = 1) {
    (Math.max(r0, r1) > 5 ? this.wide : this.rings).fire(x, y, z, r0, r1, life, c, a, hold, sy);
  }

  /** A grenade-type blast of radius `r` on the floor at y: flash, fireball, sparks, smoke, a shockwave ring, a scorch mark. */
  blast(x: number, y: number, z: number, r: number, big: boolean) {
    const c = this.c, g = this.glow, d = this.dust;
    g.emit(x, y + 0.5, z, 0, 0, 0, 0.16, r * 1.3, c.setRGB(3, 2.6, 1.8), 1, 0.4);
    for (let i = 0; i < (big ? 4 : 2); i++) g.emit(x + rnd(r * 0.15), y + 0.3 + i * 0.25, z + rnd(r * 0.15), rnd(0.3), 1 + i * 0.4, rnd(0.3), 0.45 + i * 0.12, r * (0.75 - i * 0.12), c.setRGB(3, 1.25, 0.35), 1, 0.7, 0, 0, 0.02);
    for (let i = 0; i < (big ? 34 : 12); i++) {
      const s = (big ? 6 : 4) + Math.random() * (big ? 9 : 5);
      g.emit(x, y + 0.3, z, rnd(1) * s, (0.3 + Math.random()) * s * 0.75, rnd(1) * s, 0.4 + Math.random() * 0.6, 0.045, c.setRGB(3, 1.5, 0.45), 1, 0, 11, 0.8);
    }
    for (let i = 0; i < (big ? 9 : 4); i++) {
      d.emit(x + rnd(r * 0.25), y + 0.3 + Math.random() * 0.5, z + rnd(r * 0.25), rnd(1.4), 0.8 + Math.random() * 0.8, rnd(1.4), 1.6 + Math.random() * 1.2, r * 0.32, c.setRGB(0.24, 0.22, 0.21), 0.65, 1.6, -0.35, 1.4, 0.06);
    }
    for (let i = 0; i < (big ? 12 : 6); i++) { // dust skirting out along the floor
      const a = (i / (big ? 12 : 6)) * Math.PI * 2, s = r * (1.1 + Math.random() * 0.4);
      d.emit(x, y + 0.15, z, Math.cos(a) * s, 0.2, Math.sin(a) * s, 0.9 + Math.random() * 0.5, r * 0.22, c.setRGB(0.45, 0.41, 0.36), 0.5, 1.8, 0, 2.6, 0.04);
    }
    this.ring(x, y + 0.05, z, r * 0.15, r, 0.42, c.setRGB(2.8, 1.4, 0.5), 0.95);
    if (big) this.ring(x, y + 0.06, z, r * 0.1, r * 0.75, 0.7, c.setRGB(1.2, 0.6, 0.25), 0.6);
    this.shells.fire(x, y + 0.2, z, r * 0.12, r * 0.7, big ? 0.28 : 0.2, c.setRGB(2, 1.1, 0.45), 0.55, 0, 0.75);
    this.scorch.fire(x, y + 0.02, z, r * 0.5, r * 0.55, 8, c.setRGB(1, 1, 1), 0.9, 0.7);
  }

  /** A thrown ability touches down. */
  land(kind: AbilityKind, p: Vec, r: number) {
    const c = this.c, g = this.glow, d = this.dust, x = p.x, y = p.y, z = p.z, col = this.k.set(KIND_HEX[kind] ?? "#ffffff");
    for (let i = 0; i < 4; i++) d.emit(x, y + 0.08, z, rnd(1.2), 0.4 + Math.random() * 0.4, rnd(1.2), 0.6 + Math.random() * 0.4, 0.22, c.setRGB(0.42, 0.4, 0.36), 0.45, 1.5, 0, 3, 0.03);
    switch (kind) {
      case "fire": // the pot smashes and the oil catches
        for (let i = 0; i < 8; i++) d.emit(x, y + 0.1, z, rnd(3), 1.5 + Math.random() * 2, rnd(3), 0.5, 0.05, c.setRGB(0.45, 0.22, 0.12), 1, 0, 12);
        g.emit(x, y + 0.4, z, 0, 0.5, 0, 0.35, r * 0.9, c.setRGB(3, 1.3, 0.35), 1, 0.6);
        for (let i = 0; i < 22; i++) g.emit(x + rnd(0.3), y + 0.1, z + rnd(0.3), rnd(3), 2 + Math.random() * 3, rnd(3), 0.5 + Math.random() * 0.3, 0.09, c.setRGB(3, 1.2, 0.3), 1, 0, 4, 1.5);
        this.ring(x, y + 0.05, z, 0.3, r, 0.35, c.setRGB(2.6, 1.1, 0.3), 0.8);
        break;
      case "slow": // the capsule bursts into rain
        for (let i = 0; i < 20; i++) { const a = Math.random() * 6.283, s = 1.5 + Math.random() * 2.5; g.emit(x, y + 0.15, z, Math.cos(a) * s, 2 + Math.random() * 2.5, Math.sin(a) * s, 0.6, 0.035, c.setRGB(1.2, 1.2, 2.2), 1, 0, 14); }
        this.ring(x, y + 0.04, z, 0.2, r, 0.55, c.setRGB(1.1, 1.1, 2), 0.8);
        break;
      case "thorns": // seeds hit and sprout
        for (let i = 0; i < 16; i++) g.emit(x + rnd(r * 0.6), y + 0.05, z + rnd(r * 0.6), rnd(0.4), 1.5 + Math.random() * 1.5, rnd(0.4), 0.45, 0.05, c.setRGB(0.8, 2.4, 0.6), 1, 0, 3);
        for (let i = 0; i < 6; i++) d.emit(x + rnd(r * 0.5), y + 0.2, z + rnd(r * 0.5), rnd(0.8), 1, rnd(0.8), 0.9, 0.07, c.setRGB(0.25, 0.45, 0.15), 0.9, 0, 3);
        break;
      case "detain": // a heavy anvil lands: a thud that throws dust
        for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; d.emit(x, y + 0.15, z, Math.cos(a) * 3.5, 0.5, Math.sin(a) * 3.5, 1.1, 0.5, c.setRGB(0.4, 0.37, 0.33), 0.6, 1.4, 0, 2.5, 0.04); }
        this.ring(x, y + 0.04, z, 0.3, 2.4, 0.45, c.setRGB(1.6, 0.4, 0.35), 0.7);
        for (let i = 0; i < 10; i++) g.emit(x, y + 0.2, z, rnd(3), 1 + Math.random() * 2, rnd(3), 0.3, 0.04, c.setRGB(2.6, 1.8, 1), 1, 0, 10);
        break;
      case "turret": case "reveal": case "cluster": // a metal clank
        for (let i = 0; i < 8; i++) g.emit(x, y + 0.08, z, rnd(2.5), 0.8 + Math.random() * 1.5, rnd(2.5), 0.25, 0.03, c.setRGB(2.6, 2.2, 1.4), 1, 0, 10);
        break;
      default:
        for (let i = 0; i < 10; i++) g.emit(x, y + 0.1, z, rnd(1.8), 0.6 + Math.random() * 1.4, rnd(1.8), 0.45, 0.045, c.copy(col).multiplyScalar(2), 1, 0, 3);
        this.ring(x, y + 0.04, z, 0.15, Math.min(r, 1.6), 0.4, c.copy(col).multiplyScalar(1.6), 0.6);
    }
  }

  /** An effect's moment (the rules' `burst` event): a blast, a pulse, a beam firing, a trap snapping shut. */
  burst(kind: AbilityKind, p: Vec, radius: number, part = 0, to?: Vec) {
    const c = this.c, g = this.glow, x = p.x, y = p.y, z = p.z, col = this.k.set(KIND_HEX[kind] ?? "#ffffff");
    switch (kind) {
      case "cluster": this.blast(x, y, z, part ? Math.max(1.5, radius) : radius, !part); break;
      case "pull": // the whirlpool takes hold: a ring collapses inward
        this.ring(x, y + 0.05, z, radius * 1.15, 0.2, 0.5, c.setRGB(1.3, 1.2, 3), 0.9);
        this.shells.fire(x, y + 0.2, z, 0.2, 1.2, 0.3, c.setRGB(1, 0.9, 2.6), 0.4, 0, 0.5);
        break;
      case "concuss": // the sun goes off behind the wall
        g.emit(x, y + 1, z, 0, 0, 0, 0.22, radius * 1.4, c.setRGB(3, 2.8, 1.6), 1, 0.5);
        this.shells.fire(x, y + 0.9, z, 0.3, radius, 0.3, c.setRGB(2.4, 2.1, 0.8), 0.6);
        this.ring(x, y + 0.05, z, 0.3, radius * 1.2, 0.45, c.setRGB(2.6, 2.2, 0.6), 0.9);
        for (let i = 0; i < 26; i++) g.emit(x, y + 0.9, z, rnd(7), rnd(5), rnd(7), 0.35, 0.05, c.setRGB(3, 2.6, 1), 1, 0, 2, 2);
        break;
      case "reveal": // a sonar ping out to the lantern's reach
        this.ring(x, y + 0.06, z, 0.2, radius, 1.1, c.setRGB(2.4, 2.1, 0.5), 0.8);
        this.ring(x, y + 0.06, z, 0.1, Math.min(4, radius * 0.4), 0.7, c.setRGB(1.6, 1.4, 0.3), 0.5);
        g.emit(x, y + 0.15, z, 0, 0, 0, 0.3, 0.9, c.setRGB(3, 2.7, 1), 1, 0.8);
        break;
      case "lance": { // the beam fires: a cannon flash at the source and light flaking off along it
        g.emit(x, y, z, 0, 0, 0, 0.25, 1.4, c.setRGB(3, 2.8, 1.8), 1, 0.6);
        if (!to) break;
        const len = Math.hypot(to.x - x, to.y - y, to.z - z), n = Math.min(30, Math.ceil(len / 2));
        for (let i = 0; i < n; i++) { const k = (i + Math.random()) / n; g.emit(x + (to.x - x) * k, y + (to.y - y) * k, z + (to.z - z) * k, rnd(1.2), rnd(1.2), rnd(1.2), 0.4 + Math.random() * 0.3, 0.07, c.setRGB(3, 2.6, 1.2), 1, 0, 0, 2); }
        break;
      }
      case "moth": // it reaches its quarry: a burst of gold dust
        for (let i = 0; i < 22; i++) g.emit(x, y + 1.2, z, rnd(2.5), rnd(2.5) + 0.5, rnd(2.5), 0.6, 0.05, c.setRGB(3, 2.6, 0.7), 1, 0, 2, 1.5);
        this.ring(x, y + 0.05, z, 0.1, 1.2, 0.4, c.setRGB(2.6, 2.2, 0.5), 0.8);
        break;
      case "turret": // part 1: armed (a red flare, the eye opening); otherwise it locked onto someone (a red glint)
        if (part === 1) {
          g.emit(x, y + 0.55, z, 0, 0, 0, 0.3, 0.6, c.setRGB(3, 0.5, 0.35), 1, 0.5);
          this.ring(x, y + 0.04, z, 0.2, 1.4, 0.45, c.setRGB(2.6, 0.45, 0.35), 0.9);
          for (let i = 0; i < 12; i++) g.emit(x, y + 0.4, z, rnd(2.5), 1 + Math.random() * 1.5, rnd(2.5), 0.3, 0.035, c.setRGB(2.6, 1.6, 0.6), 1, 0, 9);
        } else g.emit(x, y + 0.55, z, 0, 0, 0, 0.15, 0.3, c.setRGB(3, 0.4, 0.3), 1, 0.4);
        break;
      case "trap": // the wire snaps tight round their legs
        for (let i = 0; i < 16; i++) g.emit(x, y + 0.3, z, rnd(3), 1 + Math.random() * 2.5, rnd(3), 0.35, 0.04, c.setRGB(2.6, 2.4, 2), 1, 0, 9);
        this.ring(x, y + 0.05, z, 0.6, 0.25, 0.35, c.setRGB(2.4, 0.5, 0.4), 0.9);
        break;
      case "detain": // Lockdown triggers: a red wave over the whole ring
        this.ring(x, y + 0.06, z, 0.4, radius, 0.6, c.setRGB(2.8, 0.45, 0.4), 1);
        this.ring(x, y + 0.07, z, radius, radius * 0.92, 0.9, c.setRGB(2, 0.3, 0.3), 0.8);
        this.shells.fire(x, y + 0.3, z, 0.4, radius * 0.6, 0.45, c.setRGB(1.6, 0.25, 0.25), 0.35, 0, 0.45);
        for (let i = 0; i < 30; i++) g.emit(x + rnd(radius * 0.7), y + 0.1, z + rnd(radius * 0.7), 0, 2 + Math.random() * 2, 0, 0.7, 0.06, c.setRGB(2.6, 0.4, 0.4), 1);
        break;
      case "shift": // he surfaces: a violet splash
        for (let i = 0; i < 26; i++) { const a = Math.random() * 6.283, s = 1 + Math.random() * 3; g.emit(x, y + 0.2, z, Math.cos(a) * s, 2.5 + Math.random() * 3, Math.sin(a) * s, 0.7, 0.05, c.setRGB(1.3, 1.2, 3), 1, 0, 10); }
        this.ring(x, y + 0.04, z, 0.2, 2.2, 0.5, c.setRGB(1.3, 1.2, 3), 0.9);
        this.shells.fire(x, y + 0.9, z, 0.2, 0.8, 0.25, c.setRGB(0.6, 0.55, 1.6), 0.25, 0, 1.4);
        break;
      case "revive": // a column of green light: they stand back up
        g.emit(x, y + 1, z, 0, 0, 0, 0.5, 2.2, c.setRGB(1, 3, 0.9), 1, 0.4);
        for (let i = 0; i < 34; i++) g.emit(x + rnd(0.5), y + Math.random() * 0.4, z + rnd(0.5), 0, 2.5 + Math.random() * 3, 0, 0.8, 0.06, c.setRGB(0.8, 2.8, 0.7), 1, 0, -0.5);
        this.ring(x, y + 0.04, z, 0.2, 2, 0.6, c.setRGB(1, 2.8, 0.8), 0.9);
        this.shells.fire(x, y + 1, z, 0.3, 1, 0.35, c.setRGB(0.5, 1.6, 0.45), 0.22, 0, 1.6);
        break;
      default:
        for (let i = 0; i < 16; i++) g.emit(x, y + 0.3, z, rnd(2), rnd(2) + 1, rnd(2), 0.45, 0.05, c.copy(col).multiplyScalar(2.2), 1, 0, 3);
        this.ring(x, y + 0.05, z, 0.2, Math.max(1, Math.min(radius, 6)), 0.45, c.copy(col).multiplyScalar(1.8), 0.8);
    }
  }

  /** A device shot out (moth, lantern, rivet, turret, anvil): sparks, a pop, smoke. */
  broken(p: Vec) {
    const c = this.c;
    this.glow.emit(p.x, p.y + 0.3, p.z, 0, 0, 0, 0.12, 0.7, c.setRGB(3, 2.4, 1.6), 1, 0.5);
    for (let i = 0; i < 16; i++) this.glow.emit(p.x, p.y + 0.3, p.z, rnd(4), 1 + Math.random() * 3, rnd(4), 0.3 + Math.random() * 0.2, 0.035, c.setRGB(2.8, 2, 1), 1, 0, 11);
    for (let i = 0; i < 3; i++) this.dust.emit(p.x, p.y + 0.3, p.z, rnd(0.5), 0.6, rnd(0.5), 1.2, 0.3, c.setRGB(0.25, 0.25, 0.26), 0.6, 1.5, -0.2, 1);
  }

  /**
   * The moment a cast leaves the hands, for casts with no thrown object: Updraft's gust, Tailwind's push-off,
   * Stoke's flare, Furnace's roar, Salve / Graft landing on their target, the Forge Wall seam, Talon Fan / Solar Lance drawn.
   * `p`: the caster's feet (or the target's for Salve / Graft); `yaw` the caster's facing.
   */
  castFx(kind: AbilityKind, p: Vec, yaw: number) {
    const c = this.c, g = this.glow, d = this.dust, x = p.x, y = p.y, z = p.z, col = this.k.set(KIND_HEX[kind] ?? "#ffffff");
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    switch (kind) {
      case "launch": // a ring of wind blows out under them and streaks shoot up with them
        this.ring(x, y + 0.05, z, 0.3, 2.6, 0.45, c.setRGB(0.6, 2.6, 1.9), 0.95);
        this.ring(x, y + 0.3, z, 0.2, 1.6, 0.35, c.setRGB(0.5, 2, 1.5), 0.6);
        for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283; g.emit(x, y + 0.1, z, Math.cos(a) * 6, 0.3, Math.sin(a) * 6, 0.35, 0.06, c.setRGB(0.7, 2.6, 1.9), 1, 0, 0, 3); }
        for (let i = 0; i < 16; i++) g.emit(x + rnd(0.3), y + Math.random() * 1.5, z + rnd(0.3), 0, 9 + Math.random() * 3, 0, 0.35, 0.05, c.setRGB(0.6, 2.4, 1.8), 1, 0, 6);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; d.emit(x, y + 0.1, z, Math.cos(a) * 3, 0.3, Math.sin(a) * 3, 0.8, 0.35, c.setRGB(0.45, 0.42, 0.38), 0.45, 1.5, 0, 3, 0.03); }
        break;
      case "dash": // a gust kicks off behind them
        for (let i = 0; i < 8; i++) d.emit(x + rnd(0.3), y + 0.1, z + rnd(0.3), -fx * 2 + rnd(1), 0.4, -fz * 2 + rnd(1), 0.7, 0.3, c.setRGB(0.45, 0.42, 0.38), 0.5, 1.6, 0, 3, 0.03);
        this.ring(x, y + 0.9, z, 0.2, 1.1, 0.3, c.setRGB(0.6, 2.4, 1.8), 0.6, 0, 1);
        break;
      case "haste": case "furnace": { // a flare of embers off the body
        const big = kind === "furnace";
        this.ring(x, y + 0.05, z, 0.3, big ? 2.4 : 1.5, 0.45, c.setRGB(2.8, 1.1, 0.3), 0.85);
        for (let i = 0; i < (big ? 40 : 22); i++) { const a = Math.random() * 6.283, s = 1 + Math.random() * 2.5; g.emit(x + Math.cos(a) * 0.3, y + 0.2 + Math.random() * 1.4, z + Math.sin(a) * 0.3, Math.cos(a) * s, 1.5 + Math.random() * 2, Math.sin(a) * s, 0.5 + Math.random() * 0.4, big ? 0.09 : 0.06, c.setRGB(3, 1.2, 0.3), 1, 0, -1, 1.5); }
        if (big) g.emit(x, y + 1, z, 0, 0.5, 0, 0.4, 1.8, c.setRGB(3, 1.3, 0.35), 1, 0.6);
        break;
      }
      case "heal": // green light gathers round the target
        this.ring(x, y + 0.05, z, 1.2, 0.4, 0.5, c.setRGB(0.9, 2.8, 0.8), 0.9);
        for (let i = 0; i < 24; i++) { const a = Math.random() * 6.283, r = 0.6 + Math.random() * 0.5; g.emit(x + Math.cos(a) * r, y + Math.random() * 1.6, z + Math.sin(a) * r, -Math.cos(a) * 0.8, 1.2, -Math.sin(a) * 0.8, 0.7, 0.06, c.setRGB(0.8, 2.8, 0.7), 1, 0, 0, 0, 0.1); }
        break;
      case "shield": // bark wraps round them
        this.shells.fire(x, y + 0.95, z, 0.2, 0.75, 0.35, c.setRGB(1, 2.4, 0.8), 0.6, 0, 1.6);
        for (let i = 0; i < 14; i++) d.emit(x + rnd(0.5), y + Math.random() * 1.8, z + rnd(0.5), rnd(1.5), 0.5, rnd(1.5), 0.9, 0.08, c.setRGB(0.35, 0.5, 0.2), 0.9, 0, 3);
        break;
      case "wall": // a glowing seam in the floor where it will rise
        for (let i = 0; i < 24; i++) { const k = rnd(3); g.emit(x + Math.cos(yaw) * k, y + 0.05, z - Math.sin(yaw) * k, rnd(0.5), 1 + Math.random() * 1.5, rnd(0.5), 0.5, 0.06, c.setRGB(0.8, 2.6, 1.9), 1, 0, 4); }
        break;
      default: // the special drawn (Talon Fan, Solar Lance) and the rest: a short flare of the hero colour
        for (let i = 0; i < 16; i++) g.emit(x + fx * 0.4, y + 1.3, z + fz * 0.4, rnd(1.5), rnd(1.5) + 0.5, rnd(1.5), 0.4, 0.05, c.copy(col).multiplyScalar(2.2), 1, 0, 2);
    }
  }

  /**
   * A body's ongoing statuses, one call per body per frame. `slot` picks its shield bubble (0..7). `self`: the viewer's
   * own body in first person, where the particles go round the eye (`eyeY`) instead of the body: low in the view,
   * never over the crosshair.
   */
  aura(slot: number, a: Aura, dt: number, self = false, eyeY = 1.6) {
    const g = this.glow, c = this.c, t = this.time.value, x = a.x, y = a.y, z = a.z;
    const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), rx = Math.cos(a.yaw), rz = -Math.sin(a.yaw);
    const n = (rate: number) => Math.floor(rate * dt + Math.random()); // how many to emit this frame
    // a point on the body (self: in the lower view, 0.5-0.9 m ahead, either side)
    const at = (out: THREE.Vector3, low = 0) => {
      if (self) { const side = rnd(0.55), ahead = 0.55 + Math.random() * 0.4; return out.set(x + fx * ahead + rx * side, eyeY - 0.35 - Math.random() * 0.35 - low, z + fz * ahead + rz * side); }
      const ang = Math.random() * 6.283, r = 0.25 + Math.random() * 0.15;
      return out.set(x + Math.cos(ang) * r, y + 0.1 + Math.random() * 1.6 * (1 - low), z + Math.sin(ang) * r);
    };
    const p = this.v, sz = self ? 0.4 : 1;
    if (a.healing) {
      for (let i = n(self ? 22 : 40); i > 0; i--) { at(p); g.emit(p.x, p.y, p.z, 0, 0.7 + Math.random() * 0.5, 0, 0.8, 0.07 * sz, c.setRGB(0.7, 2.6, 0.6), 1, 0, -0.2, 0, 0.15); }
      if (!self && Math.random() < 2.5 * dt) this.ring(x, y + 0.05, z, 0.25, 0.75, 0.6, c.setRGB(0.7, 2.4, 0.6), 0.6); // a pulse at the feet
    }
    if (a.haste) for (let i = n(self ? 26 : 30); i > 0; i--) { at(p); const s = self ? 3 : 1.2; g.emit(p.x, p.y, p.z, -fx * s, 0.5, -fz * s, self ? 0.3 : 0.45, 0.045 * sz, c.setRGB(3, 1.1, 0.25), 1, 0, -0.5); }
    // a soft halo round the body for the loud statuses: readable from across a site, not just up close
    const halo = (r: number, g2: number, b: number, size: number, alpha: number) => { if (!self) g.emit(x, y + 1, z, 0, 0, 0, 0.05, size, c.setRGB(r, g2, b), alpha); };
    if (a.furnace) halo(2.6, 0.9, 0.2, 1.5, 0.28); else if (a.healing) halo(0.6, 2.2, 0.5, 1.3, 0.2); else if (a.haste) halo(2.4, 0.9, 0.2, 1.1, 0.14);
    if (a.furnace) {
      for (let i = n(self ? 30 : 90); i > 0; i--) { at(p, self ? 0.05 : 0); g.emit(p.x, p.y, p.z, rnd(0.3), 1.2 + Math.random(), rnd(0.3), 0.45, (self ? 0.07 + Math.random() * 0.06 : 0.11 + Math.random() * 0.1) * sz, c.setRGB(3, 1.05 + Math.random() * 0.4, 0.25), 1, 0.4, -1); }
      if (!self && Math.random() < 6 * dt) this.dust.emit(x, y + 1.8, z, 0, 0.8, 0, 1.4, 0.25, c.setRGB(0.2, 0.18, 0.17), 0.45, 1.5, -0.3);
    }
    if (a.dash) for (let i = n(self ? 60 : 260); i > 0; i--) { at(p); g.emit(p.x, p.y, p.z, self ? -fx * 9 : -fx * 1.5, 0, self ? -fz * 9 : -fz * 1.5, self ? 0.22 : 0.4, (self ? 0.02 : 0.14), c.setRGB(0.5, 2.4, 1.8), self ? 1 : 0.6); }
    if (a.shield > 0) {
      const b = this.bubbles[slot % this.bubbles.length]!;
      this.bubbleSeen[slot % this.bubbles.length] = this.frameN;
      b.visible = true;
      const k = 0.4 + 0.6 * a.shield, s = 1 + Math.sin(t * 7 + slot) * 0.025;
      if (self) { b.position.set(x, eyeY, z); b.scale.setScalar(0.7 * s); }
      else { b.position.set(x, y + 0.95, z); b.scale.set(0.62 * s, 1.08 * s, 0.62 * s); }
      (b.material as THREE.MeshBasicMaterial).opacity = (self ? 0.05 : 0.16) * k;
    }
    if (self) { // first person: the rest show on screen (HUD) and in the hands, not round the eye
      if (a.mired) for (let i = n(10); i > 0; i--) g.emit(x + fx * 0.6 + rnd(0.5), eyeY - 1.3, z + fz * 0.6 + rnd(0.5), rnd(0.4), 1.2, rnd(0.4), 0.3, 0.02, c.setRGB(1.1, 1.1, 2), 1, 0, 8);
      return;
    }
    const head = y + 1.85;
    if (a.exposed) for (let i = 0; i < 2; i++) { const ang = t * 4 + i * Math.PI; g.emit(x + Math.cos(ang) * 0.24, head + 0.2, z + Math.sin(ang) * 0.24, 0, 0.1, 0, 0.3, 0.05, c.setRGB(3, 2.6, 0.6), 1); }
    if (a.concussed) { const ang = t * 7 + (this.frameN % 3) * 2.094; g.emit(x + Math.cos(ang) * 0.2, head + 0.05, z + Math.sin(ang) * 0.2, 0, 0, 0, 0.18, 0.06, c.setRGB(3, 2.8, 1.4), 1); }
    if (a.detained) for (let i = n(36); i > 0; i--) { const side = Math.random() < 0.5 ? 1 : -1, ang = t * 9 + Math.random() * 6.283; g.emit(x + rx * side * 0.28 + Math.cos(ang) * 0.07, y + 1.1 + Math.sin(ang) * 0.07, z + rz * side * 0.28, 0, 0, 0, 0.18, 0.045, c.setRGB(2.8, 0.4, 0.4), 1); }
    if (a.tethered) for (let i = 0; i < 2; i++) { const ang = t * 5 + i * Math.PI; g.emit(x + Math.cos(ang) * 0.3, y + 0.25, z + Math.sin(ang) * 0.3, 0, 0, 0, 0.25, 0.05, c.setRGB(2.4, 2.4, 2.6), 1); }
    if (a.mired || a.pulled) for (let i = n(14); i > 0; i--) g.emit(x + rnd(0.35), y + 0.05, z + rnd(0.35), rnd(0.6), 1 + Math.random(), rnd(0.6), 0.35, 0.035, c.setRGB(1.1, 1.1, 2.2), 1, 0, 8);
  }

  /** Keeps one holder per live ability effect and animates it: flight, landing, the area look. `where`: a player's position by id. */
  syncEffects(effects: readonly Effect[], now: number, dt: number, where?: (id: string) => Vec | undefined) {
    const frame = ++this.frameN, g = this.glow, c = this.c, T = this.time.value;
    for (const e of effects) {
      let o = this.effects.get(e.id);
      if (!o) { o = this.build(e); this.group.add(o); this.effects.set(e.id, o); }
      const u = o.userData.h as Holder;
      u.seen = frame;
      o.position.set(e.pos.x, e.pos.y, e.pos.z);
      const age = now - e.start, r = e.radius || 1, flying = e.thrown !== undefined && now < e.start;
      const col = this.k.set(KIND_HEX[e.kind] ?? "#ffffff");
      const left = e.until - now; // seconds to go: areas shrink away over their last 0.4 s
      const fade = THREE.MathUtils.clamp(left / 0.4, 0, 1);
      const grow = (d = 0.3) => Math.max(0.001, 1 - (1 - THREE.MathUtils.clamp(age / d, 0, 1)) ** 3);
      if (u.body) u.body.visible = !flying;
      if (u.edge) u.edge.visible = !flying;
      const prop = u.prop;
      if (prop) {
        prop.visible = true;
        if (flying) {
          flightAt(e, now, FL);
          prop.position.set(FL.x - e.pos.x, FL.y - e.pos.y, FL.z - e.pos.z);
          const spin = SPIN[prop.name as PropLook] ?? 6;
          prop.rotation.x += dt * spin; prop.rotation.z += dt * spin * 0.37;
          this.trail(prop.name as PropLook, FL, col, dt);
        } else {
          prop.rotation.set(0, prop.rotation.y, 0);
          prop.position.set(0, 0, 0);
        }
        if (prop.name === "moth" || prop.name === "lantern") { // fly nose first
          this.v.set(FL.x, FL.y, FL.z).sub(u.last);
          if (!flying) this.v.set(e.pos.x - u.last.x, 0, e.pos.z - u.last.z);
          if (this.v.lengthSq() > 1e-6) prop.rotation.y = Math.atan2(this.v.x, this.v.z);
          u.last.set(flying ? FL.x : e.pos.x, flying ? FL.y : e.pos.y, flying ? FL.z : e.pos.z);
        }
        animateProp(prop, T + e.id);
      }
      if (!flying && !u.landed) { u.landed = true; this.land(e.kind, e.pos, r); }
      if (flying) continue;
      const edge = u.edge, eMat = edge?.material as THREE.MeshBasicMaterial | undefined;
      switch (e.kind) {
        case "flash": if (prop) prop.visible = false; break; // it pops as it lands (the flash event)
        case "smoke": {
          u.body!.scale.setScalar(r * Math.min(1, 0.35 + age * 3.5) * (0.6 + 0.4 * fade));
          // soft wisps round the foot of the cloud break up its hard edge on the floor; they stay inside its radius
          if (age > 0.3 && left > 1 && Math.random() < 10 * dt) {
            const a = Math.random() * Math.PI * 2;
            this.dust.emit(e.pos.x + Math.cos(a) * r * 0.7, e.pos.y + 0.3 + Math.random() * 0.6, e.pos.z + Math.sin(a) * r * 0.7, Math.cos(a) * 0.15, 0.05, Math.sin(a) * 0.15, 2.5, r * 0.5, c.setRGB(0.55, 0.58, 0.62), 0.5, 0.3, 0, 0, 0.6);
          }
          if (age < 0.5) for (let i = Math.floor(30 * dt + Math.random()); i > 0; i--) { const a = Math.random() * 6.283; this.dust.emit(e.pos.x, e.pos.y + 0.3, e.pos.z, Math.cos(a) * r * 1.6, 0.6, Math.sin(a) * r * 1.6, 1.4, r * 0.4, c.setRGB(0.6, 0.62, 0.67), 0.55, 1.2, 0, 2.2, 0.1); }
          break;
        }
        case "cluster": {
          const pop = e.popAt ?? e.start + 0.5, arm = e.armAt ?? pop + 0.4;
          const k = THREE.MathUtils.clamp((now - e.start) / Math.max(0.01, pop - e.start), 0, 1);
          if (prop) {
            prop.visible = now < pop;
            prop.position.y = 0.07;
            animateProp(prop, T, 0.2 + k * 0.8); // the fuse light blinks faster and faster
            if (prop.visible && Math.random() < 30 * dt) g.emit(e.pos.x, e.pos.y + 0.15, e.pos.z, rnd(0.3), 0.8, rnd(0.3), 0.25, 0.035, c.setRGB(3, 1.3, 0.3), 1, 0, 2);
          }
          if (edge) { // the danger ring: closes in on the blast radius, flickering faster as the fuse runs down
            edge.visible = now < pop;
            edge.scale.setScalar(r * (0.4 + 0.6 * (1 - (1 - k) ** 2)));
            eMat!.opacity = (0.35 + 0.5 * k) * (Math.sin(now * (10 + 30 * k)) > 0 ? 1 : 0.45);
          }
          if (u.bomblets) u.bomblets.forEach((b, i) => { // three hop out between the two blasts
            b.visible = now >= pop && now < arm;
            if (!b.visible) return;
            const s = THREE.MathUtils.clamp((now - pop) / ((arm - pop) * 0.7), 0, 1), a = (e.yaw ?? 0) + (i * Math.PI * 2) / 3;
            b.position.set(-Math.sin(a) * 1.5 * s, 0.05 + 0.8 * 4 * s * (1 - s), -Math.cos(a) * 1.5 * s);
            b.rotation.x += dt * 12;
            animateProp(b, T + i, 1);
          });
          break;
        }
        case "fire": {
          const k = grow(0.25) * fade;
          u.body!.scale.set(r * k * (0.94 + Math.sin(T * 17 + e.id) * 0.04), 1, r * k * (0.94 + Math.cos(T * 13 + e.id) * 0.04));
          edge!.scale.setScalar(r); eMat!.opacity = (0.3 + Math.sin(T * 11 + e.id) * 0.08) * fade;
          if (Math.random() < r * 30 * dt * fade) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 0.9; g.emit(e.pos.x + Math.cos(a) * d, e.pos.y + 0.1, e.pos.z + Math.sin(a) * d, rnd(0.3), 1.2 + Math.random() * 1.5, rnd(0.3), 0.6 + Math.random() * 0.5, 0.09, c.setRGB(2.6, 1, 0.3), 1, 0, -0.5); }
          // tongues of flame and a thin smoke over them
          if (Math.random() < r * 6 * dt * fade) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 0.75; g.emit(e.pos.x + Math.cos(a) * d, e.pos.y + 0.25, e.pos.z + Math.sin(a) * d, 0, 1.6, 0, 0.5, 0.35 + Math.random() * 0.25, c.setRGB(2.6, 0.9, 0.22), 0.8, -0.5, -0.5, 0, 0.08); }
          if (Math.random() < r * 1.5 * dt * fade) this.dust.emit(e.pos.x + rnd(r * 0.6), e.pos.y + 1.2, e.pos.z + rnd(r * 0.6), rnd(0.2), 0.9, rnd(0.2), 2, 0.6, c.setRGB(0.18, 0.16, 0.15), 0.35, 1.5, -0.2, 0.3, 0.3);
          break;
        }
        case "slow": { // a puddle with rain falling into it
          const k = grow(0.3) * fade;
          u.body!.scale.setScalar(r * k);
          edge!.scale.setScalar(r * k); eMat!.opacity = 0.55 * fade;
          for (let i = Math.floor(r * 22 * dt * fade + Math.random()); i > 0; i--) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * r * 0.95; g.emit(e.pos.x + Math.cos(a) * d, e.pos.y + 2.4, e.pos.z + Math.sin(a) * d, 0, -8, 0, 0.29, 0.025, c.setRGB(1.1, 1.1, 1.9), 0.9); }
          if (Math.random() < 6 * dt * fade) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * r * 0.85; this.ring(e.pos.x + Math.cos(a) * d, e.pos.y + 0.04, e.pos.z + Math.sin(a) * d, 0.05, 0.4, 0.6, c.setRGB(0.9, 0.9, 1.6), 0.5); }
          break;
        }
        case "pull": { // a whirlpool: forming (the telegraph), then spinning hard and dragging
          const arm = e.armAt ?? e.start + 0.8, on = now >= arm, k = THREE.MathUtils.clamp(age / Math.max(0.01, arm - e.start), 0, 1);
          const bMat = (u.body as THREE.Mesh).material as THREE.MeshBasicMaterial;
          u.body!.rotation.y -= dt * (on ? 7 : 1 + 3 * k);
          u.body!.scale.setScalar(r * (on ? 1 : 0.6 + 0.4 * k) * fade);
          bMat.opacity = (on ? 0.85 : 0.25 + 0.4 * k) * fade;
          edge!.scale.setScalar(r * (on ? 1 : 1.35 - 0.35 * k)); eMat!.opacity = (on ? 0.7 : 0.3 + 0.5 * k) * fade;
          if (prop) { prop.position.y = 0.35 + Math.sin(T * 3) * 0.05; prop.scale.setScalar(Math.max(0.01, fade) * this.scaleOf("orb")); }
          if (on) for (let i = Math.floor(45 * dt * fade + Math.random()); i > 0; i--) { const a = Math.random() * 6.283, d = r * (0.6 + Math.random() * 0.4); g.emit(e.pos.x + Math.cos(a) * d, e.pos.y + 0.1 + Math.random() * 0.3, e.pos.z + Math.sin(a) * d, (-Math.cos(a) * 1.6 - Math.sin(a) * 2.2) * r * 0.5, 0.2, (-Math.sin(a) * 1.6 + Math.cos(a) * 2.2) * r * 0.5, 0.55, 0.05, c.setRGB(1.2, 1.1, 3), 1); }
          break;
        }
        case "thorns": { // brambles burst up from the seeds
          const k = grow(0.45) * fade;
          u.body!.scale.set(r * k, k, r * k);
          edge!.scale.setScalar(r); eMat!.opacity = 0.35 * fade;
          if (Math.random() < 3 * dt) this.dust.emit(e.pos.x + rnd(r * 0.7), e.pos.y + 0.4, e.pos.z + rnd(r * 0.7), rnd(0.3), 0.2, rnd(0.3), 1.2, 0.06, c.setRGB(0.3, 0.5, 0.18), 0.9, 0, 0.5);
          break;
        }
        case "concuss": { // a hot circle burns brighter on the far side of the wall, then goes off
          const arm = e.armAt ?? e.start + 1, k = THREE.MathUtils.clamp(age / Math.max(0.01, arm - e.start), 0, 1), after = now >= arm;
          const bMat = (u.body as THREE.Mesh).material as THREE.MeshBasicMaterial, out = after ? Math.max(0, 1 - (now - arm) / 0.3) : 1;
          u.body!.scale.setScalar(r * (0.4 + 0.6 * k));
          bMat.opacity = (0.15 + 0.7 * k * k) * out;
          edge!.scale.setScalar(r); eMat!.opacity = (0.3 + 0.6 * k) * out * (Math.sin(now * (8 + 24 * k)) > 0 ? 1 : 0.6);
          if (!after) for (let i = Math.floor(40 * k * dt + Math.random()); i > 0; i--) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * r; g.emit(e.pos.x + Math.cos(a) * d, e.pos.y + 0.05, e.pos.z + Math.sin(a) * d, 0, 1 + 2 * k, 0, 0.4, 0.05, c.setRGB(3, 2.5, 0.8), 1); }
          break;
        }
        case "reveal": // the lantern sticks and glows; its pings are bursts
          if (prop) { prop.position.y = 0.02; if (Math.random() < 12 * dt) g.emit(e.pos.x, e.pos.y + 0.1, e.pos.z, rnd(0.2), 0.6, rnd(0.2), 0.6, 0.05, c.setRGB(3, 2.6, 0.8), 1); }
          break;
        case "lance": { // an aim line first (the dodge window), then the beam
          const to = e.to;
          if (!to || !u.beam) break;
          const arm = e.armAt ?? e.start, beam = u.beam, bMat = beam.material as THREE.MeshBasicMaterial;
          this.v.set(to.x - e.pos.x, to.y - e.pos.y, to.z - e.pos.z);
          const len = this.v.length();
          beam.position.copy(this.v).multiplyScalar(0.5);
          beam.quaternion.setFromUnitVectors(Z, this.v.normalize());
          if (now < arm) {
            const k = (now - e.start) / Math.max(0.01, arm - e.start);
            beam.scale.set(0.02 + 0.02 * k, 0.02 + 0.02 * k, len);
            bMat.opacity = 0.35 + 0.45 * k * (Math.sin(now * 40) > 0 ? 1 : 0.6);
          } else {
            const k = THREE.MathUtils.clamp((now - arm) / LANCE.show, 0, 1), w = e.radius * (1 - 0.6 * k);
            beam.scale.set(w, w, len);
            bMat.opacity = 1 - k;
          }
          break;
        }
        case "trap": { // two rivets and a wire that glints now and then; taut and red once it catches someone
          const to = e.to, wire = u.beam;
          if (!to || !wire) break;
          const h = 0.15, wMat = wire.material as THREE.MeshStandardMaterial;
          this.v.set(to.x - e.pos.x, to.y - e.pos.y, to.z - e.pos.z);
          const len = this.v.length();
          wire.position.set(this.v.x / 2, this.v.y / 2 + h, this.v.z / 2);
          wire.quaternion.setFromUnitVectors(Z, this.n.copy(this.v).normalize());
          u.body!.position.set(this.v.x, this.v.y + h, this.v.z);
          const caught = e.done && e.target ? where?.(e.target) : undefined, w2 = u.beam2!;
          if (caught) { // pulled taut to their ankles: two cables meeting round the legs
            const ax = caught.x - e.pos.x, az = caught.z - e.pos.z, ay = caught.y + 0.25 - e.pos.y - h;
            this.v.set(ax, ay, az);
            const l1 = this.v.length();
            wire.position.set(ax / 2, h + ay / 2, az / 2); wire.quaternion.setFromUnitVectors(Z, this.n.copy(this.v).normalize()); wire.scale.set(0.02, 0.02, l1);
            this.v.set(to.x - caught.x, to.y + h - caught.y - 0.25, to.z - caught.z);
            const l2 = this.v.length();
            w2.position.set(ax + this.v.x / 2, h + ay + this.v.y / 2, az + this.v.z / 2); w2.quaternion.setFromUnitVectors(Z, this.n.copy(this.v).normalize()); w2.scale.set(0.02, 0.02, l2);
            w2.visible = true;
            for (let i = 0; i < 2; i++) { const ang = T * 9 + i * Math.PI + Math.random(); g.emit(caught.x + Math.cos(ang) * 0.22, caught.y + 0.2 + Math.random() * 0.2, caught.z + Math.sin(ang) * 0.22, 0, 0, 0, 0.12, 0.06, c.setRGB(2.8, 0.5, 0.35), 1); }
          } else {
            wire.position.set(this.v.x / 2, this.v.y / 2 + h, this.v.z / 2);
            wire.quaternion.setFromUnitVectors(Z, this.n.copy(this.v).normalize());
            wire.scale.set(0.016, 0.016, len);
            w2.visible = false;
          }
          (w2.material as THREE.MeshStandardMaterial).emissive.copy(wMat.emissive);
          if (e.done) { wMat.emissive.setRGB(1, 0.15, 0.1); wMat.emissiveIntensity = 1.5 + Math.sin(T * 30); }
          else { wMat.emissive.setRGB(1, 0.3, 0.08); wMat.emissiveIntensity = 0.8 + 0.35 * Math.sin(T * 4 + e.id); } // armed: a hot line at ankle height
          (w2.material as THREE.MeshStandardMaterial).emissiveIntensity = wMat.emissiveIntensity;
          const s = ((T + e.id) % 1.2) / 0.45; // a glint runs along it
          if (!e.done && s < 1) g.emit(e.pos.x + this.v.x * s, e.pos.y + this.v.y * s + h, e.pos.z + this.v.z * s, 0, 0, 0, 0.08, 0.1, c.setRGB(2.6, 2.2, 1.8), 0.9);
          if (!e.done && (T + e.id * 0.37) % 1 < dt) for (let k = 0; k < 2; k++) g.emit(e.pos.x + this.v.x * k, e.pos.y + this.v.y * k + h, e.pos.z + this.v.z * k, 0, 0, 0, 0.18, 0.09, c.setRGB(3, 0.4, 0.25), 1); // the rivet heads blink red: armed
          break;
        }
        case "turret": { // unfolds (amber eye blinking) until it arms; then a red eye, sweeping its arc or tracking
          if (!prop) break;
          const arm = e.popAt ?? e.start + 0.4, k = THREE.MathUtils.clamp((now - e.start) / Math.max(0.01, arm - e.start), 0, 1), armed = now >= arm;
          const s = this.scaleOf("turret");
          prop.scale.set(s, s * (0.35 + 0.65 * (1 - (1 - k) ** 3)), s);
          prop.rotation.y = (e.yaw ?? 0) + Math.PI;
          const head = prop.getObjectByName("head"), tgt = armed && e.target ? where?.(e.target) : undefined;
          if (head) {
            head.rotation.y = tgt ? Math.atan2(tgt.x - e.pos.x, tgt.z - e.pos.z) - prop.rotation.y : armed ? Math.sin(T * 1.3 + e.id) * 0.6 : 0;
            head.rotation.x = armed ? 0 : -0.5 * (1 - k); // the head tips up as it unfolds
          }
          animateProp(prop, T, tgt ? 1 : 0);
          const red = prop.getObjectByName("light"), amber = prop.getObjectByName("arming");
          if (amber) amber.visible = !armed && Math.sin(T * (6 + 18 * k)) > 0;
          if (red && !armed) red.visible = false;
          if (!armed && Math.random() < 14 * dt) g.emit(e.pos.x + rnd(0.3), e.pos.y + 0.1 + Math.random() * 0.4, e.pos.z + rnd(0.3), rnd(1.2), 1 + Math.random(), rnd(1.2), 0.25, 0.03, c.setRGB(2.6, 1.6, 0.4), 1, 0, 8); // assembly sparks
          // health: a bar over it once hurt (green → red), sparks and smoke on each hit, smoking when low
          const max = TURRET.hp, hp = Math.max(0, e.hp ?? max), bar = u.bar;
          if (u.hp !== undefined && hp < u.hp) for (let i = 0; i < 8; i++) g.emit(e.pos.x, e.pos.y + 0.45 * s, e.pos.z, rnd(3), 1 + Math.random() * 2, rnd(3), 0.2, 0.035, c.setRGB(2.6, 1.8, 0.7), 1, 0, 9);
          u.hp = hp;
          if (bar) {
            bar.visible = hp < max;
            if (bar.visible) {
              bar.quaternion.copy(this.camQ);
              const fill = bar.getObjectByName("fill") as THREE.Mesh, f = hp / max;
              fill.scale.x = 0.58 * Math.max(0.001, f); fill.position.x = -0.29 * (1 - f);
              (fill.material as THREE.MeshBasicMaterial).color.setRGB(Math.min(1, 2 * (1 - f) + 0.15), Math.min(1, 1.6 * f + 0.1), 0.2);
            }
          }
          if (hp < max * 0.4 && Math.random() < 6 * dt) this.dust.emit(e.pos.x, e.pos.y + 0.5 * s, e.pos.z, rnd(0.2), 0.6, rnd(0.2), 1.2, 0.18, c.setRGB(0.15, 0.15, 0.15), 0.6, 1.8);
          break;
        }
        case "detain": { // the anvil hums in a red ring, the alarm blinking faster, then goes off
          const arm = e.armAt ?? e.start + 4, k = THREE.MathUtils.clamp(age / Math.max(0.01, arm - e.start), 0, 1), after = now >= arm;
          if (prop) animateProp(prop, T, after ? 0 : 0.1 + 0.9 * k);
          edge!.scale.setScalar(r * grow(0.5));
          eMat!.opacity = after ? 0.25 * fade : (0.35 + 0.45 * k) * (Math.sin(now * (6 + 22 * k)) > 0 ? 1 : 0.5);
          if (!after) for (let i = Math.floor(25 * dt + Math.random()); i > 0; i--) { const a = Math.random() * 6.283, d = r * (0.85 + Math.random() * 0.15); g.emit(e.pos.x + Math.cos(a) * d, e.pos.y + 0.05, e.pos.z + Math.sin(a) * d, 0, 1 + Math.random(), 0, 0.5, 0.05, c.setRGB(2.6, 0.35, 0.3), 1); }
          break;
        }
        case "shift": { // a violet shade rises where he will come up
          const arm = e.armAt ?? e.start + 2, k = THREE.MathUtils.clamp(age / Math.max(0.01, arm - e.start), 0, 1);
          const bMat = (u.body as THREE.Mesh).material as THREE.MeshBasicMaterial;
          u.body!.scale.set(1, Math.max(0.01, k), 1);
          bMat.opacity = (0.12 + 0.3 * k) * (now < arm ? 1 : fade);
          for (let i = Math.floor(30 * dt + Math.random()); i > 0; i--) { const a = Math.random() * 6.283; g.emit(e.pos.x + Math.cos(a) * 0.4, e.pos.y + 0.05, e.pos.z + Math.sin(a) * 0.4, 0, 0.6 + 1.6 * k, 0, 0.7, 0.06, c.setRGB(1.1, 1, 2.8), 1); }
          if (Math.random() < 2 * dt) this.ring(e.pos.x, e.pos.y + 0.04, e.pos.z, 0.2, 1.2, 0.6, c.setRGB(1.1, 1, 2.6), 0.6);
          break;
        }
        case "revive": {
          u.body!.scale.setScalar(r * grow(0.4));
          if (Math.random() < 25 * dt) { const a = Math.random() * 6.283, d = Math.random() * r; g.emit(e.pos.x + Math.cos(a) * d, e.pos.y + 0.1, e.pos.z + Math.sin(a) * d, 0, 0.9, 0, 0.9, 0.06, c.setRGB(0.6, 2.2, 0.5), 1); }
          break;
        }
        case "moth": // crawls low after its quarry, a trail of light behind it
          if (prop) { prop.position.y = 0.3 + Math.sin(T * 6 + e.id) * 0.06; if (Math.random() < 40 * dt) g.emit(e.pos.x, e.pos.y + 0.3, e.pos.z, rnd(0.2), 0.2, rnd(0.2), 0.5, 0.05, c.setRGB(3, 2.6, 0.7), 1); }
          break;
        case "wall": { // rises out of the floor over half a second, sparks along its foot; sinks at the end
          const body = u.body!, h = e.box!.max[1] - e.box!.min[1];
          const up = THREE.MathUtils.clamp((now - e.start + 0.3) / 0.5, 0, 1) * Math.min(1, left / 0.35);
          body.position.y = h / 2 - h * (1 - up) ** 2;
          if (up < 1 && left > 0.4 && Math.random() < 60 * dt) {
            const b = e.box!, k = Math.random();
            g.emit(b.min[0] + (b.max[0] - b.min[0]) * k, e.pos.y + 0.05, b.min[2] + (b.max[2] - b.min[2]) * k, rnd(1.5), 1.5 + Math.random() * 2, rnd(1.5), 0.4, 0.05, c.setRGB(0.8, 2.6, 1.9), 1, 0, 8);
          }
          break;
        }
      }
    }
    // ids are unique, so a holder count above the live count means some effects ended (the scan is that rare frame only)
    if (this.effects.size !== effects.length) this.effects.forEach((o, id) => {
      if (o.userData.h.seen === frame) return;
      o.removeFromParent();
      for (const m of (o.userData.h as Holder).own) m.dispose();
      this.effects.delete(id);
    });
  }

  /** The trail a thrown prop leaves at `p`. */
  private trail(look: PropLook, p: Vec, col: THREE.Color, dt: number) {
    const g = this.glow, c = this.c, n = Math.floor(60 * dt + Math.random());
    for (let i = 0; i < n; i++) {
      switch (look) {
        case "clayPot": g.emit(p.x, p.y + 0.08, p.z, rnd(0.2), 0.4, rnd(0.2), 0.3, 0.06, c.setRGB(3, 1.2, 0.3), 1); if (i === 0) this.dust.emit(p.x, p.y + 0.1, p.z, 0, 0.3, 0, 0.8, 0.12, c.setRGB(0.25, 0.22, 0.2), 0.45, 1.5); break;
        case "ironBall": g.emit(p.x, p.y, p.z, rnd(1), rnd(1), rnd(1), 0.2, 0.03, c.setRGB(3, 1.4, 0.35), 1, 0, 6); break;
        case "anvil": if (i === 0) this.dust.emit(p.x, p.y + 0.15, p.z, 0, 0.2, 0, 0.6, 0.18, c.setRGB(0.22, 0.2, 0.2), 0.5, 1.4); g.emit(p.x, p.y + 0.25, p.z, 0, 0, 0, 0.2, 0.08, c.setRGB(2.6, 0.4, 0.35), 0.8); break;
        case "capsule": g.emit(p.x, p.y, p.z, rnd(0.3), -1, rnd(0.3), 0.35, 0.025, c.setRGB(1.2, 1.2, 2.2), 1, 0, 6); break;
        case "seeds": g.emit(p.x + rnd(0.05), p.y, p.z + rnd(0.05), rnd(0.4), 0, rnd(0.4), 0.3, 0.025, c.setRGB(0.8, 2.4, 0.6), 1, 0, 4); break;
        case "turret": break;
        case "shard": g.emit(p.x, p.y, p.z, 0, 0, 0, 0.18, 0.06, c.setRGB(2.4, 3, 2.8), 1); break;
        default: g.emit(p.x, p.y, p.z, 0, 0, 0, 0.3, 0.06, c.copy(col).multiplyScalar(2.2), 1);
      }
    }
  }

  /** Devices are big enough already: only small throwables get the full exaggeration. */
  private scaleOf(look: PropLook) { return look === "turret" || look === "anvil" ? Math.min(this.propScale, 1.25) : this.propScale; }

  private build(e: Effect) {
    const holder = new THREE.Group(), r = e.radius || 1, L = this.looks;
    const u: Holder = { own: [], landed: e.thrown === undefined, last: new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), seen: 0 };
    if (e.from) u.last.set(e.from.x, e.from.y, e.from.z);
    holder.userData.h = u;
    holder.position.set(e.pos.x, e.pos.y, e.pos.z);
    const add = (l: Look, y = 0, own = false) => {
      const mat = own ? l.mat.clone() : l.mat;
      if (own) u.own.push(mat);
      const m = new THREE.Mesh(l.geo, mat);
      m.position.y = y;
      holder.add(m);
      return m;
    };
    const edge = (hex: string) => { const m = add(L.edge, 0.04, true); (m.material as THREE.MeshBasicMaterial).color.set(hex).multiplyScalar(1.6); m.scale.setScalar(r); m.renderOrder = 3; return m; };
    const look = FLIGHT_PROP[e.kind];
    if (look) { u.prop = propMesh(look); u.prop.scale.setScalar(this.scaleOf(look)); holder.add(u.prop); }
    switch (e.kind) {
      case "smoke": u.body = add(L.smoke, 1.2); u.body.scale.setScalar(r * 0.35); break;
      case "slow": u.body = add(L.slow, 0.03); u.edge = edge("#a9a6ff"); break;
      case "fire": u.body = add(L.fire, 0.05); u.edge = edge("#ff8a3d"); break;
      case "pull": u.body = add(L.swirl, 0.05, true); u.edge = edge("#8f8cff"); break;
      case "thorns": {
        const b = new THREE.Group();
        const d = new THREE.Mesh(L.bramble.geo, L.bramble.mat); d.position.y = 0.03;
        b.add(d, new THREE.Mesh(L.spikes.geo, L.spikes.mat));
        holder.add(b);
        u.body = b; u.edge = edge("#7be36b");
        break;
      }
      case "cluster": {
        u.edge = edge("#ff4a2a");
        u.bomblets = [0, 1, 2].map(() => { const b = propMesh("ironBall"); b.scale.setScalar(0.6 * this.propScale); b.visible = false; holder.add(b); return b; });
        break;
      }
      case "concuss": { u.body = add(L.glowDisc, 0.05, true); ((u.body as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set("#ffe9a0"); u.edge = edge("#ffe14a"); break; }
      case "detain": u.edge = edge("#ff3b3b"); break;
      case "revive": u.body = add(L.heal); u.body.scale.setScalar(r); break;
      case "shift": u.body = add(L.shade, 0, true); break;
      case "lance": u.beam = add(L.beam, 0, true); u.beam.renderOrder = 6; break;
      case "turret": {
        const bar = new THREE.Group(), back = add(L.bar, 0, true), fill = add(L.bar, 0, true);
        (back.material as THREE.MeshBasicMaterial).color.setRGB(0.04, 0.04, 0.05); (back.material as THREE.MeshBasicMaterial).opacity = 0.75;
        back.scale.set(0.62, 0.09, 1); fill.scale.set(0.58, 0.06, 1); fill.position.z = 0.002; fill.name = "fill";
        back.renderOrder = fill.renderOrder = 7;
        bar.add(back, fill); bar.position.y = 0.95; bar.visible = false;
        holder.add(bar);
        u.bar = bar; u.hp = e.hp;
        break;
      }
      case "trap": {
        const w = add(L.wire, 0, true);
        u.beam = w;
        add(L.rivet, 0.15).scale.setScalar(2);
        u.body = add(L.rivet); // the far rivet (placed each frame)
        u.body.scale.setScalar(2);
        u.beam2 = add(L.wire, 0, true); // the second half once it catches someone
        u.beam2.visible = false;
        break;
      }
      case "wall": {
        const b = e.box!;
        const m = add(L.wall, (b.max[1] - b.min[1]) / 2);
        m.scale.set(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
        m.position.x = (b.min[0] + b.max[0]) / 2 - e.pos.x;
        m.position.z = (b.min[2] + b.max[2]) / 2 - e.pos.z;
        u.body = m;
        break;
      }
    }
    return holder;
  }

  /**
   * The placement ghost of an aimed ability, null hides it. With a `box` (Forge Wall): the box itself, see-through with
   * bright edges, rising and falling a little so it reads as a preview. Otherwise a ring of `radius` and a dot at `pos`.
   * Red when `ok` is false (it can't go there).
   */
  preview(p: { kind: AbilityKind; pos: Vec; radius: number; box?: Box; ok: boolean } | null) {
    this.ghost.visible = !!p;
    if (!p) return;
    const col = this.c.set(p.ok ? "#7dffcf" : "#ff4a4a"), pulse = 0.75 + 0.25 * Math.sin(this.time.value * 6);
    for (const o of [this.ghostBox, this.ghostRing, this.ghostDot]) (o.material as THREE.MeshBasicMaterial).color.copy(col);
    (this.ghostEdges.material as THREE.LineBasicMaterial).color.copy(col);
    const b = p.box;
    this.ghostBox.visible = this.ghostEdges.visible = !!b;
    if (b) {
      for (const o of [this.ghostBox, this.ghostEdges]) {
        o.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
        o.scale.set(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
      }
      (this.ghostBox.material as THREE.MeshBasicMaterial).opacity = 0.16 * pulse;
      (this.ghostEdges.material as THREE.LineBasicMaterial).opacity = 0.9 * pulse;
    }
    this.ghostRing.visible = p.radius > 0;
    this.ghostRing.position.set(p.pos.x, p.pos.y + 0.05, p.pos.z);
    this.ghostRing.scale.setScalar(Math.max(0.3, p.radius));
    (this.ghostRing.material as THREE.MeshBasicMaterial).opacity = 0.8 * pulse;
    this.ghostDot.position.set(p.pos.x, p.pos.y + 0.05, p.pos.z);
    this.ghostDot.scale.setScalar(0.25);
    (this.ghostDot.material as THREE.MeshBasicMaterial).opacity = 0.5 * pulse;
  }

  /** Per frame, before drawing: moves the pools on and sizes the particles for this camera and canvas. */
  update(dt: number, camera: THREE.PerspectiveCamera, heightPx: number) {
    this.time.value += dt;
    this.scale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    this.glow.update(dt);
    this.dust.update(dt);
    this.tracers.update(dt, camera.position);
    this.camQ.copy(camera.quaternion);
    this.updateBlades(dt);
    this.rings.update(dt);
    this.wide.update(dt);
    this.shells.update(dt);
    this.scorch.update(dt);
    for (let i = 0; i < this.bubbles.length; i++) if (this.bubbleSeen[i] !== this.frameN) this.bubbles[i]!.visible = false;
  }

  /** New round: clear the marks and anything mid-air. */
  reset() {
    this.markN = 0; this.marks.count = 0; this.marks.visible = false;
    this.glow.clear(); this.dust.clear(); this.tracers.clear();
    this.rings.clear(); this.wide.clear(); this.shells.clear(); this.scorch.clear();
  }
}

const rnd = (k: number) => (Math.random() * 2 - 1) * k;

/** Lit, smooth smoke that billows slowly (inward only, so it never looks bigger than it blocks) with a soft edge. */
function smokeMaterial(time: { value: number }) {
  // DoubleSide: from inside the cloud you see its inner faces (flipped normals face you, so the soft edge stays
  // opaque) instead of nothing. Set here, never toggled: it's part of the program, which warm() compiles.
  // forceSinglePass: a transparent DoubleSide material is otherwise drawn in two passes that flip `side` and set
  // needsUpdate every frame (a second program and per-frame program checks).
  const m = new THREE.MeshStandardMaterial({ color: "#a7afb9", roughness: 1, metalness: 0, transparent: true, opacity: 0.97, side: THREE.DoubleSide, forceSinglePass: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = "uniform float uTime;\n" + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec3 seed = modelMatrix[3].xyz;
      float k = sin(position.x * 3.1 + uTime * 0.9 + seed.x) * sin(position.y * 2.7 - uTime * 0.7 + seed.z) * sin(position.z * 3.3 + uTime * 0.8);
      transformed *= 0.92 + 0.08 * k;`);
    s.fragmentShader = s.fragmentShader.replace("#include <dithering_fragment>", `#include <dithering_fragment>
      gl_FragColor.a *= smoothstep(0.0, 0.4, abs(dot(normal, normalize(vViewPosition))));
      // inner faces (seen from inside) facing away from the sun lit near-black: lift them to a grey haze
      if (!gl_FrontFacing) gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.6, 0.63, 0.67));`);
  };
  return m;
}

/** Translucent energy wall: bright edges and slow scan lines. */
function wallMaterial(time: { value: number }) {
  // mint: clear of both team colours
  const m = new THREE.MeshStandardMaterial({ color: "#a8f0d4", transparent: true, opacity: 0.45, emissive: "#2f8f6e", emissiveIntensity: 0.7, roughness: 0.35, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = "varying vec3 vObj;\nvarying float vWY;\n" + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vObj = position;
      vWY = (modelMatrix * vec4(transformed, 1.0)).y;`);
    s.fragmentShader = "uniform float uTime;\nvarying vec3 vObj;\nvarying float vWY;\n" + s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      vec3 q = abs(vObj) * 2.0;
      float mid = q.x + q.y + q.z - max(q.x, max(q.y, q.z)) - min(q.x, min(q.y, q.z));
      float edge = smoothstep(0.86, 1.0, mid);
      float scan = 0.5 + 0.5 * sin(vWY * 24.0 - uTime * 4.0);
      totalEmissiveRadiance *= 1.0 + edge * 3.0 + scan * 0.35;
      diffuseColor.a = min(1.0, diffuseColor.a + edge * 0.4);`);
  };
  return m;
}

/** A rim light on a hero material (view-space fresnel, a few ALU): enemies read against any background. */
/** abs(): on a skirt stretched over a stride the normals can point away from you, and it glowed all over. */
/** `lift`: adds that share of the surface's own colour as light, so a dark suit reads in the shade too. */
export function rimLight(m: THREE.Material, color: string, strength: number, lift = 0) {
  const rim = { value: new THREE.Color(color).multiplyScalar(strength) };
  if (lift) m.customProgramCacheKey = () => `lift${lift}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uRim = rim;
    s.fragmentShader = "uniform vec3 uRim;\n" + s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      totalEmissiveRadiance += uRim * pow(1.0 - min(abs(dot(normal, normalize(vViewPosition))), 1.0), 3.0)${lift ? ` + diffuseColor.rgb * ${lift.toFixed(2)}` : ""};`);
  };
}

/** Undertow's whirlpool: four arms curling in to the centre, brightest at the rim (white: the material tints it). */
function spiralTexture() {
  const s = 256, cv = document.createElement("canvas");
  cv.width = cv.height = s;
  const x = cv.getContext("2d")!, h = s / 2;
  x.lineCap = "round";
  for (let arm = 0; arm < 4; arm++) {
    for (let i = 0; i < 90; i++) {
      const k = i / 90, a = arm * (Math.PI / 2) + k * Math.PI * 2.2, r = h * (0.08 + 0.9 * k);
      const a2 = a + Math.PI * 2.2 / 90, r2 = h * (0.08 + 0.9 * (k + 1 / 90));
      x.strokeStyle = `rgba(255,255,255,${0.15 + 0.75 * k * (1 - k) * 2})`;
      x.lineWidth = 3 + 9 * k;
      x.beginPath(); x.moveTo(h + Math.cos(a) * r, h + Math.sin(a) * r); x.lineTo(h + Math.cos(a2) * r2, h + Math.sin(a2) * r2); x.stroke();
    }
  }
  const g = x.createRadialGradient(h, h, 0, h, h, h); // a soft dark-to-glow body under the arms
  g.addColorStop(0, "rgba(255,255,255,0.35)"); g.addColorStop(0.7, "rgba(255,255,255,0.12)"); g.addColorStop(0.95, "rgba(255,255,255,0.5)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.globalCompositeOperation = "destination-over";
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Thornbed's ground: dark earth, a tangle of vines with thorns, fading at the edge. */
function brambleTexture() {
  const s = 256, cv = document.createElement("canvas");
  cv.width = cv.height = s;
  const x = cv.getContext("2d")!, h = s / 2;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const g = x.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, "rgba(28,40,18,0.75)"); g.addColorStop(0.85, "rgba(28,40,18,0.55)"); g.addColorStop(1, "rgba(28,40,18,0)");
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  x.lineCap = "round";
  for (let v = 0; v < 26; v++) {
    let px = h + (rand() - 0.5) * s * 0.8, py = h + (rand() - 0.5) * s * 0.8, a = rand() * 6.283;
    x.strokeStyle = rand() < 0.5 ? "rgba(70,110,40,0.95)" : "rgba(110,150,60,0.9)";
    x.lineWidth = 2 + rand() * 3;
    for (let i = 0; i < 14; i++) {
      const nx = px + Math.cos(a) * 9, ny = py + Math.sin(a) * 9;
      if (Math.hypot(nx - h, ny - h) > h * 0.92) break;
      x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke();
      if (i % 3 === 1) { // a thorn
        const ta = a + (rand() < 0.5 ? 1.4 : -1.4);
        x.beginPath(); x.moveTo(nx, ny); x.lineTo(nx + Math.cos(ta) * 6, ny + Math.sin(ta) * 6); x.stroke();
      }
      px = nx; py = ny; a += (rand() - 0.5) * 1.1;
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Thornbed's spikes: ~30 thin thorns leaning every way inside a unit disc, one geometry (scaled per bed in x and z). */
function spikesGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  let seed = 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 30; i++) {
    const a = rand() * 6.283, d = Math.sqrt(rand()) * 0.9, h = 0.18 + rand() * 0.22;
    const g = new THREE.ConeGeometry(0.025, h, 4).translate(0, h / 2, 0);
    g.rotateZ((rand() - 0.5) * 0.9).rotateX((rand() - 0.5) * 0.9).translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}
