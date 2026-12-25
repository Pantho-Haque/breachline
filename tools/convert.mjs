#!/usr/bin/env node
// Deploy asset pipeline: the cast (tools/cast/pack.sh, already glTF) and the Mixamo animations: FBX → glTF (three.js FBXLoader + GLTFExporter, the same loader `pnpm dev` plays the
// FBX files with) → compressed (gltf-transform: meshopt + WebP textures).
// Output: apps/web/public/assets-glb/ (gitignored). Load it locally with
//   NEXT_PUBLIC_ASSETS_URL=/assets-glb NEXT_PUBLIC_ASSET_FORMAT=glb pnpm dev
// and `pnpm run deploy` ships it to Vercel with the site. `pnpm assets:glb heroes` redoes only the heroes.
import { spawnSync } from "node:child_process";
import { Buffer, resolveObjectURL } from "node:buffer";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { heroModels } from "./cast/heroes.mjs";

const root = new URL("../", import.meta.url).pathname;
const src = join(root, "assets-src"), raw = join(root, ".assets-raw"), out = join(root, "apps/web/public/assets-glb");
const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" }); if (r.status !== 0) { console.error(r.stdout); process.exit(r.status ?? 1); } return r.stdout; };

// three lives in the web app; import its ESM build so FBXLoader and GLTFExporter share one THREE.
const three = join(root, "apps/web/node_modules/three");
const THREE = await import(join(three, "build/three.module.js"));
const { FBXLoader } = await import(join(three, "examples/jsm/loaders/FBXLoader.js"));
const { GLTFExporter } = await import(join(three, "examples/jsm/exporters/GLTFExporter.js"));
// Node has no FileReader (the exporter reads its Blobs with one) and no <img>: textures stay as their source URL here
// and their bytes are put into the GLB after export.
globalThis.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend(); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = `data:${b.type || "application/octet-stream"};base64,${Buffer.from(r).toString("base64")}`; this.onloadend(); }); }
};
THREE.TextureLoader.prototype.load = function (url) { const t = new THREE.Texture(); t.userData.url = (this.path ?? "") + url; return t; };
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
async function imageBytes(url) {
  if (url.startsWith("blob:")) { const b = resolveObjectURL(url); return { bytes: Buffer.from(await b.arrayBuffer()), mime: b.type }; }
  if (url.startsWith("data:")) { const [head, data] = url.split(","); return { bytes: Buffer.from(data, "base64"), mime: head.slice(5, -7) }; }
  return existsSync(url) ? { bytes: readFileSync(url), mime: MIME[url.split(".").pop().toLowerCase()] } : null;
}

const loadFbx = (file) => new FBXLoader().parse(readFileSync(file).buffer, dirname(file) + "/");

/** Exports to GLB; hero materials become MeshStandardMaterial exactly like toStandard() in client/assets.ts. */
async function writeGlb(object, file, animations = []) {
  const images = [];
  const texture = async (t) => {
    const img = t?.userData.url && await imageBytes(t.userData.url);
    if (!img || !Object.values(MIME).includes(img.mime)) { if (t) console.warn(`  ⚠ skipped texture ${t.userData.url?.slice(0, 60)}`); return undefined; }
    return images.push(img) - 1;
  };
  const meshes = [];
  object.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) {
    // FBX UVs start bottom left (three flips the image instead); glTF's start top left and the image stays as is.
    for (const name of ["uv", "uv1"]) {
      const uv = mesh.geometry.getAttribute(name);
      if (uv) for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    }
    const convert = async (p) => {
      const m = new THREE.MeshStandardMaterial({
        name: p.name, color: p.map ? 0xffffff : p.color, transparent: p.transparent, opacity: p.opacity, alphaTest: p.alphaTest,
        roughness: 0.75, metalness: 0.05, side: p.side,
      });
      m.userData.tex = { map: await texture(p.map), normal: await texture(p.normalMap) };
      return m;
    };
    mesh.material = Array.isArray(mesh.material) ? await Promise.all(mesh.material.map(convert)) : await convert(mesh.material);
  }
  const glb = Buffer.from(await new GLTFExporter().parseAsync(object, { binary: true, animations, onlyVisible: false }));

  // Splice the texture bytes in: BIN chunk += images, JSON gets images/textures and the material slots.
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString());
  let bin = glb.subarray(28 + jsonLen);
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  for (const img of images) {
    json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: img.bytes.length });
    (json.images ??= []).push({ bufferView: json.bufferViews.length - 1, mimeType: img.mime });
    (json.textures ??= []).push({ source: json.images.length - 1 });
    bin = pad(Buffer.concat([bin, img.bytes]), 0);
  }
  for (const m of json.materials ?? []) {
    const tex = m.extras?.tex;
    if (!tex) continue;
    if (tex.map !== undefined) m.pbrMetallicRoughness.baseColorTexture = { index: tex.map };
    if (tex.normal !== undefined) m.normalTexture = { index: tex.normal };
    delete m.extras.tex;
    if (!Object.keys(m.extras).length) delete m.extras;
  }
  json.buffers[0].byteLength = bin.length;
  const jsonBuf = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const head = Buffer.alloc(12);
  head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + bin.length, 8);
  const chunk = (b, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.write(type, 4); return Buffer.concat([h, b]); };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat([head, chunk(jsonBuf, "JSON"), chunk(bin, "BIN\0")]));
}

rmSync(raw, { recursive: true, force: true });
mkdirSync(join(raw, "heroes"), { recursive: true });
for (const [hero, f] of heroModels(src)) copyFileSync(f, join(raw, "heroes", `${hero}.glb`));
if (process.argv[2] !== "heroes") {
// Animations: built on the animation rig itself, not on a hero. Hero files can use other bone scales
// (one Mixamo character is 10x the others), and the game keeps each hero's own bone lengths anyway.
const clips = readdirSync(join(src, "animations")).filter((f) => f.endsWith(".fbx")).map((f) => f.slice(0, -4)).sort();
const rig = loadFbx(join(src, "animations", `${clips[0]}.fbx`));
const rigMeshes = [];
rig.traverse((o) => { if (o.isMesh) rigMeshes.push(o); });
rigMeshes.forEach((o) => o.removeFromParent());
const actions = clips.flatMap((name) => {
  const clip = loadFbx(join(src, "animations", `${name}.fbx`)).animations[0];
  if (clip) clip.name = name;
  return clip ? [clip] : [];
});
await writeGlb(rig, join(raw, "anims.glb"), actions);
console.log(`  anims.glb with ${actions.length} clips`);
}

// Hero bodies get textures resized to 2K and WebP; the animation file has no textures.
const files = [...(existsSync(join(raw, "anims.glb")) ? ["anims.glb"] : []), ...readdirSync(join(raw, "heroes")).map((f) => `heroes/${f}`)];
mkdirSync(join(out, "heroes"), { recursive: true });
for (const f of files) {
  const tmp = join(out, `${f}.tmp.glb`);
  run("pnpm", ["dlx", "@gltf-transform/cli@4", "optimize", join(raw, f), tmp,
    "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "2048",
    "--simplify", "false", "--flatten", "false", "--join", "false", "--instance", "false"]);
  renameSync(tmp, join(out, f));
  console.log(`✓ ${f}: ${(statSync(join(raw, f)).size / 1e6).toFixed(1)} MB → ${(statSync(join(out, f)).size / 1e6).toFixed(1)} MB`);
}
rmSync(raw, { recursive: true, force: true });

// Guns (CC0 pack, already glb, no textures): meshopt only. No palette: guns.ts bakes the material colours.
const guns = join(src, "guns", "glb");
if (existsSync(guns) && process.argv[2] !== "heroes") {
  mkdirSync(join(out, "guns"), { recursive: true });
  let before = 0, after = 0;
  for (const f of readdirSync(guns).filter((f) => f.endsWith(".glb"))) {
    run("pnpm", ["dlx", "@gltf-transform/cli@4", "optimize", join(guns, f), join(out, "guns", f), "--compress", "meshopt", "--simplify", "false", "--instance", "false", "--palette", "false"]);
    before += statSync(join(guns, f)).size;
    after += statSync(join(out, "guns", f)).size;
  }
  console.log(`✓ guns/: ${(before / 1e3).toFixed(0)} KB → ${(after / 1e3).toFixed(0)} KB`);
}

// Budget from the plan: no hero over 6 MB.
const big = readdirSync(join(out, "heroes")).filter((f) => statSync(join(out, "heroes", f)).size > 6e6);
if (big.length) { console.error(`✗ Over the 6 MB hero budget: ${big.join(", ")}`); process.exit(1); }
