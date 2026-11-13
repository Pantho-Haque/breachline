import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// The game reads the compressed .glb set once `pnpm assets:glb` has built it (dev and local production builds alike):
// 10x smaller than the raw FBX and far quicker to load. Rerun it after changing assets-src/.
const glb = !process.env.NEXT_PUBLIC_ASSET_FORMAT && existsSync("public/assets-glb/anims.glb");
if (glb) console.log("Assets: public/assets-glb (compressed). Rerun `pnpm assets:glb` after changing assets-src/.");

const config: NextConfig = {
  transpilePackages: ["@breachline/game"],
  devIndicators: false,
  env: { ...(glb ? { NEXT_PUBLIC_ASSET_FORMAT: "glb", NEXT_PUBLIC_ASSETS_URL: "/assets-glb" } : {}) },
  // Files in public/ keep their names, so they can't be immutable: a week fresh, then served from cache while the CDN
  // checks for a new copy (a month). Without this they were revalidated on every visit. (/_next/static is hashed and
  // immutable already.)
  async headers() {
    const week = "public, max-age=604800, stale-while-revalidate=2592000";
    return ["/textures/:path*", "/ui/:path*", "/voice/:path*", "/portraits/:path*", "/assets-glb/:path*"].map((source) => ({ source, headers: [{ key: "Cache-Control", value: week }] }));
  },
  // Lets two dev servers run side by side (NEXT_DIST_DIR=.next-a next dev -p 3101).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // `page.dev.tsx` (the portrait renderer at /dev/portraits) is a route in `next dev` only: production builds skip it.
  pageExtensions: process.env.NODE_ENV === "production" ? ["tsx", "ts"] : ["dev.tsx", "tsx", "ts"],
};

export default config;
