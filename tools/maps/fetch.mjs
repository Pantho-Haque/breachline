// Step 1: download OpenStreetMap data around each area centre into maps-src/<id>/01-raw/osm.json.gz
// (Overpass-style JSON: elements with tags and, for ways, node geometry).
// Uses the main OSM API's /map call in small tiles (Overpass was down when this was written; the API needs no query
// language and holds every tag). 9 tiles per area, one at a time.
// Overture data comes from fetch_overture.sh. Usage: node tools/maps/fetch.mjs [id ...]
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const AREAS = JSON.parse(readFileSync(join(root, "tools/maps/areas.json"), "utf8"));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(AREAS);
const API = "https://api.openstreetmap.org/api/0.6/map";
const UA = { "User-Agent": "breachline-map-tools/0.1" };
const T = 3; // tiles per side

const attrs = (s) => Object.fromEntries([...s.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const tagsOf = (body) => { const t = {}; for (const m of body.matchAll(/<tag k="([^"]*)" v="([^"]*)"\s*\/>/g)) t[unxml(m[1])] = unxml(m[2]); return t; };

/** Minimal OSM XML reader: nodes, ways (node refs), relations (members). Enough for /map output. */
function parse(xml, nodes, ways, rels) {
  for (const m of xml.matchAll(/<node ([^>]*?)(\/>|>([\s\S]*?)<\/node>)/g)) {
    const a = attrs(m[1]);
    nodes.set(+a.id, { lat: +a.lat, lon: +a.lon, tags: m[3] ? tagsOf(m[3]) : {} });
  }
  for (const m of xml.matchAll(/<way ([^>]*?)>([\s\S]*?)<\/way>/g)) {
    ways.set(+attrs(m[1]).id, { nodes: [...m[2].matchAll(/<nd ref="(\d+)"/g)].map((r) => +r[1]), tags: tagsOf(m[2]) });
  }
  for (const m of xml.matchAll(/<relation ([^>]*?)>([\s\S]*?)<\/relation>/g)) {
    rels.set(+attrs(m[1]).id, { members: [...m[2].matchAll(/<member ([^>]*?)\/>/g)].map((r) => attrs(r[1])), tags: tagsOf(m[2]) });
  }
}

async function get(url) {
  for (let i = 0; i < 4; i++) {
    const res = await fetch(url, { headers: UA }).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) return res.text();
    console.warn(`  ${res.status} for ${url}, retry ${i + 1}`);
    await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
  }
  throw new Error(`failed: ${url}`);
}

for (const id of ids) {
  const a = AREAS[id], dir = join(root, "maps-src", id, "01-raw");
  mkdirSync(dir, { recursive: true });
  const dl = a.radius / 110574, dn = a.radius / (111320 * Math.cos((a.lat * Math.PI) / 180));
  const [w, s] = [a.lon - dn, a.lat - dl], step = [(2 * dn) / T, (2 * dl) / T];
  const nodes = new Map(), ways = new Map(), rels = new Map();
  for (let i = 0; i < T; i++) for (let j = 0; j < T; j++) {
    const bbox = [w + i * step[0], s + j * step[1], w + (i + 1) * step[0], s + (j + 1) * step[1]].map((v) => v.toFixed(6)).join(",");
    parse(await get(`${API}?bbox=${bbox}`), nodes, ways, rels);
  }
  // Overpass-style elements: tagged nodes; ways with geometry (only if every node arrived); relations with members.
  const elements = [];
  for (const [nid, n] of nodes) if (Object.keys(n.tags).length) elements.push({ type: "node", id: nid, lat: n.lat, lon: n.lon, tags: n.tags });
  for (const [wid, wy] of ways) {
    const geometry = wy.nodes.map((r) => nodes.get(r));
    if (geometry.every(Boolean)) elements.push({ type: "way", id: wid, tags: wy.tags, geometry: geometry.map((g) => ({ lat: g.lat, lon: g.lon })) });
  }
  for (const [rid, r] of rels) elements.push({ type: "relation", id: rid, tags: r.tags, members: r.members.map((m) => ({ type: m.type, ref: +m.ref, role: m.role })) });
  const out = JSON.stringify({ source: "api.openstreetmap.org /api/0.6/map", elements });
  writeFileSync(join(dir, "osm.json.gz"), gzipSync(out, { level: 9 }));
  writeFileSync(join(dir, "osm.meta.json"), JSON.stringify({ fetched: new Date().toISOString(), endpoint: API, tiles: T * T, centre: [a.lat, a.lon], radius: a.radius }, null, 2) + "\n");
  const n = (f) => elements.filter(f).length;
  console.log(`${id}: ${elements.length} elements (${n((e) => e.tags?.building)} buildings, ${n((e) => e.type === "way" && e.tags?.highway)} highways, ${n((e) => e.tags?.railway)} railway)`);
}
