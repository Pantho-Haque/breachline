"use client";
// Dev-only: renders every hero into the two portrait images (bust 256×256, card 512×768) as WebP data URLs on
// window.__portraits, and with ?guns every gun for the buy menu: "<id>" a light silhouette (512×192), "<id>-3q" as it looks in
// the game (960×480). tools/portraits.mjs drives it in a headless browser and saves public/portraits/<id>-*.webp.
import { useEffect, useState } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { HEROES } from "@tokkor/game";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { sharedAssets } from "@/components/HeroStage";
import { GUN_FILES, gunMesh, nearGun } from "@/client/guns";
import { carryGun, poseCarry, type Carry } from "@/client/stance";

const WEAPON = "lancer";
const SHOTS = { bust: [256, 256], card: [512, 768] } as const;

async function renderAll(): Promise<Record<string, string>> {
  const assets = await sharedAssets().assets;
  await nearGun(WEAPON, assets.guns);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(0, 0);
  const out: Record<string, string> = {};
  for (const h of HEROES) {
    const asset = assets.heroes.get(h.id)!;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdde6ff, 0x221a14, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(1.5, 2.5, 3);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-2, 1, 2);
    const rimL = new THREE.DirectionalLight(h.color, 5); rimL.position.set(-2.5, 2, -2.5);
    const rimR = new THREE.DirectionalLight(h.color, 3.5); rimR.position.set(2.5, 1.5, -2);
    scene.add(key, fill, rimL, rimR);
    const model = cloneSkinned(asset.model);
    model.scale.setScalar(asset.scale);
    const clips = assets.clipsFor(h.id);
    const mixer = new THREE.AnimationMixer(model);
    let head: THREE.Object3D | undefined;
    model.traverse((o) => { if (!head && /Head$/.test(o.name)) head = o; });
    model.updateMatrixWorld(true);
    let carry: Carry | null = null;
    const gun = gunMesh(WEAPON, assets.guns, true), root = new THREE.Group();
    carry = carryGun(h.id, model, WEAPON, gun);
    root.add(gun);
    const idle = clips.get("rifle-idle");
    if (idle) { mixer.clipAction(idle).play(); mixer.update(0.4); }
    root.rotation.y = -0.3; // a three-quarter turn, face still towards the camera
    scene.add(root.add(model));
    root.updateMatrixWorld(true);
    if (carry) poseCarry(carry, root);
    root.updateMatrixWorld(true);
    const eye = head ? head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 1.6, 0);
    eye.y += 0.06; // the Head bone sits at the neck: aim at the face
    for (const [kind, [w, hgt]] of Object.entries(SHOTS)) {
      renderer.setSize(w, hgt, false);
      const cam = new THREE.PerspectiveCamera(kind === "bust" ? 20 : 24, w / hgt, 0.1, 50);
      if (kind === "bust") { cam.position.set(eye.x + 0.25, eye.y + 0.05, eye.z + 1.9); cam.lookAt(eye.x, eye.y - 0.07, eye.z); }
      else { cam.position.set(eye.x + 0.6, eye.y - 0.4, eye.z + 4.75); cam.lookAt(eye.x, eye.y - 0.77, eye.z); }
      renderer.render(scene, cam);
      out[`${h.id}-${kind}`] = renderer.domElement.toDataURL("image/webp", kind === "bust" ? 0.85 : 0.8);
    }
    mixer.stopAllAction();
  }
  renderer.dispose();
  return out;
}

/** Every gun, barrel to the right, filling its picture. */
async function renderGuns(): Promise<Record<string, string>> {
  const assets = await sharedAssets().assets, out: Record<string, string> = {};
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.setClearColor(0, 0);
  const scene = new THREE.Scene(), key = new THREE.DirectionalLight(0xffffff, 3), rim = new THREE.DirectionalLight(0xbfd4ff, 3);
  key.position.set(2, 3, -1.5); rim.position.set(-1, 2, 2);
  scene.add(key, rim);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
  const flat = new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 1, metalness: 0 }), v = new THREE.Vector3();
  for (const id of GUN_FILES) {
    await nearGun(id, assets.guns);
    const gun = gunMesh(id, assets.guns, true);
    scene.add(gun);
    for (const [name, w, h, from] of [[id, 512, 192, [1, 0, 0]], [`${id}-3q`, 960, 480, [1, 0.32, -0.55]]] as const) {
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10), box = new THREE.Box2();
      cam.position.set(from[0], from[1], from[2]).normalize().multiplyScalar(4); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
      scene.updateMatrixWorld(true);
      gun.traverse((o) => { // the outline of what is seen, on the picture's plane
        const m = o as THREE.Mesh, p = m.geometry?.getAttribute("position");
        for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return;
        if (p) for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).applyMatrix4(cam.matrixWorldInverse); box.expandByPoint(new THREE.Vector2(v.x, v.y)); }
      });
      const c = box.getCenter(new THREE.Vector2()), s = box.getSize(new THREE.Vector2()), half = Math.max(s.x / 2, (s.y / 2) * (w / h)) * 1.06;
      cam.left = c.x - half; cam.right = c.x + half; cam.top = c.y + half * h / w; cam.bottom = c.y - half * h / w; cam.updateProjectionMatrix();
      scene.overrideMaterial = name === id ? flat : null;
      renderer.setSize(w, h, false); renderer.render(scene, cam);
      out[name] = renderer.domElement.toDataURL("image/webp", 0.88);
    }
    gun.removeFromParent();
  }
  renderer.dispose();
  return out;
}

export default function Portraits() {
  const [shots, setShots] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    (location.search === "?guns" ? renderGuns() : renderAll()).then((r) => { (window as unknown as { __portraits: unknown }).__portraits = r; setShots(r); },
      (e) => { (window as unknown as { __portraits: unknown }).__portraits = { error: String(e) }; });
  }, []);
  if (process.env.NODE_ENV !== "development") return null;
  return (
    <main style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 16, background: "#20242c" }}>
      {shots ? Object.entries(shots).map(([k, src]) => <img key={k} src={src} alt={k} title={k} style={{ background: "#333" }} />) : "Rendering…"}
    </main>
  );
}
