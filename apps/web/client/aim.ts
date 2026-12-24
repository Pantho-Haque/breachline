// Light aim help for thumbs: near an enemy in sight the view turns slower, and drifts a little towards them while you
// aim or shoot. It never turns on its own, never past walls or smoke, and never fires for you. Touch only.
import type { Vec } from "@breachline/game";

const CONE = 0.13; // rad (~7.5°) around the crosshair
const RANGE = 45; // m
const PULL = 3.5; // share of the error closed per second
const MAX = 0.55; // rad/s: a nudge, slower than any real turn
export const SLOW = 0.6; // how fast the look finger turns the view on a target

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The target nearest the crosshair and how far off it is; `sees` is asked for that one only (a ray through the map). */
export function onTarget(yaw: number, pitch: number, eye: Vec, targets: readonly Vec[], sees: (t: Vec) => boolean): { dYaw: number; dPitch: number } | null {
  let best: { dYaw: number; dPitch: number; at: Vec } | null = null, off = CONE;
  for (const t of targets) {
    const x = t.x - eye.x, z = t.z - eye.z, d = Math.hypot(x, z);
    if (d < 0.5 || d > RANGE) continue;
    const dYaw = wrap(Math.atan2(-x, -z) - yaw), dPitch = Math.atan2(t.y - eye.y, d) - pitch, o = Math.hypot(dYaw, dPitch);
    if (o < off) { off = o; best = { dYaw, dPitch, at: t }; }
  }
  return best && sees(best.at) ? best : null;
}

/** This frame's drift for one axis. */
export const drift = (err: number, dt: number) => Math.sign(err) * Math.min(Math.abs(err) * Math.min(1, PULL * dt), MAX * dt);
