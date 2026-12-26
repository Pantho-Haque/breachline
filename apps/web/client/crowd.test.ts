import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Crowd, mood, onWay } from "./crowd";

const ring = [0, 5, 0, 10, 5, 0, 10, 5, 4, 0, 5, 4, 0, 5, 0];

describe("the people of a map", () => {
  it("a way is followed at an even pace and starts over, both directions", () => {
    expect(onWay(ring, 12)).toMatchObject({ x: 10, y: 5, z: 2, dx: 0, dz: 1 });
    expect(onWay(ring, 28 + 12)).toEqual(onWay(ring, 12));
    expect(onWay(ring, -2)).toMatchObject({ x: 0, z: 2 });
  });
  it("ducks, then watches, then calms down", () => expect([0.3, 3, 9].map(mood)).toEqual(["duck", "hot", "calm"]));
  it("whoever is on a balcony stays there, and a shot far away moves nobody", () => {
    const scene = new THREE.Scene(), c = new Crowd(scene, { ways: [{ every: 4, p: ring }], stands: [30, 6, 0, 0, 1, 60, 6, 0, 0, 1] }, "medium");
    const meshes = scene.children as THREE.InstancedMesh[], total = meshes.reduce((n, m) => n + m.count, 0);
    expect(total).toBe(7 + 2);
    const all = () => meshes.flatMap((m) => Array.from({ length: m.count }, (_, i) => { const x = new THREE.Matrix4(); m.getMatrixAt(i, x); return x.elements.slice(); }));
    const tall = () => all().filter((e) => e[13] === 6).map((e) => Math.hypot(e[4]!, e[5]!, e[6]!)).sort();
    for (let i = 0; i < 60; i++) c.update(1 / 60);
    const before = tall();
    c.hear({ x: 0, z: 0 }); // 30 m from one, 60 m from the other
    for (let i = 0; i < 36; i++) c.update(1 / 60);
    const after = tall();
    expect(after.filter((h) => h < 0.7).length).toBe(1);
    expect(before.filter((h) => h < 0.7).length).toBe(0);
    for (let i = 0; i < 3000; i++) c.update(1 / 60);
    for (const e of all()) { expect(e.every(Number.isFinite)).toBe(true); if (e[13] !== 6) { expect(e[12]).toBeGreaterThan(-1.1); expect(e[12]).toBeLessThan(11.1); } }
  });
});
