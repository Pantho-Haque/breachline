"use client";
// A hero model idling on a lit pedestal: the menu backdrop and the agent-select preview. In agent select an
// ability can be demonstrated on the same canvas (client/abilityDemo.ts): the camera pulls back to a training floor.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { HEROES, heroById, type AbilityKey } from "@tokkor/game";
import { AbilityDemo } from "@/client/abilityDemo";
import { gunFile, loadAssets, type Assets, type ClipName } from "@/client/assets";
import { GUN_FILES, gunMesh, nearGun } from "@/client/guns";
import { carryGun, poseCarry, unbend, type Carry } from "@/client/stance";
import { download, forComputer, forPhone, mapFiles, place, type Download } from "@/client/store";
import { DUEL_MAPS } from "@/lib/duel";
import { load } from "@/lib/storage";
import { isTouch } from "@/lib/touch";

/** Which of a map's two models this player gets (render.ts also gives the light one to a computer without a graphics card). */
export const detailedMaps = () => !isTouch() && load("settings").preset !== "low";

/** download: fetching game files (bytes in loaded/total; total 0 = all already on this device); prepare: reading them. */
export interface LoadState extends Download { phase: "download" | "prepare" | "done" | "failed" }
export const DOWNLOAD_FAILED = "Couldn't download the game files. Check your connection and try again.";
/** The loading bar's fill, 0..1. */
export const loadFraction = (s: LoadState) => (s.phase !== "download" ? 1 : s.total ? Math.min(1, s.loaded / s.total) : 0);
const mb = (n: number) => (n / 1048576).toFixed(1);
/** "Downloading game files · 4.2 / 12.8 MB"; null when there's nothing worth saying (files already here). */
export function loadLabel(s: LoadState) {
  if (s.phase === "failed") return DOWNLOAD_FAILED;
  if (s.phase !== "download" || !s.total) return null;
  return `${s.update ? "Updating" : "Downloading"} game files · ${mb(s.loaded)} / ${mb(s.total)} MB`;
}

// One load per tab: menu → select → play reuse the same parsed models (the renderer clones them, never mutates).
let job: Promise<Assets> | null = null;
let state: LoadState = { phase: "download", loaded: 0, total: 0, update: false };
const listeners = new Set<(s: LoadState) => void>();
const emit = (s: LoadState) => { state = s; listeners.forEach((f) => f(s)); };
/** `map`: the place waited for with the rest (the menu's own choice if not given). */
export function sharedAssets(onState?: (s: LoadState) => void, map?: string): { assets: Promise<Assets>; off: () => void } {
  if (onState) { listeners.add(onState); onState(state); }
  if (!job) {
    emit({ phase: "download", loaded: 0, total: 0, update: false });
    const touch = isTouch(), chosen = load("profile").map, files = (m: string) => mapFiles(m, detailedMaps());
    const first = files(map ?? DUEL_MAPS.find((m) => m === chosen) ?? DUEL_MAPS[0]), base = touch ? forPhone : forComputer;
    let live = true; // once this attempt fails, files still arriving from it must not overwrite the failure (or a retry's bar)
    job = download((d) => { if (live) emit({ ...d, phase: "download" }); }, (path) => base(path) || first.includes(path))
      .then(() => { emit({ ...state, phase: "prepare" }); return loadAssets(HEROES.map((h) => h.id)); })
      .then((a) => {
        emit({ ...state, phase: "done" });
        // one after another, behind whatever the player does; what everyone starts with first
        if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) void (async () => { for (const f of [...["knife", "pip", ...GUN_FILES].map(gunFile), ...DUEL_MAPS.flatMap(files)]) await place(f).catch(() => {}); })();
        return a;
      }, (e: unknown) => {
        console.error(e);
        live = false;
        job = null; // the next call retries; files that did arrive are kept
        emit({ ...state, phase: "failed" });
        throw new Error(DOWNLOAD_FAILED);
      });
  }
  return { assets: job, off: () => { if (onState) listeners.delete(onState); } };
}

/** The download bar over a hero stage (menu, agent select) while game files arrive, or the failure with a retry. */
function FileStatus({ onRetry }: { onRetry: () => void }) {
  const [s, setS] = useState(state);
  useEffect(() => sharedAssets(setS).off, []);
  const label = loadLabel(s);
  if (!label) return null;
  return (
    <div className="file-status" role="status">
      <b>{label}</b>
      {s.phase === "failed" ? <button type="button" className="btn" onClick={onRetry}>Try again</button> : (
        <>
          <div className="vs-bar"><i style={{ transform: `scaleX(${loadFraction(s)})` }} /></div>
          <small>{s.update ? "A new version of the game files." : "Only this once: the files are kept on this device."}</small>
        </>
      )}
    </div>
  );
}

const WEAPON = "lancer";
// idle close-up → wide shot of the demo floor
// (demo: closer and lower than before, so the hero fills ~40% of the stage on the right and the impact sits left)
const CAM = { idle: { pos: new THREE.Vector3(0, 1.25, 5.2), at: new THREE.Vector3(0, 0.95, 0), fov: 28 }, demo: { pos: new THREE.Vector3(-0.3, 2.0, 5.9), at: new THREE.Vector3(-0.3, 0.95, 0), fov: 34 } };
/** The training dummies' model: a bulky silhouette that reads as "a target", tinted in the enemy colour. */
const DUMMY = "guard";

/** `ability` (agent select only; leave it out on the menu): null idles, a key loops that ability's demo. */
export function HeroStage({ hero, ability, className }: { hero: string; ability?: AbilityKey | null; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const hudEl = useRef<HTMLDivElement>(null);
  const flashEl = useRef<HTMLDivElement>(null);
  const tagA = useRef<HTMLDivElement>(null);
  const tagB = useRef<HTMLDivElement>(null);
  const setHero = useRef<(id: string) => void>(() => {});
  const setDemo = useRef<(k: AbilityKey | null) => void>(() => {});
  const want = useRef(hero);
  want.current = hero;
  const retry = useRef(() => {});
  const wantDemo = useRef(ability);
  wantDemo.current = ability;

  useEffect(() => {
    // A fresh canvas per mount: a context lost on unmount can't be reused (React dev mounts twice).
    const el = document.createElement("canvas");
    el.style.cssText = "width:100%;height:100%;display:block";
    el.setAttribute("aria-hidden", "true");
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true }); } catch { return; } // no WebGL: CSS backdrop only
    box.current!.prepend(el);
    renderer.setPixelRatio(Math.min(1.25, devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    camera.position.set(0, 1.25, 5.2);
    camera.lookAt(0, 0.95, 0);
    const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x1a1410, 1.1);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 3);
    const rim = new THREE.DirectionalLight(0xffffff, 3);
    rim.position.set(-2.5, 2, -2.5);
    scene.add(key, rim);
    const disc = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.62, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.01;
    scene.add(disc);

    const pivot = new THREE.Group();
    scene.add(pivot);
    let mixer: THREE.AnimationMixer | null = null;
    let assets: Assets | null = null;
    let shown = "";
    let swapAt = 0;
    let clips: Map<ClipName, THREE.AnimationClip> = new Map();
    let current: THREE.AnimationAction | null = null;
    let hand: THREE.Object3D | undefined;
    let gunObj: THREE.Object3D | null = null;
    let carry: Carry | null = null, clipName: ClipName = "rifle-idle"; // both hands on the gun, as in a match
    // only agent select (which passes `ability`, even null) builds the demo floor and its effect pools
    const demo = wantDemo.current !== undefined ? new AbilityDemo(scene, { hud: hudEl.current, flash: flashEl.current, tags: [tagA.current, tagB.current] }) : null;
    /** Cross-fades the hero to a clip (a one-shot holds its last frame). */
    const play = (name: ClipName, once = false) => {
      const clip = clips.get(name);
      if (!clip || !mixer) return;
      const a = mixer.clipAction(clip);
      a.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = once;
      a.play();
      clipName = name;
      if (current && current !== a) a.crossFadeFrom(current, 0.2, false);
      current = a;
    };
    setDemo.current = (k) => {
      if (!assets || !shown || !demo) return;
      if (k) demo.begin(heroById(shown), k, performance.now() / 1000, pivot, hand ?? null, play, gunObj);
      else if (demo.active) { demo.end(); play("rifle-idle"); swapAt = performance.now(); }
    };
    setHero.current = (id) => {
      if (!assets || id === shown) return;
      const asset = assets.heroes.get(id);
      if (!asset) return;
      shown = id;
      pivot.clear();
      mixer?.stopAllAction();
      const model = cloneSkinned(asset.model);
      model.scale.setScalar(asset.scale);
      clips = assets.clipsFor(id);
      mixer = new THREE.AnimationMixer(model);
      current = null;
      let found: THREE.Object3D | undefined;
      model.traverse((o) => { if (!found && /RightHand$/.test(o.name)) found = o; });
      model.updateMatrixWorld(true); // measure holds unrotated, before it joins the turning pivot
      hand = found;
      gunObj = null;
      carry = null;
      if (found) {
        gunObj = gunMesh(WEAPON, assets.guns, true);
        carry = carryGun(id, model, WEAPON, gunObj);
        pivot.add(gunObj);
      }
      pivot.add(model);
      play("rifle-idle");
      const c = new THREE.Color(heroById(id).color);
      rim.color.copy(c);
      (disc.material as THREE.MeshBasicMaterial).color.copy(c);
      swapAt = performance.now();
      if (demo?.active) demo.end();
      setDemo.current(wantDemo.current ?? null);
    };
    let alive = true;
    const onAssets = (a: Assets) => {
      if (!alive) return;
      assets = a;
      setHero.current(want.current);
      if (!a.guns.get(WEAPON)?.near) void nearGun(WEAPON, a.guns).then(() => alive && setHero.current(want.current), () => {}); // the light gun until the full one is here
      if (!demo) return;
      const dummy = a.heroes.get(DUMMY) ?? [...a.heroes.values()][0];
      if (dummy) demo.setDummies(dummy.model, dummy.scale, a.clipsFor(a.heroes.has(DUMMY) ? DUMMY : [...a.heroes.keys()][0]!));
      // agent select switches heroes: compile every model's materials now, not on the click that shows it
      for (const h of a.heroes.values()) renderer.compile(h.model, camera, scene);
      demo.warm(renderer, scene, camera);
    };
    // a failed download shows "Try again" (FileStatus): that starts a fresh load, which this stage waits on
    retry.current = () => void sharedAssets().assets.then(onAssets, () => {});
    retry.current();

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const look = new THREE.Vector3();
    let raf = 0, last = performance.now(), wide = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 30) return; // ~30 fps is plenty for an idle pose and halves the GPU cost
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      if (carry) unbend(carry.s);
      mixer?.update(dt);
      wide += ((demo?.active ? 1 : 0) - wide) * Math.min(1, dt * 6);
      const w = wide * wide * (3 - 2 * wide);
      camera.position.lerpVectors(CAM.idle.pos, CAM.demo.pos, w);
      camera.lookAt(look.lerpVectors(CAM.idle.at, CAM.demo.at, w));
      if (Math.abs(camera.fov - (CAM.idle.fov + (CAM.demo.fov - CAM.idle.fov) * w)) > 0.01) { camera.fov = CAM.idle.fov + (CAM.demo.fov - CAM.idle.fov) * w; camera.updateProjectionMatrix(); }
      disc.visible = w < 0.5;
      // the wide shot sees the hero smaller and from further off: a brighter key and fill keep them readable
      key.intensity = 2.2 + 1.3 * w;
      hemi.intensity = 1.1 + 0.6 * w;
      if (demo?.active) demo.update(t / 1000, dt, camera, el.height);
      else {
        // Entrance: turn in from the side and settle; then a slow sway.
        const k = Math.min(1, (t - swapAt) / 450), ease = 1 - (1 - k) ** 3;
        pivot.rotation.y = -0.35 + (1 - ease) * 0.9 + Math.sin(t / 2600) * 0.08;
        pivot.position.set(0, (1 - ease) * -0.15, 0);
      }
      if (carry) { // an ability's own clips (a throw, a kneel) keep their hands
        carry.s.w = carry.s.wl = THREE.MathUtils.clamp(carry.s.w + (clipName.startsWith("rifle") && gunObj!.visible ? dt : -dt) * 6, 0, 1);
        poseCarry(carry, pivot);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      mixer?.stopAllAction();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    };
  }, []);

  useEffect(() => { setHero.current(hero); }, [hero]);
  useEffect(() => { setDemo.current(ability ?? null); }, [ability]);

  return (
    <div ref={box} className={className}>
      <div ref={flashEl} className="ap-flash" aria-hidden="true" />
      <div ref={hudEl} className="ap-hud" aria-hidden="true"><span /><i /></div>
      <div ref={tagA} className="ap-tag" aria-hidden="true" />
      <div ref={tagB} className="ap-tag" aria-hidden="true" />
      <FileStatus onRetry={() => retry.current()} />
    </div>
  );
}
