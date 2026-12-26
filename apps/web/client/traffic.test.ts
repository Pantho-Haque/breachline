import { describe, expect, it } from "vitest";
import { along, flown, metroAt } from "./traffic";

describe("the street outside", () => {
  it("nobody runs into the next one, and a lane only ever moves its own way (or turns round out of sight)", () => {
    for (const lane of [{ dir: 1, speed: 6, n: 8 }, { dir: -1, speed: 2.8, n: 10 }]) for (let t = 0; t < 600; t += 0.5) {
      const xs = Array.from({ length: lane.n }, (_, i) => along(lane, i, t)).sort((a, b) => a - b);
      xs.forEach((x, i) => expect(i ? x - xs[i - 1]! : x + 280 - xs.at(-1)!).toBeGreaterThan(12)); // a bus is 8 m
      for (let i = 0; i < lane.n; i++) {
        const go = (along(lane, i, t + 0.05) - along(lane, i, t)) * lane.dir;
        if (go > -200) expect(go).toBeGreaterThan(0);
      }
    }
  });
  it("the metro stops at the station and never jumps while it can be seen", () => {
    expect(metroAt(20)).toBe(50);
    for (let t = 0; t < 46.9; t += 0.05) expect(Math.abs(metroAt(t + 0.05)! - metroAt(t)!)).toBeLessThan(1.25);
    expect(metroAt(0)!).toBeLessThan(-90);
    expect(metroAt(47.5)).toBeNull();
  });
  it("a crow leaves its perch, stays away and comes back", () => {
    expect([0, 5, 12, 20, 24, 90].map(flown)).toEqual([0, 5, 10, 4, 0, 0]);
  });
});
