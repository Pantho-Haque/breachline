// What moves on a Dhaka map without touching a fight: the street behind the spawn railings, what each neighbourhood has overhead
// (metro, crane, planes), crows. The map's file says what goes where (tools/maps/dress.py).
// Only drawn, never in the rules: nothing here stops a bullet, hides a player or is the same on two screens.
import * as THREE from "three";
import { isTouch } from "../lib/touch";
import type { Settings } from "@/lib/storage";
import { Crowd, type Places as People } from "./crowd";

/** A street lane along x at `z`; Bangladesh drives on the left. */
type Lane = { z: number; dir: number; speed: number; n: number; kinds: string[] };
/** Something of the neighbourhood's own: "pass" goes a → b in `secs`, then nothing until the next `every`; "shuttle" goes a ⇄ b; "swing" turns about a. */
type Mover = { kind: string; how: "pass" | "shuttle" | "swing"; a: [number, number, number]; b?: [number, number, number]; every: number; secs?: number; turn?: number; yaw?: number };
export type Places = People & { lanes: Lane[]; movers: Mover[]; perches: [number, number, number][] };
const FROM = -60, SPAN = 280; // out of every sight line at both ends, where they turn round
const DECK = 11.3, STOP = 50, EVERY = 48, SLOW = 19.5, WAIT = 8, BRAKE = 0.6; // the metro's track height, its stop, seconds

/** Where a lane's i-th vehicle is at `t` seconds. */
export function along(lane: { dir: number; speed: number; n: number }, i: number, t: number) {
  const gap = SPAN / lane.n, wobble = Math.sin(t * 0.21 + i * 2.4) * 2 + Math.sin(i * 5.1) * gap * 0.12; // nobody keeps a perfect distance, nobody runs into the next one
  const s = (((i * gap + wobble + t * lane.speed) % SPAN) + SPAN) % SPAN;
  return FROM + (lane.dir > 0 ? s : SPAN - s);
}

/** The metro's middle along z, or null between trains: it brakes into the station, waits, and pulls away. */
export function metroAt(t: number) {
  const p = t % EVERY;
  if (p < SLOW) return STOP - BRAKE * (SLOW - p) ** 2;
  if (p < SLOW + WAIT) return STOP;
  const q = p - SLOW - WAIT;
  return q < SLOW ? STOP + BRAKE * q * q : null;
}

const AWAY = 24, HEARD = 45;

/** How far gone a crow is (0 on its perch, 10 far off) `s` seconds after a shot sent it up. */
export const flown = (s: number) => Math.max(0, Math.min(s, 10, AWAY - s));

/** Wires, flags and tinsel in the wind: a vertex's uv is how much it hangs and how much it flutters (tools/maps/dress.py). */
export function windy(m: THREE.Material, wind: { value: number }) {
  m.onBeforeCompile = (s) => {
    s.uniforms.wind = wind;
    s.vertexShader = `uniform float wind;\n${s.vertexShader}`.replace("#include <begin_vertex>", `#include <begin_vertex>
      float ph = (position.x + position.z) * 0.3, fl = sin(wind * 7.0 + (position.x + position.z) * 9.0) * 0.07 * uv.y;
      transformed += uv.x * vec3(sin(wind * 1.3 + ph), 0.3 * sin(wind * 1.9 + ph), cos(wind * 1.1 + ph)) * 0.2 + vec3(fl, 0.0, fl);`);
  };
  return m;
}

type Part = { b: THREE.BatchedMesh; id: number }; // a vehicle's place in one of the batches

export class Traffic {
  readonly wind = { value: 0 };
  private cars: { lane: Lane; i: number; ids: Part[] }[] = [];
  private trains: Part[][] = [[], []]; // southbound, northbound
  private crowd: Crowd | null = null;
  private crows: THREE.InstancedMesh | null = null;
  private movers: (Mover & { parts: Part[] })[] = [];
  private perches: Places["perches"] = [];
  private up: number[] = []; // when each crow last took off
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);

  constructor(private scene: THREE.Scene, private preset: Settings["preset"]) {}

  /** The map's vehicles, "V_<vehicle>_<surface>": one draw per surface for the lot. */
  add(parts: { kind: string; surface: string; geometry: THREE.BufferGeometry }[], materials: Record<string, THREE.Material>, places: Places) {
    if (!parts.length) return;
    this.crowd = new Crowd(this.scene, places, this.preset);
    this.perches = places.perches;
    this.up = places.perches.map(() => -AWAY);
    this.movers = places.movers.map((m) => ({ ...m, parts: [] }));
    const every = isTouch() || this.preset === "low" ? 2 : 1; // half as many on a phone (low by default) or a weak computer
    const list = places.lanes.flatMap((lane) => Array.from({ length: lane.n }, (_, i) => ({ lane, i, ids: [] as Part[] })).filter((c) => c.i % every === 0));
    for (const [surface, material] of Object.entries(materials)) {
      const own = parts.filter((p) => p.surface === surface), sum = (f: (g: THREE.BufferGeometry) => number) => own.reduce((n, p) => n + f(p.geometry), 0);
      const b = new THREE.BatchedMesh(list.length + 2 + this.movers.length, sum((g) => g.attributes.position!.count), sum((g) => g.index!.count), material);
      const geo = new Map(own.map((p) => [p.kind, b.addGeometry(p.geometry)]));
      b.sortObjects = false;
      const put = (kind: string) => { const g = geo.get(kind); return g === undefined ? [] : [{ b, id: b.addInstance(g) }]; };
      for (const c of list) c.ids.push(...put(c.lane.kinds[c.i % c.lane.kinds.length]!));
      for (const t of this.trains) t.push(...put("train"));
      for (const m of this.movers) m.parts.push(...put(m.kind));
      b.frustumCulled = false; // it is everywhere; each vehicle is culled on its own
      this.scene.add(b);
    }
    this.cars = list;
    // a crow: a body and two wings; flattening and flipping its height beats the wings
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0.22, 0.02, 0, -0.2, 0.02, 0.07, -0.2, 0.02, -0.07, 0.08, 0, 0, -0.12, 0, 0, -0.06, 0.16, 0.34, 0.08, 0, 0, -0.06, 0.16, -0.34, -0.12, 0, 0], 3));
    this.crows = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x16181c, side: THREE.DoubleSide }), this.perches.length);
    this.crows.frustumCulled = false;
    this.scene.add(this.crows);
    this.update(0);
  }

  kill() { this.crowd?.cheer(); }

  /** A shot sends the crows near it up, and the people near it down, then to the rail. */
  shot(at: { x: number; z: number }) {
    this.crowd?.hear(at);
    this.perches.forEach(([x, , z], i) => {
      if (this.wind.value - this.up[i]! >= AWAY && Math.hypot(x - at.x, z - at.z) < HEARD) this.up[i] = this.wind.value + (i % 5) * 0.12;
    });
  }

  private place(parts: Part[]) {
    this.m.compose(this.v, this.q, this.s);
    for (const { b, id } of parts) b.setMatrixAt(id, this.m);
  }

  update(dt: number, camera?: THREE.Camera) {
    const t = (this.wind.value += dt);
    this.crowd?.update(dt, camera);
    if (!this.crows) return;
    this.s.set(1, 1, 1);
    for (const c of this.cars) {
      const slow = c.lane.speed < 3;
      this.q.setFromEuler(this.e.set(Math.sin(t * (slow ? 3.4 : 2.1) + c.i * 1.7) * (slow ? 0.03 : 0.008), c.lane.dir > 0 ? 0 : Math.PI, 0)); // a rickshaw rolls with the pedals
      this.v.set(along(c.lane, c.i, t), -0.03, c.lane.z);
      this.place(c.ids);
    }
    this.q.setFromEuler(this.e.set(0, -Math.PI / 2, 0));
    this.trains.forEach((parts, k) => {
      const z = metroAt(t + (k * EVERY) / 2);
      this.v.set(k ? 77.7 : 82.3, z === null ? -50 : DECK, z === null ? 0 : k ? 2 * STOP - z : z); // between trains it waits under the ground
      this.place(parts);
    });
    this.movers.forEach((m, i) => {
      const k = (t / m.every + i * 0.37) % 1, wave = 0.5 - 0.5 * Math.cos(k * Math.PI * 2), [ax, ay, az] = m.a, [bx, by, bz] = m.b ?? m.a;
      const along = m.how === "shuttle" ? Math.min(1, Math.max(0, wave * 1.4 - 0.2)) : (k * m.every) / (m.secs ?? 1); // a lift waits at both ends
      const gone = m.how === "pass" && along > 1, yaw = m.how === "swing" ? (wave - 0.5) * (m.turn ?? 1) * 2 : m.how === "pass" ? Math.atan2(az - bz, bx - ax) : m.yaw ?? 0;
      this.q.setFromEuler(this.e.set(0, yaw, 0));
      this.v.set(ax + (bx - ax) * along, gone ? -90 : ay + (by - ay) * along, az + (bz - az) * along);
      this.place(m.parts);
    });
    this.perches.forEach(([x, y, pz], i) => {
      const since = Math.max(0, t - this.up[i]!), k = flown(since), a = i * 2.4 + k * 0.22, back = since > AWAY - 10 ? Math.PI : 0;
      this.v.set(x + Math.cos(a) * k * 6, y + k * 2.4, pz + Math.sin(a) * k * 6);
      this.q.setFromEuler(this.e.set(0, k > 0 ? back - a : i * 1.9, 0));
      this.s.set(1, k > 0 ? Math.sin(t * 22 + i) * 1.3 : -0.5, k > 0 ? 1 : 0.35); // wings folded down on the perch
      this.crows!.setMatrixAt(i, this.m.compose(this.v, this.q, this.s));
    });
    this.crows.instanceMatrix.needsUpdate = true;
  }
}
