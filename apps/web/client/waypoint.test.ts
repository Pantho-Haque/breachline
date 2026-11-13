// placeWaypoint: where an objective marker lands on screen, for every way the camera can see (or not see) it.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { EDGE, placeWaypoint } from "./objective";

const W = 1440, H = 900;
const finite = (r: ReturnType<typeof placeWaypoint>) => Number.isFinite(r.sx) && Number.isFinite(r.sy);
/** Projects a world point through a camera at the origin looking down -Z, like Objective.tsx does. */
function seen(x: number, y: number, z: number, lastSide = 0) {
  const cam = new THREE.PerspectiveCamera(90, W / H, 0.05, 400);
  cam.updateMatrixWorld();
  const v = new THREE.Vector3(x, y, z).project(cam);
  return placeWaypoint(v.x, v.y, v.z, W, H, lastSide);
}

describe("placeWaypoint", () => {
  it("puts a point in view where it projects", () => {
    expect(placeWaypoint(0, 0, 0.5, W, H, 0)).toEqual({ sx: W / 2, sy: H / 2, side: 0, off: false });
    expect(placeWaypoint(0.5, 0.5, 0.5, W, H, 0)).toEqual({ sx: 1080, sy: 225, side: 0, off: false });
    const r = seen(0, 0, -10);
    expect(r).toEqual({ sx: W / 2, sy: H / 2, side: 0, off: false });
  });

  it("is on screen up to the edge band and off just past it", () => {
    expect(placeWaypoint(0.92, 0, 0.5, W, H, 0).off).toBe(false);
    expect(placeWaypoint(0.921, 0, 0.5, W, H, 0).off).toBe(true);
    expect(placeWaypoint(0, 0.82, 0.5, W, H, 0).off).toBe(false);
    expect(placeWaypoint(0, -0.83, 0.5, W, H, 0).off).toBe(true);
  });

  it("pins off-screen points to the left or right edge, never a corner", () => {
    const right = placeWaypoint(3, 3, 0.5, W, H, 0), left = placeWaypoint(-3, -3, 0.5, W, H, 0);
    expect(right).toMatchObject({ sx: W - EDGE, side: 1, off: true });
    expect(left).toMatchObject({ sx: EDGE, side: -1, off: true });
    for (const r of [right, left]) expect(r.sy).toBeGreaterThanOrEqual(H / 4), expect(r.sy).toBeLessThanOrEqual((H * 3) / 4);
    // straight up or down stays on its side at the band's limit, not in the top/bottom corner
    expect(placeWaypoint(0.2, 50, 0.5, W, H, 0)).toMatchObject({ sx: W - EDGE, sy: H / 4 });
    expect(placeWaypoint(-0.2, -50, 0.5, W, H, 0)).toMatchObject({ sx: EDGE, sy: (H * 3) / 4 });
  });

  it("puts a point behind you at mid-height on the side it's really on", () => {
    // behind the camera project() mirrors x: a point behind-right comes out with x < 0
    expect(seen(5, 0, 10)).toMatchObject({ side: 1, sx: W - EDGE, sy: H / 2, off: true });
    expect(seen(-5, 0, 10)).toMatchObject({ side: -1, sx: EDGE, sy: H / 2, off: true });
  });

  it("keeps the last side for a point straight behind (no flicker), and picks right with no memory", () => {
    expect(seen(0, 0, 10, -1).side).toBe(-1);
    expect(seen(0, 0, 10, 1).side).toBe(1);
    expect(seen(0, 0, 10, 0).side).toBe(1);
  });

  it("handles a point on the camera's own plane (w = 0: project() gives Infinity/NaN)", () => {
    // the buy-phase bug: a teammate in the same spawn row as the camera put the marker at (NaN, NaN), i.e. top-left
    const right = seen(3, 0, 0), left = seen(-3, 0, 0), above = seen(0, 3, 0, -1);
    for (const r of [right, left, above]) expect(finite(r)).toBe(true), expect(r.off).toBe(true), expect(r.sy).toBe(H / 2);
    expect(right).toMatchObject({ side: 1, sx: W - EDGE });
    expect(left).toMatchObject({ side: -1, sx: EDGE });
    expect(above.side).toBe(-1); // no sideways component: the remembered side
    expect(finite(placeWaypoint(NaN, NaN, NaN, W, H, 0))).toBe(true);
    expect(finite(placeWaypoint(Infinity, -Infinity, 1, W, H, 0))).toBe(true);
  });

  it("never returns NaN for any direction around the camera", () => {
    for (let a = 0; a < 360; a += 7.5) for (const y of [-4, 0, 0.3, 4]) {
      const r = seen(Math.sin((a * Math.PI) / 180) * 10, y, -Math.cos((a * Math.PI) / 180) * 10, 1);
      expect(finite(r), `angle ${a}, height ${y}`).toBe(true);
      expect(r.sx).toBeGreaterThanOrEqual(0); expect(r.sx).toBeLessThanOrEqual(W);
      expect(r.sy).toBeGreaterThanOrEqual(0); expect(r.sy).toBeLessThanOrEqual(H);
    }
  });

  it("stays inside a screen narrower than two edge margins", () => {
    const r = placeWaypoint(5, 0, 0.5, 30, 20, 0);
    expect(r.sx).toBeGreaterThanOrEqual(EDGE);
    expect(placeWaypoint(0, 0, 0.5, 0, 0, 0)).toEqual({ sx: 0, sy: 0, side: 0, off: false }); // before layout
  });
});
