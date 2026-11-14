// Gun models: first person (viewmodel) and in heroes' hands. Owned by the guns work.
// Models: Quaternius "Ultimate Guns Pack" (CC0), assets-src/guns/glb/<pack name>.glb, see CREDITS.md.
// Each model becomes ONE shared geometry (vertex colours, two groups: matte + metal), so a gun is
// 2 draw calls and every avatar/viewmodel copy shares geometry and materials.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { WEAPONS } from "@breachline/game";

/** `tint` multiplies the matte parts (furniture, polymer) so guns sharing a model still read apart; `scope` mounts
 * the pack's Scope_2 on the receiver; `red` a red-dot sight (aimed down, its reticle sits in the window: reticle.ts);
 * `can` a suppressor that long (metres) on the muzzle (SUPPRESSED); `stop` a handstop under the handguard just behind
 * the support hand (LEFT), its palm's heel against it. */
interface Pick { file: string; length: number; bipod?: boolean; scope?: boolean; red?: boolean; can?: number; stop?: boolean; tint?: readonly [number, number, number]; load?: PartBox | MadePart; action?: PartBox }
/** Reload parts (reload.ts moves them): the model's separate pieces lying wholly inside this box (gun-local metres:
 * x0 y0 z0 x1 y1 z1) become their own mesh. `load`: the magazine; `action`: what's worked after (slide, charging
 * handle, bolt, pump, cylinder). */
type PartBox = readonly [number, number, number, number, number, number];
/** A load the model doesn't have, made here and seated at `at` (gun-local), leaning `rake` (radians about x): a
 * pistol magazine inside the grip, or a shotgun shell / rifle round / speedloader (hidden until the reload shows it). */
interface MadePart { make: "mag" | "shell" | "round" | "loader"; at: readonly [number, number, number]; rake?: number }
/** Weapon id → pack model and its length in metres (the pack's own proportions are stylised). */
const PICKS: Record<string, Pick> = {
  pip: { file: "Pistol_5", length: 0.21, load: { make: "mag", at: [0, -0.011, -0.0065], rake: -0.25 }, action: [-0.02, 0.044, -0.17, 0.02, 0.09, 0.045] },
  needle: { file: "Revolver_1", length: 0.3, load: { make: "loader", at: [0, 0.0465, -0.027] }, action: [-0.025, 0.02, -0.11, 0.025, 0.072, -0.039] },
  hornet: { red: true, file: "SubmachineGun_3", length: 0.55, load: [-0.012, -0.105, -0.13, 0.012, 0.04, -0.083] },
  wasp: { red: true, can: 0.13, file: "SubmachineGun_2", length: 0.5, load: [-0.011, -0.108, -0.126, 0.011, 0.025, -0.083] },
  brute: { file: "Shotgun_2", length: 1.0, load: { make: "shell", at: [0, -0.03, -0.13] }, action: [-0.017, -0.02, -0.42, 0.017, 0.033, -0.226] },
  ranger: { red: true, stop: true, file: "AssaultRifle2_1", length: 0.86, tint: [0.85, 0.95, 1.1], load: [-0.013, -0.122, -0.2, 0.013, 0.062, -0.106] }, // cool grey polymer
  lancer: { red: true, stop: true, file: "AssaultRifle_4", length: 0.88, load: [-0.013, -0.12, -0.262, 0.013, 0.069, -0.115] },
  halberd: { file: "AssaultRifle_2", length: 0.88, scope: true, can: 0.17, tint: [1.35, 1.15, 0.8], load: [-0.013, -0.12, -0.262, 0.013, 0.069, -0.115] }, // desert tan, scoped: not the Mauler's AK
  kite: { file: "SniperRifle_4", length: 1.1, load: [-0.01, -0.058, -0.145, 0.01, -0.012, -0.055], action: [-0.016, 0.01, -0.08, 0.055, 0.051, -0.066] },
  longbow: { file: "SniperRifle_3", length: 1.2, load: { make: "round", at: [0, 0.06, -0.1] }, action: [-0.015, 0.042, -0.062, 0.052, 0.082, -0.048] },
  gale: { red: true, file: "Bullpup_1", length: 0.78, load: [-0.012, -0.048, 0.114, 0.012, 0.052, 0.182] },
  mauler: { red: true, stop: true, file: "AssaultRifle_2", length: 1.0, bipod: true, tint: [0.8, 1, 0.7], load: [-0.015, -0.137, -0.298, 0.015, 0.078, -0.131] }, // the pack has no LMG: an olive AK with a bipod (RPK style)
  knife: { file: "Bayonet", length: 0.3 },
};
/** Guns with a suppressor: a small muzzle flash and a muffled report (audio.ts). */
export const SUPPRESSED = new Set(Object.keys(PICKS).filter((id) => PICKS[id]!.can));
/** Files to load from `<assets>/guns/<file>.glb`. */
export const GUN_FILES = [...new Set([...Object.values(PICKS).map((p) => p.file), "Bipod", "Scope_2"])];

/** A reload part: its own geometry (centred on its seat), where it sits on the gun, its lean, hidden at rest. */
export interface GunPart { geometry: THREE.BufferGeometry; seat: THREE.Vector3; rot: number; hidden: boolean }
/** `sight`: a red-dot's window centre (gun-local metres): the eye lines up through it when aiming. `can`: the
 *  suppressor's length (the muzzle is at its front; the receiver, and its ejection port, didn't move). */
export interface GunModel { geometry: THREE.BufferGeometry; muzzle: THREE.Vector3; load?: GunPart; action?: GunPart; sight?: THREE.Vector3; can?: number }

// Polymer and furniture matte; metal parts take the scene's image light (envMap) so they read as steel, not slate.
// Same programs as before (only parameters changed), shared by first person, third person and floor drops.
const MATTE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });
const METAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.7 });
wear(MATTE, "vec3(diffuseColor.rgb * 1.5 + 0.04)", 0.25, 0);
wear(METAL, "vec3(0.5, 0.5, 0.49)", 0.4, 0.5);

/**
 * Worn edges: a hairline of bare, polished material along a gun's hard edges (geometry attribute `edge`, hardEdges),
 * chipped in places, ~1 px wide whatever the size of the triangle. Faded out past arm's length: third-person guns
 * are a few pixels tall and would be all edge.
 */
function wear(m: THREE.MeshStandardMaterial, color: string, amount: number, polish: number) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 edge;\nvarying vec3 vEdge;\nvarying vec3 vGunPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEdge = edge;\nvGunPos = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEdge;\nvarying vec3 vGunPos;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 eOn = smoothstep(1.0 - fwidth(vEdge) * 1.1 - 1e-4, 1.0 - fwidth(vEdge) * 0.1, vEdge);
        float chip = fract(sin(dot(floor(vGunPos * 70.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float gWear = max(max(eOn.x, eOn.y), eOn.z) * smoothstep(0.35, 0.75, chip) * (1.0 - smoothstep(1.2, 3.0, vViewPosition.z));
        diffuseColor.rgb = mix(diffuseColor.rgb, ${color}, gWear * ${amount.toFixed(2)});`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - gWear * ${polish.toFixed(2)};`);
  };
  m.customProgramCacheKey = () => `gun-wear-${amount}`;
}
const BRIGHTEN = 1.6; // the pack's colours are very dark under the map's lighting

interface Tris { pos: number[]; col: number[] }
/** Every triangle corner of `root`, barrel turned from the pack's +x to -z, sorted into matte and metal. */
function triangles(root: THREE.Object3D, place = new THREE.Matrix4()) {
  root.updateMatrixWorld(true);
  const out: Record<"matte" | "metal", Tris> = { matte: { pos: [], col: [] }, metal: { pos: [], col: [] } };
  const turn = new THREE.Matrix4().makeRotationY(Math.PI / 2).multiply(place);
  const v = new THREE.Vector3(), m = new THREE.Matrix4();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    m.multiplyMatrices(turn, mesh.matrixWorld);
    const pos = mesh.geometry.getAttribute("position");
    const idx = mesh.geometry.index;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = mesh.geometry.groups.length ? mesh.geometry.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[g.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      const c = mat.color.clone().multiplyScalar(BRIGHTEN);
      const t = /metal/i.test(mat.name) ? out.metal : out.matte;
      for (let i = g.start; i < g.start + g.count; i++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m); // also reads quantised (meshopt) data
        t.pos.push(v.x, v.y, v.z);
        t.col.push(c.r, c.g, c.b);
      }
    }
  });
  return out;
}

/** Normalises the loaded pack scenes: grip (the pack's origin) at 0, barrel along -z, real length, muzzle found. */
export function buildGuns(scenes: Map<string, THREE.Object3D>): Map<string, GunModel> {
  const models = new Map<string, GunModel>();
  for (const [id, pick] of Object.entries(PICKS)) {
    const scene = scenes.get(pick.file);
    if (!scene) continue;
    const { matte, metal } = triangles(scene);
    const all = [...matte.pos, ...metal.pos];
    const zs = all.filter((_, i) => i % 3 === 2);
    const minZ = Math.min(...zs), k = pick.length / (Math.max(...zs) - minZ);
    // y range of the gun between two z values (pack units)
    const lowest = (z0: number, z1: number) => Math.min(...all.filter((_, i) => i % 3 === 1 && all[i + 1]! > z0 && all[i + 1]! < z1));
    const highest = (z0: number, z1: number) => Math.max(...all.filter((_, i) => i % 3 === 1 && all[i + 1]! > z0 && all[i + 1]! < z1));
    if (pick.tint) for (let i = 0; i < matte.col.length; i++) matte.col[i]! *= pick.tint[i % 3]!;
    const scope = pick.scope && scenes.get("Scope_2");
    if (scope) {
      // on top of the receiver, a third of the way grip → muzzle; centred on its own bounds (place: pack space, x forward)
      const box = new THREE.Box3().setFromObject(scope), z = minZ * 0.3, y = highest(minZ * 0.45, minZ * 0.15);
      const s = triangles(scope, new THREE.Matrix4().makeTranslation(-z - (box.min.x + box.max.x) / 2, y - box.min.y, -(box.min.z + box.max.z) / 2));
      matte.pos.push(...s.matte.pos); matte.col.push(...s.matte.col);
      metal.pos.push(...s.metal.pos); metal.col.push(...s.metal.col);
    }
    const bipod = pick.bipod && scenes.get("Bipod");
    if (bipod) {
      // Folded forward under the front of the handguard (place is in the pack's space: x forward, y up).
      const z = minZ * 0.62, y = lowest(z - 0.02 / k, z + 0.02 / k);
      const b = triangles(bipod, new THREE.Matrix4().makeTranslation(-z, y, 0).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
      matte.pos.push(...b.matte.pos); matte.col.push(...b.matte.col);
      metal.pos.push(...b.metal.pos); metal.col.push(...b.metal.col);
    }
    let sight: THREE.Vector3 | undefined;
    if (pick.red) { // a red-dot a third of the way grip → muzzle (built in metres, stored in pack units), raised on a riser
      // to the tallest point behind it so nothing of the gun stands between the eye and the window
      const z = minZ * 0.3, seat = highest(minZ * 0.42, minZ * 0.18) * k, clear = highest(minZ * 0.42, Math.max(...zs) + 1) * k;
      sight = redDot(metal, z * k, seat, Math.max(seat, clear), k);
    }
    // Muzzle: the front end, at the mean height of its last 3 cm.
    const front = all.filter((_, i) => i % 3 === 1 && all[i + 1]! < minZ + 0.03 / k);
    const bore = (front.reduce((a, b) => a + b, 0) / front.length) * k, can = pick.can ?? 0;
    if (can) suppressor(metal, bore, minZ * k, can, k);
    const hold = LEFT[id];
    if (pick.stop && hold) handstop(matte, hold.at[1] - hold.r + 0.012, hold.at[2] + 0.052, k);
    const part = (spec: PartBox | MadePart | undefined) => !spec ? undefined : "make" in spec ? madePart(spec) : splitPart({ matte, metal }, spec, k);
    const load = part(pick.load), action = part(pick.action);
    const geo = geometry(matte, metal, k);
    models.set(id, { geometry: geo, muzzle: new THREE.Vector3(0, bore, minZ * k - can), load, action, sight, can: can || undefined });
  }
  return models;
}

/** Triangle corners (pack units, scaled by k, moved by -centre) → one geometry, two groups: matte, metal. */
function geometry(matte: Tris, metal: Tris, k: number, centre = new THREE.Vector3()) {
  const geo = new THREE.BufferGeometry(), c = centre.toArray();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([...matte.pos, ...metal.pos].map((x, i) => x * k - c[i % 3]!), 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute([...matte.col, ...metal.col], 3));
  // Creased normals: faces meeting at under 50° shade smoothly (barrels, grips, stocks read round), sharper edges stay
  // hard. The helper matches corners to 1 cm, so it runs on a copy scaled to centimetres (normals don't change).
  const cm = new THREE.BufferGeometry();
  cm.setAttribute("position", new THREE.Float32BufferAttribute(Array.from(geo.getAttribute("position").array, (x) => x * 100), 3));
  geo.setAttribute("normal", toCreasedNormals(cm, THREE.MathUtils.degToRad(50)).getAttribute("normal"));
  geo.setAttribute("edge", new THREE.Float32BufferAttribute(hardEdges(geo.getAttribute("position").array), 3));
  geo.addGroup(0, matte.pos.length / 3, 0);
  geo.addGroup(matte.pos.length / 3, metal.pos.length / 3, 1);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/** Takes the model's separate pieces (triangles joined by shared corners) lying wholly inside `box` out of `src`, as
 * their own part centred on their bounds. Undefined when nothing is there. */
function splitPart(src: Record<"matte" | "metal", Tris>, box: PartBox, k: number): GunPart | undefined {
  const lists = [src.matte, src.metal], n = lists.map((l) => l.pos.length / 9), total = n[0]! + n[1]!;
  const corner = (t: number, c: number) => { const l = t < n[0]! ? lists[0]! : lists[1]!, i = ((t < n[0]! ? t : t - n[0]!) * 3 + c) * 3; return [l.pos[i]!, l.pos[i + 1]!, l.pos[i + 2]!] as const; };
  const up = Array.from({ length: total }, (_, i) => i), find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i]!)));
  const seen = new Map<string, number>();
  for (let t = 0; t < total; t++) for (let c = 0; c < 3; c++) {
    const key = corner(t, c).map((x) => Math.round(x * 1e4)).join();
    const o = seen.get(key);
    if (o === undefined) seen.set(key, t); else up[find(o)] = find(t);
  }
  const lo = new Map<number, number[]>(), hi = new Map<number, number[]>();
  for (let t = 0; t < total; t++) {
    const r = find(t), a = lo.get(r) ?? [1e9, 1e9, 1e9], b = hi.get(r) ?? [-1e9, -1e9, -1e9];
    for (let c = 0; c < 3; c++) corner(t, c).forEach((x, j) => { a[j] = Math.min(a[j]!, x * k); b[j] = Math.max(b[j]!, x * k); });
    lo.set(r, a); hi.set(r, b);
  }
  const inside = (r: number) => [0, 1, 2].every((j) => lo.get(r)![j]! >= box[j]! && hi.get(r)![j]! <= box[j + 3]!);
  const out: Record<"matte" | "metal", Tris> = { matte: { pos: [], col: [] }, metal: { pos: [], col: [] } };
  const keep: Record<"matte" | "metal", Tris> = { matte: { pos: [], col: [] }, metal: { pos: [], col: [] } };
  for (let t = 0; t < total; t++) {
    const name = t < n[0]! ? "matte" : "metal", l = src[name], i = (t < n[0]! ? t : t - n[0]!) * 9, to = (inside(find(t)) ? out : keep)[name];
    to.pos.push(...l.pos.slice(i, i + 9)); to.col.push(...l.col.slice(i, i + 9));
  }
  if (!out.matte.pos.length && !out.metal.pos.length) return undefined;
  for (const name of ["matte", "metal"] as const) { src[name].pos = keep[name].pos; src[name].col = keep[name].col; }
  const b = new THREE.Box3().setFromArray([...out.matte.pos, ...out.metal.pos].map((x) => x * k)), seat = b.getCenter(new THREE.Vector3());
  return { geometry: geometry(out.matte, out.metal, k, seat), seat, rot: 0, hidden: false };
}

/**
 * A red-dot sight (metres, gun-local; z its middle): a riser mount from the receiver's top (`seat`) up to `top`, a hood
 * with an open window, the emitter at the back. Added to `metal` in pack units (÷k); returns the window's centre.
 */
function redDot(metal: Tris, z: number, seat: number, top: number, k: number) {
  const DARK = [0.09, 0.095, 0.11] as const, EDGE = [0.15, 0.16, 0.18] as const;
  const box = (w: number, h: number, d: number, x: number, y: number, zz: number, c: readonly [number, number, number]) => {
    const p = new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, zz).getAttribute("position");
    for (let i = 0; i < p.count; i++) { metal.pos.push(p.getX(i) / k, p.getY(i) / k, p.getZ(i) / k); metal.col.push(...c); }
  };
  const base = top + 0.004, win = base + 0.006 + 0.012; // window centre: 1.2 cm over the mount
  const riser = top + 0.008 - seat;
  box(0.022, riser, 0.052, 0, seat + riser / 2, z, DARK); // mount on the rail, as tall as it needs to be
  box(0.026, 0.004, 0.034, 0, base + 0.006, z, DARK); // housing floor
  for (const s of [-1, 1]) box(0.004, 0.026, 0.014, s * 0.0115, base + 0.006 + 0.013, z - 0.008, EDGE); // hood sides
  box(0.027, 0.004, 0.016, 0, base + 0.006 + 0.027, z - 0.008, EDGE); // hood top
  box(0.014, 0.01, 0.012, 0, base + 0.006 + 0.005, z + 0.013, DARK); // emitter
  box(0.006, 0.006, 0.01, 0.014, base + 0.006 + 0.008, z + 0.004, DARK); // brightness knob
  return new THREE.Vector3(0, win, z - 0.008);
}

/** Boxes and cylinders into a Tris (built in metres, stored in pack units like the pack's own triangles). */
function shape(t: Tris, g: THREE.BufferGeometry, k: number, c: readonly [number, number, number]) {
  const p = g.toNonIndexed().getAttribute("position");
  for (let i = 0; i < p.count; i++) { t.pos.push(p.getX(i) / k, p.getY(i) / k, p.getZ(i) / k); t.col.push(...c); }
}

/** A suppressor `len` long from the muzzle (at z, bore height y) forward: a matte-black tube over the barrel's end,
 *  ringed at both ends and a hex-cut front cap. */
function suppressor(metal: Tris, y: number, z: number, len: number, k: number) {
  const BODY = [0.07, 0.072, 0.08] as const, RING = [0.13, 0.135, 0.15] as const, r = len > 0.15 ? 0.019 : 0.016;
  const tube = (rad: number, l: number, at: number, c: readonly [number, number, number], sides = 20) =>
    shape(metal, new THREE.CylinderGeometry(rad, rad, l, sides).rotateX(Math.PI / 2).translate(0, y, at), k, c);
  tube(r, len + 0.008, z + 0.008 - len / 2, BODY); // from 1.2 cm back over the barrel (it sits on it) to the cap
  tube(r + 0.0012, 0.012, z + 0.006, RING); // the mount collar
  tube(r + 0.0008, 0.008, z - len + 0.012, RING); // the front ring
  tube(r * 0.75, 0.004, z - len + 0.002, RING, 6); // hex front cap: its face is the muzzle
  tube(r * 0.3, 0.001, z - len + 0.0003, [0.02, 0.02, 0.02], 12); // the bore's dark mouth, just proud of it
}

/** A handstop under the handguard at height `y` (its underside), `z`: a short fin raked back, the support palm's heel
 *  against its front. */
function handstop(matte: Tris, y: number, z: number, k: number) {
  const C = [0.1, 0.1, 0.11] as const;
  shape(matte, new THREE.BoxGeometry(0.018, 0.006, 0.05).translate(0, y - 0.003, z), k, C); // rail clamp
  shape(matte, new THREE.BoxGeometry(0.016, 0.026, 0.02).translate(0, -0.013, 0).rotateX(-0.45).translate(0, y - 0.005, z + 0.008), k, C); // the fin
}

/**
 * Per triangle corner, one channel per edge of its triangle (the channel of the corner opposite it): 1 on a hard edge
 * (a crease over 35°, or an open edge) falling to 0 at the opposite corner; 0 throughout for a soft one. The gun
 * shaders draw worn metal along hard edges from it (WEAR). Corners are matched to 0.1 mm.
 */
export function hardEdges(p: ArrayLike<number>): Float32Array {
  const n = p.length / 9, keys: string[] = [], fn = new Float32Array(n * 3), faces = new Map<string, number[]>();
  const key = (v: number) => `${Math.round(p[v * 3]! * 1e4)},${Math.round(p[v * 3 + 1]! * 1e4)},${Math.round(p[v * 3 + 2]! * 1e4)}`;
  const edge = (f: number, j: number) => { const a = keys[f * 3 + ((j + 1) % 3)]!, b = keys[f * 3 + ((j + 2) % 3)]!; return a < b ? `${a}|${b}` : `${b}|${a}`; };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f = 0; f < n; f++) {
    a.fromArray(p as number[], f * 9); b.fromArray(p as number[], f * 9 + 3); c.fromArray(p as number[], f * 9 + 6);
    c.sub(b).cross(a.sub(b)).normalize(); // 0 for a degenerate triangle: every edge reads hard (it isn't drawn anyway)
    fn[f * 3] = c.x; fn[f * 3 + 1] = c.y; fn[f * 3 + 2] = c.z;
    for (let v = 0; v < 3; v++) keys.push(key(f * 3 + v));
    for (let j = 0; j < 3; j++) { const e = edge(f, j), l = faces.get(e); if (l) l.push(f); else faces.set(e, [f]); }
  }
  const out = new Float32Array(n * 9), COS = Math.cos(THREE.MathUtils.degToRad(35));
  for (let f = 0; f < n; f++) for (let j = 0; j < 3; j++) {
    const l = faces.get(edge(f, j))!;
    const hard = l.length < 2 || l.some((g) => g !== f && fn[f * 3]! * fn[g * 3]! + fn[f * 3 + 1]! * fn[g * 3 + 1]! + fn[f * 3 + 2]! * fn[g * 3 + 2]! < COS);
    if (hard) for (let v = 0; v < 3; v++) if (v !== j) out[(f * 3 + v) * 3 + j] = 1;
  }
  return out;
}

/** Tinted glass for a red-dot's window, first person only (the reticle shows through it). */
const GLASS = new THREE.MeshBasicMaterial({ color: "#8fe9ff", transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
const glassGeo = new THREE.PlaneGeometry(0.019, 0.022);
export function sightGlass(at: THREE.Vector3) {
  const g = new THREE.Mesh(glassGeo, GLASS);
  g.position.copy(at);
  g.renderOrder = 2;
  return g;
}

/** A load the pack model lacks, built from boxes and cylinders (vertex colours: the same two materials). */
function madePart(spec: MadePart): GunPart {
  const t: Record<"matte" | "metal", Tris> = { matte: { pos: [], col: [] }, metal: { pos: [], col: [] } };
  const add = (g: THREE.BufferGeometry, metal: boolean, color: readonly [number, number, number], y = 0, alongZ = false) => {
    g.translate(0, y, 0);
    if (alongZ) g.rotateX(-Math.PI / 2); // a cylinder's +y end becomes its front (-z)
    const p = g.toNonIndexed().getAttribute("position"), to = metal ? t.metal : t.matte;
    for (let i = 0; i < p.count; i++) { to.pos.push(p.getX(i), p.getY(i), p.getZ(i)); to.col.push(...color); }
  };
  const BRASS = [0.85, 0.62, 0.28] as const;
  if (spec.make === "mag") { // body inside the grip, the base plate just below it
    add(new THREE.BoxGeometry(0.021, 0.088, 0.026), true, [0.2, 0.21, 0.23]);
    add(new THREE.BoxGeometry(0.025, 0.007, 0.032), false, [0.08, 0.08, 0.09], -0.046);
    add(new THREE.BoxGeometry(0.008, 0.006, 0.02), true, BRASS, 0.046); // the top round
  } else if (spec.make === "shell") {
    add(new THREE.CylinderGeometry(0.0115, 0.0115, 0.066, 10), false, [0.75, 0.1, 0.07], 0.007, true);
    add(new THREE.CylinderGeometry(0.0122, 0.0122, 0.014, 10), true, BRASS, -0.033, true);
  } else if (spec.make === "round") {
    add(new THREE.CylinderGeometry(0.0062, 0.0062, 0.05, 8), true, BRASS, -0.01, true);
    add(new THREE.CylinderGeometry(0.0015, 0.0045, 0.022, 8), true, [0.55, 0.32, 0.2], 0.026, true);
  } else { // speedloader: the rounds' noses in a ring round a black knob
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.022, 12), true, BRASS, 0, true);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.018, 10), false, [0.08, 0.08, 0.09], -0.018, true);
  }
  return { geometry: geometry(t.matte, t.metal, 1), seat: new THREE.Vector3(...spec.at), rot: spec.rake ?? 0, hidden: spec.make !== "mag" };
}

/** How a weapon is held: "pistol" (sidearms), "knife", or "long" (two-handed). */
export const holdKind = (id: string) => (id === "knife" ? "knife" : WEAPONS[id]?.cls === "Sidearm" ? "pistol" : "long");

type Pose = { pos: readonly [number, number, number]; rot: readonly [number, number, number] };
/**
 * First-person gun pose under the narrow gun camera (render.ts VM_FOV): grip position (camera-local metres, eye
 * at 0) and turn. Bottom right, barrel just past the crosshair, near enough for the hero's own arms to reach.
 */
export const VIEW_POSE: Record<ReturnType<typeof holdKind>, Pose> = {
  long: { pos: [0.22, -0.22, -0.38], rot: [0.03, 0.035, 0] }, // yawed a little toward the crosshair
  pistol: { pos: [0.19, -0.19, -0.38], rot: [0.01, 0.15, 0] }, // low right, slide level, turned in so its side shows
  knife: { pos: [0.23, -0.22, -0.36], rot: [0.75, 0.3, 0] },
};
/** First-person motions added to VIEW_POSE at full strength: the knife slash (at its end: swept left, the blade
 * level and rolled flat, edge leading), and the reload tilt (pistols and the knife; long guns reload with the
 * hero's clip when the model is there). The arms follow the gun by IK. */
export const VIEW_MOTION: Record<"swing" | "reload" | "work", Pose> = {
  swing: { pos: [-0.19, 0.01, -0.12], rot: [-0.65, 0.6, -1.4] },
  reload: { pos: [-0.05, -0.05, 0.04], rot: [0.22, 0.12, 0.55] }, // dipped in and rolled to show the grip, muzzle barely up
  work: { pos: [0.08, -0.42, 0.1], rot: [-1.1, 0.2, 0.3] }, // planting / defusing: the gun drops out of view, muzzle down
};
/** First person while planting: the Charge in both hands, viewmodel space (eye at 0), at plant progress 0 (just
 * brought up) and pressed down at the end; its scale (a viewmodel prop reads big this close). */
export const VIEW_CHARGE = { from: [0.02, -0.22, -0.48] as V3, to: [0.02, -0.3, -0.48] as V3, tilt: 0.25, scale: 0.45 };
/**
 * Aim-down-sights pose (render.ts blends to it in ~0.15 s): the gun straight ahead, centred, its top edge
 * (`userData.top`, the sights) `below` metres under the eye line, grip `dist` metres ahead.
 */
export const ADS_POSE: Record<ReturnType<typeof holdKind>, { dist: number; below: number }> = {
  long: { dist: 0.3, below: 0.012 },
  pistol: { dist: 0.48, below: 0.01 },
  knife: { dist: 0.36, below: 0.08 },
};
/** Per gun: the Brute's right hand is on the stock's wrist, just under the sights: aimed a little lower (a bead, not
 * a sight picture), so the hand sits at the bottom of the view instead of under the crosshair. */
const ADS_BY_GUN: Record<string, (typeof ADS_POSE)["long"]> = { brute: { dist: 0.32, below: 0.04 } };
export const adsPose = (id: string) => ADS_BY_GUN[id] ?? ADS_POSE[holdKind(id)];
type Kind = ReturnType<typeof holdKind>;
type V3 = readonly [number, number, number];
/** Degrees each finger bends at its three joints, knuckle first. */
interface Curl { thumb: V3; index: V3; middle: V3; ring: V3; pinky: V3 }
/**
 * One hand on a weapon, gun-local metres (grip at 0, barrel along -z): the palm closes on `at` from `r` away (half
 * the part's thickness plus the hand's), the palm faces `palm`, the knuckles run pinky → index along `index` (the
 * back of the hand follows from the two). `part` is what the hand holds, centred on `at` (or its own): a rounded bar along `axis`
 * (default `index`), `half` its half sizes along the palm's push and across it (measured on the models). Each finger
 * joint bends up to its `curl` and stops where the finger meets the part, so the fingers wrap it on every rig (a fixed
 * curl looped some heroes' fingers through the grip and fell short on others). `top`: the hand slides along the
 * part until its index knuckle is that high (gun y), so every hand, big or small, sits up under the trigger guard.
 */
export interface Grip { at: V3; r: number; palm: V3; index: V3; curl: Curl; thumb?: readonly V3[]; top?: number; part?: { half: readonly [number, number]; axis?: V3; at?: V3 } }
// Curls are each joint's most: the fingers stop on the part (close() below), so these are generous.
const TRIGGER: Curl = { thumb: [40, 60, 50], index: [85, 35, 20], middle: [100, 110, 80], ring: [100, 110, 80], pinky: [100, 110, 80] }; // index in on the trigger
const FIST: Curl = { thumb: [40, 85, 75], index: [100, 110, 80], middle: [100, 110, 80], ring: [100, 110, 80], pinky: [100, 110, 80] };
const WRAP: Curl = { thumb: [20, 60, 50], index: [95, 100, 80], middle: [95, 100, 80], ring: [95, 100, 80], pinky: [95, 100, 80] };
type Half = readonly [number, number];
/** Right hand on a pistol grip `half` thick × deep, leaning back `rake` radians: palm on its right side, index on top,
 * its knuckle `top` high (just under the trigger guard). */
const trigger = (rake: number, half: Half, top?: number): Grip => ({ at: [0, 0, 0], r: half[0] + 0.015, palm: [-1, 0, 0], index: [0, Math.cos(rake), -Math.sin(rake)], curl: TRIGGER, top, thumb: RIFLE_THUMB, part: { half } });
/** Left hand under a handguard centred `y`, `z`, `half` thick and `wide` half wide: palm up under it, knuckles along
 * the barrel, so the fingers reach across under it and curl up its right side; the thumb forward along its left. (A
 * knuckle line slanted across the barrel splayed the fingers straight up the side, a flat clamp.) */
const under = (y: number, z: number, half: number, wide: number): Grip => ({ at: [-0.004, y, z], r: half + 0.012, palm: [0.4, 0.9, 0], index: [-0.25, 0.15, -1], curl: WRAP, thumb: [[-0.1, 0.25, -1]], part: { half: [half, wide], axis: [0, 0, 1] } });
/** Left hand round an upright foregrip (or a magazine) at `y`, `z`, `half` wide × deep. */
const upright = (y: number, z: number, half: Half): Grip => ({ at: [0, y, z], r: half[0] + 0.015, palm: [1, 0, 0], index: [0, 1, 0.05], curl: FIST, thumb: [[0.9, 0.35, 0.25]], part: { half } });
/** Right thumbs, gun-space directions bone by bone: back round the web, then on a pistol forward along the frame's
 * left side under the slide, on a long gun down and forward round the grip's left side over the fingers. */
const RIFLE_THUMB: readonly V3[] = [[-0.85, -0.2, 0.45], [-0.5, -0.45, -0.75], [-0.1, -0.5, -0.85]];
const PISTOL_THUMB: readonly V3[] = [[-0.85, -0.3, 0.4], [-0.5, -0.15, -0.85], [0, -0.05, -1]];
/** Right hand per kind; brute and kite have no pistol grip (the hand takes the stock's steep wrist). */
const RIGHT: Record<Kind, Grip> = {
  long: trigger(0.42, [0.012, 0.022], 0.025),
  pistol: { ...trigger(0.25, [0.0145, 0.023], 0.018), thumb: PISTOL_THUMB },
  // saber grip: blade forward past the thumb, which closes over the fingers (it would stick up through the slash)
  knife: { at: [0, 0, 0.005], r: 0.026, palm: [-1, 0, 0], index: [0, 0.71, -0.71], curl: FIST, thumb: [[-0.9, 0.3, 0.3]], part: { half: [0.0135, 0.026] } },
};
/** Per gun, measured on the models (section through the grip square to its rake): half thickness × half depth. Brute
 * stays at a rifle's rake on the stock's wrist: steeper, its wrist rises over the stock and, aimed, the forearm
 * crosses the sights. */
const RIGHT_BY_GUN: Record<string, Grip> = {
  hornet: trigger(0.42, [0.013, 0.022], 0.025), wasp: trigger(0.42, [0.012, 0.019], 0.022), ranger: trigger(0.42, [0.019, 0.023], 0.025),
  lancer: trigger(0.42, [0.01, 0.021], 0.025), halberd: trigger(0.42, [0.011, 0.021], 0.025), longbow: trigger(0.42, [0.0125, 0.023], -0.01),
  gale: trigger(0.42, [0.009, 0.029], 0.025), mauler: trigger(0.42, [0.012, 0.024], 0.027),
  brute: trigger(0.5, [0.013, 0.025]), kite: trigger(0.7, [0.013, 0.03]), needle: { ...trigger(0.25, [0.012, 0.021], -0.01), thumb: PISTOL_THUMB },
};
/** Left hand per weapon, measured on the models (sections: handguard centre height, depth, half thickness, half width). */
const LEFT: Record<string, Grip | null> = {
  ranger: under(0.106, -0.3, 0.026, 0.028), lancer: under(0.101, -0.3, 0.034, 0.013), halberd: under(0.102, -0.3, 0.034, 0.02),
  mauler: under(0.116, -0.32, 0.039, 0.015), brute: under(0.016, -0.33, 0.035, 0.015), kite: under(0.016, -0.3, 0.03, 0.016),
  longbow: under(0.048, -0.32, 0.029, 0.018), // the handguard's rear half: further, the arm straightens and its cut elbow shows
  hornet: upright(-0.005, -0.207, [0.0155, 0.018]), gale: upright(0.035, -0.307, [0.019, 0.019]), wasp: upright(-0.035, -0.11, [0.009, 0.0175]),
  // pistols: the support palm on the grip's left panel, fingers round the front over the right hand's, thumb aimed
  // forward under the slide (curled, it stood up across the slide); the hand points forward-right-up, in line with
  // its forearm from the lower left. Its part is the grip with the right hand round it (fingertips on the left
  // panel, fingers round the front, back on the right): the support fingers close over the right hand's, not through.
  pip: { at: [0, -0.012, 0.016], r: 0.04, palm: [0.918, 0.104, 0.384], index: [-0.261, 0.887, 0.382], curl: FIST, thumb: [[-0.05, 0.4, -1], [0.1, 0.15, -1], [0.1, 0.05, -1]], part: { half: [0.0325, 0.03], at: [0.01, -0.0075, 0.0126] } },
  knife: null,
};
LEFT.needle = LEFT.pip!;
/** Where each hand holds weapon `id`: the right hand always, the left (support) hand unless it's the knife. */
export const grips = (id: string) => ({ right: RIGHT_BY_GUN[id] ?? RIGHT[holdKind(id)], left: id in LEFT ? LEFT[id]! : under(0.06, -0.3, 0.03, 0.015) });

const FINGERS = ["thumb", "index", "middle", "ring", "pinky"] as const;
const finger = (hand: THREE.Object3D, side: string, name: string, i: number) => {
  let bone: THREE.Object3D | undefined;
  const tail = `${side}Hand${name[0]!.toUpperCase()}${name.slice(1)}${i}`;
  hand.traverse((o) => { if (!bone && o.name.endsWith(tail)) bone = o; });
  return bone;
};
/**
 * A hand's frame from its own bones (hand-local, rest pose): `back` wrist → middle knuckle, `palm` the way the palm
 * faces (index × pinky knuckle, flipped for the left hand), `index` pinky → index knuckle, the palm's centre and the
 * index knuckle.
 * Null without finger bones.
 */
function palmOf(hand: THREE.Object3D, side: "Left" | "Right") {
  const middle = finger(hand, side, "middle", 1), index = finger(hand, side, "index", 1), pinky = finger(hand, side, "pinky", 1);
  if (!middle || !index || !pinky) return null;
  const back = middle.position.clone().normalize();
  const palm = new THREE.Vector3().crossVectors(index.position, pinky.position).multiplyScalar(side === "Right" ? 1 : -1);
  palm.addScaledVector(back, -palm.dot(back)).normalize();
  return { back, palm, index: new THREE.Vector3().crossVectors(back, palm).multiplyScalar(side === "Right" ? 1 : -1), centre: middle.position.clone().multiplyScalar(0.55), knuckle: index.position.clone() };
}
/** Hand frame → hand-local rotation basis (x: back of the hand, y: palm, z: their cross). */
const basis = (back: THREE.Vector3, palm: THREE.Vector3) => new THREE.Matrix4().makeBasis(back, palm, new THREE.Vector3().crossVectors(back, palm));

/**
 * A hand ready to take grips: its finger bones (3 joints × 5), their rest turns, and the axis each one bends round
 * (in its parent's frame: square to the bone and the way it closes, so a positive angle closes the finger: the
 * fingers into the palm, the thumb across it toward the little finger). Rest pose only.
 */
export function handRig(hand: THREE.Object3D, side: "Left" | "Right") {
  const frame = palmOf(hand, side);
  if (!frame) return null;
  const bones: THREE.Object3D[] = [], rest: THREE.Quaternion[] = [], axes: THREE.Vector3[] = [], slot: [number, number][] = [];
  const ends: THREE.Vector3[] = []; // each bone's far end (the next joint, or the tip) in its own frame
  FINGERS.forEach((name, f) => {
    const chain = [1, 2, 3, 4].map((i) => finger(hand, side, name, i));
    // the way this finger closes, in the current bone's parent frame
    let palm = name === "thumb" ? frame.palm.clone().sub(frame.index).normalize() : frame.palm.clone();
    for (let k = 0; k < 3; k++) {
      const b = chain[k];
      if (!b) break;
      const q = b.quaternion.clone(), next = chain[k + 1];
      const seg = next ? next.position.clone().applyQuaternion(q) : b.position.clone();
      bones.push(b); rest.push(q); slot.push([f, k]);
      ends.push(seg.clone().applyQuaternion(q.clone().invert()));
      axes.push(seg.cross(palm).normalize());
      palm = palm.applyQuaternion(q.clone().invert());
    }
  });
  // finger radius (hand units): a third of the knuckle spread, halved
  const span = finger(hand, side, "index", 1)!.position.distanceTo(finger(hand, side, "pinky", 1)!.position);
  return { hand, side, frame, bones, rest, axes, slot, ends, fingerR: span / 6 };
}
export type HandRig = NonNullable<ReturnType<typeof handRig>>;
/**
 * `grip` on a rigged hand whose world scale is `scale`: the fingers' local turns, and the hand's turn and origin
 * (the wrist) in gun space; `inset` moves the palm that much nearer the part (a rig's thin hand). Made once per
 * weapon switch.
 */
export function gripPose(rig: HandRig, grip: Grip, scale: number, inset = 0) {
  // back of the hand from palm × index (index × palm on the left: the hands mirror)
  const palm = new THREE.Vector3(...grip.palm).normalize(), index = new THREE.Vector3(...grip.index);
  index.addScaledVector(palm, -index.dot(palm)).normalize();
  const back = rig.side === "Right" ? new THREE.Vector3().crossVectors(palm, index) : new THREE.Vector3().crossVectors(index, palm);
  const rot = new THREE.Quaternion().setFromRotationMatrix(basis(back, palm).multiply(basis(rig.frame.back, rig.frame.palm).transpose()));
  const centre = rig.frame.palm.clone().multiplyScalar((grip.r + inset) / scale).add(rig.frame.centre).multiplyScalar(scale).applyQuaternion(rot);
  const wrist = new THREE.Vector3(...grip.at).sub(centre);
  if (grip.top !== undefined) {
    const axis = new THREE.Vector3(...(grip.part?.axis ?? grip.index)).normalize();
    const y = rig.frame.knuckle.clone().multiplyScalar(scale).applyQuaternion(rot).add(wrist).y;
    wrist.addScaledVector(axis, (grip.top - y) / axis.y);
  }
  return { fingers: close(rig, grip, rot, wrist, scale), rot, wrist };
}

/**
 * The finger bones' turns for `grip`, the hand at `rot`, `wrist` (gun space). The thumb's first bones follow
 * `grip.thumb` (gun-space directions: rest thumbs splay differently from rig to rig). The other joints bend to
 * their curls; with a `part`, each joint from the knuckle out bends only until the finger would sink into the part
 * (grown by the finger's radius), so the finger hugs the part on every rig. A finger already in at rest opens until
 * clear.
 */
function close(rig: HandRig, grip: Grip, rot: THREE.Quaternion, wrist: THREE.Vector3, scale: number) {
  const inv = rot.clone().invert(), part = grip.part;
  // the part in hand space: centre, axis, the palm's push across it (n) and square to both (v)
  const c = new THREE.Vector3(...(part?.at ?? grip.at)).sub(wrist).applyQuaternion(inv).divideScalar(scale);
  const ax = new THREE.Vector3(...(part?.axis ?? grip.index)).normalize().applyQuaternion(inv);
  const n = new THREE.Vector3(...grip.palm).normalize().applyQuaternion(inv);
  n.addScaledVector(ax, -n.dot(ax)).normalize();
  const v = new THREE.Vector3().crossVectors(ax, n);
  const hx = part ? part.half[0] / scale : 0, hy = part ? part.half[1] / scale : 0, rc = Math.min(hx, hy) * 0.7;
  const d = new THREE.Vector3();
  const dist = (p: THREE.Vector3) => { // from the part's surface: a rounded rectangle across the axis (the part runs on past the hand)
    d.subVectors(p, c);
    const qx = Math.abs(d.dot(n)) - hx + rc, qy = Math.abs(d.dot(v)) - hy + rc;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rc;
  };
  const deg = THREE.MathUtils.degToRad, M = new THREE.Matrix4(), B = new THREE.Matrix4(), Q = new THREE.Quaternion();
  const p = new THREE.Vector3(), j = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3(), axis = new THREE.Vector3();
  const turns = rig.rest.map((q) => q.clone());
  FINGERS.forEach((name, f) => {
    const chain = rig.slot.flatMap(([g], i) => (g === f ? [i] : [])), aims = f === 0 ? grip.thumb ?? [] : [], cap = grip.curl[name];
    // poses the finger at `angles` (degrees past rest per joint); true if a free (not aimed) segment is in the part
    const pose = (angles: number[]) => {
      M.identity();
      let hit = false;
      chain.forEach((i, k) => {
        const bone = rig.bones[i]!, rest = rig.rest[i]!, q = turns[i]!;
        M.decompose(j, Q, d);
        Q.invert();
        from.copy(rig.ends[i]!).applyQuaternion(rest).normalize();
        if (k < aims.length) q.setFromUnitVectors(from, to.set(...aims[k]!).normalize().applyQuaternion(inv).applyQuaternion(Q)).multiply(rest); // rest direction onto the aim, in the parent's frame
        else {
          axis.copy(rig.axes[i]!);
          if (aims.length && part) { // past an aimed bone the thumb's own hinge points anywhere: bend it toward the part's axis
            j.copy(bone.position).applyMatrix4(M);
            to.copy(c).addScaledVector(ax, j.clone().sub(c).dot(ax)).sub(j).applyQuaternion(Q);
            axis.crossVectors(from, to).normalize();
          }
          q.setFromAxisAngle(axis, deg(angles[k]!)).multiply(rest);
        }
        // "in the part": nearer it than a finger's radius, or than the joint it turns at (a thumb that starts close)
        const near = part ? Math.min(rig.fingerR, dist(p.copy(bone.position).applyMatrix4(M))) - 1e-4 : 0;
        M.multiply(B.compose(bone.position, q, bone.scale));
        if (k >= aims.length && part) hit ||= [0.5, 1].some((t) => dist(p.copy(rig.ends[i]!).multiplyScalar(t).applyMatrix4(M)) < near);
      });
      return hit;
    };
    const most = chain.map((_, k) => (k < aims.length ? 0 : cap[k]!));
    if (!part) { pose(most); return; }
    const a = most.map(() => 0);
    if (pose(a)) { // in at rest: open from the knuckle until clear
      for (let k = aims.length; k < chain.length && pose(a); k++) while (a[k]! > -40 && pose(a)) a[k]! -= 2;
    } else { // from the knuckle out, each joint as far as it goes before the finger meets the part
      for (let k = aims.length; k < chain.length; k++) {
        while (a[k]! + 2 <= most[k]! && !pose(a.map((x, i) => (i === k ? x + 2 : x)))) a[k]! += 2;
      }
    }
    pose(a);
  });
  return turns;
}
export type GripPose = ReturnType<typeof gripPose>;

/**
 * Third-person hold per kind: the clip that poses it (its first frame); in that pose the barrel points straight
 * ahead and the gun's grip (RIGHT `at`) sits `r` in front of the hero's own palm. The knife is held ready in the
 * slash clip's first frame (render.ts KNIFE_READY), not aimed like a pistol.
 */
const HOLDS: Record<Kind, { clip: "rifle-aim-idle" | "pistol-idle" | "knife" }> = {
  long: { clip: "rifle-aim-idle" },
  pistol: { clip: "pistol-idle" },
  knife: { clip: "knife" },
};

/**
 * Hand-local gun poses for one hero, measured on its own skeleton: bone rest orientations differ between the
 * Mixamo characters, so a fixed offset that fits one hero points another's gun 20° off. Positions are in metres
 * (the gun's holder undoes the hand's scale). `model` must be unrotated (facing +z); leaves the skeleton in the
 * last measured pose.
 */
export function measureHolds(hand: THREE.Object3D, mixer: THREE.AnimationMixer, clips: Map<string, THREE.AnimationClip>) {
  const ahead = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI); // barrel (-z) to +z
  const out = {} as Record<Kind, { pos: THREE.Vector3; rot: THREE.Quaternion }>;
  const frame = palmOf(hand, "Right"), scale = hand.getWorldScale(new THREE.Vector3()).x;
  for (const kind of Object.keys(HOLDS) as Kind[]) {
    const clip = clips.get(HOLDS[kind].clip), g = RIGHT[kind];
    if (clip) { mixer.stopAllAction(); mixer.clipAction(clip).play(); mixer.update(0); }
    const rot = hand.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(ahead);
    const pos = frame ? frame.palm.clone().multiplyScalar(g.r / scale).add(frame.centre).multiplyScalar(scale) : new THREE.Vector3();
    out[kind] = { rot, pos: pos.sub(new THREE.Vector3(...g.at).applyQuaternion(rot)) };
  }
  mixer.stopAllAction();
  return out;
}
export type Holds = ReturnType<typeof measureHolds>;
/** The clip that poses the first-person body holding this kind (its arms are IK'd; the knife's slash clip would
 * twist the body, so the knife body stands in the pistol pose). */
export const holdClip = (kind: Kind) => (kind === "knife" ? "pistol-idle" : HOLDS[kind].clip);

/**
 * First-person body (the viewed hero's own model, posed by the hold clip; render.ts FpBody): where its neck bone
 * goes, camera-local metres (eye at 0), and how far the body turns right (radians). Low and a little ahead, so the
 * shoulders and torso stay out of view; long guns stand bladed (right shoulder back), so the left hand reaches the
 * handguard and the right forearm runs in line with the grip.
 */
export const VIEW_BODY: Record<Kind, { neck: V3; turn: number }> = {
  long: { neck: [0, -0.16, -0.06], turn: 0.7 },
  pistol: { neck: [0.03, -0.2, -0.02], turn: 0.4 }, // a little bladed: the right arm comes in from the lower right
  knife: { neck: [0, -0.2, -0.1], turn: 0.3 },
};
/**
 * First-person elbows: the IK bends each toward its pole (gun-local metres); aimed, the right elbow tucks under the
 * gun (`rightAds`) so its forearm stays out of the sight picture. The knife's left hand has no grip: it hangs down
 * out of view at KNIFE_LEFT_WRIST.
 */
export const VIEW_ELBOW: Record<Kind, { right: V3; rightAds: V3; left: V3 }> = {
  long: { right: [0.4, -0.7, 0.4], rightAds: [0.12, -0.9, 0.3], left: [-0.3, -1, 0.2] },
  pistol: { right: [0.5, -0.7, 0.35], rightAds: [0.15, -0.9, 0.3], left: [-0.45, -0.85, 0.25] },
  knife: { right: [0.4, -0.7, 0.4], rightAds: [0.4, -0.7, 0.4], left: [-0.5, -0.8, 0.1] }, // left: viewmodel space
};
export const KNIFE_LEFT_WRIST = [-0.2, -0.65, -0.3] as const; // viewmodel space (camera-local, eye at 0)
/** The arm length (shoulder → wrist, metres) VIEW_BODY is tuned for (Kestrel's): heroes with shorter arms stand
 * that much further forward, so every hero's elbows bend alike and stay below the view. */
export const VIEW_REACH = 0.557;
/** First-person body size per hero (1 = as in third person): Anvil's armoured forearms would fill the view, and
 * Ember's clawed hands would hide a pistol whole, Kestrel's long fingers dwarfed the Pip. */
export const VIEW_SCALE: Record<string, number> = { anvil: 0.82, ember: 0.75, kestrel: 0.86 };
/** First-person palms closer (-) to what they hold than the grips' `r`, metres, per hero (gripPose's `inset`): Murk's
 * slim hands closed 1.2 cm off the grip, so hers sat behind it with the grip drawn over it. */
export const GRIP_SHIFT: Record<string, number> = { murk: -0.012 };

/** A gun object for weapon `id`, barrel along -z, muzzle in `userData.muzzle`. Shares geometry/materials. */
export function gunMesh(id: string, models: Map<string, GunModel>, accent: string): THREE.Object3D {
  const model = models.get(id);
  if (!model) return boxGun(id === "knife" ? "Knife" : WEAPONS[id]?.cls ?? "Rifle", accent);
  const mesh = new THREE.Mesh(model.geometry, [MATTE, METAL]);
  mesh.userData.muzzle = model.muzzle.clone();
  if (model.sight) mesh.userData.sight = model.sight.clone();
  if (model.can) mesh.userData.can = model.can;
  for (const name of ["load", "action"] as const) { // reload parts (reload.ts poseParts moves them)
    const part = model[name];
    if (!part) continue;
    const o = new THREE.Mesh(part.geometry, [MATTE, METAL]);
    o.position.copy(part.seat);
    o.rotation.x = part.rot;
    o.visible = !part.hidden;
    o.userData.seat = part.seat;
    o.userData.seatRot = part.rot;
    mesh.add(o);
    mesh.userData[name] = o;
  }
  return mesh;
}

/** Arm tuning, gun-local metres (grip at 0, barrel along -z): where the hands sit and where the elbows go. */
const ARMS = {
  hand: [0.06, 0.1, 0.095] as const, // glove box
  forearm: 0.036, // sleeve radius
  right: { hand: [0.005, -0.05, 0.015], elbow: [0.1, -0.24, 0.42] },
  left: { long: 0.62, hand: [-0.005, -0.045, 0], elbow: [-0.3, -0.26, 0.28] }, // long: share of the way to the muzzle
  pistolLeft: { hand: [-0.03, -0.065, 0.01], elbow: [-0.2, -0.26, 0.36] },
};
const GLOVE = new THREE.MeshStandardMaterial({ color: "#2b2e34", roughness: 0.8, metalness: 0 });
const SLEEVE = new THREE.MeshStandardMaterial({ color: "#3b4048", roughness: 0.95, metalness: 0 });
const handGeo = new RoundedBoxGeometry(...ARMS.hand, 2, 0.022);
const cuffGeo = new THREE.CylinderGeometry(ARMS.forearm + 0.006, ARMS.forearm + 0.006, 0.035, 12);

/** First-person hands for a gun: gloves on the grip (and foregrip), dark sleeves with a cuff in the hero's colour. */
export function viewArms(kind: ReturnType<typeof holdKind>, muzzle: THREE.Vector3, color: string): THREE.Group {
  const g = new THREE.Group();
  const cuff = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const arm = (hand: THREE.Vector3, elbow: THREE.Vector3) => {
    const h = new THREE.Mesh(handGeo, GLOVE);
    h.position.copy(hand);
    const wrist = hand.clone().add(new THREE.Vector3(0, -0.01, ARMS.hand[2] / 2));
    const len = wrist.distanceTo(elbow);
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(ARMS.forearm, len, 4, 10), SLEEVE);
    f.position.copy(wrist).add(elbow).multiplyScalar(0.5);
    f.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), elbow.clone().sub(wrist).normalize());
    const c = new THREE.Mesh(cuffGeo, cuff);
    c.position.copy(wrist).lerp(elbow, 0.06 / len);
    c.quaternion.copy(f.quaternion);
    g.add(h, f, c);
  };
  const v = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
  arm(v(ARMS.right.hand), v(ARMS.right.elbow));
  if (kind === "long") {
    const fore = v(ARMS.left.hand).add(new THREE.Vector3(0, muzzle.y * ARMS.left.long, muzzle.z * ARMS.left.long));
    arm(fore, v(ARMS.left.elbow).add(new THREE.Vector3(0, 0, fore.z)));
  } else if (kind === "pistol") arm(v(ARMS.pistolLeft.hand), v(ARMS.pistolLeft.elbow));
  return g;
}

const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...extra });

/** Fallback when the gun files are missing (no assets-src/guns): a box gun for a weapon class. */
function boxGun(cls: string, accent: string): THREE.Group {
  const len = { Sidearm: 0.22, SMG: 0.42, Shotgun: 0.62, Rifle: 0.68, Sniper: 0.9, Heavy: 0.75, Knife: 0.26 }[cls] ?? 0.6;
  const g = new THREE.Group();
  const dark = mat("#4a515c", { roughness: 0.55, metalness: 0.3 });
  if (cls === "Knife") {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.2), mat("#c9d2de", { metalness: 0.8, roughness: 0.25 }));
    blade.position.z = -0.14;
    g.add(blade, new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.1), dark));
    g.userData.muzzle = new THREE.Vector3(0, 0, -0.24);
    return g;
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, len * 0.6), dark);
  body.position.z = -len * 0.3;
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, len * 0.45), dark);
  barrel.position.set(0, 0.02, -len * 0.75);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.12, 0.05), dark);
  grip.position.set(0, -0.08, -len * 0.12);
  grip.rotation.x = 0.25;
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.015, len * 0.3), mat(accent, { emissive: accent, emissiveIntensity: 0.4 }));
  strip.position.set(0, 0.05, -len * 0.3);
  g.add(body, barrel, grip, strip);
  if (cls !== "Sidearm") {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.18), dark);
    stock.position.set(0, -0.01, 0.06);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.06), dark);
    mag.position.set(0, -0.09, -len * 0.4);
    g.add(stock, mag);
  }
  g.userData.muzzle = new THREE.Vector3(0, 0.02, -len);
  return g;
}
