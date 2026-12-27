// The people of a Dhaka map: walking the footbridges and pavements, watching from the balconies. Only drawn, like the
// traffic: they stop no bullet, stand nowhere a player can go, and never face a shooter, so they give nobody away.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { isTouch } from "../lib/touch";
import type { Settings } from "@/lib/storage";
import { sober } from "./sober";

/** Where people go, from the map's file (tools/maps/dress.py): ways are x, y, z points, stands are x, y, z and the way out from the wall. */
export type Places = { ways: { every: number; p: number[] }[]; stands: number[] };

const WAIST = 0.95, SHOULDER = 1.4, HIP = 0.88;
const SKIN = [0.42, 0.24, 0.14], HAIR = [0.02, 0.018, 0.018], SHOE = [0.06, 0.05, 0.05];
const TOPS = [0xd8d3c4, 0x3e6b8f, 0x8c3b2e, 0x4c7a4a, 0xc79a3a, 0x5c4a7d, 0xb7c3c9, 0x2f3f52, 0x9a6b45], LOWS = [0x2b3442, 0x55606b, 0x6b4a34, 0x34503f, 0x3b2f4a, 0x7a7466];
const LIMB = { body: 0, legL: 1, legR: 2, armL: 3, armR: 4 };

/** One person facing +x, about 300 triangles. `dye` 1: the top's colour, 2: the lower half's, 0: its own. */
function person(woman: boolean) {
  const out: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, limb: number, dye: number, c: number[] = [1, 1, 1]) => {
    const n = g.attributes.position!.count, fill = (size: number, v: number[]) => new THREE.Float32BufferAttribute(Array.from({ length: n * size }, (_, i) => v[i % size]!), size);
    g.deleteAttribute("uv");
    g.setAttribute("color", fill(3, c));
    g.setAttribute("part", fill(2, [limb, dye]));
    out.push(g);
  };
  const tube = (r1: number, r0: number, y0: number, y1: number, x: number, z: number, seg = 6) => new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1, true).translate(x, (y0 + y1) / 2, z);
  const w = woman ? 0.9 : 1;
  add(tube(0.17 * w, 0.14 * w, WAIST, SHOULDER, 0, 0, 8).scale(0.72, 1, 1.12), 0, 1); // chest
  add(new THREE.SphereGeometry(0.17 * w, 8, 2, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.72, 0.5, 1.12).translate(0, SHOULDER, 0), 0, 1); // shoulders
  add(tube(0.05, 0.055, 1.44, 1.56, 0, 0, 6), 0, 0, SKIN);
  add(new THREE.SphereGeometry(0.105, 8, 6).scale(1, 1.2, 0.86).translate(0.015, 1.64, 0), 0, 0, SKIN);
  add(new THREE.SphereGeometry(0.118, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 1.12, 0.9).rotateZ(0.35).translate(-0.012, 1.655, 0), 0, 0, HAIR);
  if (woman) { // a sari: one long skirt, its end over the shoulder, hair tied back
    add(tube(0.135, 0.24, 0.06, WAIST + 0.04, 0, 0, 10).scale(0.85, 1, 1.05), 0, 2);
    add(new THREE.BoxGeometry(0.03, 0.62, 0.2).rotateX(0.18).translate(-0.135, 1.16, 0.09), 0, 2);
    add(new THREE.SphereGeometry(0.055, 6, 4).translate(-0.12, 1.6, 0), 0, 0, HAIR);
  } else add(tube(0.15, 0.155, HIP - 0.06, WAIST + 0.04, 0, 0, 9).scale(0.78, 1, 1.08), 0, 1); // the shirt hangs over the hips
  for (const s of [-1, 1]) {
    const leg = s < 0 ? LIMB.legL : LIMB.legR, arm = s < 0 ? LIMB.armL : LIMB.armR;
    if (!woman) add(tube(0.08, 0.055, 0.07, HIP, 0, s * 0.085), leg, 2);
    add(new THREE.BoxGeometry(0.23, 0.075, 0.085).translate(0.05, 0.04, s * 0.085), woman ? 0 : leg, 0, SHOE);
    add(tube(0.05, 0.043, 1.14, SHOULDER, 0, s * 0.215 * w, 6), arm, 1);
    add(tube(0.037, 0.028, 0.88, 1.14, 0.01, s * 0.225 * w, 6), arm, 0, SKIN);
    add(new THREE.BoxGeometry(0.06, 0.09, 0.03).translate(0.015, 0.84, s * 0.225 * w), arm, 0, SKIN);
  }
  return mergeGeometries(out);
}

/** Limbs turn about their joints: act = legs' swing, left and right arm (0 down, 1 straight up), bend at the waist. */
function jointed(m: THREE.Material) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = `attribute vec2 part;\nattribute vec4 act;\nattribute vec3 top;\nattribute vec3 low;
      vec2 turn(vec2 p, float a) { float c = cos(a), n = sin(a); return vec2(c * p.x + n * p.y, c * p.y - n * p.x); }
      vec3 pose(vec3 p, float at) { // at 0: a direction
        float l = part.x;
        if (l > 0.5 && l < 2.5) { p.y -= ${HIP} * at; p.xy = turn(p.xy, act.x * (l < 1.5 ? -1.0 : 1.0)); p.y += ${HIP} * at; }
        if (l > 2.5) {
          float up = l < 3.5 ? act.y : act.z, side = l < 3.5 ? -1.0 : 1.0;
          p.y -= ${SHOULDER} * at; p.xy = turn(p.xy, -up * 2.75 + act.x * 0.8 * (l < 3.5 ? 1.0 : -1.0)); p.zy = turn(p.zy, side * 0.35 * up); p.y += ${SHOULDER} * at;
        }
        if (l > 2.5 || (l < 0.5 && position.y > ${WAIST - 0.02})) { p.y -= ${WAIST} * at; p.xy = turn(p.xy, act.w); p.y += ${WAIST} * at; }
        return p;
      }\n${s.vertexShader}`
      .replace("#include <color_vertex>", "#include <color_vertex>\nif (part.y > 1.5) vColor.rgb = low; else if (part.y > 0.5) vColor.rgb = top;")
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nobjectNormal = pose(objectNormal, 0.0);")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = pose(transformed, 1.0);");
  };
  return m;
}

/** The point `s` metres along a way (it starts over at the end), and which way it runs there. */
export function onWay(p: number[], s: number) {
  const L = length(p);
  s = ((s % L) + L) % L;
  for (let i = 3; ; i += 3) {
    const dx = p[i]! - p[i - 3]!, dz = p[i + 2]! - p[i - 1]!, l = Math.hypot(dx, dz);
    if (s <= l || i + 3 >= p.length) return { x: p[i - 3]! + (dx * s) / l, y: p[i - 2]!, z: p[i - 1]! + (dz * s) / l, dx: dx / l, dz: dz / l };
    s -= l;
  }
}

/** What someone does `s` seconds after a shot near them: "duck" first, then "hot" (leaning out, waving, running), then calm. */
export const mood = (s: number) => (s < 0.8 ? "duck" : s < 8 ? "hot" : "calm");

const HEARD = 38;
type Someone = { way?: number[]; s: number; dir: number; at: number[]; seed: number; shot: number; kill: number; pose: number[]; turn: number; mesh: THREE.InstancedMesh; top: THREE.Color; low: THREE.Color; x: number; z: number };

export class Crowd {
  private all: Someone[] = [];
  private t = 0;
  private o = new THREE.Object3D();
  private meshes: THREE.InstancedMesh[] = [];
  private look = new THREE.Vector3();

  constructor(scene: THREE.Scene, places: Places, preset: Settings["preset"]) {
    const every = isTouch() || preset === "low" ? 2 : 1, list: Omit<Someone, "mesh" | "top" | "low">[] = [];
    const add = (p: Partial<Someone>) => { const n = list.length, seed = (n * 0.61803) % 1; list.push({ s: 0, dir: 1, at: [], seed, shot: -99, kill: -99, pose: [0, 0, 0, 0], turn: 0, x: 0, z: 0, ...p }); };
    for (const w of places.ways) for (let k = 0; k * w.every < length(w.p); k += every) add({ way: w.p, s: k * w.every + ((k * 7) % 5) * 0.5, dir: k % 4 < 2 ? 1 : -1 });
    for (let i = 0; i < places.stands.length; i += 5 * every) add({ at: places.stands.slice(i, i + 5) });
    const mat = sober(jointed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
    [false, true].forEach((woman) => {
      const mine = list.filter((_, i) => (i % 5 === 1 || i % 5 === 3) === woman);
      if (!mine.length) return;
      const g = person(woman), attr = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(mine.length * n), n), top = attr(3), low = attr(3), act = attr(4);
      g.setAttribute("top", top); g.setAttribute("low", low); g.setAttribute("act", act);
      const mesh = new THREE.InstancedMesh(g, mat, mine.length);
      mesh.frustumCulled = false; // they are all over the map: update() picks who is drawn
      this.meshes.push(mesh);
      scene.add(mesh);
      for (const p of mine) this.all.push({ ...p, mesh, top: new THREE.Color(TOPS[Math.floor(p.seed * 89) % TOPS.length]), low: new THREE.Color((woman ? TOPS : LOWS)[Math.floor(p.seed * 53) % LOWS.length]) });
    });
    this.update(0);
  }

  /** Someone fired there: the people near it react. Steady fire keeps them up at the rail, not ducking again. */
  hear(at: { x: number; z: number }) {
    for (const p of this.all) if (Math.hypot(p.x - at.x, p.z - at.z) < HEARD) p.shot = this.t - p.shot > 8 ? this.t + p.seed * 0.35 : Math.max(p.shot, this.t - 1);
  }

  /** A kill: everybody cheers, all over the map, so it says nothing about where. */
  cheer() { for (const p of this.all) p.kill = this.t + p.seed * 0.5; }

  /** Moves everyone; with a camera, only those before it and near enough to make out are drawn. */
  update(dt: number, camera?: THREE.Camera) {
    const t = (this.t += dt), o = this.o, eye = camera?.position;
    camera?.getWorldDirection(this.look);
    for (const mesh of this.meshes) mesh.count = 0;
    for (const p of this.all) {
      const m = t < p.shot ? "calm" : mood(t - p.shot), cheer = t > p.kill && t - p.kill < 2.6, w = t * (0.7 + p.seed * 0.6) + p.seed * 40;
      const wave = Math.sin(t * (7 + p.seed * 3) + p.seed * 9);
      let swing = 0, left = 0, right = 0, bend = 0, turn: number, hop = 0;
      if (p.way) {
        const stops = m === "hot" && p.seed < 0.5; // half of them watch from the rail, the rest hurry on
        const v = m === "duck" || stops || cheer ? 0 : m === "hot" ? 2.7 : 1.05 + p.seed * 0.4;
        p.s += v * p.dir * dt;
        const q = onWay(p.way, p.s), side = stops || cheer ? 0.95 : 0.7; // keep left
        const nx = q.dz * p.dir, nz = -q.dx * p.dir;
        p.x += (q.x + nx * side - p.x) * (dt ? Math.min(1, dt * 6) : 1); p.z += (q.z + nz * side - p.z) * (dt ? Math.min(1, dt * 6) : 1);
        if (Math.hypot(q.x - p.x, q.z - p.z) > 4) { p.x = q.x; p.z = q.z; } // back to the start of an open way
        o.position.set(p.x, q.y, p.z);
        turn = v ? Math.atan2(-q.dz * p.dir, q.dx * p.dir) : Math.atan2(-nz, nx);
        if (v) swing = Math.sin(p.s * (m === "hot" ? 2.6 : 4.2) + p.seed * 9) * (m === "hot" ? 0.8 : 0.48);
        else { bend = 0.3; if (m === "hot") right = p.seed < 0.25 ? 0.6 + wave * 0.12 : 0.15; }
      } else {
        const [x, y, z, nx, nz] = p.at as [number, number, number, number, number], look = Math.sin(w * 0.5) * 0.7;
        p.x = x; p.z = z;
        o.position.set(x, y, z);
        turn = Math.atan2(-nz, nx) + (m === "hot" ? Math.sin(w * 1.6) * 0.5 : look);
        bend = m === "hot" ? 0.5 : 0.16 + Math.sin(w * 0.3) * 0.12;
        left = right = 0.2; // hands on the rail
        if (m === "hot") { right = 0.62 + wave * 0.12; if (p.seed > 0.6) left = 0.62 - wave * 0.12; } // pointing, calling
        else if (Math.sin(w * 0.23) > 0.86) right = 0.85 + Math.sin(t * 9) * 0.08; // a wave to somebody below
      }
      if (cheer) { left = right = 0.95 + wave * 0.05; bend = 0; swing = 0; hop = Math.abs(Math.sin(t * 6 + p.seed * 6)) * 0.16; }
      const k = dt ? Math.min(1, dt * 9) : 1; // everything eases
      [swing, left, right, bend].forEach((v, j) => { p.pose[j]! += (v - p.pose[j]!) * (j ? k : dt ? Math.min(1, dt * 20) : 1); });
      p.turn += Math.atan2(Math.sin(turn - p.turn), Math.cos(turn - p.turn)) * k;
      o.position.y += hop;
      o.rotation.y = p.turn;
      const h = 0.94 + p.seed * 0.1, low = m === "duck" && !cheer ? 0.62 : 1;
      o.scale.set(h, h * low, h);
      o.updateMatrix();
      if (eye) {
        const dx = p.x - eye.x, dy = o.position.y + 1 - eye.y, dz = p.z - eye.z, d = Math.hypot(dx, dy, dz);
        if (d > 75 || (d > 8 && dx * this.look.x + dy * this.look.y + dz * this.look.z < d * 0.35)) continue;
      }
      const i = p.mesh.count++, a = p.mesh.geometry.attributes as Record<"act" | "top" | "low", THREE.InstancedBufferAttribute>;
      p.mesh.setMatrixAt(i, o.matrix);
      a.act.setXYZW(i, p.pose[0]!, p.pose[1]!, p.pose[2]!, p.pose[3]!);
      a.top.setXYZ(i, p.top.r, p.top.g, p.top.b);
      a.low.setXYZ(i, p.low.r, p.low.g, p.low.b);
    }
    for (const { instanceMatrix, geometry: { attributes: a } } of this.meshes) for (const b of [instanceMatrix, a.act!, a.top!, a.low!]) b.needsUpdate = true;
  }
}

function length(p: number[]) {
  let L = 0;
  for (let i = 3; i < p.length; i += 3) L += Math.hypot(p[i]! - p[i - 3]!, p[i + 2]! - p[i - 1]!);
  return L;
}
