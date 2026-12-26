// Every character that is packed: [hero id, its model]. The first cast (assets-src/characters/) stays on disk but never goes into the game.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const cast = JSON.parse(readFileSync(new URL("cast.json", import.meta.url), "utf8"));
export const heroModels = (src) => Object.keys(cast).map((id) => [id, join(src, "cast", id, "game.glb")]).filter(([, f]) => existsSync(f));
