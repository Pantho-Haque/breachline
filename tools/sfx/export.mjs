#!/usr/bin/env node
// Turns finished WAVs into the game's sound files (`pnpm sfx`). Needs ffmpeg.
//   assets-src/audio/sfx/<group>/<name>-<n>.wav → apps/web/public/sfx/<group>/<name>-<n>.mp3
// Groups: gun/<weapon>, draw/<weapon> (tools/guns/sounds.py), step/concrete, ability/<kind>, ui/<name of UI in client/audio.ts>; number the takes from 1.
// Each take loses its leading silence and is set to a -3 dB peak; ui and ability keep stereo, the rest become mono.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const src = join(root, "assets-src/audio/sfx"), out = join(root, "apps/web/public/sfx");
const PEAK = -3;

function ffmpeg(...args) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", "-y", ...args], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(r.error?.message ?? r.stderr.slice(-600));
  return r.stderr;
}

if (!existsSync(src)) { console.error(`No ${src}: put your WAVs there first.`); process.exit(1); }
let made = 0;
for (const rel of readdirSync(src, { recursive: true, encoding: "utf8" }).sort()) {
  if (!rel.endsWith(".wav")) continue;
  if (!/^(gun|step|ability|ui|draw)\/[A-Za-z0-9]+-[1-9]\d*\.wav$/.test(rel)) { console.warn(`skipped ${rel}: name it <group>/<name>-<n>.wav`); continue; }
  const from = join(src, rel), to = join(out, rel.replace(/\.wav$/, ".mp3"));
  const draw = rel.startsWith("draw/"), trim = draw ? "anull" : "silenceremove=start_periods=1:start_threshold=-50dB"; // a draw's sound runs with its movement from the first frame
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(ffmpeg("-i", from, "-af", `${trim},volumedetect`, "-f", "null", "-"))?.[1] ?? NaN);
  if (!(peak > -60)) { console.warn(`skipped ${rel}: silent`); continue; }
  mkdirSync(dirname(to), { recursive: true });
  ffmpeg("-i", from, "-af", `${trim},volume=${(PEAK - peak).toFixed(1)}dB`, "-ar", "48000", ...(/^(gun|step|draw)\//.test(rel) ? ["-ac", "1"] : []), "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", "3", to);
  console.log(`✓ ${rel}  ${peak} dB → ${PEAK} dB`);
  made++;
}
console.log(`${made} sound(s) → apps/web/public/sfx. Restart the dev server to hear new names.`);
