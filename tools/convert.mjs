#!/usr/bin/env node
// Deploy asset pipeline: the cast (tools/cast/pack.sh, already glTF) and the Mixamo animations: FBX → glTF (three.js FBXLoader + GLTFExporter, the same loader `pnpm dev` plays the
// FBX files with) → compressed (gltf-transform: meshopt + WebP textures), with a half-size set for phones in heroes/small and guns/small.
// Output: apps/web/public/assets-glb/ (gitignored). Load it locally with
//   NEXT_PUBLIC_ASSETS_URL=/assets-glb NEXT_PUBLIC_ASSET_FORMAT=glb pnpm dev
// and `pnpm run deploy` ships it to Vercel with the site. `pnpm assets:glb heroes`, `… charge` and `… guns` do only that part.
// Heroes and guns that did not change since last time are left as they are.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Buffer, resolveObjectURL } from "node:buffer";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { heroModels } from "./cast/heroes.mjs";

const root = new URL("../", import.meta.url).pathname;
const src = join(root, "assets-src"), raw = join(root, ".assets-raw"), out = join(root, "apps/web/public/assets-glb");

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

const part = process.argv[2]; // "heroes", "charge", "guns", or everything
/** Made after its source and after this file last changed. */
const done = (to, from) => existsSync(to) && statSync(to).mtimeMs > Math.max(statSync(from).mtimeMs, statSync(new URL(import.meta.url).pathname).mtimeMs);
rmSync(raw, { recursive: true, force: true });
mkdirSync(raw, { recursive: true });
if (!part || part === "charge") copyFileSync(join(src, "charge/game.glb"), join(raw, "charge.glb"));
if (!part) {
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

const cli = promisify(execFile);
const gltf = (...args) => cli("pnpm", ["--package=@gltf-transform/cli@4", "dlx", "gltf-transform", ...args], { maxBuffer: 1e8 });
const MB = (f) => (statSync(f).size / 1e6).toFixed(1);
/**
 * One model → the computer's copy and, with `small`, the phone's, its pictures half as wide. The normal maps carry the folds, seams and
 * edges that the triangles no longer do, and WebP at its usual setting smears them: 95.
 */
async function compress(from, to, small) {
  const tmp = (n) => `${to}.${n}.tmp.glb`;
  await gltf("optimize", from, tmp(0), "--compress", "meshopt", "--texture-compress", "false",
    "--simplify", "false", "--flatten", "false", "--join", "false", "--instance", "false", "--palette", "false");
  const pictures = async (at, out, normals) => {
    await gltf("webp", at, tmp(2), "--slots", "!normal*", "--quality", "90");
    await gltf("webp", tmp(2), tmp(4), "--slots", "normal*", ...normals);
    await gltf("meshopt", tmp(4), out); // last: the steps before write the triangles out plain again
  };
  await pictures(tmp(0), tmp(3), ["--quality", "95"]);
  renameSync(tmp(3), to);
  if (small) {
    mkdirSync(dirname(small), { recursive: true });
    await gltf("resize", tmp(0), tmp(1), "--width", "1024", "--height", "1024");
    await gltf("resize", tmp(1), tmp(5), "--width", "512", "--height", "512", "--pattern", "*_orm"); // half of the computer's, like the others
    await pictures(tmp(5), tmp(3), ["--quality", "92"]);
    renameSync(tmp(3), small);
  }
  for (const n of [0, 1, 2, 4, 5]) rmSync(tmp(n), { force: true });
  console.log(`✓ ${to.slice(out.length + 1)}: ${MB(from)} MB → ${MB(to)} MB${small ? `, phones ${MB(small)} MB` : ""}`);
}

const jobs = []; // [from, to, the phones' copy]
for (const f of ["anims.glb", "charge.glb"]) if (existsSync(join(raw, f))) jobs.push([join(raw, f), join(out, f)]);
if (!part || part === "heroes") for (const [hero, f] of heroModels(src)) jobs.push([f, join(out, "heroes", `${hero}.glb`), join(out, "heroes/small", `${hero}.glb`)]);
// Guns (tools/guns/pack.sh): the full ones, and the light ones for other players' hands (no pictures).
const guns = join(src, "guns", "game");
if (existsSync(guns) && (!part || part === "guns")) {
  const names = readdirSync(guns).filter((f) => f.endsWith(".glb"));
  for (const dir of ["guns", "guns/small", "guns/far"]) if (existsSync(join(out, dir))) for (const f of readdirSync(join(out, dir))) if (f.endsWith(".glb") && !names.includes(f)) rmSync(join(out, dir, f));
  for (const f of names) jobs.push([join(guns, f), join(out, "guns", f), join(out, "guns/small", f)], [join(guns, "far", f), join(out, "guns/far", f)]);
}
const todo = jobs.filter(([from, to]) => !done(to, from));
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = todo.shift());) { mkdirSync(dirname(j[1]), { recursive: true }); await compress(...j); } }));
rmSync(raw, { recursive: true, force: true });

// Budget from the plan: no hero over 6 MB.
const big = readdirSync(join(out, "heroes")).filter((f) => statSync(join(out, "heroes", f)).size > 6e6);
if (big.length) { console.error(`✗ Over the 6 MB hero budget: ${big.join(", ")}`); process.exit(1); }
