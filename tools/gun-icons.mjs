// Renders every gun model (and the knife) for the buy menu, from the same glbs and model picks as
// apps/web/client/guns.ts (PICKS is read from that file: model, length, bipod, scope, tint):
//  - <id>.webp     side-on light silhouette, 512×192 (header slots, team panel, scoreboard)
//  - <id>-3q.webp  lit, shaded colour render at a three-quarter angle, 640×320 (cards, detail pane, toasts),
//                  with the in-game materials (matte furniture, steel metal parts), a key, a rim and an image light
// No dev server needed: the page and its files are served from disk.
//   PW=/path/to/playwright-core/index.mjs CHROME=/path/to/chrome node tools/gun-icons.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PW ?? "playwright-core");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const web = join(root, "apps/web");
const three = join(web, "node_modules/three");
const out = join(web, "public/ui/guns");
mkdirSync(out, { recursive: true });

// id → { file, length, bipod } straight from guns.ts, so the icons always match the models in game.
const src = readFileSync(join(web, "client/guns.ts"), "utf8");
const block = src.slice(src.indexOf("const PICKS"), src.indexOf("};", src.indexOf("const PICKS")));
const picks = Object.fromEntries([...block.matchAll(/(\w+): \{ file: "(\w+)", length: ([\d.]+)([^}]*)\}/g)]
  .map(([, id, file, length, rest]) => [id, { file, length: +length, bipod: /bipod: true/.test(rest), scope: /scope: true/.test(rest),
    tint: (/tint: \[([\d., ]+)\]/.exec(rest)?.[1] ?? "1, 1, 1").split(",").map(Number) }]));
const cls = Object.fromEntries([...readFileSync(join(root, "packages/game/src/data.ts"), "utf8")
  .matchAll(/(\w+): w\(\{ id: "\w+", name: "\w+", cls: "(\w+)"/g)].map(([, id, c]) => [id, c]));
cls.knife = "Knife";
if (Object.keys(picks).length !== 13) throw new Error(`expected 13 picks in guns.ts, got ${Object.keys(picks).length}`);

const W = 512, H = 192;
const page_ = `<!doctype html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
const picks = ${JSON.stringify(picks)}, cls = ${JSON.stringify(cls)}, W = ${W}, H = ${H};
try {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const files = [...new Set([...Object.values(picks).map((p) => p.file), "Bipod", "Scope_2"])];
  const scenes = Object.fromEntries(await Promise.all(files.map(async (f) => [f, (await loader.loadAsync("/guns/" + f + ".glb")).scene])));
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.setClearColor(0, 0);
  // Flat light grey with a little form: strong hemisphere light, a soft key from above-front.
  const mat = new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 1, metalness: 0, flatShading: true });
  // colour: the pack's own colours as guns.ts uses them (×1.6, matte parts × the gun's tint), steel metal parts
  const colour = (g, tint) => g.traverse((o) => {
    if (!o.isMesh) return;
    const swap = (m) => { const metal = /metal/i.test(m.name), c = m.color.clone().multiplyScalar(1.6);
      if (!metal) c.setRGB(c.r * tint[0], c.g * tint[1], c.b * tint[2]);
      return new THREE.MeshStandardMaterial({ color: c, roughness: metal ? 0.4 : 0.8, metalness: metal ? 0.7 : 0.05, flatShading: true }); };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
  const groups = {}, colours = {};
  for (const [id, p] of Object.entries(picks)) {
    const g = new THREE.Group();
    const gun = scenes[p.file].clone(true);
    g.add(gun);
    gun.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(gun);
    const k = p.length / (box.max.x - box.min.x); // pack units → metres (barrel along +x)
    if (p.bipod) { // folded under the front of the handguard, as guns.ts places it (0.62 of the way grip → muzzle)
      // lowest vertex near that x, like guns.ts lowest() (a raycast slipped between faces and dropped it to the mag)
      const b = scenes.Bipod.clone(true), x = box.max.x * 0.62, win = 0.03 / k, v = new THREE.Vector3();
      let y = Infinity;
      gun.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (Math.abs(v.x - x) < win) y = Math.min(y, v.y); } });
      b.rotation.z = 0.55; // deployed (guns.ts folds it: π/2): legs down make the LMG read apart from the Halberd's AK
      b.position.set(x, Number.isFinite(y) ? y : box.min.y, (box.min.z + box.max.z) / 2);
      g.add(b);
    }
    if (p.scope) { // on top of the receiver, a third of the way grip → muzzle (guns.ts)
      const s = scenes.Scope_2.clone(true), sb = new THREE.Box3().setFromObject(s), x = box.max.x * 0.3, v = new THREE.Vector3();
      let y = -Infinity;
      gun.traverse((o) => { if (!o.isMesh) return; const q = o.geometry.attributes.position;
        for (let i = 0; i < q.count; i++) { v.fromBufferAttribute(q, i).applyMatrix4(o.matrixWorld); if (v.x > box.max.x * 0.15 && v.x < box.max.x * 0.45) y = Math.max(y, v.y); } });
      s.position.set(x - (sb.min.x + sb.max.x) / 2, y - sb.min.y, -(sb.min.z + sb.max.z) / 2);
      g.add(s);
    }
    const c = g.clone(true);
    colour(c, p.tint);
    colours[id] = c;
    g.traverse((o) => { if (o.isMesh) o.material = mat; });
    g.scale.setScalar(k);
    g.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(g);
    groups[id] = { g, box };
  }
  // One pixels-per-metre per class, so guns of a class read at the same scale.
  const ppm = {};
  for (const [id, { box }] of Object.entries(groups)) {
    const s = box.getSize(new THREE.Vector3());
    const fit = Math.min((W * 0.92) / s.x, (H * 0.84) / s.y) * (cls[id] === "Knife" ? 0.72 : 1); // the knife: smaller than a rifle
    ppm[cls[id]] = Math.min(ppm[cls[id]] ?? Infinity, fit);
  }
  const out = {};
  for (const [id, { g, box }] of Object.entries(groups)) {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6a7280, 2.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(0.3, 1, 0.8); scene.add(key);
    scene.add(g);
    const c = box.getCenter(new THREE.Vector3()), hw = W / 2 / ppm[cls[id]], hh = H / 2 / ppm[cls[id]];
    const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.01, 20);
    cam.position.set(c.x, c.y, c.z + 5); cam.lookAt(c);
    renderer.render(scene, cam);
    out[id] = renderer.domElement.toDataURL("image/webp", 0.9);
    scene.remove(g);
  }
  // trims a render to its opaque pixels and fits them, centred, into a w×h frame (4% margin): every gun fills its card
  function crop(src, w, h) {
    const a = document.createElement("canvas"); a.width = src.width; a.height = src.height;
    const x = a.getContext("2d"); x.drawImage(src, 0, 0);
    const d = x.getImageData(0, 0, a.width, a.height).data;
    let x0 = a.width, y0 = a.height, x1 = 0, y1 = 0;
    for (let y = 0; y < a.height; y++) for (let i = 0; i < a.width; i++) if (d[(y * a.width + i) * 4 + 3] > 8) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const o = document.createElement("canvas"); o.width = w; o.height = h;
    if (x1 < x0) return o.toDataURL("image/webp", 0.9);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, k = Math.min((w * 0.92) / bw, (h * 0.92) / bh);
    o.getContext("2d").drawImage(a, x0, y0, bw, bh, (w - bw * k) / 2, (h - bh * k) / 2, bw * k, bh * k);
    return o.toDataURL("image/webp", 0.92);
  }
  // the colour renders: a perspective three-quarter view (muzzle toward the viewer's left, a little from above)
  const CW = 640, CH = 320, RW = 1280, RH = 640, pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  renderer.setSize(RW, RH, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  for (const [id, g] of Object.entries(colours)) {
    const scene = new THREE.Scene();
    scene.environment = env; scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2420, 0.8));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.6); key.position.set(-1.5, 2.5, 2.5); scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fd8ff, 2.2); rim.position.set(1.5, 1, -2.5); scene.add(rim);
    g.scale.setScalar(g.scale.x); g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    g.position.sub(c); scene.add(g);
    const cam = new THREE.PerspectiveCamera(22, RW / RH, 0.01, 50), yaw = 0.45, pitch = 0.28;
    // far enough that the gun's length fills ~86% of the width (the knife less)
    const fill = cls[id] === "Knife" ? 0.6 : 0.86, d = (size.x * 0.5 * Math.cos(yaw) + size.z * 0.5) / (Math.tan(THREE.MathUtils.degToRad(11)) * (CW / CH) * fill) + size.z;
    cam.position.set(Math.sin(yaw) * d * Math.cos(pitch), Math.sin(pitch) * d, Math.cos(yaw) * d * Math.cos(pitch));
    cam.lookAt(0, 0, 0);
    renderer.render(scene, cam);
    out[id + "-3q"] = crop(renderer.domElement, CW, CH);
  }
  window.__icons = out;
} catch (e) { window.__icons = { error: String(e && e.stack || e) }; }
</script>`;

const types = { ".js": "text/javascript", ".glb": "model/gltf-binary", ".wasm": "application/wasm" };
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.route("http://icons.local/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/") return route.fulfill({ contentType: "text/html", body: page_ });
    const file = p.startsWith("/three/") ? join(three, p.slice(7)) : p.startsWith("/guns/") ? join(web, "public/assets-glb", p) : null;
    if (!file || file.includes("..")) return route.fulfill({ status: 404, body: "" });
    try { return route.fulfill({ contentType: types[extname(file)] ?? "application/octet-stream", body: readFileSync(file) }); }
    catch { return route.fulfill({ status: 404, body: "" }); }
  });
  await page.goto("http://icons.local/");
  await page.waitForFunction(() => window.__icons, null, { timeout: 300000, polling: 500 });
  const shots = await page.evaluate(() => window.__icons);
  if (shots.error) throw new Error(shots.error);
  for (const [id, url] of Object.entries(shots)) {
    const buf = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(join(out, `${id}.webp`), buf);
    console.log(id, `${(buf.length / 1024).toFixed(1)} KB`);
  }
} finally { await browser.close(); }
