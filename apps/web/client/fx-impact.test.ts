// Bullet impacts by surface: each map's walls, low cover and high cover are stone, wood or metal (fx SURFACES), and a
// shot leaves that material's hole where it ends and where it went into any cover it went through.
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { parseMap } from "@tokkor/game";

beforeAll(() => {
  const ctx: unknown = new Proxy({}, { get: (_, k) => (k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
});
const { Fx, SURFACES } = await import("./fx");
const { Solid } = await import("./solid");

/** A 2 m-grid room: a wall row on top, a crate (o) and a shed (O) in the open. Cells are 2 m. */
function room(id: string) {
  const rows = ["##########", "#........#", "#..o..O..#", "#........#", "##########"];
  return parseMap(id, id, rows.join("\n"));
}
/** The materials of the holes made so far, oldest first. */
function holes(fx: InstanceType<typeof Fx>) {
  const marks = (fx as unknown as { marks: THREE.InstancedMesh }).marks, cell = marks.geometry.getAttribute("cell");
  return Array.from({ length: marks.count }, (_, i) => cell.getX(i));
}
const shoot = (fx: InstanceType<typeof Fx>, from: [number, number, number], to: [number, number, number]) =>
  fx.shot(new THREE.Vector3(...from), { from: { x: from[0], y: from[1], z: from[2] }, to: { x: to[0], y: to[1], z: to[2] }, hit: false, id: "s", weapon: "lancer" }, false, 0);

describe("bullet holes by surface", () => {
  it("Kiln: brick walls are stone, crates wood, sheds metal, the floor stone", () => {
    const fx = new Fx(new THREE.Scene(), room("kiln"), "medium");
    shoot(fx, [5, 1.5, 3], [5, 1.5, 2]); // the wall row's face at z = 2
    shoot(fx, [7, 0.8, 7], [7, 0.8, 6]); // the crate (cell 3, row 2: x 6..8, z 4..6): its +z face
    shoot(fx, [13, 1.5, 7], [13, 1.5, 6]); // the shed (cell 6): its +z face
    shoot(fx, [3, 1.5, 7], [3, 0, 8]); // the floor
    expect(holes(fx)).toEqual([0, 1, 2, 0]);
  });
  it("Driftyard: container walls are metal; Saltworks: salt-block cover is stone", () => {
    expect(SURFACES.driftyard!.wall).toBe(2);
    const fx = new Fx(new THREE.Scene(), room("driftyard"), "medium");
    shoot(fx, [5, 1.5, 3], [5, 1.5, 2]);
    const salt = new Fx(new THREE.Scene(), room("saltworks"), "medium");
    shoot(salt, [7, 0.8, 7], [7, 0.8, 6]);
    expect([...holes(fx), ...holes(salt)]).toEqual([2, 0]);
  });
  it("a shot through a crate holes it going in, then the floor where it stops", () => {
    const fx = new Fx(new THREE.Scene(), room("kiln"), "medium");
    shoot(fx, [7, 0.8, 8], [7, 0, 3]); // in through the crate's +z face (z = 6), down to the floor beyond it
    expect(holes(fx)).toEqual([1, 0]);
  });
  it("a shot between railings leaves no hole in the air: it marks what stands behind them, or nothing", () => {
    const fx = new Fx(new THREE.Scene(), room("mirpur"), "medium"), shop = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).translate(5, 1, -9));
    fx.solid = new Solid([shop]);
    shoot(fx, [5, 1.5, 3], [5, 1.5, 2]);
    expect(holes(fx).length).toBe(1);
    shoot(fx, [13, 1.5, 3], [13, 1.5, 2]);
    expect(holes(fx).length).toBe(1);
  });
  it("a hit on a player leaves no hole of its own; an unknown map falls back to Kiln's materials", () => {
    const fx = new Fx(new THREE.Scene(), room("somewhere"), "medium");
    fx.shot(new THREE.Vector3(5, 1.5, 7), { from: { x: 5, y: 1.5, z: 7 }, to: { x: 5, y: 1.5, z: 5 }, hit: true, id: "s", weapon: "lancer" }, false, 0);
    shoot(fx, [7, 0.8, 7], [7, 0.8, 6]);
    expect(holes(fx)).toEqual([1]);
  });
});
