// Loads hero models (glb, packed by tools/cast/pack.sh) and the shared animation set. Locally the clips are the
// Mixamo FBX files copied by `pnpm assets`; for deploys, tools/convert.mjs makes compressed .glb files and NEXT_PUBLIC_ASSET_FORMAT=glb.
import * as THREE from "three";
import { HEROES } from "@tokkor/game";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { buildGuns, GUN_FILES, type GunModel } from "./guns";
import { fileUrl, place } from "./store";
import { isTouch } from "../lib/touch"; // relative: unit tests load this file without the @ alias

const BASE = process.env.NEXT_PUBLIC_ASSETS_URL || "/assets";
const FORMAT = process.env.NEXT_PUBLIC_ASSET_FORMAT === "glb" ? "glb" : "fbx";
/** Phones read the same models with half-size pictures (tools/convert.mjs): a third of the memory, no difference on their screen. */
const SMALL = () => (FORMAT === "glb" && isTouch() ? "small/" : "");
/** The full gun's file. */
export const gunFile = (id: string) => `${BASE}/guns/${SMALL()}${id}.glb`;

export const CLIPS = [
  "rifle-idle", "rifle-aim-idle", "pistol-idle", "walk-forward", "walk-back", "strafe-left", "strafe-right", "run-forward",
  "crouch-idle", "crouch-walk", "crouch-walk-back", "jump", "fire-walk", "crouch-fire",
  "hit", "death-front", "death-back", "death-right", "death-backward", "throw", "kneel-idle", "knife",
] as const;
/** The body planting and defusing (tools/charge/pack.py), in charge.glb with the Charge itself. They run on the rules' clock: render.ts sets their time. */
export const WORK_CLIPS = ["plant", "defuse"] as const;
export type ClipName = (typeof CLIPS)[number] | (typeof WORK_CLIPS)[number];
const HIPS = /Hips\.position$/;

export interface HeroAsset { model: THREE.Group; scale: number; hips: number; }
export interface Assets {
  heroes: Map<string, HeroAsset>;
  /** The Charge, its moving parts on bones, and its clips: "folded", "plant", "defuse" (charge.ts). */
  charge: { scene: THREE.Object3D; clips: THREE.AnimationClip[] };
  /** Weapon id → gun model (empty when assets-src/guns/game is missing: plain bars then). */
  guns: Map<string, GunModel>;
  /** The clip set for one hero: hips movement scaled to that hero's skeleton. */
  clipsFor(heroId: string): Map<ClipName, THREE.AnimationClip>;
}

const hipsTrack = (clip: THREE.AnimationClip) => clip.tracks.find((t) => HIPS.test(t.name));

/** The hips track's vertical component: the largest one at frame 0 (y from FBX, z inside a Blender armature). */
const upAxis = (v: ArrayLike<number>) => [0, 1, 2].reduce((a, b) => (Math.abs(v[b]!) > Math.abs(v[a]!) ? b : a));

/**
 * Mixamo clips walk the hips forward; the game moves the player itself, so pin the two horizontal
 * components of the hips to frame 0. Deaths too: their 1.2-1.5 m slide put corpses inside walls and away from
 * their blob shadow and dropped gun. `all` pins the vertical too (jump: the game lifts the player; the clip's own
 * 0.37 m lift doubled it).
 */
export function stripRootMotion(clip: THREE.AnimationClip, all = false) {
  const t = hipsTrack(clip);
  if (!t) return;
  const v = t.values, up = upAxis(v);
  for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) if (all || k !== up) v[i + k] = v[k]!;
}

/** The throw clip plays with the grenade for 1.4 s before the arm swings; without that it lets go ~0.6 s in, when the rules and the demo let go. */
const THROW_LEAD = 1.4;
/** The clip without its first `t` seconds. */
export function startAt(clip: THREE.AnimationClip, t: number) {
  for (const k of clip.tracks) {
    const n = k.getValueSize(), first = [...k.InterpolantFactoryMethodLinear(new Float32Array(n)).evaluate(t)];
    const keep = [...k.times.keys()].filter((i) => k.times[i]! > t);
    k.values = Float32Array.from([...first, ...keep.flatMap((i) => [...k.values.slice(i * n, i * n + n)])]);
    k.times = Float32Array.from([0, ...keep.map((i) => k.times[i]! - t)]);
  }
  clip.duration -= t;
}

/**
 * Hips height correction from two poses of one hero (standing, crouched): each pose's lowest skinned point and
 * hips height, world metres. The clips' leg angles are shared, so a rig whose legs are longer or shorter than its
 * hips height implies sinks (or floats) by an amount linear in the hips height: lowest = c + a·hips. Returns
 * (scale, lift) such that hips' = hips·scale + lift puts the lowest point of both poses (and every pose between)
 * on the floor; null when the poses can't tell (same hips height).
 */
export function groundFit(stand: { lowest: number; hips: number }, crouch: { lowest: number; hips: number }) {
  const dh = stand.hips - crouch.hips;
  if (Math.abs(dh) < 0.1) return null;
  const a = (stand.lowest - crouch.lowest) / dh, c = stand.lowest - a * stand.hips;
  return { scale: 1 - a, lift: -c };
}

/**
 * The clip mirrored left↔right (across the rig's x axis): Left/Right bone tracks swap, rotations become
 * (x, -y, -z, w) and the hips' x flips. ponytail: assumes the rig's left/right bone frames mirror each other.
 */
function mirrorClip(src: THREE.AnimationClip, name: string) {
  const tracks = src.tracks.map((t) => {
    const c = t.clone();
    c.name = t.name.replace(/Left|Right/g, (s) => (s === "Left" ? "Right" : "Left"));
    const v = c.values;
    if (t.name.endsWith(".quaternion")) for (let i = 0; i < v.length; i += 4) { v[i + 1] = -v[i + 1]!; v[i + 2] = -v[i + 2]!; }
    else if (t.name.endsWith(".position")) for (let i = 0; i < v.length; i += 3) v[i] = -v[i]!; // scale tracks stay positive
    return c;
  });
  return new THREE.AnimationClip(name, src.duration, tracks);
}

/** Mixamo exports Phong materials; physically based ones sit better under the scene's lighting. */
function toStandard(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false; // skinned bounds don't follow the animation
    const convert = (m: THREE.Material) => {
      const p = m as THREE.MeshPhongMaterial;
      if (!(p as { isMeshPhongMaterial?: boolean }).isMeshPhongMaterial) return m;
      return new THREE.MeshStandardMaterial({
        map: p.map, normalMap: p.normalMap, color: p.map ? 0xffffff : p.color, transparent: p.transparent,
        opacity: p.opacity, alphaTest: p.alphaTest, roughness: 0.75, metalness: 0.05, side: p.side,
      });
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(convert) : convert(mesh.material);
  });
}

/** A hero's light copy for further off ("<name>_far", tools/cast/pack.py): on the same bones and pictures as the full one. */
export const isFar = (o: THREE.Object3D) => o.name.endsWith("_far");

async function loadObject(url: string, format = FORMAT): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> {
  if (format === "glb") {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(fileUrl(url));
    return { scene: gltf.scene, animations: gltf.animations };
  }
  const fbx = await new FBXLoader().loadAsync(fileUrl(url));
  return { scene: fbx, animations: fbx.animations };
}

export async function loadAssets(heroIds: string[]): Promise<Assets> {
  const heroes = new Map<string, HeroAsset>();
  const clips = new Map<ClipName, THREE.AnimationClip>();
  const keep = (name: ClipName, clip: THREE.AnimationClip) => {
    clip.name = name;
    // Bone lengths differ between Mixamo characters (one is 10x the others), so clips drive rotations only;
    // each hero keeps its own bone offsets. The hips also move (crouch, jump, falls), rescaled per hero below.
    clip.tracks = clip.tracks.filter((t) => t.name.endsWith(".quaternion") || HIPS.test(t.name));
    stripRootMotion(clip, name === "jump"); // before the cut: by then the throw has walked 2 m, and the hero would throw from among the enemies
    if (name === "throw") startAt(clip, THROW_LEAD);
    clips.set(name, clip);
  };
  // glb (deploy): every clip lives in one anims.glb, as an animation named after its file.
  const animJobs = FORMAT === "glb"
    ? [loadObject(`${BASE}/anims.glb`).then(({ animations }) => {
        for (const name of CLIPS) { const c = animations.find((a) => a.name === name); if (c) keep(name, c); }
      })]
    : CLIPS.map(async (name) => {
        const { animations } = await loadObject(`${BASE}/anims/${name}.${FORMAT}`);
        if (animations[0]) keep(name, animations[0]);
      });
  // Guns and heroes are glb in both modes: raw files locally, meshopt-compressed for deploys.
  const gunScenes = new Map<string, THREE.Object3D>();
  const gunJob = Promise.all(GUN_FILES.map((f) => loadObject(`${BASE}/guns/far/${f}.glb`, "glb").then(({ scene }) => { gunScenes.set(f, scene); }, () => {})));
  let charge!: Assets["charge"], man = 0; // man: how high the hips of the body in charge.glb stand (its clips' yardstick)
  await Promise.all([
    gunJob,
    loadObject(`${BASE}/charge.glb`, "glb").then(({ scene, animations }) => {
      const rig = scene.getObjectByName("charge_rig")!;
      man = scene.getObjectByName("mixamorigHips")!.position.length();
      charge = { scene: rig, clips: animations.map((a) => new THREE.AnimationClip(a.name, a.duration, a.tracks.filter((t) => !t.name.startsWith("mixamorig")))) };
      for (const name of WORK_CLIPS) { const a = animations.find((x) => x.name === name)!; keep(name, new THREE.AnimationClip(name, a.duration, a.tracks.filter((t) => t.name.startsWith("mixamorig")))); }
    }),
    ...animJobs,
    ...heroIds.map(async (id) => {
      const { scene } = await loadObject(`${BASE}/heroes/${SMALL()}${id}.glb`, "glb");
      toStandard(scene);
      scene.traverse((o) => { if (isFar(o)) o.visible = false; }); // only a match shows it (render.ts)
      const height = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()).y || 180;
      let hips = 0;
      scene.traverse((o) => { if (!hips && /Hips$/.test(o.name)) hips = o.position.length(); });
      heroes.set(id, { model: scene, scale: (HEROES.find((h) => h.id === id)?.tall ?? 1.8) / height, hips });
    }),
  ]);

  // strafe-right's source is a slow side-step that slides at run speed: use strafe-left mirrored instead.
  const left = clips.get("strafe-left");
  if (left) clips.set("strafe-right", mirrorClip(left, "strafe-right"));

  // The animation rig's standing hip height: the yardstick for each hero's hips scale.
  const ref = hipsTrack(clips.get("rifle-idle") ?? [...clips.values()][0]!);
  const rigHips = ref ? Math.hypot(ref.values[0]!, ref.values[1]!, ref.values[2]!) : 0;
  for (const name of WORK_CLIPS) { const v = hipsTrack(clips.get(name)!)?.values; if (v && rigHips) for (let i = 0; i < v.length; i++) v[i]! *= rigHips / man; }
  const perHero = new Map<string, Map<ClipName, THREE.AnimationClip>>();
  return {
    heroes, charge,
    guns: buildGuns(gunScenes, async (id) => { await place(gunFile(id)); return (await loadObject(gunFile(id), "glb")).scene; }),
    clipsFor(heroId) {
      let set = perHero.get(heroId);
      if (set) return set;
      const hero = heroes.get(heroId);
      const k = rigHips && hero?.hips ? hero.hips / rigHips : 1;
      // The clips were exported from a rig with extra bones (cloaks, a second neck): each hero gets only the tracks
      // of bones it has (else every mixer warns "No target node found"), and its own copy of the hips track.
      const bones = new Set<string>();
      hero?.model.traverse((o) => bones.add(o.name));
      set = new Map();
      for (const [name, clip] of clips) {
        const tracks = clip.tracks.filter((t) => !hero || bones.has(t.name.split(".")[0]!)).map((t) => {
          if (!HIPS.test(t.name)) return t; // shared: only the hips are rescaled
          const c = t.clone();
          for (let i = 0; i < c.values.length; i++) c.values[i]! *= k;
          return c;
        });
        set.set(name, new THREE.AnimationClip(name, clip.duration, tracks));
      }
      if (hero) groundHero(hero, set);
      perHero.set(heroId, set);
      return set;
    },
  };
}

/** Lowest skinned vertex and hips height (world metres) of `model` in the first (or `last`) frame of `clip`. */
function measurePose(model: THREE.Object3D, hipsBone: THREE.Object3D, mixer: THREE.AnimationMixer, clip: THREE.AnimationClip, last = false) {
  mixer.stopAllAction();
  const act = mixer.clipAction(clip);
  if (last) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
  act.play();
  mixer.update(last ? clip.duration : 0);
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let lowest = Infinity;
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || isFar(mesh) || /Cloak/i.test(mesh.name)) return; // a cloak hangs free at runtime (render.ts hangCloak)
    for (let i = 0, n = mesh.geometry.getAttribute("position").count; i < n; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (v.y < lowest) lowest = v.y;
    }
  });
  return { lowest, hips: hipsBone.getWorldPosition(v).y, up: hipsBone.position.getComponent(upAxis(hipsBone.position.toArray())) };
}

/**
 * Puts the hero's feet on the floor in every grounded clip: measures its lowest skinned point standing and crouched
 * (a posed copy at the hero's scale) and rewrites the vertical of its hips tracks by groundFit(). Without it a
 * rig with legs long for its hips height sinks up to 14 cm into the floor crouching or kneeling.
 * A corpse isn't standing on its legs: each death clip is then lifted or lowered, eased in over the fall, so its
 * last frame lies on the floor.
 */
function groundHero(hero: HeroAsset, set: Map<ClipName, THREE.AnimationClip>) {
  const stand = set.get("rifle-aim-idle"), crouch = set.get("crouch-idle");
  if (!stand || !crouch) return;
  const model = cloneSkinned(hero.model);
  model.scale.setScalar(hero.scale);
  let hipsBone: THREE.Object3D | undefined;
  model.traverse((o) => { if (!hipsBone && /Hips$/.test(o.name)) hipsBone = o; });
  if (!hipsBone) return;
  const mixer = new THREE.AnimationMixer(model), soles = solePoints(model); // rest pose: before any clip runs
  const s = measurePose(model, hipsBone, mixer, stand), c = measurePose(model, hipsBone, mixer, crouch);
  mixer.stopAllAction();
  const fit = groundFit(s, c);
  if (!fit || s.up === c.up) return;
  const perUnit = (s.hips - c.hips) / (s.up - c.up); // world metres per hips-track unit (signed: the armature may point its up axis down)
  for (const clip of set.values()) {
    const t = hipsTrack(clip);
    if (!t) continue;
    const v = t.values, up = upAxis(v);
    for (let i = up; i < v.length; i += 3) {
      const h = s.hips + (v[i]! - s.up) * perUnit; // this key's hips height, world
      v[i] = v[i]! + (h * (fit.scale - 1) + fit.lift) / perUnit;
    }
  }
  for (const [name, clip] of set) {
    const t = name.startsWith("death-") ? hipsTrack(clip) : undefined;
    if (!t) continue;
    const lift = -measurePose(model, hipsBone, mixer, clip, true).lowest / perUnit, v = t.values, up = upAxis(v);
    for (let i = 0; i < t.times.length; i++) v[i * 3 + up] = v[i * 3 + up]! + lift * (t.times[i]! / clip.duration);
  }
  // Two poses don't tell how long a shoe is: rolling over the toes, soles went up to 8 cm into the floor. Raise the
  // hips just enough, moment by moment, in every clip that walks on the floor.
  for (const [name, clip] of set) {
    const t = name.startsWith("death-") || name === "jump" ? undefined : hipsTrack(clip);
    if (!t) continue;
    mixer.stopAllAction();
    const act = mixer.clipAction(clip).play(), v = t.values, up = upAxis(v), raise: number[] = [];
    for (let i = 0; i <= SOLE_STEPS; i++) {
      act.time = (clip.duration * i) / SOLE_STEPS * 0.9999; // not the very end: it would wrap to the start
      mixer.update(0);
      raise.push(Math.max(0, -lowestOf(model, soles)) / perUnit);
    }
    for (let i = 0; i < t.times.length; i++) {
      const at = Math.min(SOLE_STEPS, (t.times[i]! / clip.duration) * SOLE_STEPS), k = Math.min(SOLE_STEPS - 1, Math.floor(at));
      v[i * 3 + up] = v[i * 3 + up]! + THREE.MathUtils.lerp(raise[k]!, raise[k + 1]!, at - k);
    }
  }
  mixer.stopAllAction();
}
const SOLE_STEPS = 24;
type Soles = { mesh: THREE.SkinnedMesh; at: number[] }[];
/** About 250 skinned points of the soles, toe tips and hem: whatever is within 7 cm of the floor in the rest pose. */
function solePoints(model: THREE.Object3D): Soles {
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3(), out: Soles = [];
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh, at: number[] = [];
    if (!mesh.isSkinnedMesh || isFar(mesh)) return;
    for (let i = 0, n = mesh.geometry.getAttribute("position").count; i < n; i++) if (mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y < 0.07) at.push(i);
    const step = Math.max(1, Math.floor(at.length / 250));
    if (at.length) out.push({ mesh, at: at.filter((_, i) => i % step === 0) });
  });
  return out;
}
function lowestOf(model: THREE.Object3D, soles: Soles) {
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let low = Infinity;
  for (const { mesh, at } of soles) for (const i of at) low = Math.min(low, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
  return low;
}
