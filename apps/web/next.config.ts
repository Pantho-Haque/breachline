import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// Local play reads the compressed .glb set once `pnpm assets:glb` has built it: 10x smaller than the raw FBX
// and far quicker to load. Rerun it after changing assets-src/. Deploys set NEXT_PUBLIC_ASSET_FORMAT themselves.
const glb = process.env.NODE_ENV !== "production" && !process.env.NEXT_PUBLIC_ASSET_FORMAT && existsSync("public/assets-glb/anims.glb");
if (glb) console.log("Assets: public/assets-glb (compressed). Rerun `pnpm assets:glb` after changing assets-src/.");

// /api goes to the Worker on the same origin, so cookies work (trackima did this with vercel.json rewrites;
// here one rule covers local dev and production). Unset WORKER_URL = offline only, no proxy.
const worker = process.env.WORKER_URL;

const config: NextConfig = {
  transpilePackages: ["@breachline/game"],
  devIndicators: false,
  env: glb ? { NEXT_PUBLIC_ASSET_FORMAT: "glb", NEXT_PUBLIC_ASSETS_URL: "/assets-glb" } : {},
  // Lets two dev servers run side by side (NEXT_DIST_DIR=.next-a next dev -p 3101).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // `page.dev.tsx` (the portrait renderer at /dev/portraits) is a route in `next dev` only: production builds skip it.
  pageExtensions: process.env.NODE_ENV === "production" ? ["tsx", "ts"] : ["dev.tsx", "tsx", "ts"],
  async rewrites() {
    return worker ? [{ source: "/api/:path*", destination: `${worker}/api/:path*` }] : [];
  },
};

export default config;
