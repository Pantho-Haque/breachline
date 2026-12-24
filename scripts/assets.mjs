#!/usr/bin/env node
// Copies the Mixamo source files into the app so `pnpm dev` can load them (local play).
//   assets-src/characters/<hero>/model.fbx → apps/web/public/assets/heroes/<hero>.fbx
//   assets-src/animations/<clip>.fbx       → apps/web/public/assets/anims/<clip>.fbx
//   assets-src/guns/glb/<model>.glb        → apps/web/public/assets/guns/<model>.glb
// Unchanged files are skipped. Both folders are gitignored: Mixamo files may ship in a game, not be redistributed.
// For deploys, tools/convert.mjs makes compressed .glb files instead (`pnpm assets:glb`; `pnpm run deploy` ships them).
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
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
for (const hero of readdirSync(join(src, "characters"))) {
  const f = join(src, "characters", hero, "model.fbx");
  if (existsSync(f)) copy(f, join(out, "heroes", `${hero}.fbx`));
}
for (const clip of readdirSync(join(src, "animations")).filter((f) => f.endsWith(".fbx"))) copy(join(src, "animations", clip), join(out, "anims", clip));
// Guns (CC0, Quaternius, see CREDITS.md): assets-src/guns/glb/<model>.glb → apps/web/public/assets/guns/<model>.glb
const guns = join(src, "guns", "glb");
if (existsSync(guns)) for (const f of readdirSync(guns).filter((f) => f.endsWith(".glb"))) copy(join(guns, f), join(out, "guns", f));
console.log(`✓ assets: ${copied} copied, ${kept} unchanged → apps/web/public/assets`);
