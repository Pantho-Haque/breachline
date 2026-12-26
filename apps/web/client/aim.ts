// Light aim help for thumbs: near an enemy in sight the view turns slower, and drifts a little towards them while you
// aim or shoot. It never turns on its own and never past walls or smoke. It fires for you only with "Automatic" on in Settings. Touch only.
import type { Vec } from "@tokkor/game";

const CONE = 0.13; // rad (~7.5°) around the crosshair
const RANGE = 45; // m
const PULL = 3.5; // share of the error closed per second
const MAX = 0.55; // rad/s: a nudge, slower than any real turn
export const SLOW = 0.6; // how fast the look finger turns the view on a target

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The target nearest the crosshair and how far off it is; `sees` is asked for that one only (a ray through the map). */
export function onTarget(yaw: number, pitch: number, eye: Vec, targets: readonly Vec[], sees: (t: Vec) => boolean): { dYaw: number; dPitch: number; dist: number } | null {
  let best: { dYaw: number; dPitch: number; dist: number; at: Vec } | null = null, off = CONE;
  for (const t of targets) {
    const x = t.x - eye.x, z = t.z - eye.z, d = Math.hypot(x, z);
    if (d < 0.5 || d > RANGE) continue;
    const dYaw = wrap(Math.atan2(-x, -z) - yaw), dPitch = Math.atan2(t.y - eye.y, d) - pitch, o = Math.hypot(dYaw, dPitch);
    if (o < off) { off = o; best = { dYaw, dPitch, dist: d, at: t }; }
  }
  return best && sees(best.at) ? best : null;
}

/** This frame's drift for one axis. `swipe`: where the thumb is going (Controls.swipe); help never pulls against it. */
export const drift = (err: number, dt: number, help = 1, swipe = 0) => Math.abs(swipe) > 3 && swipe * err < 0 ? 0 : Math.sign(err) * Math.min(Math.abs(err) * Math.min(1, PULL * help * dt), MAX * help * dt);
/** Settings → Aim help. */
export const HELP = { off: 0, normal: 1, strong: 1.8 } as const;

/** Automatic fire: is the crosshair on the body (about 0.6 m wide, 1.3 m tall around the chest)? */
export const onBody = (h: { dYaw: number; dPitch: number; dist: number }) => Math.abs(h.dYaw) < Math.atan(0.3 / h.dist) && Math.abs(h.dPitch) < Math.atan(0.65 / h.dist);
