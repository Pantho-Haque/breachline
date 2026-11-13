// Aim-down-sights reticles: a glowing sight drawn on the gun's sight line, its own shape per gun. All shapes live in
// one small canvas atlas (one texture upload, one material, one program); switching guns only moves the UVs.
import * as THREE from "three";

const CELL = 128, COLS = 4, ROWS = 2;
type Draw = (c: CanvasRenderingContext2D) => void;
const arc = (c: CanvasRenderingContext2D, r: number, a0: number, a1: number) => { c.beginPath(); c.arc(0, 0, r, a0, a1); c.stroke(); };
const line = (c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) => { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
const dot = (c: CanvasRenderingContext2D, r = 4) => { c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); };
const Q = Math.PI / 2;

/** Each sight, drawn white around (0, 0) in a 128 px cell; the material tints it with the player's crosshair colour. */
const SHAPES: Draw[] = [
  (c) => { dot(c, 5); line(c, -26, 0, -12, 0); line(c, 12, 0, 26, 0); }, // 0 Pip: a dot between two posts
  (c) => { dot(c, 4); arc(c, 18, 0, Math.PI * 2); }, // 1 Needle: a tight ring
  (c) => { dot(c, 4); arc(c, 30, 0, Math.PI * 2); line(c, 0, 30, 0, 42); }, // 2 SMGs: a wide ring for close work
  (c) => { line(c, -14, 10, 0, -6); line(c, 0, -6, 14, 10); arc(c, 36, -Q + 0.5, Q - 0.5); arc(c, 36, Q + 0.5, Q * 3 - 0.5); }, // 3 Ranger: a chevron in split arcs
  (c) => { dot(c, 4); for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { line(c, sx * 34, sy * 34, sx * 34, sy * 20); line(c, sx * 34, sy * 34, sx * 20, sy * 34); } }, // 4 Lancer: corner brackets
  (c) => { dot(c, 4); for (let i = 0; i < 4; i++) arc(c, 28, i * Q + 0.35, (i + 1) * Q - 0.35); }, // 5 Halberd: a broken circle
  (c) => { arc(c, 48, 0, Math.PI * 2); for (let i = 0; i < 4; i++) { const a = i * Q; line(c, Math.cos(a) * 40, Math.sin(a) * 40, Math.cos(a) * 54, Math.sin(a) * 54); } dot(c, 3); }, // 6 Brute: the pellet spread
  (c) => { dot(c, 4); line(c, -46, 0, -14, 0); line(c, 14, 0, 46, 0); line(c, -46, 0, -46, 14); line(c, 46, 0, 46, 14); }, // 7 Heavies: a wide bar
];
/** Which sight each gun shows aimed. Snipers use the scope overlay; the knife has none. */
export const RETICLE: Record<string, number> = { pip: 0, needle: 1, hornet: 2, wasp: 2, ranger: 3, lancer: 4, halberd: 5, brute: 6, gale: 7, mauler: 7 };
/** The whole cell's angular width (degrees): the sights read about a body width at 10 m. */
export const RETICLE_DEG = 10;

/** The atlas: drawn once. Without a 2D canvas (tests) the texture is left blank. */
function atlas() {
  const canvas = document.createElement("canvas");
  canvas.width = CELL * COLS; canvas.height = CELL * ROWS;
  const c = canvas.getContext("2d");
  if (c) {
    c.strokeStyle = c.fillStyle = "#fff"; c.lineWidth = 5; c.lineCap = "round";
    c.shadowColor = "#fff"; c.shadowBlur = 6; // the glow of a projected sight
    SHAPES.forEach((draw, i) => { c.save(); c.translate((i % COLS + 0.5) * CELL, (Math.floor(i / COLS) + 0.5) * CELL); draw(c); c.restore(); });
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1 / COLS, 1 / ROWS);
  return t;
}

/** The sight quad (1 unit square): add it to the viewmodel, place it with `aim()` each frame. */
export function makeReticle(layer: number) {
  const mat = new THREE.MeshBasicMaterial({ map: atlas(), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 999; // over the gun
  mesh.frustumCulled = false;
  mesh.layers.set(layer);
  mesh.visible = false;
  return mesh;
}

/** Shows `gun`'s sight (false for a gun without one); the UVs move to its cell. */
export function setReticle(mesh: THREE.Mesh, gun: string) {
  const i = RETICLE[gun];
  if (i === undefined) return false;
  (mesh.material as THREE.MeshBasicMaterial).map!.offset.set((i % COLS) / COLS, 1 - (Math.floor(i / COLS) + 1) / ROWS);
  return true;
}
