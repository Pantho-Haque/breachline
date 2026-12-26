import * as THREE from "three";
import { expect, it } from "vitest";
import type { Box } from "@tokkor/game";
import { Solid } from "./solid";

// a cart: two posts and a roof inside one 2 m cover box, open between the posts
const box = { min: [4, 0, 4], max: [6, 2, 6], kind: "high" } as Box;
const part = (w: number, h: number, x: number, y: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2)); m.position.set(x, y, 5); m.updateMatrixWorld(); return m; };
const cart = new Solid([part(0.2, 2, 4.2, 1), part(0.2, 2, 5.8, 1), part(2, 0.2, 5, 1.9)]);
const ray = (x: number, y: number) => cart.meets(box, { x, y, z: 0 }, { x: 0, y: 0, z: 1 }, 4);

it("a bullet meets the posts and the roof, and passes between them", () => {
  expect(ray(4.2, 1)).toBeCloseTo(4.9);
  expect(ray(5, 1.9)).toBeCloseTo(4.9);
  expect(ray(5, 1)).toBeNull();
});

it("finds the first surface across cells, with its normal towards the shooter", () => {
  const d = new THREE.Vector3(4.2, 1, 4.9).normalize(); // slanted, through several cells
  expect(cart.cast({ x: 0, y: 0, z: 0 }, d, 0, 50)).toBeCloseTo(Math.hypot(4.2, 1, 4.9));
  expect(cart.normal.z).toBeCloseTo(-1);
  expect(cart.cast({ x: 4.2, y: 1, z: 20 }, { x: 0, y: 0, z: -1 }, 0, 50)).toBeCloseTo(14.9);
  expect(cart.cast({ x: 4.2, y: 1, z: 20 }, { x: 0, y: 0, z: -1 }, 0, 10)).toBeNull();
});
