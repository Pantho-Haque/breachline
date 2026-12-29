import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import type { NextConfig } from "next";

// The game reads the compressed .glb set once `pnpm assets:glb` has built it (dev and local production builds alike):
// 10x smaller than the raw FBX and far quicker to load. Rerun it after changing assets-src/.
const glb = !process.env.NEXT_PUBLIC_ASSET_FORMAT && existsSync("public/assets-glb/anims.glb");
if (glb) console.log("Assets: public/assets-glb (compressed). Rerun `pnpm assets:glb` after changing assets-src/.");

// Every model and texture with a hash of its content: players keep the files on their device and fetch one again only
// when its hash changes (client/store.ts). Read once per build or dev-server start.
const assetsUrl = process.env.NEXT_PUBLIC_ASSETS_URL || (glb ? "/assets-glb" : "/assets");
const manifest: Record<string, [string, number]> = {};
for (const dir of [assetsUrl, "/textures", "/maps"]) {
  if (!dir.startsWith("/") || !existsSync(`public${dir}`)) continue; // a CDN URL: loaded straight from there
  for (const rel of readdirSync(`public${dir}`, { recursive: true, encoding: "utf8" }).sort()) {
    const file = `public${dir}/${rel}`;
    if (!/\.(glb|fbx|webp|hdr)$/.test(rel) || !statSync(file).isFile()) continue;
    const data = readFileSync(file);
    manifest[`${dir}/${rel.split("\\").join("/")}`] = [createHash("sha1").update(data).digest("hex").slice(0, 10), data.length];
  }
}

// The same for the pictures and voices that load by name: one hash of them all (lib/pub.ts).
const art = createHash("sha1");
for (const dir of ["portraits", "voice", "taunts", "ui", "sfx"]) for (const rel of readdirSync(`public/${dir}`, { recursive: true, encoding: "utf8" }).sort()) {
  if (statSync(`public/${dir}/${rel}`).isFile()) art.update(rel).update(readFileSync(`public/${dir}/${rel}`));
}

// How many takes each recorded sound has ("gun/pip": 3), for client/audio.ts. Files come from `pnpm sfx`.
const sfx: Record<string, number> = {};
for (const rel of readdirSync("public/sfx", { recursive: true, encoding: "utf8" })) {
  const [, key] = /^(.+)-\d+\.mp3$/.exec(rel.split("\\").join("/")) ?? [];
  if (key) sfx[key] = (sfx[key] ?? 0) + 1;
}

const config: NextConfig = {
  transpilePackages: ["@tokkor/game"],
  devIndicators: false,
  // pages kept ready by router.prefetch stay so for a whole match: going back to the party must not need the internet at that moment
  experimental: { staleTimes: { static: 3600 } },
  env: { ...(glb ? { NEXT_PUBLIC_ASSET_FORMAT: "glb", NEXT_PUBLIC_ASSETS_URL: "/assets-glb" } : {}), NEXT_PUBLIC_ASSET_MANIFEST: JSON.stringify(manifest), NEXT_PUBLIC_SFX: JSON.stringify(sfx), NEXT_PUBLIC_ART: art.digest("hex").slice(0, 8) },
  // Files in public/ keep their names, so they can't be immutable: a week fresh, then served from cache while the CDN
  // checks for a new copy (a month). Without this they were revalidated on every visit. (/_next/static is hashed and
  // immutable already.)
  /** public/sw.js is always checked for a newer one (browsers do that by themselves for the worker, a CDN might not). */
  async headers() {
    const week = "public, max-age=604800, stale-while-revalidate=2592000";
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] }, ...["/textures/:path*", "/maps/:path*", "/ui/:path*", "/voice/:path*", "/taunts/:path*", "/sfx/:path*", "/fonts/:path*", "/portraits/:path*", "/assets-glb/:path*"].map((source) => ({ source, headers: [{ key: "Cache-Control", value: week }] }))];
  },
  // Lets two dev servers run side by side (NEXT_DIST_DIR=.next-a next dev -p 3101).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // `page.dev.tsx` (the portrait renderer at /dev/portraits) is a route in `next dev` only: production builds skip it.
  pageExtensions: process.env.NODE_ENV === "production" ? ["tsx", "ts"] : ["dev.tsx", "tsx", "ts"],
};

export default config;
