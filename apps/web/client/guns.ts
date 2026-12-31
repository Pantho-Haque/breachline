// Gun models: first person (viewmodel), in heroes' hands and on the floor. Our own guns, built in Blender (tools/guns/), made
// light by tools/guns/pack.py: a near gun (about 12,000 triangles, one set of pictures; first person and the menu), unpacked when
// held, and a far one (about 2,400, coloured by point, no pictures: everyone else's hands and the floor). Every moving part
// is its own node, moved by handling.ts.
import * as THREE from "three";
import { WEAPONS } from "@tokkor/game";
import { C, gunData, HANDLED, poseGun } from "./handling";

/** Files to load from `<assets>/guns/far/<id>.glb`, and `guns/<id>.glb` when needed. */
export const GUN_FILES = HANDLED;
/** Guns with a suppressor: a small muzzle flash and a muffled report (audio.ts). */
export const SUPPRESSED = new Set(["wasp", "halberd"]);
/** Guns with a red-dot window: the glass is drawn over the near gun's open frame. */
const RED_DOT = new Set(["hornet", "wasp", "ranger", "lancer", "mauler", "gale"]);

type V3 = readonly [number, number, number];
/** The gun as trees (parts under nodes named "at_<part>"), and where things are on it (gun space: grip at 0, barrel along -z). `near` is there while someone needs it (nearGun). */
export interface GunModel { near: THREE.Object3D | null; far: THREE.Object3D; load: () => Promise<void>; muzzle: THREE.Vector3; sight?: THREE.Vector3; eject?: THREE.Vector3 }

/** A point given in the tool's space (mm; x right, y forward, z up) → gun space. */
const point = (p: readonly number[] | null | undefined) => (p ? new THREE.Vector3(p[0]! / 1000, p[2]! / 1000, -p[1]! / 1000) : undefined);
/** Every far gun shares one material: metal and polymer read alike at three metres. */
const FAR = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 });

/** The parts of a loaded gun file, without the nodes that hold nothing (each would cost a matrix a frame). */
function parts(scene: THREE.Object3D, far: boolean) {
  const nodes: THREE.Object3D[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) { if (o !== scene) nodes.unshift(o); return; } // deepest first
    if (far) m.material = FAR;
    m.castShadow = false;
  });
  for (const o of nodes) if (!o.children.length) o.removeFromParent();
  return scene;
}

/** `scenes`: the far guns. `load` reads a near one when it is first needed. */
export function buildGuns(scenes: Map<string, THREE.Object3D>, load: (id: string) => Promise<THREE.Object3D>): Map<string, GunModel> {
  const models = new Map<string, GunModel>();
  for (const [id, scene] of scenes) {
    const at = gunData(id)?.at;
    if (!at || !scene.getObjectByName("at_root")) continue;
    let job: Promise<void> | null = null;
    const model: GunModel = {
      near: null, far: parts(scene, true), muzzle: point(at.muzzle) ?? new THREE.Vector3(0, 0, -0.3), sight: point(at.sight), eject: point(at.eject),
      load: () => (job ??= load(id).then((s) => { model.near = parts(s, false); }).finally(() => { job = null; })),
    };
    models.set(id, model);
  }
  return models;
}

/** The pictures of a near gun. */
export function picturesOf(gun: THREE.Object3D) {
  const all = new Set<THREE.Texture>();
  gun.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; for (const t of [m?.map, m?.normalMap, m?.roughnessMap, m?.metalnessMap]) if (t) all.add(t); });
  return all;
}

/** Near guns kept unpacked: a knife, a sidearm, a primary and the last few seen. All 13 would take half a gigabyte. */
const KEEP = 5;
const recent: string[] = [];
/** Makes the near gun of `id` ready, and lets go of the one unused longest. Its file is already on the device (store.ts): a fraction of a second. */
export async function nearGun(id: string, models: Map<string, GunModel>) {
  const model = models.get(id);
  if (!model) return;
  if (recent.includes(id)) recent.splice(recent.indexOf(id), 1);
  recent.push(id);
  if (!model.near) await model.load();
  while (recent.length > KEEP) {
    const old = models.get(recent.shift()!);
    if (!old?.near) continue;
    picturesOf(old.near).forEach((t) => t.dispose());
    old.near.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    old.near = null;
  }
}

/** Tinted glass for a red-dot's window, first person only (the reticle shows through it). */
const GLASS = new THREE.MeshBasicMaterial({ color: "#8fe9ff", transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
const glassGeo = new THREE.PlaneGeometry(0.023, 0.02);
export function sightGlass(at: THREE.Vector3) {
  const g = new THREE.Mesh(glassGeo, GLASS);
  g.position.copy(at);
  g.renderOrder = 2;
  return g;
}

/** Telescopic sights (tools/guns/kit.py scope): [mm along the gun, radius in mm] of the eye glass and the front glass. The tube between is open. */
const SCOPE: Record<string, [number, number][]> = { halberd: [[-35, 17], [180, 21]], kite: [[-25, 16], [198, 19]], longbow: [[-50, 20], [246, 28]] };
const LENS = [["#5c7cff", 0.14], ["#ff5a38", 0.1]].map(([color, opacity]) => Object.assign(GLASS.clone(), { color: new THREE.Color(color), opacity }));
/** Aimed, the eye glass keeps the rest of the scope from being drawn behind it: the street shows there, not the inside of the tube. */
const WINDOW = new THREE.MeshBasicMaterial({ colorWrite: false });
const lensGeo = new THREE.CircleGeometry(0.001, 32);

/** How a weapon is held: "pistol" (sidearms), "knife", or "long" (two-handed). */
export const holdKind = (id: string) => (id === "knife" ? "knife" : WEAPONS[id]?.cls === "Sidearm" ? "pistol" : "long");
export type Kind = ReturnType<typeof holdKind>;

/**
 * First person, as the guns were posed in Blender (tools/guns/show.py gun_at): the grip's place before the eye (metres; x right, y
 * forward, z up), the gun's turn (degrees), and how far from the eye its sight comes when aimed.
 */
interface View { pos: V3; rot: V3; dist: number }
const VIEW: Record<Kind, View> = {
  long: { pos: [0.105, 0.25, -0.16], rot: [2, 0, 3.2], dist: 0.17 },
  pistol: { pos: [0.075, 0.325, -0.125], rot: [1, 0, 6], dist: 0.37 },
  knife: { pos: [0.14, 0.34, -0.148], rot: [52, -12, 16], dist: 0.3 },
};
const VIEW_BY_GUN: Record<string, Partial<View>> = { brute: { dist: 0.31 }, gale: { pos: [0.115, 0.36, -0.185] }, kite: { pos: [0.12, 0.27, -0.165] }, longbow: { pos: [0.12, 0.27, -0.165] } };
const views = new Map<string, View>();
export function viewOf(id: string): View { let v = views.get(id); if (!v) views.set(id, (v = { ...VIEW[holdKind(id)], ...VIEW_BY_GUN[id] })); return v; }

/**
 * Planting / defusing in first person, as the clips were made (tools/charge/animate.py): the eye over the Charge (metres
 * from its foot; +z is the player's side), looking `down` (radians) through a `fov` degree lens, the Charge `drop` metres
 * lower than that so the view ahead stays clear, and the middle of the shoulders.
 */
export const VIEW_WORK = { eye: [0, 0.9, 0.47] as V3, down: 0.914, fov: 50, drop: 0.115, shoulders: [0, 0.5, 0.45] as V3 };

/**
 * A gun object for weapon `id`, barrel along -z, its muzzle, sight and ejection port in userData (gun space), its moving parts
 * in userData.parts. Geometry and pictures are shared. `near`: the full one, for the player's own eyes (the far one until nearGun has it).
 */
export function gunMesh(id: string, models: Map<string, GunModel>, near = false): THREE.Object3D {
  const g = new THREE.Group(), model = models.get(id);
  if (!model) { // no gun files: a plain bar
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, id === "knife" ? 0.25 : 0.5), new THREE.MeshStandardMaterial({ color: "#4a515c" }));
    bar.position.z = -0.15; g.add(bar); g.userData.muzzle = new THREE.Vector3(0, 0, -0.4);
    return g;
  }
  const tree = ((near && model.near) || model.far).clone(true), parts: Record<string, THREE.Object3D> = {};
  tree.quaternion.copy(C);
  tree.traverse((o) => { if (o !== tree && o.name.startsWith("at_")) parts[o.name.slice(3)] = o; });
  g.add(tree);
  Object.assign(g.userData, { parts, muzzle: model.muzzle.clone(), sight: model.sight?.clone(), eject: model.eject?.clone() });
  poseGun(g, id, { T: gunData(id)!.clips.idle![0] + 0.45, since: -1 }); // what is hidden at rest (a shell, a loader) is hidden
  if (near && RED_DOT.has(id) && model.sight) g.add(sightGlass(model.sight));
  if (near && model.sight) SCOPE[id]?.forEach(([y, r], i) => {
    const lens = new THREE.Mesh(lensGeo, LENS[i]);
    lens.position.set(model.sight!.x, model.sight!.y, -y / 1000); lens.scale.setScalar(r); lens.renderOrder = 2 - i;
    g.add(lens);
    if (i) return;
    const w = (g.userData.window = new THREE.Mesh(lensGeo, WINDOW)); w.position.copy(lens.position); w.scale.copy(lens.scale); w.renderOrder = -1; w.visible = false;
    g.add(w);
  });
  return g;
}
