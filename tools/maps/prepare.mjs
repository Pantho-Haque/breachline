// Step 2: clean + project. Reads maps-src/<id>/01-raw, writes maps-src/<id>/02-clean/{buildings,roads,props}.geojson.
// Coordinates are local metres around the area centre: x east, z south (grid rows grow southward, like the game).
// Height: OSM height → OSM levels × 3.2 → Overture height / floors → area default ± 1 floor (seeded per building).
// Use: tags and POIs inside the footprint, else a seeded pick from the area's profile.
// Usage: node tools/maps/prepare.mjs [id ...]
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url).pathname;
const AREAS = JSON.parse(readFileSync(join(root, "tools/maps/areas.json"), "utf8"));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(AREAS);
const FLOOR_H = 3.2;

/** Seeded 0..1 from a string (FNV-1a), so a rebuild picks the same look for the same building. */
export function rand(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const pick = (key, weights) => { let r = rand(key) * Object.values(weights).reduce((a, b) => a + b, 0); for (const [k, w] of Object.entries(weights)) if ((r -= w) < 0) return k; return Object.keys(weights)[0]; };

// Seeded mix of uses when the tags say nothing (tall = levels ≥ 8).
const PROFILES = {
  gulshan: { tall: { "office-glass": 4, apartment: 5, mixed: 1 }, low: { apartment: 5, mixed: 3, "under-construction": 1, "tin-shed": 1 } },
  mirpur: { tall: { mixed: 5, apartment: 4, "under-construction": 1 }, low: { mixed: 5, apartment: 3, "tin-shed": 1, "under-construction": 1 } },
  uttara: { tall: { apartment: 5, mixed: 4, "under-construction": 1 }, low: { apartment: 5, mixed: 4, "under-construction": 1, "tin-shed": 0.5 } },
};
const ROAD_W = { motorway: 24, trunk: 22, primary: 18, secondary: 14, tertiary: 10, unclassified: 7, residential: 7, living_street: 5, service: 5, pedestrian: 5, track: 4, footway: 2.5, path: 2, steps: 2.5, cycleway: 2.5, corridor: 2 };

const area = (p) => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return Math.abs(s / 2); };
const centroid = (p) => { const n = p.length; return [p.reduce((s, q) => s + q[0], 0) / n, p.reduce((s, q) => s + q[1], 0) / n]; };
function inside([x, z], p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
const num = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
const r2 = (v) => Math.round(v * 100) / 100;

/** A coarse spatial hash of polygons by bounding box, for point-in-building lookups. */
function index(polys, cell = 25) {
  const m = new Map();
  polys.forEach((p, i) => {
    const xs = p.ring.map((q) => q[0]), zs = p.ring.map((q) => q[1]);
    for (let a = Math.floor(Math.min(...xs) / cell); a <= Math.floor(Math.max(...xs) / cell); a++)
      for (let b = Math.floor(Math.min(...zs) / cell); b <= Math.floor(Math.max(...zs) / cell); b++) { const k = `${a},${b}`; (m.get(k) ?? m.set(k, []).get(k)).push(i); }
  });
  return (pt) => (m.get(`${Math.floor(pt[0] / cell)},${Math.floor(pt[1] / cell)}`) ?? []).filter((i) => inside(pt, polys[i].ring));
}

function useOf(t, pois, levels, a, key, profile) {
  const b = t.building, all = { ...t };
  if (b === "construction" || t.construction) return "under-construction";
  if (b === "mosque" || (t.amenity === "place_of_worship" && t.religion === "muslim")) return "mosque";
  if (t.railway === "station" || t.public_transport === "station" || b === "train_station") return "metro";
  if (["school", "university", "college", "kindergarten"].includes(b) || ["school", "university", "college"].includes(t.amenity)) return "school";
  if (t.amenity === "marketplace" || b === "retail" && a > 600) return "market";
  if (["roof", "shed", "hut", "kiosk", "garage", "cabin"].includes(b) || (a < 35 && levels <= 1)) return "tin-shed";
  if (b === "office" || (b === "commercial" && levels >= 8)) return "office-glass";
  if (pois.some((p) => p.office || p.amenity === "bank")) return levels >= 8 ? "office-glass" : "mixed";
  if (b === "commercial" || b === "retail" || pois.some((p) => p.shop || ["restaurant", "cafe", "pharmacy", "fast_food"].includes(p.amenity))) return "mixed";
  if (["apartments", "residential", "house", "detached", "dormitory"].includes(b) && !pois.length) return levels >= 3 ? "apartment" : pick(key, { apartment: 3, "tin-shed": 1 });
  void all;
  return pick(key, levels >= 8 ? PROFILES[profile].tall : PROFILES[profile].low);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const id of ids) {
  const A = AREAS[id], raw = join(root, "maps-src", id, "01-raw"), out = join(root, "maps-src", id, "02-clean");
  mkdirSync(out, { recursive: true });
  const K = 111320 * Math.cos((A.lat * Math.PI) / 180);
  const P = (lon, lat) => [r2((lon - A.lon) * K), r2((A.lat - lat) * 110574)];
  const gz = (f) => JSON.parse(gunzipSync(readFileSync(join(raw, f))).toString());
  const osm = gz("osm.json.gz").elements;
  const ovt = existsSync(join(raw, "overture-building.geojson.gz")) ? gz("overture-building.geojson.gz").features : [];
  const places = existsSync(join(raw, "overture-place.geojson.gz")) ? gz("overture-place.geojson.gz").features : [];
  const segs = existsSync(join(raw, "overture-segment.geojson.gz")) ? gz("overture-segment.geojson.gz").features : [];

  // Overture data keyed by the OSM way it came from (record_id "w123@4").
  const ovtByOsm = new Map();
  for (const f of ovt) for (const s of f.properties.sources ?? []) if (s.dataset === "OpenStreetMap" && s.record_id?.[0] === "w") ovtByOsm.set(+s.record_id.slice(1).split("@")[0], f.properties);

  // Footprints: OSM building ways, outer rings of OSM building relations, then Overture ML buildings OSM lacks.
  const wayGeom = new Map(osm.filter((e) => e.type === "way").map((e) => [e.id, e.geometry]));
  const raws = [];
  const closed = (g) => g && g.length >= 4 && g[0].lat === g.at(-1).lat && g[0].lon === g.at(-1).lon;
  for (const e of osm) {
    if (!e.tags?.building || e.tags.building === "no") continue;
    if (e.type === "way" && closed(e.geometry)) raws.push({ key: `w${e.id}`, tags: e.tags, ring: e.geometry.slice(0, -1).map((g) => P(g.lon, g.lat)), ovt: ovtByOsm.get(e.id) });
    if (e.type === "relation") for (const m of e.members) if (m.type === "way" && m.role === "outer" && closed(wayGeom.get(m.ref)))
      raws.push({ key: `r${e.id}w${m.ref}`, tags: e.tags, ring: wayGeom.get(m.ref).slice(0, -1).map((g) => P(g.lon, g.lat)) });
  }
  const osmHit = index(raws);
  let mlAdded = 0;
  for (const f of ovt) {
    if ((f.properties.sources ?? []).some((s) => s.dataset === "OpenStreetMap")) continue;
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
    for (const [ring] of polys) {
      const r = ring.slice(0, -1).map(([lon, lat]) => P(lon, lat));
      if (r.length < 3 || osmHit(centroid(r)).length) continue;
      raws.push({ key: `o${f.properties.id ?? f.id ?? mlAdded}`, tags: {}, ring: r, ovt: f.properties, ml: f.properties.sources?.[0]?.dataset });
      mlAdded++;
    }
  }

  // POIs (OSM tagged nodes + Overture places) that fall inside each footprint.
  const pois = osm.filter((e) => e.type === "node" && (e.tags.shop || e.tags.amenity || e.tags.office)).map((e) => ({ pt: P(e.lon, e.lat), t: e.tags }));
  for (const f of places) if (f.geometry?.type === "Point") {
    const c = f.properties.categories?.primary ?? f.properties.basic_category ?? "";
    pois.push({ pt: P(...f.geometry.coordinates), t: /bank|office|corporate|consult/.test(c) ? { office: c } : /mosque/.test(c) ? { amenity: "place_of_worship", religion: "muslim" } : /school|college|university/.test(c) ? { amenity: "school" } : { shop: c || "yes" } });
  }
  const hit = index(raws), poisIn = raws.map(() => []);
  for (const p of pois) for (const i of hit(p.pt)) poisIn[i].push(p.t);

  const src = { osmHeight: 0, osmLevels: 0, overture: 0, default: 0 };
  const buildings = raws.map((b, i) => {
    const t = b.tags, a = area(b.ring);
    let levels = null, height = num(t.height), from = "osmHeight";
    if (height) levels = Math.max(1, Math.round(height / FLOOR_H));
    else if ((levels = num(t["building:levels"]))) { from = "osmLevels"; height = levels * FLOOR_H; }
    else if (b.ovt && (num(b.ovt.height) || num(b.ovt.num_floors))) { from = "overture"; height = num(b.ovt.height) ?? num(b.ovt.num_floors) * FLOOR_H; levels = Math.max(1, Math.round(height / FLOOR_H)); }
    else {
      from = "default";
      levels = a < 35 ? 1 : a < 80 ? Math.max(1, Math.round(A.defaultLevels / 2)) : A.defaultLevels + Math.round(rand(b.key + "lv") * 2 - 1);
      height = levels * FLOOR_H;
    }
    levels = Math.min(45, Math.max(1, Math.round(levels)));
    src[from]++;
    const use = useOf(t, poisIn[i], levels, a, b.key, A.profile);
    if (use === "tin-shed" && from === "default") { levels = 1; height = 3.4; }
    return { type: "Feature", properties: { key: b.key, use, levels, height: r2(height), heightFrom: from, area: Math.round(a), name: t["name:en"] ?? t.name ?? null, source: b.ml ?? "OpenStreetMap" }, geometry: { type: "Polygon", coordinates: [b.ring] } };
  });

  // Roads, rails (with the metro viaduct flagged), walls/fences.
  const roads = [];
  for (const e of osm) if (e.type === "way" && e.geometry) {
    const t = e.tags, line = e.geometry.map((g) => P(g.lon, g.lat));
    if (t.highway && ROAD_W[t.highway] !== undefined && t.area !== "yes") roads.push({ type: "Feature", properties: { key: `w${e.id}`, kind: "road", class: t.highway, width: num(t.width) ?? (num(t.lanes) ? num(t.lanes) * 3.3 + 1 : ROAD_W[t.highway]), bridge: !!t.bridge, layer: num(t.layer) ?? 0, name: t["name:en"] ?? t.name ?? null }, geometry: { type: "LineString", coordinates: line } });
    else if (t.railway && ["subway", "light_rail", "rail"].includes(t.railway)) roads.push({ type: "Feature", properties: { key: `w${e.id}`, kind: "rail", class: t.railway, width: 9, bridge: !!t.bridge, layer: num(t.layer) ?? 0, name: t.name ?? null }, geometry: { type: "LineString", coordinates: line } });
    else if (t.barrier && ["wall", "fence", "retaining_wall"].includes(t.barrier)) roads.push({ type: "Feature", properties: { key: `w${e.id}`, kind: "barrier", class: t.barrier, width: 0.3 }, geometry: { type: "LineString", coordinates: line } });
  }
  let segAdded = 0; // Overture rail segments if OSM has none (e.g. a viaduct not yet in the OSM tiles)
  if (!roads.some((r) => r.properties.kind === "rail")) for (const f of segs) if (f.properties.subtype === "rail" && f.geometry.type === "LineString") {
    roads.push({ type: "Feature", properties: { key: `o${f.properties.id}`, kind: "rail", class: f.properties.class ?? "rail", width: 9, bridge: true, layer: 2, name: null }, geometry: { type: "LineString", coordinates: f.geometry.coordinates.map(([lon, lat]) => P(lon, lat)) } }); segAdded++;
  }

  // Props + areas: trees, poles, lamps, stops; station / water / park / open polygons.
  const props = [];
  for (const e of osm) {
    const t = e.tags ?? {};
    if (e.type === "node") {
      const kind = t.natural === "tree" ? "tree" : t.power === "pole" || t.power === "tower" ? "pole" : t.highway === "street_lamp" ? "lamp" : t.highway === "bus_stop" ? "bus_stop" : t.highway === "traffic_signals" ? "signal" : t.railway === "subway_entrance" ? "entrance" : null;
      if (kind) props.push({ type: "Feature", properties: { kind }, geometry: { type: "Point", coordinates: P(e.lon, e.lat) } });
    } else if (e.type === "way" && closed(e.geometry) && !t.building) {
      const kind = t.public_transport === "station" || t.railway === "station" ? "station" : t.natural === "water" || t.water || t.landuse === "reservoir" ? "water" : t.leisure === "park" || t.leisure === "playground" || t.landuse === "grass" || t.leisure === "pitch" ? "park" : t.amenity === "parking" ? "parking" : null;
      if (kind) props.push({ type: "Feature", properties: { kind, key: `w${e.id}`, name: t.name ?? null }, geometry: { type: "Polygon", coordinates: [e.geometry.slice(0, -1).map((g) => P(g.lon, g.lat))] } });
    }
    if (e.type === "way" && (t.power === "line" || t.power === "minor_line")) props.push({ type: "Feature", properties: { kind: "power_line" }, geometry: { type: "LineString", coordinates: e.geometry.map((g) => P(g.lon, g.lat)) } });
  }

  const fc = (features, extra = {}) => JSON.stringify({ type: "FeatureCollection", crs: "local metres: x east, z south, origin = areas.json centre", ...extra, features }) + "\n";
  writeFileSync(join(out, "buildings.geojson"), fc(buildings, { centre: [A.lat, A.lon] }));
  writeFileSync(join(out, "roads.geojson"), fc(roads));
  writeFileSync(join(out, "props.geojson"), fc(props));
  const uses = {}; for (const b of buildings) uses[b.properties.use] = (uses[b.properties.use] ?? 0) + 1;
  console.log(`${id}: ${buildings.length} buildings (${mlAdded} from Overture ML), heights ${JSON.stringify(src)}, uses ${JSON.stringify(uses)}, ${roads.length} roads/rails/barriers (+${segAdded} Overture rail), ${props.length} props/areas`);
}
