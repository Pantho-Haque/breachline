"use client";
// Dev-only: renders every hero into the two portrait images (bust 256×256, card 512×768) as WebP data URLs on
// window.__portraits. tools/portraits.mjs drives it in a headless browser and saves public/portraits/<id>-*.webp.
import { useEffect, useState } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { HEROES } from "@tokkor/game";
import { sharedAssets } from "@/components/HeroStage";
import { gunMesh } from "@/client/guns";
import { carryGun, poseCarry, type Carry } from "@/client/stance";

const WEAPON = "lancer";
const SHOTS = { bust: [256, 256], card: [512, 768] } as const;

async function renderAll(): Promise<Record<string, string>> {
  const assets = await sharedAssets().assets;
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
    let hand: THREE.Object3D | undefined, head: THREE.Object3D | undefined;
    model.traverse((o) => { if (!hand && /RightHand$/.test(o.name)) hand = o; if (!head && /Head$/.test(o.name)) head = o; });
    model.updateMatrixWorld(true);
    let carry: Carry | null = null;
    if (hand) {
      const gun = new THREE.Group(), g = gunMesh(WEAPON, assets.guns, h.color);
      gun.scale.setScalar(1 / hand.getWorldScale(new THREE.Vector3()).x);
      carry = carryGun(h.id, model, hand, mixer, clips, WEAPON, g);
      gun.add(g); hand.add(gun);
    }
    const idle = clips.get("rifle-idle");
    if (idle) { mixer.clipAction(idle).play(); mixer.update(0.4); }
    const root = new THREE.Group();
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
      else { cam.position.set(eye.x + 0.6, eye.y - 0.35, eye.z + 4.6); cam.lookAt(eye.x, eye.y - 0.72, eye.z); }
      renderer.render(scene, cam);
      out[`${h.id}-${kind}`] = renderer.domElement.toDataURL("image/webp", kind === "bust" ? 0.85 : 0.8);
    }
    mixer.stopAllAction();
  }
  renderer.dispose();
  return out;
}

export default function Portraits() {
  const [shots, setShots] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    renderAll().then((r) => { (window as unknown as { __portraits: unknown }).__portraits = r; setShots(r); },
      (e) => { (window as unknown as { __portraits: unknown }).__portraits = { error: String(e) }; });
  }, []);
  if (process.env.NODE_ENV !== "development") return null;
  return (
    <main style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 16, background: "#20242c" }}>
      {shots ? Object.entries(shots).map(([k, src]) => <img key={k} src={src} alt={k} title={k} style={{ background: "#333" }} />) : "Rendering…"}
    </main>
  );
}
