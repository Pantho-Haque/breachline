import { describe, expect, it } from "vitest";
import { shakeAt, whiteoutAt } from "./blast";
import { chargeUp } from "./charge";

describe("Charge detonation", () => {
  it("camera shake: falls off with distance, arrives with the shock, dies out", () => {
    expect(shakeAt(2, 0.05)).toBeGreaterThan(shakeAt(15, 0.1));
    expect(shakeAt(15, 0.1)).toBeGreaterThan(shakeAt(40, 0.2));
    expect(shakeAt(40, 0.2)).toBeGreaterThan(0); // a tremor across the map
    expect(shakeAt(100, 0.1)).toBe(0); // the shock hasn't reached 100 m yet (343 m/s)
    expect(shakeAt(5, 0.5)).toBeLessThan(shakeAt(5, 0.1));
    expect(shakeAt(5, 3)).toBe(0);
  });
  it("white flash only up close and brief", () => {
    expect(whiteoutAt(3, 0.02)).toBeGreaterThan(0.5);
    expect(whiteoutAt(15, 0.02)).toBeLessThan(whiteoutAt(3, 0.02));
    expect(whiteoutAt(30, 0.02)).toBe(0);
    expect(whiteoutAt(3, 1)).toBe(0);
  });
  it("the Charge's lights go solid only in the last second", () => {
    expect(chargeUp(5)).toBe(0);
    expect(chargeUp(1)).toBe(0);
    expect(chargeUp(0.5)).toBeCloseTo(0.5);
    expect(chargeUp(0)).toBe(1);
  });
});
