// Which character plays which hero: [hero id, its packed model] for every one there is. cast.json's "replaces" is the
// one place that says so. The first cast (assets-src/characters/) stays on disk but never goes into the game.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const cast = JSON.parse(readFileSync(new URL("cast.json", import.meta.url), "utf8"));
export const heroModels = (src) => Object.entries(cast).map(([who, c]) => [c.replaces, join(src, "cast", who, "game.glb")]).filter(([, f]) => existsSync(f));
