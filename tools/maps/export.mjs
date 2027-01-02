// Step 6: compress each map's generated model (06-export/<id>.raw.glb, written by dress.py) with meshopt into
// apps/web/public/maps/<id>.glb, and check it against the budget in 06-export/stats.json.
// The raw file is a build product (gitignored); the compressed one ships. Usage: node tools/maps/export.mjs [id ...]
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const AREAS = JSON.parse(readFileSync(join(root, "tools/maps/areas.json"), "utf8"));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(AREAS).flatMap((id) => [id, `${id}-hd`]);
const LIGHT = { drawCalls: 40, triangles: 150_000, bytes: 8 * 1024 * 1024 };
const HD = { drawCalls: 220, triangles: 900_000, bytes: 16 * 1024 * 1024 }; // "<id>-hd", for computers: written by blend.py -- <id> game. A draw here is a 40 m square of one surface, most of them out of view

/** Draw calls (primitives) and triangles, read from the GLB's JSON chunk. */
function inspect(file) {
  const b = readFileSync(file), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  const prims = json.meshes.flatMap((m) => m.primitives);
  // the vehicles ("V_…") are drawn as one batch per surface (client/traffic.ts), so two draws for all of them
  const moving = json.meshes.filter((m) => m.name.startsWith("V_")).length;
  const parts = json.meshes.filter((m) => m.name.startsWith("P_")).map((m) => m.name.split("__")[1]); // drawn as one batch per surface too
  return { drawCalls: prims.length - moving + (moving && 2) - parts.length + new Set(parts).size, triangles: prims.reduce((s, p) => s + json.accessors[p.indices ?? p.attributes.POSITION].count / 3, 0), meshes: json.meshes.map((m) => m.name) };
}

mkdirSync(join(root, "apps/web/public/maps"), { recursive: true });
let over = false;
for (const id of ids) {
  const dir = join(root, "maps-src", id.replace(/-hd$/, ""), "06-export"), BUDGET = id.endsWith("-hd") ? HD : LIGHT;
  const raw = join(dir, `${id}.raw.glb`), out = join(root, "apps/web/public/maps", `${id}.glb`);
  execFileSync("pnpm", ["dlx", "@gltf-transform/cli@4", "meshopt", raw, out, "--quantize-position", "16"], { stdio: "ignore" });
  const s = { ...inspect(out), bytes: statSync(out).size, rawBytes: statSync(raw).size };
  const fails = Object.entries(BUDGET).filter(([k, v]) => s[k] > v).map(([k, v]) => `${k} ${s[k]} > ${v}`);
  writeFileSync(join(dir, id.endsWith("-hd") ? "stats-hd.json" : "stats.json"), JSON.stringify({ ...s, budget: BUDGET, overBudget: fails }, null, 2) + "\n");
  console.log(`${id}: ${s.drawCalls} draws, ${s.triangles} tris, ${(s.bytes / 1024).toFixed(0)} KB (raw ${(s.rawBytes / 1024).toFixed(0)} KB)${fails.length ? ` ✗ ${fails.join(", ")}` : " ✓ within budget"}`);
  over ||= fails.length > 0;
}
process.exit(over ? 1 : 0);
