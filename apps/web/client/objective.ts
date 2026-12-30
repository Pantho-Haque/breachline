// What the local player should be doing about the Charge, for the HUD (pushHud, 10 Hz). Waypoint sources are live
// objects (a player, the match's Charge), so the HUD's own frame loop can track them without a new snapshot.
import type * as THREE from "three";
import { MODES, TIMINGS, canTakeCharge, clearLine, freeMode, hasCharge, siteAt, sideOf, type GameMap, type Match, type Vec } from "@tokkor/game";

export interface Waypoint { id: string; label: string; tone: "site" | "charge" | "ally" | "danger"; src: { pos: Vec }; lift: number; onlyOff?: boolean }
export interface ObjectiveState {
  free: boolean;
  elim: boolean; // last team standing: rounds without the Charge
  state: Match["charge"]["state"] | "hidden"; // defenders don't see where an unplanted Charge is
  carrier: string | null; carrierMe: boolean; site: "A" | "B" | null;
  defusing: number; // 0..1, the furthest defuse in progress
  winRounds: number; swapAfter: number;
  waypoints: Waypoint[];
  /** What the use key does here; hold: held down, not pressed once. */
  prompt: { key: string; text: string; hold: boolean; button: "Plant" | "Defuse" | "Take" } | null;
  /** A keyless line in the prompt spot (too late to defuse, get clear, a teammate is defusing); prompt wins. */
  notice: string | null;
  /** What to say while the use key is held without a prompt or progress (the carrier can't plant here). */
  holdHint: string | null;
  /** 2D distance to each site centre, carrier only. */
  siteDist: { A: number; B: number } | null;
  camera: THREE.Camera;
}

const GLYPH: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", BracketLeft: "[", BracketRight: "]" };
/** A key code as a short cap label; "" (unbound after the key-map migration) is "—", never an empty cap. Only the
 *  modifier pairs lose their side: for arrows and brackets the side is the key. */
export const keyLabel = (code: string) => !code ? "—" : GLYPH[code] ?? code.replace(/^Key/, "").replace(/^Digit/, "").replace(/^(Shift|Control|Alt|Meta)(Left|Right)$/, "$1").replace("Control", "Ctrl");

/** Where a waypoint goes on a W×H screen, from its projected position (Vector3.project: NDC x/y, z > 1 behind you).
 *  On screen: where it projects. Off screen: on the left or right edge (EDGE px in, the label growing inwards) in the
 *  middle half of the height, never the corners (minimap, kill feed). Straight behind: dead centre of `lastSide`, so it
 *  doesn't flicker across. A point on the camera's own plane projects to ±Infinity or NaN (w = 0): it's beside you. */
export const EDGE = 22;
export function placeWaypoint(px: number, py: number, pz: number, W: number, H: number, lastSide: number) {
  let x = px, y = py;
  const flat = !Number.isFinite(x) || !Number.isFinite(y) || Number.isNaN(pz);
  const behind = flat || pz > 1;
  if (flat) { x = x > 0 ? 1 : x < 0 ? -1 : 0; y = 0; } // no flip: w = 0 keeps the sign of the side it's on
  else if (behind) { x = -x; y = -y; }
  const k = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.82);
  const off = behind || k > 1;
  const side = !off ? 0 : Math.abs(x) < 0.05 && behind ? lastSide || 1 : x < 0 ? -1 : 1;
  if (!off) return { sx: Math.round((x * 0.5 + 0.5) * W), sy: Math.round((0.5 - y * 0.5) * H), side, off };
  y = behind ? 0 : Math.max(-0.5, Math.min(0.5, y / k));
  return { sx: side < 0 ? EDGE : Math.max(EDGE, W - EDGE), sy: Math.round((0.5 - y * 0.5) * H), side, off };
}

const siteSpots = new WeakMap<GameMap, Record<"A" | "B", { pos: Vec }>>();
function sitesOf(map: GameMap) {
  let s = siteSpots.get(map);
  if (!s) {
    const mid = (r: GameMap["sites"]["A"]) => ({ pos: { x: (r.x0 + r.x1) / 2, y: 0, z: (r.z0 + r.z1) / 2 } });
    siteSpots.set(map, (s = { A: mid(map.sites.A), B: mid(map.sites.B) }));
  }
  return s;
}

export function objectiveOf(m: Match, localId: string, camera: THREE.Camera, useKey: string): ObjectiveState {
  const me = m.players.find((p) => p.id === localId)!, c = m.charge, side = sideOf(m, me.team), atk = side === "atk";
  const carrier = c.state === "carried" ? m.players.find((p) => p.id === c.carrier) ?? null : null;
  const out: ObjectiveState = {
    free: freeMode(m), elim: m.mode === "elim", state: atk || c.state === "planted" || c.state === "defused" || c.state === "exploded" ? c.state : "hidden",
    carrier: atk && carrier ? carrier.name : null, carrierMe: carrier?.id === localId, site: c.site,
    defusing: 0, winRounds: MODES[m.mode].winRounds, swapAfter: MODES[m.mode].swapAfter, waypoints: [], prompt: null,
    notice: null, holdHint: null, siteDist: null, camera,
  };
  if (!hasCharge(m.mode) || m.phase === "end" || m.phase === "over") return out;
  for (const p of m.players) if (p.alive && p.acting && p.defuse > 0) out.defusing = Math.max(out.defusing, p.defuse / TIMINGS.defuse);
  const sites = sitesOf(m.map), key = keyLabel(useKey);
  if (c.state === "planted") {
    out.waypoints.push({ id: "planted", label: atk ? `Guard ${c.site}` : `Defuse ${c.site}`, tone: "danger", src: c, lift: 0.7 });
  } else if (atk && out.carrierMe && m.phase !== "buy") {
    out.waypoints.push({ id: "A", label: "A", tone: "site", src: sites.A, lift: 1.6 }, { id: "B", label: "B", tone: "site", src: sites.B, lift: 1.6 });
  } else if (atk && carrier && !out.carrierMe) {
    // in plain sight the carrier's tag shows the ◆ (render.ts): the marker only finds them off screen or behind a wall
    out.waypoints.push({ id: "carrier", label: `Charge · ${carrier.name}`, tone: "ally", src: carrier, lift: 2.3, onlyOff: clearLine(m.map, camera.position, carrier.pos, 0.1) });
  } else if (atk && c.state === "dropped") {
    out.waypoints.push({ id: "dropped", label: "Charge", tone: "charge", src: c, lift: 0.7 });
  }
  if (out.carrierMe) out.siteDist = { A: Math.round(Math.hypot(me.pos.x - sites.A.pos.x, me.pos.z - sites.A.pos.z)), B: Math.round(Math.hypot(me.pos.x - sites.B.pos.x, me.pos.z - sites.B.pos.z)) };
  if (!me.alive || me.acting) return out;
  const disarmed = me.buffs.detained > m.time; // a Lockdown: the rules refuse plant and defuse until it wears off
  if (out.carrierMe) {
    const onSite = !!siteAt(m.map, me.pos.x, me.pos.z);
    if (m.phase === "buy") out.holdHint = "Plant after the barriers drop";
    else if (!me.onGround) out.holdHint = "Land to plant";
    else if (m.phase === "combat" && onSite && disarmed) out.holdHint = "Disarmed · plant when it wears off";
    else if (m.phase === "combat" && onSite) out.prompt = { key, text: "Plant the Charge", hold: true, button: "Plant" };
    else if (m.phase === "combat") out.holdHint = `Not a plant zone · A ${out.siteDist!.A} m · B ${out.siteDist!.B} m`;
  } else if (canTakeCharge(m, me)) out.prompt = { key, text: "Take the Charge", hold: false, button: "Take" };
  else if (c.state === "planted" && m.phase === "planted") {
    const near = Math.hypot(me.pos.x - c.pos.x, me.pos.z - c.pos.z), reach = near < 1.6 && Math.abs(me.pos.y - c.pos.y) < 1.5; // the rules' reach: same floor
    const other = c.defuser && c.defuser !== localId ? m.players.find((p) => p.id === c.defuser) : undefined; // one defuser at a time
    const tooLate = !atk && TIMINGS.defuse - Math.max(c.saved, me.defuse) > m.phaseT;
    if (!atk && !tooLate && !other && reach && !disarmed) out.prompt = { key, text: "Defuse the Charge", hold: true, button: "Defuse" };
    else if (m.phaseT < 5 && near < 9) out.notice = "Get clear of the blast"; // the blast reaches 8 m (match.ts)
    else if (tooLate) out.notice = "Too late to defuse · get clear";
    else if (!atk && other) out.notice = `${other.name} is defusing`;
    else if (!atk && reach && disarmed) out.notice = "Disarmed · defuse when it wears off";
  }
  return out;
}
