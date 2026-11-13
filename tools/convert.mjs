#!/usr/bin/env node
// Deploy asset pipeline: Mixamo FBX → glTF (Blender) → compressed (gltf-transform: meshopt + WebP textures).
// Output: apps/web/public/assets-glb/ (gitignored). Load it locally with
//   NEXT_PUBLIC_ASSETS_URL=/assets-glb NEXT_PUBLIC_ASSET_FORMAT=glb pnpm dev
// and `pnpm run deploy` ships it to Vercel with the site.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../", import.meta.url).pathname;
const src = join(root, "assets-src"), raw = join(root, ".assets-raw"), out = join(root, "apps/web/public/assets-glb");
const blender = process.env.BLENDER ?? "/Applications/Blender.app/Contents/MacOS/Blender";
if (!existsSync(blender)) { console.error(`✗ Blender not found at ${blender}. Install it (brew install --cask blender) or set BLENDER=/path/to/blender.`); process.exit(1); }
const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" }); if (r.status !== 0) { console.error(r.stdout); process.exit(r.status ?? 1); } return r.stdout; };

rmSync(raw, { recursive: true, force: true });
const log = run(blender, ["-b", "--factory-startup", "-P", join(root, "tools/convert.py"), "--", src, raw]);
for (const line of log.split("\n")) if (line.startsWith("[convert]")) console.log(" ", line.slice(10));

// Hero bodies get textures resized to 2K and WebP; the animation file has no textures.
const files = ["anims.glb", ...readdirSync(join(raw, "heroes")).map((f) => `heroes/${f}`)];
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
if (existsSync(guns)) {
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
