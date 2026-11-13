// The Charge cam: once you and every teammate are down with the Charge planted, the camera circles the Charge.
// Angles are the renderer's: yaw is where the camera faces (forward = -sin yaw, -cos yaw), down = how far it looks below level.
import type { Box, Vec } from "@breachline/game";

const deg = Math.PI / 180;
export const ORBIT = {
  minDown: 10 * deg, maxDown: 70 * deg, startDown: 32 * deg,
  minDist: 2.5, maxDist: 9, startDist: 6,
  lift: 0.5, // the orbit's center: a little above the Charge, so a camera low over the floor still sees it
  pad: 0.35, // kept between the eye and the first box in the way
  idle: 3, spin: 0.18, // seconds of a still mouse before the slow auto-orbit, and its rad/s
};

const O = { x: 0, y: 0, z: 0 }, D = { x: 0, y: 0, z: 0 }; // reused: this runs every frame

/** Writes the eye `dist` back from the Charge along (yaw, down) into `out`, pulled in before any box; returns the distance used. */
export function orbitEye(c: Vec, yaw: number, down: number, dist: number, boxes: Box[], out: Vec): number {
  O.x = c.x; O.y = c.y + ORBIT.lift; O.z = c.z;
  D.x = Math.sin(yaw) * Math.cos(down); D.y = Math.sin(down); D.z = Math.cos(yaw) * Math.cos(down);
  let t = dist + ORBIT.pad;
  for (const b of boxes) t = Math.min(t, slab(b, t));
  const d = Math.max(0.3, Math.min(dist, t - ORBIT.pad));
  out.x = O.x + D.x * d; out.y = O.y + D.y * d; out.z = O.z + D.z * d;
  return d;
}

/** rayBox() from O along D, without its two arrays per call (this runs over every box, every frame); Infinity = no hit before `max`. */
function slab(b: Box, max: number): number {
  let t0 = 0, t1 = max;
  for (let i = 0; i < 3; i++) {
    const o = i === 0 ? O.x : i === 1 ? O.y : O.z, d = i === 0 ? D.x : i === 1 ? D.y : D.z, inv = 1 / (d || 1e-12);
    let ta = (b.min[i]! - o) * inv, tb = (b.max[i]! - o) * inv;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/** The opening yaw: the camera on the side of `from` (the attackers' spawn) looking over the Charge into the site, turned to the first side with room. */
export function startYaw(c: Vec, from: { x: number; z: number }, boxes: Box[]): number {
  const base = Math.atan2(from.x - c.x, from.z - c.z), tmp = { x: 0, y: 0, z: 0 };
  let best = base, room = -1;
  for (const k of [0, 1, -1, 2, -2, 3, -3, 4]) {
    const yaw = base + (k * Math.PI) / 4, d = orbitEye(c, yaw, ORBIT.startDown, ORBIT.startDist, boxes, tmp);
    if (d >= ORBIT.startDist - 1e-6) return yaw;
    if (d > room) { room = d; best = yaw; }
  }
  return best;
}
