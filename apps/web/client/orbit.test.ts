import { describe, expect, it } from "vitest";
import { MAPS, type Box } from "@breachline/game";
import { ORBIT, orbitEye, startYaw } from "./orbit";

const c = { x: 0, y: 0, z: 0 };
const wall: Box = { min: [-5, 0, 3], max: [5, 4, 4], kind: "wall" }; // 3 m in front of +z
const inside = (p: { x: number; y: number; z: number }, b: Box) =>
  p.x > b.min[0] && p.x < b.max[0] && p.y > b.min[1] && p.y < b.max[1] && p.z > b.min[2] && p.z < b.max[2];

describe("orbitEye", () => {
  it("open ground: the full distance back along yaw, raised by down, looking at the Charge", () => {
    const out = { x: 0, y: 0, z: 0 }, down = 30 * (Math.PI / 180);
    expect(orbitEye(c, 0, down, 6, [], out)).toBe(6);
    expect(out.x).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(6 * Math.cos(down)); // yaw 0 faces -z, so the eye sits at +z
    expect(out.y).toBeCloseTo(ORBIT.lift + 6 * Math.sin(down));
    expect(Math.hypot(out.x - c.x, out.y - c.y - ORBIT.lift, out.z - c.z)).toBeCloseTo(6);
    const side = { x: 0, y: 0, z: 0 };
    orbitEye(c, Math.PI / 2, down, 6, [], side);
    expect(side.x).toBeCloseTo(6 * Math.cos(down)); // yaw 90° faces -x
  });

  it("a wall in the way pulls the eye in front of it, never inside", () => {
    const out = { x: 0, y: 0, z: 0 }, d = orbitEye(c, 0, 0.2, 9, [wall], out);
    expect(d).toBeLessThan(3.1);
    expect(out.z).toBeLessThan(3 - 0.2);
    expect(inside(out, wall)).toBe(false);
    // looking over it from high enough: no pull-in
    expect(orbitEye(c, 0, 70 * (Math.PI / 180), 9, [wall], out)).toBe(9);
  });

  it("every angle and distance on a real map stays out of the boxes", () => {
    const map = MAPS.kiln, cell = map.size.x / map.w, out = { x: 0, y: 0, z: 0 };
    let spots = 0;
    map.rows.forEach((row, r) => [...row].forEach((ch, col) => {
      if ((ch !== "a" && ch !== "b") || (r + col) % 3) return;
      spots++;
      const at = { x: (col + 0.5) * cell, y: 0, z: (r + 0.5) * cell };
      for (let yaw = 0; yaw < Math.PI * 2; yaw += 0.4) for (const down of [ORBIT.minDown, 0.6, ORBIT.maxDown]) for (const dist of [ORBIT.minDist, ORBIT.maxDist]) {
        orbitEye(at, yaw, down, dist, map.boxes, out);
        expect(map.boxes.some((b) => inside(out, b))).toBe(false);
      }
    }));
    expect(spots).toBeGreaterThan(5);
  });
});

describe("startYaw", () => {
  it("opens on the attackers' side, or turns to the first side with room", () => {
    expect(startYaw(c, { x: 0, z: 20 }, [])).toBeCloseTo(0); // spawn at +z: eye at +z, looking toward -z
    expect(startYaw(c, { x: 20, z: 0 }, [])).toBeCloseTo(Math.PI / 2);
    const yaw = startYaw(c, { x: 0, z: 20 }, [wall]); // the spawn side is walled off
    expect(orbitEye(c, yaw, ORBIT.startDown, ORBIT.startDist, [wall], { x: 0, y: 0, z: 0 })).toBe(ORBIT.startDist);
  });
});
