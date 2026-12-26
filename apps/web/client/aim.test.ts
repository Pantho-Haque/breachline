import { expect, it } from "vitest";
import { HELP, drift, onTarget } from "./aim";

const eye = { x: 0, y: 1.6, z: 0 }, ahead = { x: 0.5, y: 1.6, z: -10 }; // yaw 0 looks along -z

it("finds the enemy nearest the crosshair, in range, in sight, on the right side", () => {
  const near = onTarget(0, 0, eye, [{ x: -1, y: 1.6, z: -10 }, ahead], () => true)!;
  expect(near.dYaw).toBeCloseTo(-0.05, 3); // it's to the right: yaw goes down
  expect(onTarget(0, 0, eye, [ahead], () => false)).toBeNull(); // behind a wall
  expect(onTarget(1, 0, eye, [ahead], () => true)).toBeNull(); // off to the side: no help
  expect(onTarget(0, 0, eye, [{ x: 0, y: 1.6, z: -60 }], () => true)).toBeNull();
  expect(onTarget(Math.PI * 2 - 0.02, 0, eye, [ahead], () => true)!.dYaw).toBeCloseTo(-0.03, 2); // yaw keeps counting past a full turn
});

it("drifts gently and settles without overshooting", () => {
  expect(drift(0.1, 1 / 60)).toBeCloseTo(0.35 / 60, 5);
  expect(Math.abs(drift(-3, 1 / 60))).toBeLessThanOrEqual(0.55 / 60 + 1e-9);
  let e = 0.1; for (let i = 0; i < 240; i++) e -= drift(e, 1 / 60);
  expect(e).toBeGreaterThanOrEqual(0); expect(e).toBeLessThan(0.001);
});

it("aim help: off does nothing, strong pulls harder but still settles", () => {
  expect(drift(0.1, 1 / 60, HELP.off)).toBeCloseTo(0, 12);
  expect(drift(0.1, 1 / 60, HELP.strong)).toBeGreaterThan(drift(0.1, 1 / 60, HELP.normal));
  let e = 0.1; for (let i = 0; i < 240; i++) e -= drift(e, 1 / 60, HELP.strong);
  expect(e).toBeGreaterThanOrEqual(0);
});

it("aim help never pulls against the thumb, only with it or while it rests", () => {
  expect(drift(-0.1, 1 / 60, 1, 10)).toBe(0); // the enemy is on the right, the thumb turns left
  expect(drift(-0.1, 1 / 60, 1, -10)).toBe(drift(-0.1, 1 / 60));
  expect(drift(-0.1, 1 / 60, 1, 2)).toBe(drift(-0.1, 1 / 60)); // a trembling thumb is not a turn
});
