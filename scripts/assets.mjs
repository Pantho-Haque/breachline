#!/usr/bin/env node
// Copies the source models into the app so `pnpm dev` can load them (local play).
//   assets-src/cast/<who>/game.glb         → apps/web/public/assets/heroes/<hero>.glb (tools/cast/pack.sh makes them)
//   assets-src/charge/game.glb             → apps/web/public/assets/charge.glb (tools/charge/pack.py makes it)
//   assets-src/animations/<clip>.fbx       → apps/web/public/assets/anims/<clip>.fbx
//   assets-src/guns/game/<id>.glb          → apps/web/public/assets/guns/<id>.glb (tools/guns/pack.sh makes them; the light ones in far/)
// Unchanged files are skipped. Both folders are gitignored: Mixamo files may ship in a game, not be redistributed.
// For deploys, tools/convert.mjs makes compressed .glb files instead (`pnpm assets:glb`; `pnpm run deploy` ships them).
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { heroModels } from "../tools/cast/heroes.mjs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const src = join(root, "assets-src"), out = join(root, "apps/web/public/assets");
if (!existsSync(src)) { console.warn("⚠ assets-src/ not found: the game will load without heroes. See CREDITS.md for the file list."); process.exit(0); }

let copied = 0, kept = 0;
const copy = (from, to) => {
  mkdirSync(join(to, ".."), { recursive: true });
  if (existsSync(to) && statSync(to).size === statSync(from).size && statSync(to).mtimeMs >= statSync(from).mtimeMs) { kept++; return; }
  copyFileSync(from, to);
  copied++;
};
for (const [hero, f] of heroModels(src)) copy(f, join(out, "heroes", `${hero}.glb`));
copy(join(src, "charge/game.glb"), join(out, "charge.glb"));
for (const clip of readdirSync(join(src, "animations")).filter((f) => f.endsWith(".fbx"))) copy(join(src, "animations", clip), join(out, "anims", clip));
const guns = join(src, "guns", "game");
if (existsSync(guns)) for (const f of readdirSync(guns).filter((f) => f.endsWith(".glb"))) for (const g of [f, `far/${f}`]) copy(join(guns, g), join(out, "guns", g));
console.log(`✓ assets: ${copied} copied, ${kept} unchanged → apps/web/public/assets`);
