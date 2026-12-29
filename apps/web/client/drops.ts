// Guns on the floor. One let go of falls out of the hand, tumbles, bounces and lies there a moment; then it rises and floats,
// slowly turning, with its name over it. One that is taken flies into the hand that takes it.
import * as THREE from "three";
import { WEAPONS, type Drop, type GameEvent, type Match } from "@tokkor/game";
import { gunMesh, type GunModel } from "./guns";
import { smooth } from "./handling";

const G = 9.8, UP = 1.1, FLOOR = 0.05, HOVER = 0.95, LOW = 0.3, BOUNCE = 0.24, LIE = 0.3;
/** How long a taken gun flies, and a hand reaches for it (seconds). */
export const REACH = 0.2;

/** Seconds a gun let go of `h` metres over its resting height falls: a little up first, then down. */
export const fallTime = (h: number) => (UP + Math.sqrt(UP * UP + 2 * G * Math.max(0, h))) / G;
/** Its height over where it comes to rest, `t` seconds after it left a hand `h` metres above that: down, one small bounce, still. */
export function fallHeight(t: number, h: number) {
  const T = fallTime(h);
  if (t < T) return h + UP * t - (G / 2) * t * t;
  const b = (t - T) / BOUNCE;
  return b < 1 ? 0.07 * 4 * b * (1 - b) : 0;
}

/** Where a hand is: the start of a fall, the end of a flight. */
export interface Hand { at: THREE.Vector3; turn: THREE.Quaternion }
interface Item { root: THREE.Group; gun: THREE.Group; label: THREE.Sprite; glow: THREE.Mesh; halo: THREE.Sprite; edge: THREE.MeshBasicMaterial; edges: THREE.Mesh[]; weapon: string; from: Hand; at: THREE.Vector3; yaw: number; t: number; up: number; seen: number; taker: string; left: number; start: Hand }

const labels = new Map<string, THREE.CanvasTexture>(), middles = new Map<string, THREE.Vector3>();
function labelOf(id: string) {
  let t = labels.get(id);
  if (t) return t;
  const c = document.createElement("canvas"); c.width = 384; c.height = 96;
  const x = c.getContext("2d")!, w = WEAPONS[id];
  x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round"; x.strokeStyle = "rgba(0,0,0,0.85)";
  x.font = "800 50px system-ui, sans-serif"; x.lineWidth = 9; x.fillStyle = "#fff";
  x.strokeText(w?.name ?? id, 192, 34); x.fillText(w?.name ?? id, 192, 34);
  x.font = "700 30px system-ui, sans-serif"; x.lineWidth = 6; x.fillStyle = "#ffd98a";
  x.strokeText(w?.cls ?? "", 192, 76); x.fillText(w?.cls ?? "", 192, 76);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  labels.set(id, t);
  return t;
}
const glowGeo = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
/** A round soft light: colours from its middle to its rim. */
function light(stops: [number, string][]) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d")!, g = x.createRadialGradient(64, 64, 2, 64, 64, 64);
  for (const [at, color] of stops) g.addColorStop(at, color);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let glowMap: THREE.CanvasTexture | null = null, haloMap: THREE.CanvasTexture | null = null;
const glowOf = () => (glowMap ??= light([[0, "rgba(255,226,170,0.75)"], [0.55, "rgba(255,214,140,0.28)"], [1, "rgba(255,214,140,0)"]]));
const haloOf = () => (haloMap ??= light([[0, "rgba(255,246,214,1)"], [0.22, "rgba(255,222,120,0.85)"], [0.5, "rgba(255,190,60,0.38)"], [0.78, "rgba(255,176,40,0.1)"], [1, "rgba(255,176,40,0)"]]));

/** A gold line of light round a gun: the same shape a little bigger, seen from inside, so only its rim shows. */
function edgeOf() {
  const m = new THREE.MeshBasicMaterial({ color: "#ffdf7a", side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  m.customProgramCacheKey = () => "drop-edge";
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      mvPosition.xyz += normalize(normalMatrix * normal) * 0.0032 * max(2.0, -mvPosition.z); // as wide on the screen from anywhere
      gl_Position = projectionMatrix * mvPosition;`);
  };
  return m;
}

const A = new THREE.Vector3(), Q = new THREE.Quaternion(), LYING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);

export class Drops {
  readonly items = new Map<number, Item>();
  /** The gun in reach of whoever we look through: the card on the screen names it, brighter glow. */
  near = -1;
  /** Called where a falling gun hits the floor. */
  landed?: (at: THREE.Vector3) => void;
  private frame = 0;
  private from = new Map<string, string>(); private to = new Map<string, string>(); // weapon → who let go of it, who took it, since the last frame
  constructor(private scene: THREE.Object3D, private guns: Map<string, GunModel>) {}

  event(e: GameEvent) {
    if (e.t === "drop") this.from.set(e.weapon, e.id);
    else if (e.t === "pickup" && WEAPONS[e.item]) this.to.set(e.item, e.id);
  }

  make(weapon: string, yaw = 0): Item {
    const root = new THREE.Group(), gun = new THREE.Group(), mesh = gunMesh(weapon, this.guns);
    let mid = middles.get(weapon);
    if (!mid) middles.set(weapon, (mid = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3())));
    mesh.position.copy(mid).negate(); // it turns about its middle, not its grip
    gun.add(mesh);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelOf(weapon), transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    label.scale.set(0.76, 0.19, 1);
    const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: glowOf(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloOf(), transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    const edge = edgeOf(), edges: THREE.Mesh[] = [];
    mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) edges.push(o as THREE.Mesh); });
    edges.forEach((o, i) => { o.add((edges[i] = new THREE.Mesh(o.geometry, edge))); });
    root.add(gun, halo, label, glow);
    const hand = (): Hand => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion() });
    return { root, gun, label, glow, halo, edge, edges, weapon, from: hand(), start: hand(), at: new THREE.Vector3(), yaw, t: 0, up: 0, seen: 0, taker: "", left: 0 };
  }

  /** `hand`: where the weapon hand of player `id` is now, written into `out`; false when that isn't known. */
  update(m: Match, dt: number, clock: number, eye: THREE.Vector3, hand: (id: string, out: Hand) => boolean) {
    const f = ++this.frame;
    for (const d of m.drops) {
      let o = this.items.get(d.id);
      if (!o) this.items.set(d.id, (o = this.add(d, hand)));
      o.seen = f;
    }
    for (const [id, o] of this.items) {
      if (o.seen !== f) {
        if (!o.taker) { // gone from the floor: taken, or swept away with the round
          const who = this.to.get(o.weapon);
          if (!who) { this.remove(id, o); continue; }
          o.taker = who; o.left = REACH; o.start.at.copy(o.gun.position); o.start.turn.copy(o.gun.quaternion);
          o.label.visible = o.glow.visible = o.halo.visible = false; for (const e of o.edges) e.visible = false;
        }
        o.left -= dt;
        if (o.left <= 0 || !hand(o.taker, o.from)) { this.remove(id, o); continue; }
        const k = smooth(1 - o.left / REACH);
        o.gun.position.lerpVectors(o.start.at, o.from.at, k); o.gun.position.y += Math.sin(Math.PI * k) * 0.08;
        o.gun.quaternion.slerpQuaternions(o.start.turn, o.from.turn, k);
        continue;
      }
      this.rest(o, dt, clock, eye, id === this.near);
    }
    this.from.clear(); this.to.clear();
  }

  private add(d: Drop, hand: (id: string, out: Hand) => boolean) {
    const o = this.make(d.weapon, d.id * 2.4), who = this.from.get(d.weapon);
    o.at.set(d.pos.x, d.pos.y + FLOOR, d.pos.z);
    if (!who || !hand(who, o.from) || o.from.at.distanceTo(o.at) > 3.5) { o.from.at.copy(o.at).y += 1; o.from.turn.setFromAxisAngle(Y, o.yaw); }
    this.scene.add(o.root);
    return o;
  }

  private rest(o: Item, dt: number, clock: number, eye: THREE.Vector3, near: boolean) {
    const p = o.gun.position, h = Math.max(0, o.from.at.y - o.at.y), T = fallTime(h);
    if (o.t < T && o.t + dt >= T) this.landed?.(o.at);
    o.t += dt;
    const x = Math.min(1, o.t / T), far = Math.hypot(eye.x - o.at.x, eye.z - o.at.z);
    // standing over it, it stays low, out of your face
    const want = o.t < T + BOUNCE + LIE ? 0 : far < 0.75 && eye.y > o.at.y && eye.y < o.at.y + 2.2 ? LOW : HOVER;
    o.up += (want - o.up) * Math.min(1, dt * 4.5);
    const lift = o.up / HOVER, held = smooth(lift);
    if (lift > 0.02) o.yaw += dt * 0.8 * held;
    p.set(o.from.at.x + (o.at.x - o.from.at.x) * x, o.at.y + fallHeight(o.t, h) + o.up + Math.sin(clock * 2 + o.yaw * 0.1) * 0.03 * held, o.from.at.z + (o.at.z - o.from.at.z) * x);
    // in the air it turns over from how it was held to lying on its side; floating, it stands up
    const q = o.gun.quaternion.setFromAxisAngle(Y, o.yaw).multiply(Q.copy(LYING).slerp(Q2, held));
    if (x < 1) { q.slerp(A4.copy(o.from.turn), 1 - smooth(x)); q.multiply(Q.setFromAxisAngle(X, Math.sin(Math.PI * x) * 0.9)); }
    else if (o.t < T + BOUNCE) q.multiply(Q.setFromAxisAngle(Y, Math.sin(((o.t - T) / BOUNCE) * Math.PI) * 0.16)); // rocks as it bounces
    const dist = A.copy(eye).distanceTo(o.at), show = smooth((o.t - T) / 0.3) * THREE.MathUtils.clamp((26 - dist) / 8, 0, 1), big = THREE.MathUtils.clamp(dist / 5, 1, 2.2); // readable from afar
    o.glow.visible = show > 0.01; o.label.visible = o.glow.visible && !near;
    o.label.position.set(o.at.x, p.y + 0.2 + 0.1 * big, o.at.z);
    o.label.material.opacity = show * 0.9;
    o.label.scale.set(0.76 * big, 0.19 * big, 1);
    o.glow.position.set(o.at.x, o.at.y - FLOOR + 0.015, o.at.z);
    (o.glow.material as THREE.MeshBasicMaterial).opacity = show * (near ? 0.75 : 0.4);
    // afloat it shines: a slow breath of gold behind it and along its edge, seen from much further than its name can be read
    const shine = held * THREE.MathUtils.clamp((50 - dist) / 12, 0, 1), beat = 0.5 + 0.5 * Math.sin(clock * 3.2);
    o.halo.visible = shine > 0.01; for (const e of o.edges) e.visible = o.halo.visible;
    o.halo.position.copy(p).addScaledVector(A.copy(p).sub(eye).normalize(), 0.3); // behind the gun, whichever side you look from
    o.halo.scale.setScalar((1.5 + 0.15 * beat) * THREE.MathUtils.clamp(dist / 7, 1, 2.6));
    o.halo.material.opacity = shine * (0.8 + 0.2 * beat); o.edge.opacity = shine * (0.75 + 0.25 * beat);
  }

  private remove(id: number, o: Item) {
    o.root.removeFromParent(); this.items.delete(id);
    o.label.material.dispose(); (o.glow.material as THREE.Material).dispose(); o.halo.material.dispose(); o.edge.dispose(); // the pictures and shapes are shared
  }
}
const Q2 = new THREE.Quaternion(), A4 = new THREE.Quaternion();
