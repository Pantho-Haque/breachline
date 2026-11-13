#!/usr/bin/env node
// Uploads the compressed game files (apps/web/public/assets-glb, made by tools/convert.mjs) to the R2 bucket
// `breachline-assets` on the game's Cloudflare account. Only changed files go up (hashes in .assets-manifest.json).
// Run through `pnpm run deploy:assets`, which logs in and converts first.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const BUCKET = "breachline-assets";
const root = new URL("../", import.meta.url).pathname;
const dir = join(root, "apps/web/public/assets-glb"), manifestFile = join(root, ".assets-manifest.json");
if (!existsSync(dir)) { console.error("✗ No compressed assets yet: run `node tools/convert.mjs` first."); process.exit(1); }

const wrangler = (args, quiet = false) => {
  const r = spawnSync("pnpm", ["exec", "wrangler", ...args], { cwd: join(root, "apps/worker"), encoding: "utf8", stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit" });
  if (r.status !== 0) { console.error(`✗ wrangler ${args.slice(0, 3).join(" ")} failed\n${r.stderr ?? ""}`); process.exit(1); }
  return r.stdout ?? "";
};

// First run: create the bucket and let the game's website (and local dev) fetch from it.
if (!wrangler(["r2", "bucket", "list"], true).includes(BUCKET)) {
  wrangler(["r2", "bucket", "create", BUCKET]);
  wrangler(["r2", "bucket", "cors", "set", BUCKET, "--file", join(root, "tools/r2-cors.json"), "--force"]);
}

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
let manifest = {};
try { manifest = JSON.parse(readFileSync(manifestFile, "utf8")); } catch { /* first upload */ }
let sent = 0, kept = 0;
for (const file of walk(dir).filter((f) => f.endsWith(".glb"))) {
  const key = relative(dir, file);
  const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
  if (manifest[key] === hash) { kept++; continue; }
  // immutable: the web build asks for `<key>?v=<hash>` (apps/web/client/assets.ts), so a changed file is a new URL
  wrangler(["r2", "object", "put", `${BUCKET}/${key}`, "--file", file, "--remote", "--content-type", "model/gltf-binary", "--cache-control", "public, max-age=31536000, immutable"], true);
  manifest[key] = hash;
  sent++;
  console.log(`  ↑ ${key} (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
}
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
// the web build reads these (next.config.ts → NEXT_PUBLIC_ASSET_VERSIONS): short hashes per file
writeFileSync(join(root, "apps/web/asset-versions.json"), JSON.stringify(Object.fromEntries(Object.entries(manifest).map(([k, h]) => [k, h.slice(0, 10)])), null, 1));
console.log(`✓ R2 ${BUCKET}: ${sent} uploaded, ${kept} unchanged`);
console.log(`  Once: R2 → ${BUCKET} → Settings → Public access (r2.dev or a custom domain). Then in Vercel set`);
console.log("  NEXT_PUBLIC_ASSETS_URL=<that URL> and NEXT_PUBLIC_ASSET_FORMAT=glb.");
