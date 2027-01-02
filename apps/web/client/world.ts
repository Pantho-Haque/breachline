// The map as the player sees it: geometry, materials, lighting, sky. Owned by the map + performance work.
// The rules use packages/game's boxes for collision; this file only draws them, 1:1. Extra detail sits only where
// nobody can go (caps, chimneys, silos and cranes above the 5 m walls, or outside the outer wall) or lies flat (site paint).
// Each map has a THEME: its materials, tints, light and landmarks.
// The static map is merged into one mesh per material, with UVs in metres so every texture tiles at its real size.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CELL, walkable, type Box, type GameMap, type Rect } from "@tokkor/game";
import type { Settings } from "@/lib/storage";
import { isTouch } from "../lib/touch";
import { siteSigns, type SiteSigns } from "./sites";
import { sober } from "./sober";
import { fileUrl } from "./store";
import { Traffic, windy, type Places } from "./traffic";

// CC0 PBR sets from Poly Haven (see CREDITS.md), shipped as WebP in public/textures/<dir>/. size = metres per tile.
const SURFACES = {
  brick: { dir: "brick", size: 1.4 },
  trim: { dir: "cap", size: 2.5 },
  concrete: { dir: "concrete", size: 2.5 },
  tiles: { dir: "tiles", size: 2.15 },
  planks: { dir: "planks", size: CELL }, // one tile per crate face (crates sit on the 2 m grid)
  metal: { dir: "metal", size: 1.12 },
  container: { dir: "container", size: 1.94 }, // greyscale: vertex tints are the paint
  asphalt: { dir: "asphalt", size: 3 },
  plate: { dir: "plate", size: 1 },
  salt: { dir: "salt", size: 4 }, // greyscale cracked crust
  plaster: { dir: "plaster", size: 2.23 },
  // the Dhaka maps' drawn surfaces (tools/maps/textures.mjs). A facade is 4 × 4 different bays of 3.2 m, tinted per building
  "facade-res": { dir: "facade-res", size: 12.8 },
  "facade-old": { dir: "facade-old", size: 12.8 },
  "facade-shop": { dir: "facade-shop", size: 12.8 },
  "facade-glass": { dir: "facade-glass", size: 12.8 },
  "facade-office": { dir: "facade-office", size: 12.8 },
  "facade-net": { dir: "facade-net", size: 12.8 },
  station: { dir: "station", size: 4 },
  cement: { dir: "cement", size: 4.8 },
  paver: { dir: "paver", size: 3.2 },
  leaf: { dir: "leaf", size: 2 },
  plain: { dir: "", size: 1 }, // vehicles, cables, railings: vertex colour only
  paint: { dir: "", size: 1 }, // road markings, a centimetre above the floor
  cloth: { dir: "", size: 1 }, // wires, flags and tinsel: they move in the wind (traffic.ts)
  // only in the detailed models (tools/maps/game.py; textures: tools/maps/hd.py)
  wall: { dir: "wall", size: 6.4 }, // stained paint, tinted per building
  foliage: { dir: "leafcard", size: 1 }, // twigs on cards, with their own UVs
  gloss: { dir: "", size: 1 }, // car paint and window panes
  fabric: { dir: "", size: 1 }, // thin things seen from both sides
  net: { dir: "", size: 1 },
  lamp: { dir: "", size: 1 },
} as const;
type Surface = keyof typeof SURFACES;

type Parts = Record<Surface, THREE.BufferGeometry[]>;
const PLINTH = 0.35, BAND = [3.3, 3.55] as const, CAP = 0.14, CAP_LIP = 0.06;

/** `ground`: the detailed model's picture of its whole floor (tools/maps/game.py), laid over the paving. */
function material(s: Surface, preset: Settings["preset"], manager: THREE.LoadingManager, ground?: THREE.Texture): THREE.Material {
  const { dir, size } = ground && s === "asphalt" ? { dir: "road", size: 4 } : SURFACES[s];
  if (s === "lamp") return new THREE.MeshBasicMaterial({ vertexColors: true });
  if (s === "gloss") return sober(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0 }), !!ground);
  if (s === "net") return sober(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, transparent: true, opacity: 0.84 }), !!ground); // the scaffolding shows through
  if (s === "fabric") return sober(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), !!ground);
  if (!dir) return sober(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: s === "paint" ? 0.85 : 0.7, metalness: 0, polygonOffset: s === "paint", polygonOffsetFactor: -1 }), !!ground);
  const loader = new THREE.TextureLoader(manager);
  const load = (name: string, srgb = false) => {
    const t = loader.load(fileUrl(`/textures/${dir}/${name}.webp`), s === "planks" && srgb ? crateFrame : undefined);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(1 / size);
    t.anisotropy = preset === "high" ? 8 : preset === "medium" || isTouch() ? 4 : 1; // 1 smears the road on a phone
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  if (s === "foliage") {
    const m = new THREE.MeshStandardMaterial({ map: load("color", true), vertexColors: true, roughness: 0.85, alphaTest: 0.4, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => { // both sides of a card are lit as the round crown it is part of
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;");
    };
    return sober(m, !!ground);
  }
  const m = sober(new THREE.MeshStandardMaterial({ map: load("color", true), vertexColors: true, roughness: 1, metalness: 0 }), !!ground);
  if (preset !== "low") {
    // arm = AO (r), roughness (g), metalness (b), the glTF packing three.js reads natively. Metalness is left out:
    // every surface is brick, stone, wood, salt or painted steel.
    const arm = load("arm");
    Object.assign(m, { normalMap: load("normal"), aoMap: arm, roughnessMap: arm });
  }
  if (ground && (s === "asphalt" || s === "paver" || s === "tiles" || s === "cement")) return sober(Object.assign(m, { onBeforeCompile: (sh: THREE.WebGLProgramParametersWithUniforms) => {
    sh.uniforms.field = { value: ground };
    sh.vertexShader = `varying vec3 vField;\n${sh.vertexShader}`.replace("#include <begin_vertex>", `#include <begin_vertex>
      vField = vec3(position.xz / vec2(160.0, 120.0), step(position.y, 0.05) * step(0.9, normal.y));`);
    sh.fragmentShader = `uniform sampler2D field;\nvarying vec3 vField;\n${sh.fragmentShader}`
      .replace("#include <color_fragment>", `#include <color_fragment>
      vec3 lie = vec3(0.833, 0.0, 0.0);
      if (vField.z > 0.99 && vField.x > 0.0 && vField.x < 1.0 && vField.y > 0.0 && vField.y < 1.0) lie = texture2D(field, vField.xy).rgb;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.25, 0.185), lie.b * 0.42) * (lie.r * 1.2);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.13, lie.g);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n normal = normalize(mix(normal, nonPerturbedNormal, lie.g * 0.95));");
  } }), !!ground);
  return m;
}

/** Paints a darker frame and a diagonal brace over the plank photo, so low cover reads as crates. */
function crateFrame(t: THREE.Texture) {
  const img = t.image as HTMLImageElement, n = img.width;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const x = c.getContext("2d")!;
  x.drawImage(img, 0, 0);
  const k = n / 512;
  x.strokeStyle = "rgba(38,22,10,0.5)";
  x.lineWidth = 60 * k;
  x.strokeRect(30 * k, 30 * k, n - 60 * k, n - 60 * k);
  x.beginPath(); x.moveTo(60 * k, n - 60 * k); x.lineTo(n - 60 * k, 60 * k); x.lineWidth = 46 * k; x.stroke();
  x.strokeStyle = "rgba(20,10,4,0.7)";
  x.lineWidth = 5 * k;
  x.strokeRect(62 * k, 62 * k, n - 124 * k, n - 124 * k);
  x.strokeRect(2 * k, 2 * k, n - 4 * k, n - 4 * k);
  t.image = c;
  t.needsUpdate = true;
}

/** Sets UVs from world position (in metres), picking the plane each face lies in. */
function worldUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position!, n = g.attributes.normal!, uv = g.attributes.uv!;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    if (ny >= nx && ny >= nz) uv.setXY(i, p.getX(i), p.getZ(i));
    else if (nx >= nz) uv.setXY(i, p.getZ(i), p.getY(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return g;
}

/** Vertex colours: fake ambient occlusion and per-object tint, multiplied into the texture. */
function paint(g: THREE.BufferGeometry, shade: (x: number, y: number, z: number) => number, tint = new THREE.Color(1, 1, 1)) {
  const p = g.attributes.position!, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = shade(p.getX(i), p.getY(i), p.getZ(i));
    c[i * 3] = tint.r * k; c[i * 3 + 1] = tint.g * k; c[i * 3 + 2] = tint.b * k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  return worldUV(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
}

const hash = (i: number) => ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) % 1;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Darkening on the floor near walls and cover; corners multiply, so they get darker. */
function floorShade(boxes: Box[], x: number, z: number) {
  let s = 1;
  for (const b of boxes) {
    const d = Math.hypot(Math.max(b.min[0] - x, 0, x - b.max[0]), Math.max(b.min[2] - z, 0, z - b.max[2]));
    const tall = b.max[1] > 3, reach = tall ? 1.2 : 0.8;
    if (d < reach) s *= 1 - (tall ? 0.42 : 0.35) * (1 - d / reach) ** 2;
  }
  return Math.max(0.35, s);
}

/** Every solid box sorted into per-material buckets, dressed by the map's theme. */
function solids(map: GameMap, out: Parts, theme: Theme) {
  map.boxes.forEach((b, i) => {
    if (b.kind === "wall") theme.wall(b, i, out);
    else if (b.kind === "low") theme.low(b, i, out);
    else if (b.kind === "high") theme.high(b, i, out);
  });
}

const tone = (i: number) => 0.94 + hash(i) * 0.1;
const lower = (y: number) => 0.6 + 0.4 * smooth(0, 4.2, y);

/** Kiln: brick, a flush concrete string course, brick, on a plinth with a cap: all inside the collision box. */
function brickWall(b: Box, i: number, out: Parts) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max, v = tone(i);
  out.trim.push(paint(box(x0, 0, z0, x1, PLINTH, z1), (_x, y) => lower(y) * 0.85));
  const tint = new THREE.Color(v * 0.85, v * 0.8 * (0.97 + hash(i + 7) * 0.05), v * 0.78); // pulled toward brown: red brick read as the enemy colour
  out.brick.push(paint(box(x0, PLINTH, z0, x1, BAND[0], z1), (_x, y) => lower(y), tint));
  out.trim.push(paint(box(x0, BAND[0], z0, x1, BAND[1], z1), () => 0.9));
  out.brick.push(paint(box(x0, BAND[1], z0, x1, h, z1), (_x, y) => lower(y), tint));
  out.trim.push(paint(box(x0 - CAP_LIP, h, z0 - CAP_LIP, x1 + CAP_LIP, h + CAP, z1 + CAP_LIP), () => 1));
}

/** Low cover as framed crates. */
function crate(b: Box, i: number, out: Parts, tint = new THREE.Color(1, 0.96, 0.9)) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max, v = tone(i);
  const g = box(x0, 0, z0, x1, h, z1), uv = g.attributes.uv!, n = g.attributes.normal!;
  for (let k = 0; k < uv.count; k++) if (Math.abs(n.getY(k)) < 0.5) uv.setY(k, (uv.getY(k) * CELL) / h); // full frame up each side
  out.planks.push(paint(g, (_x, y) => 0.7 + 0.3 * (y / h), tint.clone().multiplyScalar(v)));
}

/** Kiln high cover: painted corrugated sheds, two colours so they can be called out. */
function shed(b: Box, i: number, out: Parts) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max;
  const tint = new THREE.Color(i % 2 ? "#86b09c" : "#b9a07a") /* sage or sand: terracotta read as the enemy highlight */.multiplyScalar(tone(i));
  out.metal.push(paint(box(x0, 0, z0, x1, h, z1), (_x, y) => 0.6 + 0.4 * (y / h), tint));
}

// Driftyard: every wall is a stack of shipping containers (two tiers fill the 5 m), some with a third on top.
// rust, olive, slate, sand, off-white, deep green: no red, maroon, blue, orange or yellow, which read as team or objective colours
const CONTAINER_PAINT = ["#7a4a32", "#5f6a3a", "#4f5d6b", "#b9a07a", "#c9c6bd", "#2f5a4a"].map((c) => new THREE.Color(c));
const paintOf = (k: number) => CONTAINER_PAINT[Math.floor(hash(k) * CONTAINER_PAINT.length)]!.clone().multiplyScalar(0.9 + hash(k + 3) * 0.15);

function containerWall(b: Box, i: number, out: Parts) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max;
  const alongX = x1 - x0 >= z1 - z0, len = alongX ? x1 - x0 : z1 - z0, wide = alongX ? z1 - z0 : x1 - x0;
  const n = Math.max(1, Math.round(len / 6.1)), rows = Math.max(1, Math.round(wide / 2.44)); // 20 ft boxes, side by side
  for (let s = 0; s < n; s++) for (let r = 0; r < rows; r++) {
    const a = (len * s) / n, e = (len * (s + 1)) / n, c = (wide * r) / rows, f = (wide * (r + 1)) / rows, k = i * 31 + s * 7 + r * 101;
    const seg = (y0: number, y1: number, inset: number, kk: number) => {
      const g = alongX ? box(x0 + a + inset, y0, z0 + c + inset, x0 + e - inset, y1, z0 + f - inset) : box(x0 + c + inset, y0, z0 + a + inset, x0 + f - inset, y1, z0 + e - inset);
      out.container.push(paint(g, (_x, y) => (0.62 + 0.38 * smooth(0, 7, y)) * (y - y0 < 0.05 ? 0.8 : 1), paintOf(kk)));
    };
    seg(0, 2.5, 0, k);
    seg(2.5, h, 0, k + 1);
    if (hash(k + 5) < 0.4) seg(h, h + 2.5, 0.08, k + 2); // above reach: breaks up the skyline
  }
}

function containerCover(b: Box, i: number, out: Parts) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max;
  out.container.push(paint(box(x0, 0, z0, x1, h, z1), (_x, y) => 0.62 + 0.38 * (y / h), paintOf(i * 13 + 1)));
}

// Saltworks: whitewashed plaster over a blue-grey plinth stained by the brine, with a pale cap.
const PLASTER = new THREE.Color(1.12, 1.1, 1.06), STAIN = new THREE.Color("#7f97a6"), STRIPE = new THREE.Color("#4d6a70"); // slate teal: a clear blue read as the ally colour
function plasterWall(b: Box, i: number, out: Parts) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max, v = tone(i), tint = PLASTER.clone().multiplyScalar(v);
  const wash = (y: number) => 0.72 + 0.28 * smooth(0.5, 2.2, y);
  out.trim.push(paint(box(x0, 0, z0, x1, 0.55, z1), (_x, y) => lower(y), STAIN));
  out.plaster.push(paint(box(x0, 0.55, z0, x1, BAND[0], z1), (_x, y) => wash(y), tint));
  out.trim.push(paint(box(x0, BAND[0], z0, x1, BAND[1], z1), () => 1, STRIPE)); // painted works stripe
  out.plaster.push(paint(box(x0, BAND[1], z0, x1, h, z1), () => 1, tint));
  out.trim.push(paint(box(x0 - CAP_LIP, h, z0 - CAP_LIP, x1 + CAP_LIP, h + CAP, z1 + CAP_LIP), () => 1.05));
}

/** Compacted salt blocks: low cover in the pans. */
function saltBlock(b: Box, i: number, out: Parts) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max;
  out.trim.push(paint(box(x0, 0, z0, x1, h, z1), (_x, y) => 0.72 + 0.3 * (y / h), new THREE.Color(1, 0.97, 0.93).multiplyScalar(tone(i))));
}

/** Brine tanks: corrugated, teal or rust so they can be called out. */
function tank(b: Box, i: number, out: Parts) {
  const [x0, , z0] = b.min, [x1, h, z1] = b.max;
  const tint = new THREE.Color(i % 2 ? "#6fa3ab" : "#8a5a40").multiplyScalar(tone(i));
  out.metal.push(paint(box(x0, 0, z0, x1, h, z1), (_x, y) => 0.6 + 0.4 * (y / h), tint));
}

/** One subdivided quad per walkable cell (none under solids), so the floor can carry vertex-colour AO. */
function floors(map: GameMap, out: Parts, theme: Theme) {
  const solid = map.boxes.filter((b) => b.kind !== "ability");
  for (let r = 0; r < map.h; r++) for (let c = 0; c < map.w; c++) {
    const ch = map.rows[r]![c]!;
    if (!".abTD".includes(ch)) continue;
    const g = new THREE.PlaneGeometry(CELL, CELL, 3, 3).rotateX(-Math.PI / 2).translate((c + 0.5) * CELL, 0, (r + 0.5) * CELL);
    const site = ch === "a" || ch === "b";
    const k = site ? 1 : ch === "T" || ch === "D" ? 0.72 : 0.8;
    out[site ? theme.site : theme.floor].push(paint(worldUV(g), (x, _y, z) => floorShade(solid, x, z) * k, site ? theme.siteTint : ch === "T" || ch === "D" ? theme.spawnTint : theme.floorTint));
  }
}

const biggestWalls = (map: GameMap, n: number) => map.boxes.filter((b) => b.kind === "wall")
  .sort((a, b) => (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) - (a.max[0] - a.min[0]) * (a.max[2] - a.min[2])).slice(0, n);

/** Kiln chimneys on the two biggest wall blocks: landmarks above the skyline, out of reach. */
function chimneys(map: GameMap, out: Parts) {
  const blocks = biggestWalls(map, 2);
  blocks.forEach((b, i) => {
    const x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2, y = b.max[1] + CAP, h = 18 + i * 4;
    const shaft = new THREE.CylinderGeometry(1.2, 1.7, h, 20, 1, true).translate(x, y + h / 2, z);
    const uv = shaft.attributes.uv!, pos = shaft.attributes.position!;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * Math.PI * 2 * 1.45, pos.getY(k));
    out.brick.push(paint(shaft, (_x, yy) => 0.75 + 0.25 * smooth(y, y + h, yy), new THREE.Color(0.9, 0.86, 0.84)));
    const band = (y0: number, r: number) => {
      const g = new THREE.CylinderGeometry(r, r, 0.7, 20).translate(x, y0 + 0.35, z);
      const u = g.attributes.uv!, p = g.attributes.position!;
      for (let k = 0; k < u.count; k++) u.setXY(k, u.getX(k) * 9, p.getY(k));
      out.trim.push(paint(g, () => 0.8));
    };
    band(y, 2.0);
    band(y + h - 0.7, 1.45);
    const soot = new THREE.CylinderGeometry(1.0, 1.0, 0.05, 20).translate(x, y + h - 0.2, z);
    out.trim.push(paint(worldUV(soot), () => 0.08));
  });
}

/** A box from a to b (centre line), w by d thick, for crane members and conveyors. */
function beam(a: THREE.Vector3, b: THREE.Vector3, w: number, d = w) {
  const len = a.distanceTo(b);
  const g = worldUV(new THREE.BoxGeometry(w, len, d));
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Driftyard: two ship-to-shore cranes straddling the quay beyond the north wall, booms over a moored ship. */
function harbour(map: GameMap, out: Parts) {
  const X = map.size.x;
  const steel = (g: THREE.BufferGeometry, c: string, k = 1) => out.container.push(paint(g, (_x, y) => (0.7 + 0.3 * smooth(0, 30, y)) * k, new THREE.Color(c)));
  // the ship: hull, deck cargo, bridge
  steel(box(-6, -4, -44, X + 6, 8, -24), "#2c3a52", 0.85);
  steel(box(-6, 8, -44, X + 6, 8.6, -24), "#8a3328");
  steel(box(X - 4, 8, -42, X + 4, 21, -26), "#d9d6cc");
  steel(box(X - 3, 21, -40, X + 3, 24, -28), "#d9d6cc", 0.9);
  for (let i = 0; i < 9; i++) for (let t = 0; t < 1 + Math.floor(hash(i + 40) * 3); t++) {
    const x = 2 + i * ((X - 12) / 9);
    out.container.push(paint(box(x, 8 + t * 2.6, -41, x + 6, 10.6 + t * 2.6, -27), (_x, y) => 0.7 + 0.3 * smooth(8, 20, y), paintOf(i * 5 + t)));
  }
  for (const [cx, c] of [[X * 0.3, "#d8782c"], [X * 0.68, "#cfa238"]] as const) {
    for (const z of [-4, -18]) for (const dx of [-7, 7]) steel(beam(v3(cx + dx, -2, z), v3(cx + dx, 30, z), 1.1), c);
    for (const z of [-4, -18]) steel(beam(v3(cx - 7, 29, z), v3(cx + 7, 29, z), 1.2), c); // portal
    for (const dx of [-7, 7]) steel(beam(v3(cx + dx, 12, -4), v3(cx + dx, 12, -18), 0.6), c);
    for (const dx of [-3, 3]) steel(beam(v3(cx + dx, 31, -56), v3(cx + dx, 31, 16), 1.0, 1.6), c); // twin boom over the yard and the ship
    steel(box(cx - 4, 32, -16, cx + 4, 36, -6), "#e6e2d6"); // machinery house
    for (const dx of [-3, 3]) { steel(beam(v3(cx + dx, 31, -11), v3(cx, 44, -11), 0.7), c); steel(beam(v3(cx, 44, -11), v3(cx + dx, 31.5, -50), 0.25), "#3a3a3a"); steel(beam(v3(cx, 44, -11), v3(cx + dx, 31.5, 12), 0.25), "#3a3a3a"); }
  }
}

/** Saltworks: a row of silos on the big blocks behind the defenders, white salt heaps and conveyors outside the walls. */
function saltPlant(map: GameMap, out: Parts) {
  const X = map.size.x, Z = map.size.z;
  biggestWalls(map, 8).filter((b) => b.max[2] < Z / 2).slice(0, 2).forEach((b, i) => {
    const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2], r = Math.min(2.8, Math.min(w, d) / 2 - 0.6);
    const n = w >= d ? Math.min(3, Math.floor(w / (2 * r + 0.6))) : 1, y = b.max[1] + CAP;
    for (let k = 0; k < n; k++) {
      const x = b.min[0] + (w / n) * (k + 0.5), z = (b.min[2] + b.max[2]) / 2, h = 14 + hash(i * 3 + k) * 6;
      const shaft = new THREE.CylinderGeometry(r, r, h, 24, 1, true).translate(x, y + h / 2, z);
      const uv = shaft.attributes.uv!, pos = shaft.attributes.position!;
      for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * Math.PI * 2 * r, pos.getY(q));
      out.metal.push(paint(shaft, (_x, yy) => 0.7 + 0.3 * smooth(y, y + h, yy), new THREE.Color("#c9d0d2")));
      const roof = new THREE.ConeGeometry(r + 0.15, 2.2, 24).translate(x, y + h + 1.1, z);
      out.trim.push(paint(worldUV(roof), () => 0.95));
    }
  });
  const heap = (x: number, z: number, r: number, h: number) =>
    out.salt.push(paint(worldUV(new THREE.ConeGeometry(r, h, 28, 3).translate(x, h / 2 - 0.5, z)), (_x, y) => 0.8 + 0.25 * (y / h), new THREE.Color(1, 0.99, 0.98)));
  heap(-18, Z * 0.4, 15, 13); heap(-14, Z * 0.8, 10, 8); heap(X + 18, Z * 0.55, 15, 12); heap(X * 0.5, -26, 19, 16);
  const belt = (a: THREE.Vector3, b: THREE.Vector3) => out.metal.push(paint(beam(a, b, 1.4, 0.5), () => 0.8, new THREE.Color("#8d9aa0")));
  belt(v3(-18, 12.5, Z * 0.4), v3(4, 19, Z * 0.2));
  belt(v3(X + 18, 11.5, Z * 0.55), v3(X - 4, 19, Z * 0.2));
  belt(v3(X * 0.5, 15.5, -26), v3(X * 0.5, 21, 3));
}

function siteLetter(text: string, color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d")!;
  x.fillStyle = color;
  x.font = "900 210px system-ui, sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 128, 140);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The point in a site farthest from any cover and from the site's edge, so the letter isn't hidden under a box. */
function clearest(map: GameMap, r: Rect): [number, number] {
  let best: [number, number] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2], bestD = -1;
  for (let x = r.x0 + 1; x < r.x1; x += 0.5) for (let z = r.z0 + 1; z < r.z1; z += 0.5) {
    let d = Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z);
    for (const b of map.boxes) d = Math.min(d, Math.hypot(Math.max(b.min[0] - x, 0, x - b.max[0]), Math.max(b.min[2] - z, 0, z - b.max[2])));
    if (d > bestD) { bestD = d; best = [x, z]; }
  }
  return best;
}

/** Painted letters plus a painted border round each plant zone, so A and B read from any doorway. */
function siteMarks(map: GameMap, scene: THREE.Scene, color: string) {
  const flat = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 0.8 };
  const lines: THREE.BufferGeometry[] = [];
  for (const site of ["A", "B"] as const) {
    const r = map.sites[site];
    const letter = new THREE.Mesh(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: siteLetter(site, color), opacity: 0.9, ...flat }));
    const [lx, lz] = clearest(map, r);
    letter.position.set(lx, 0.01, lz);
    letter.receiveShadow = true;
    scene.add(letter);
    const w = 0.18, i = 0.4; // stripe width, inset from the site edge
    for (const [x0, z0, x1, z1] of [[r.x0 + i, r.z0 + i, r.x1 - i, r.z0 + i + w], [r.x0 + i, r.z1 - i - w, r.x1 - i, r.z1 - i],
      [r.x0 + i, r.z0 + i, r.x0 + i + w, r.z1 - i], [r.x1 - i - w, r.z0 + i, r.x1 - i, r.z1 - i]] as const) {
      lines.push(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.01, (z0 + z1) / 2));
    }
  }
  const border = new THREE.Mesh(mergeGeometries(lines), new THREE.MeshStandardMaterial({ color, opacity: 0.8, ...flat }));
  border.receiveShadow = true;
  scene.add(border);
}

function sky(scene: THREE.Scene, theme: Theme) {
  const g = new THREE.SphereGeometry(320, 32, 16);
  const p = g.attributes.position!, c = new Float32Array(p.count * 3), col = new THREE.Color();
  const top = new THREE.Color(theme.sky), horizon = new THREE.Color(theme.horizon), glow = new THREE.Color(theme.sun.color);
  const sun = new THREE.Vector3(...theme.sun.from).normalize(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    col.lerpColors(horizon, top, smooth(0, 0.55, p.getY(i) / 320));
    const a = Math.acos(Math.min(1, v.fromBufferAttribute(p, i).normalize().dot(sun)));
    col.lerp(glow, Math.min(0.85, 0.85 * Math.exp(-a / 0.22))).toArray(c, i * 3); // the sun's glow: the low preset has no HDRI
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  const dome = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  dome.position.set(40, 0, 30);
  dome.renderOrder = -1;
  scene.add(dome);
  return dome;
}

/**
 * One HDRI, a sky per map, edited once at load (no runtime cost): the photo's own sun is taken out and a sun is
 * painted where the map's sun light is, then the sky is tinted by height (theme.grade) and the lower half (the photo
 * has no ground) becomes the floor's bounce colour. Without this the image light carried a second, unshadowed sun
 * from the wrong side, which lit every shadow and flattened the map.
 */
function gradeSky(t: THREE.DataTexture, theme: Theme, sun: THREE.Vector3) {
  const { width: w, height: h } = t.image, d = t.image.data as Uint16Array;
  const toF = THREE.DataUtils.fromHalfFloat, toH = THREE.DataUtils.toHalfFloat;
  let best = 0, bi = 0; // the photo's sun: its brightest pixel
  for (let i = 0; i < w * h; i++) { const v = toF(d[i * 4]!); if (v > best) { best = v; bi = i; } }
  // texel → direction (three's equirect mapping: u = atan2(z, x) / 2π + 0.5, row 0 at the top)
  const dir = (x: number, y: number, o: THREE.Vector3) => {
    const phi = ((x + 0.5) / w - 0.5) * Math.PI * 2, el = (0.5 - (y + 0.5) / h) * Math.PI;
    return o.set(Math.cos(el) * Math.cos(phi), Math.sin(el), Math.cos(el) * Math.sin(phi));
  };
  const old = dir(bi % w, Math.floor(bi / w), new THREE.Vector3()), p = new THREE.Vector3();
  const { horizon, zenith, ground, glow } = theme.grade, sc = new THREE.Color(theme.sun.color).toArray();
  const deg = Math.PI / 180, c = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    dir(x, y, p);
    for (let k = 0; k < 3; k++) c[k] = toF(d[i + k]!);
    const a0 = Math.acos(Math.min(1, p.dot(old)));
    if (a0 < 8 * deg) { // cap the old sun and its halo; the clouds round it keep their shape
      const cap = 2.5 + 60 * smooth(2 * deg, 8 * deg, a0), l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
      if (l > cap) for (let k = 0; k < 3; k++) c[k]! *= cap / l;
    }
    const a1 = Math.acos(Math.min(1, p.dot(sun)));
    const s = (a1 < 0.75 * deg ? 600 : 0) + glow * Math.exp(-a1 / (7 * deg)) + glow * 0.25 * Math.exp(-a1 / (30 * deg)); // disc + halo + wide glow
    const up = p.y < 0 ? -1 : smooth(0, 0.6, p.y);
    const grey = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    for (let k = 0; k < 3; k++) {
      c[k] = grey + (c[k]! - grey) * 0.25; // a hazy sky, not a postcard's
      const tint = up < 0 ? ground[k]! : horizon[k]! + (zenith[k]! - horizon[k]!) * up;
      d[i + k] = toH(c[k]! * tint + s * sc[k]!);
    }
  }
  t.needsUpdate = true;
}

function lights(scene: THREE.Scene, map: GameMap, settings: Settings, dome: THREE.Object3D, manager: THREE.LoadingManager, theme: Theme) {
  const hdri = settings.preset !== "low";
  scene.add(new THREE.HemisphereLight(theme.hemi[0], theme.hemi[1], hdri ? theme.fill[0] : theme.fill[1]));
  const sun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
  const cx = map.size.x / 2, cz = map.size.z / 2;
  sun.position.set(cx + theme.sun.from[0], theme.sun.from[1], cz + theme.sun.from[2]);
  sun.target.position.set(cx, 0, cz);
  // Shadows are static (render.ts renders the map into the shadow map once), so a big map costs nothing per frame.
  sun.castShadow = settings.preset !== "low";
  const size = settings.preset === "high" ? 4096 : 2048;
  sun.shadow.mapSize.set(size, size);
  const half = Math.max(map.size.x, map.size.z) / 2 + 16; // 56 m on the 80×60 m maps, 96 m on the 160×120 m Dhaka maps
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 170 + (half - 56) * 2 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);
  if (hdri) {
    // Equirect HDRI as image-based light; WebGLRenderer prefilters it (PMREM) on first use.
    const toSun = sun.position.clone().sub(sun.target.position).normalize();
    new HDRLoader(manager).load(fileUrl("/textures/sky.hdr"), (t) => { gradeSky(t, theme, toSun); t.mapping = THREE.EquirectangularReflectionMapping; scene.environment = t; scene.background = t; scene.backgroundIntensity = theme.skyIntensity; dome.visible = false; });
    scene.environmentIntensity = theme.env; // sky-only image light (gradeSky): the fill that keeps shaded walls textured
  }
}

/** Buy-phase barriers across the spawn exits only, one merged mesh. Edges along a wall get no glass:
 *  a pane flush with a wall face z-fights with it (the flickering prep-phase boundary). Wall height (5 m), with a
 *  bright top rail and hatching that drifts sideways (`userData.tex`, offset in Renderer.render): a gate, not fog. */
function barrier(map: GameMap) {
  const panes: THREE.BufferGeometry[] = [];
  // put(a, b) for each run [a, b) of consecutive open cells along an edge n cells long.
  const runs = (n: number, open: (i: number) => boolean, put: (a: number, b: number) => void) => {
    for (let i = 0; i < n; i++) {
      if (!open(i)) continue;
      const a = i;
      while (i < n && open(i)) i++;
      put(a, i);
    }
  };
  const H = 5; // the walls' height (map.ts WALL_H)
  const pane = (len: number, rot: number, x: number, z: number) => {
    const g = new THREE.PlaneGeometry(len, H), uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 4); // the texture repeats every 4 m
    panes.push(g.rotateY(rot).translate(x, H / 2, z));
  };
  for (const z of [map.spawnZone.atk, map.spawnZone.def]) {
    const c0 = z.x0 / CELL, c1 = z.x1 / CELL, r0 = z.z0 / CELL, r1 = z.z1 / CELL;
    for (const [out, ins, at] of [[r0 - 1, r0, z.z0], [r1, r1 - 1, z.z1]]) {
      runs(c1 - c0, (i) => walkable(map, out, c0 + i) && walkable(map, ins, c0 + i), (a, b) => pane((b - a) * CELL, 0, (c0 + (a + b) / 2) * CELL, at));
    }
    for (const [out, ins, at] of [[c0 - 1, c0, z.x0], [c1, c1 - 1, z.x1]]) {
      runs(r1 - r0, (i) => walkable(map, r0 + i, out) && walkable(map, r0 + i, ins), (a, b) => pane((b - a) * CELL, Math.PI / 2, at, (r0 + (a + b) / 2) * CELL));
    }
  }
  // frosted white (cyan read as the ally colour): faint hatching, a solid rail along the top and a thin one at the foot
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const x = c.getContext("2d")!;
  x.fillStyle = "rgba(223,230,238,0.1)"; x.fillRect(0, 0, 128, 256);
  // two faint stripes per tile (one every 2 m): wall-high stripes every half metre streaked the whole sky
  x.strokeStyle = "rgba(235,240,246,0.08)"; x.lineWidth = 5;
  for (let i = -64; i < 192; i += 64) { x.beginPath(); x.moveTo(i, 256); x.lineTo(i + 64, 0); x.stroke(); }
  x.fillStyle = "rgba(255,255,255,0.85)"; x.fillRect(0, 0, 128, 7);
  x.fillStyle = "rgba(255,255,255,0.35)"; x.fillRect(0, 11, 128, 2); x.fillRect(0, 250, 128, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
  const glass = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  // the hatching fades out within ~6 m of the eye (fog depth), the top and foot rails stay: up close it's a rail, not a screen
  glass.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
    #ifdef USE_FOG
      diffuseColor.a *= max(step(0.948, vMapUv.y) + step(vMapUv.y, 0.025), smoothstep(1.5, 6.0, vFogDepth));
    #endif`);
  };
  const group = new THREE.Group();
  group.add(new THREE.Mesh(mergeGeometries(panes), glass));
  group.userData.tex = tex;
  return group;
}

interface Theme {
  sky: string; horizon: string; fog: [number, number]; skyIntensity: number;
  hemi: [string, string]; sun: { color: string; intensity: number; from: [number, number, number] };
  /** hemisphere light with / without the HDRI (low preset and phones; set so the picture is as bright as with it), image-light intensity, tone-mapping exposure */
  fill: [number, number]; env: number; exposure: number;
  /** gradeSky: rgb multipliers at the horizon, the zenith and below the horizon (floor bounce); sun halo strength */
  grade: { horizon: [number, number, number]; zenith: [number, number, number]; ground: [number, number, number]; glow: number };
  floor: Surface; site: Surface; floorTint: THREE.Color; spawnTint: THREE.Color; siteTint: THREE.Color; sitePaint: string;
  wall(b: Box, i: number, out: Parts): void; low(b: Box, i: number, out: Parts): void; high(b: Box, i: number, out: Parts): void;
  landmarks(map: GameMap, out: Parts): void;
  /** A generated model (tools/maps, public/maps/<id>.glb) drawn in place of the themed boxes and landmarks. */
  model?: string;
  /** The same for computers, with far more in it, and the picture of its floor. */
  hd?: { model: string; ground: string };
}
const WHITE = new THREE.Color(1, 1, 1);
const THEMES: Record<string, Theme> = {
  // a sunny brickworks: warm brick, patio-tiled sites, two chimneys
  kiln: {
    sky: "#8a9ba9", horizon: "#cdd0cc", fog: [45, 170], skyIntensity: 0.75,
    hemi: ["#dfe9f2", "#7a6553"], sun: { color: "#ffe7c4", intensity: 3, from: [-32, 58, -24] },
    fill: [0.4, 3.4], env: 1, exposure: 1.05,
    grade: { horizon: [1.04, 1, 0.94], zenith: [0.95, 0.98, 1.02], ground: [1.5, 1.15, 0.8], glow: 1.5 },
    floor: "concrete", site: "tiles", floorTint: WHITE, spawnTint: WHITE, siteTint: WHITE, sitePaint: "#f6f2e6",
    wall: brickWall, low: (b, i, o) => crate(b, i, o), high: shed, landmarks: chimneys,
  },
  // a container port at evening: low warm sun, sea haze, asphalt and steel deck, cranes over a moored ship
  driftyard: {
    sky: "#77838f", horizon: "#d3c3af", fog: [40, 160], skyIntensity: 0.62, // dome, fog and low preset: the warm evening haze
    hemi: ["#d4dfe8", "#5d6470"], sun: { color: "#ffd2a0", intensity: 2.6, from: [-58, 34, -14] },
    fill: [0.5, 3.8], env: 1.15, exposure: 1.1, // more fill than the others: the low sun leaves most of the yard in shade, and allies there must still pop
    grade: { horizon: [1.22, 1, 0.8], zenith: [0.8, 0.86, 1], ground: [1.1, 0.95, 0.85], glow: 4 },
    floor: "asphalt", site: "plate", floorTint: new THREE.Color(0.93, 0.93, 0.95), spawnTint: new THREE.Color(0.8, 0.82, 0.86),
    siteTint: new THREE.Color(0.92, 0.98, 1.12), sitePaint: "#eceee8", // white deck paint: yellow read as an enemy highlight
    wall: containerWall, low: (b, i, o) => crate(b, i, o, new THREE.Color(1.05, 1, 0.9)), high: containerCover, landmarks: harbour,
  },
  // salt pans at noon: high white sun, bright bounce off the crust, charcoal paint on white (blue read as the ally colour)
  saltworks: {
    sky: "#95a6b3", horizon: "#dcdfe0", fog: [40, 170], skyIntensity: 0.9, // a pale haze in the distance
    // warm key, cool fill: the shaded faces go blue-grey, so walls and cover get depth on the white crust
    hemi: ["#cfdcea", "#8f8676"], sun: { color: "#ffe6c2", intensity: 3.3, from: [-34, 54, -16] }, // high but not overhead: walls keep a lit and a shaded face
    fill: [0.3, 2.8], env: 0.8, exposure: 0.88,
    grade: { horizon: [1.04, 1.04, 1.04], zenith: [0.96, 1, 1.03], ground: [1.25, 1.2, 1.1], glow: 1.5 },
    floor: "salt", site: "concrete", floorTint: new THREE.Color(0.68, 0.67, 0.66), spawnTint: new THREE.Color(0.68, 0.62, 0.55), // the crust well off white: it read as a white sheet
    siteTint: new THREE.Color(1.05, 1.06, 1.1), sitePaint: "#3a3f46",
    wall: plasterWall, low: saltBlock, high: tank, landmarks: saltPlant,
  },
};

// The Dhaka maps (tools/maps): real streets, generated buildings; a hazy afternoon over the city.
const dhaka = (model: string, over: Partial<Theme> = {}): Theme => ({
  sky: "#a9bccb", horizon: "#dcd6c8", fog: [45, 230], skyIntensity: 0.95,
  // high sun from the south-west corner, far enough out that the towers on that side are in front of it (shadow camera)
  hemi: ["#e6e8e6", "#8a7c68"], sun: { color: "#ffe6c0", intensity: 3.3, from: [-76, 150, -50] },
  fill: [0.4, 4.2], env: 1.05, exposure: 1,
  grade: { horizon: [1.45, 1.32, 1.12], zenith: [1.35, 1.28, 1.15], ground: [1.4, 1.18, 0.9], glow: 2.5 },
  floor: "asphalt", site: "concrete", floorTint: new THREE.Color(0.95, 0.94, 0.92), spawnTint: new THREE.Color(0.85, 0.85, 0.85), siteTint: WHITE, sitePaint: "#f6f2e6",
  wall: brickWall, low: (b, i, o) => crate(b, i, o), high: shed, landmarks: () => {}, model, ...over,
});
// a clear winter noon: blue above the haze, warm sun, cool shade
const NOON: Partial<Theme> = {
  sky: "#86aed2", horizon: "#e4dfd2", fog: [70, 300], skyIntensity: 1,
  hemi: ["#dfeaf6", "#93836c"], sun: { color: "#ffdfae", intensity: 4.4, from: [-76, 150, -50] }, fill: [0.55, 4.6], env: 1.15, exposure: 1.08,
  grade: { horizon: [1.68, 1.74, 1.68], zenith: [1.1, 1.5, 1.85], ground: [1.7, 1.45, 1.15], glow: 3 },
  site: "tiles",
};
for (const id of ["gulshan2", "mirpur", "uttara"]) THEMES[id] = dhaka(`/maps/${id}.glb`, { ...NOON, hd: { model: `/maps/${id}-hd.glb`, ground: `/maps/${id}-ground.webp` } });

/**
 * A generated map model: one mesh per surface named M_<surface>, with vertex colours. Each is unpacked (meshopt
 * quantises), flattened to world space and given the surface's material and metre UVs, like the procedural maps.
 * Facades bring their own UVs (whole bays), and the two sign atlases are drawn as they are.
 */
function model(scene: THREE.Scene, theme: Theme, settings: Settings, manager: THREE.LoadingManager, traffic: Traffic) {
  const { hd } = theme;
  let ground: THREE.Texture | undefined;
  if (hd) {
    ground = new THREE.TextureLoader(manager).load(fileUrl(hd.ground));
    ground.flipY = false;
    ground.anisotropy = 4;
  }
  const made = new Map<string, THREE.Material>();
  const mat = (s: string) => {
    if (!made.has(s)) made.set(s, ATLASES.has(s) ? atlas(s) : material(s as Surface, settings.preset, manager, ground));
    return made.get(s)!;
  };
  const atlas = (s: string) => { // UVs into an atlas (tools/maps/textures.mjs)
    const map = new THREE.TextureLoader(manager).load(fileUrl(`/textures/${s}/color.webp`));
    map.flipY = false; // glTF UVs: origin top left
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = settings.preset === "high" ? 8 : 4;
    return sober(new THREE.MeshStandardMaterial({ map, roughness: 0.8, metalness: 0 }), !!hd);
  };
  // the compressed file's numbers as plain floats, in world space
  const floats = (src: THREE.Mesh) => {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(src.geometry.attributes)) {
      const n = a.itemSize, f = new Float32Array(a.count * n), get = [a.getX, a.getY, a.getZ, a.getW];
      for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) f[i * n + j] = get[j]!.call(a, i);
      g.setAttribute(k, new THREE.BufferAttribute(f, n));
    }
    g.setIndex(src.geometry.index);
    return g.applyMatrix4(src.matrixWorld);
  };
  new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).load(fileUrl(hd?.model ?? theme.model!), (gltf) => {
    gltf.scene.updateMatrixWorld(true);
    const parts: Parameters<Traffic["add"]>[0] = [];
    const stamps: Stamp[] = [], inst = (gltf.scene.userData.inst ?? {}) as Record<string, number[][]>;
    gltf.scene.traverse((o) => {
      const moving = /^V_(.+)_(.+)$/.exec(o.name);
      if (moving && (o as THREE.Mesh).isMesh) parts.push({ kind: moving[1]!, surface: moving[2]!, geometry: floats(o as THREE.Mesh) });
      const stamp = /^P_(.+)__(.+)$/.exec(o.name);
      if (stamp && (o as THREE.Mesh).isMesh) {
        const geometry = floats(o as THREE.Mesh);
        for (const at of inst[stamp[1]!] ?? []) stamps.push({ surface: stamp[2]!, geometry, at, up: stamp[1]!.endsWith("-up") });
      }
      const src = o as THREE.Mesh, s = /^M_(.+?)(__\w+)?$/.exec(src.name)?.[1];
      if (src.isMesh && s && ATLASES.has(s)) {
        const mesh = new THREE.Mesh(src.geometry, mat(s));
        mesh.applyMatrix4(src.matrixWorld);
        mesh.receiveShadow = true;
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        mesh.userData.solid = true; // bullets meet it (solid.ts)
        scene.add(mesh);
        return;
      }
      if (!src.isMesh || !s || !(s in SURFACES)) return;
      const g = floats(src);
      if (!s.startsWith("facade-") && s !== "cloth" && s !== "foliage") {
        g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2));
        worldUV(g);
      }
      const mesh = new THREE.Mesh(g, s === "cloth" ? sober(windy(material("cloth", settings.preset, manager), traffic.wind), !!hd) : mat(s));
      mesh.castShadow = s !== "paint" && s !== "lamp";
      mesh.userData.solid = s !== "paint" && s !== "cloth" && s !== "foliage" && s !== "lamp";
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    });
    spread(scene, stamps, mat);
    traffic.add(parts, Object.fromEntries([...new Set(parts.map((p) => p.surface))].map((s) => [s, mat(s)])), gltf.scene.userData as Places);
  });
}

const ATLASES = new Set(["signs", "banners", "boards"]); // drawn as they are: the model brings the UVs
type Stamp = { surface: string; geometry: THREE.BufferGeometry; at: number[]; up: boolean };

/**
 * The detailed model as it is drawn: every part set down in all its places (`at`: x y z, the 3 × 3 of its turn and
 * stretch, its tint), one mesh per surface and 40 m square. So a frame is a hundred plain draws, and what is behind you
 * costs nothing. Its file holds each part once; the numbers are packed here, or a street of shops would fill the memory.
 */
function spread(scene: THREE.Scene, stamps: Stamp[], mat: (s: string) => THREE.Material) {
  const lots = new Map<string, Stamp[]>();
  for (const p of stamps) {
    const sq = Math.min(3, Math.max(0, Math.floor(p.at[0]! / 40))) * 3 + Math.min(2, Math.max(0, Math.floor(p.at[2]! / 40)));
    const key = `${p.surface} ${sq} ${p.up && (p.surface === "plain" || p.surface === "fabric") ? "up" : ""}`, lot = lots.get(key);
    if (lot) lot.push(p); else lots.set(key, [p]);
  }
  for (const [key, lot] of lots) {
    const [s, , up] = key.split(" ") as [string, string, string], own = ATLASES.has(s) || s === "foliage", textured = own || !!SURFACES[s as Surface].dir;
    const n = lot.reduce((k, p) => k + p.geometry.attributes.position!.count, 0), tinted = s === "wall" || s === "gloss" || s === "foliage";
    const pos = new Float32Array(n * 3), nrm = new Int8Array(n * 4), col = new Uint16Array(n * 4).fill(65535), uv = textured ? new Float32Array(n * 2) : null;
    const ix = new Uint32Array(lot.reduce((k, p) => k + p.geometry.index!.count, 0));
    let v = 0, i = 0;
    for (const { geometry: g, at: m } of lot) {
      const P = g.attributes.position!.array, N = g.attributes.normal!.array, C = g.attributes.color!.array, k = g.attributes.color!.itemSize, U = g.attributes.uv?.array, I = g.index!.array;
      for (let j = 0; j < I.length; j++) ix[i++] = I[j]! + v;
      for (let j = 0; j < P.length / 3; j++, v++) {
        const x = P[j * 3]!, y = P[j * 3 + 1]!, z = P[j * 3 + 2]!, a = N[j * 3]!, b = N[j * 3 + 1]!, c = N[j * 3 + 2]!;
        const px = m[0]! + m[3]! * x + m[4]! * y + m[5]! * z, py = m[1]! + m[6]! * x + m[7]! * y + m[8]! * z, pz = m[2]! + m[9]! * x + m[10]! * y + m[11]! * z;
        const nx = m[3]! * a + m[4]! * b + m[5]! * c, ny = m[6]! * a + m[7]! * b + m[8]! * c, nz = m[9]! * a + m[10]! * b + m[11]! * c, l = 127 / (Math.hypot(nx, ny, nz) || 1);
        pos[v * 3] = px; pos[v * 3 + 1] = py; pos[v * 3 + 2] = pz;
        nrm[v * 4] = nx * l; nrm[v * 4 + 1] = ny * l; nrm[v * 4 + 2] = nz * l;
        for (let q = 0; q < 3; q++) col[v * 4 + q] = Math.min(1, C[j * k + q]! * (tinted ? m[12 + q]! : 1)) * 65535;
        if (!uv) continue;
        if (own) { uv[v * 2] = U![j * 2]!; uv[v * 2 + 1] = U![j * 2 + 1]!; }
        else { // as worldUV: the texture runs on from bay to bay
          const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
          uv[v * 2] = ay >= ax && ay >= az ? px : ax >= az ? pz : px;
          uv[v * 2 + 1] = ay >= ax && ay >= az ? pz : py;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 4, true));
    if (!ATLASES.has(s)) g.setAttribute("color", new THREE.BufferAttribute(col, 4, true));
    if (uv) g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    const mesh = new THREE.Mesh(g, mat(s));
    mesh.castShadow = s !== "lamp";
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.solid = s !== "foliage" && s !== "lamp" && !up; // bullets: the small things upstairs don't count
    scene.add(mesh);
  }
}

/** `ready` resolves once every texture and the sky have arrived, so the renderer can warm up before play. */
export function buildWorld(scene: THREE.Scene, map: GameMap, settings: Settings, detailed = false): { barrier: THREE.Group; ready: Promise<void>; sites: SiteSigns; exposure: number; traffic: Traffic } {
  const traffic = new Traffic(scene, settings.preset);
  const manager = new THREE.LoadingManager();
  const ready = new Promise<void>((done) => { manager.onLoad = done; });
  const theme = THEMES[map.id] ?? THEMES.kiln!;
  scene.background = new THREE.Color(theme.horizon);
  scene.fog = new THREE.Fog(theme.horizon, ...theme.fog);
  lights(scene, map, settings, sky(scene, theme), manager, theme);

  const parts = Object.fromEntries(Object.keys(SURFACES).map((k) => [k, []])) as unknown as Parts;
  if (theme.model) model(scene, detailed ? theme : { ...theme, hd: undefined }, settings, manager, traffic);
  else { solids(map, parts, theme); floors(map, parts, theme); }
  theme.landmarks(map, parts);
  for (const s of Object.keys(parts) as Surface[]) {
    if (!parts[s].length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(parts[s]), material(s, settings.preset, manager));
    mesh.castShadow = s !== theme.floor && s !== theme.site;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    parts[s].forEach((g) => g.dispose());
  }
  siteMarks(map, scene, theme.sitePaint);

  const b = barrier(map);
  scene.add(b);
  return { barrier: b, ready, sites: siteSigns(scene, map), exposure: theme.exposure, traffic };
}

let blobMat: THREE.MeshBasicMaterial | null = null;
const blobGeo = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
/** A soft dark disc for under a player's feet: the map's shadows are static, so players don't cast real ones. */
export function blobShadow() {
  if (!blobMat) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d")!;
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(0,0,0,0.55)");
    g.addColorStop(0.6, "rgba(0,0,0,0.25)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  }
  const m = new THREE.Mesh(blobGeo, blobMat);
  m.position.y = 0.02;
  return m;
}
