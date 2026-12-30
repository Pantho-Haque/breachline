// The whole match as plain data plus one step() function. No DOM, no randomness outside m.rng,
// so the browser (offline play, prediction) and the host's match (online authority) agree.
import {
  ADS, ARMOR, ECONOMY, KNIFE, MOVE, TIMINGS, WEAPONS, heroById, recoilOf, zoomsOf,
  type AbilityKey, type AbilityKind, type ArmorId, type Side, type Slot, type Team, type Weapon,
} from "./data";
import { CELL, MAPS, cellAt, findPath, groundBelow, inRect, moveAndCollide, nearestBox, rayBox, raySphere, siteAt, type Box, type GameMap, type Vec } from "./map";

export interface InputCommand {
  mx: number; // strafe, -1 left … 1 right
  mz: number; // -1 back … 1 forward
  yaw: number;
  pitch: number;
  jump: boolean;
  crouch: boolean;
  walk: boolean;
  fire: boolean;
  reload: boolean;
  use: boolean; // hold to plant / defuse
  slot: Slot;
  ability: AbilityKey | null; // held key; used on press
  turn?: number; // quarter turns of an aimed placement (Forge Wall), read with the ability press
  ads?: number; // aim down sights: 0 hip, 1 aim/scope, 2 second zoom (weapons with two levels)
  ping?: boolean; // held key; marks the aimed spot for the team on press
  view?: number; // online: the server time the shooter saw the other players at (lag compensation rewinds them there)
  mark?: { x: number; z: number }; // a spot clicked on the tactical map: pinged for the team, sent once
  drop?: boolean; // held key; drops the primary on press
  dropCharge?: boolean; // held key; drops the Charge on press (so does `drop` while you carry it)
  reset?: boolean; // practice range: held key; resets the targets on press
  call?: number; // index into CALLS: a comm-wheel call, sent once
}

export const idleInput = (yaw = 0, pitch = 0, slot: Slot = "primary"): InputCommand => ({
  mx: 0, mz: 0, yaw, pitch, jump: false, crouch: false, walk: false, fire: false, reload: false, use: false, slot, ability: null,
});

/** All "until" times, except dashX/dashZ (unit direction) and overshield/healRate (amounts). */
export interface Buffs {
  haste: number; slow: number; blind: number; revealed: number; detained: number; furnace: number; dash: number;
  dashX: number; dashZ: number;
  overshield: number; overshieldUntil: number; healRate: number; healUntil: number;
  exposed: number; concussed: number; tethered: number; mired: number; pulled: number;
}
export const noBuffs = (): Buffs => ({
  haste: 0, slow: 0, blind: 0, revealed: 0, detained: 0, furnace: 0, dash: 0, dashX: 0, dashZ: 0,
  overshield: 0, overshieldUntil: 0, healRate: 0, healUntil: 0, exposed: 0, concussed: 0, tethered: 0, mired: 0, pulled: 0,
});

/** An ability being cast: press (start) ──windup──▶ release ──recover──▶ end. */
export interface Cast {
  key: AbilityKey; kind: AbilityKind; start: number; release: number; end: number;
  aim: Vec; target: string | null; released: boolean;
  place?: Placement; // aimed placements (placementOf): locked in at the press, put down at the release
}
/** An ultimate that replaces the gun: fire drives it. */
export interface Special { kind: "talons" | "lance"; until: number; left: number; next: number; }

export interface Player {
  id: string; name: string; team: Team; hero: string; bot: boolean;
  pos: Vec; vel: Vec; yaw: number; pitch: number;
  recoilP: number; recoilY: number; // view punch from the current spray
  hp: number; armor: number; alive: boolean; crouching: boolean; onGround: boolean;
  ads: number; // zoom level actually in effect (0 = hip), see zoomsOf()
  funds: number; primary: string | null; sidearm: string; slot: Slot;
  /** the rules just put a gun in your hand (takeBest): commands already on their way ask for the old one, so nothing
   *  switches until one asks for this one, which means the player's own screen has it */
  handed?: boolean;
  ammo: Record<string, { mag: number; reserve: number }>;
  reloadUntil: number; nextFire: number; spray: number; lastShot: number;
  prevFire: boolean; prevAbility: AbilityKey | null;
  charges: { C: number; Q: number; E: number }; ult: number; eReadyAt: number;
  buffs: Buffs;
  cast: Cast | null;
  special: Special | null;
  dashKills: number; // Tailwind: kills since E went on cooldown (2 → recharged)
  reviveUsed: boolean; // Second Spring: once per round
  thornM: number; // Thornbed: metres moved inside thorns not yet charged
  plant: number; defuse: number; acting: boolean;
  bought: Record<string, number>; // item → price paid this buy phase (for selling back)
  kept: { primary?: string; sidearm?: string; armor?: number }; // carried over from last round, replaced by a buy: selling restores it
  damagers: string[];
  kills: number; deaths: number; assists: number; headshots: number; shots: number; hits: number; damage: number;
  /** This round, per enemy id: what you did to them and they did to you (combat report). */
  report: Record<string, ReportLine>;
  killedBy: { id: string; weapon: string; hp: number } | null; // this round (death recap)
  spotted: number; // seen by an enemy until this time (their minimap shows it)
  orbT: number; prevUse: boolean; prevPing: boolean; prevDrop: boolean; pingAt: number;
  request: { weapon: string; at: number } | null; // asked the team for this gun (buy phase)
  diedAt: number; prevReset: boolean; prevDropCharge: boolean;
  safeUntil: number; // just (re)spawned in deathmatch: nobody can hurt you until then, or until you attack
  burstLeft: number; // shots still to come in the current burst (burst guns)
  dummy?: { anchor: Vec; strafe: boolean; label: string }; // practice-range target
}

export interface ReportLine { dealt: number; hitsDealt: number; taken: number; hitsTaken: number; killed: boolean; killedMe: boolean; heads: number; last: number; }
export interface Drop { id: number; weapon: string; pos: Vec; mag: number; reserve: number; by: string; }
export interface Orb { id: number; pos: Vec; taken: boolean; }
export interface Ping { id: number; owner: string; team: Team; pos: Vec; until: number; kind: "mark" | "enemy"; }

export interface Effect {
  id: number; kind: AbilityKind; owner: string; team: Team; pos: Vec;
  radius: number; start: number; until: number; amount: number;
  box?: Box; hp?: number; popAt?: number; done?: boolean;
  thrown?: number; // release time; IN FLIGHT from `from` to `pos` while thrown <= now < start
  from?: Vec; // hand position at release
  arc?: number; // flight apex (m) over the straight line
  via?: Vec; // quadratic Bezier control point (Glint's curve); arc ignored when set
  bounce?: boolean; // Cinder Cluster: lands short at 65 % of the flight, hops the rest
  armAt?: number; // kind-specific second moment
  to?: Vec; // second point: wire end (trap), beam end (lance)
  yaw?: number; // facing: turret base, wall, moth heading
  target?: string | null; // moth quarry, turret target, tethered / revived player
  next?: number; // turret: next shot time
  path?: Vec[]; // sim only (never in the snapshot): moth crawl path
  pathAt?: number; // sim only: moth next re-path time
}

export interface Charge {
  state: "carried" | "dropped" | "planted" | "defused" | "exploded";
  carrier: string | null; pos: Vec; site: "A" | "B" | null; plantedAt: number;
  saved: number; // defuse progress kept on the Charge: 0, or TIMINGS.defuseHalf once someone passed it
  defuser: string | null; // the one defender defusing right now
}

export type Phase = "buy" | "combat" | "planted" | "end" | "over";

/** Where a shot met a body: the point, the way it was going, and the part (0 head, 1 body, 2 legs). */
export interface Wound { at: Vec; d: Vec; part: 0 | 1 | 2 }
/** Offline client: shots start at the eye and are tested against the bodies as they were last drawn (render.ts). */
export interface Seen {
  eye(p: Player): Vec | null;
  /** undefined: that body isn't drawn, use the rules' own shape. */
  hit(q: Player, o: Vec, d: Vec, maxT: number): { part: 0 | 1 | 2; t: number } | null | undefined;
  /** Where a ray that enters `b` at `t` meets what is drawn there; null: through a gap (a rickshaw is not a solid block). */
  cover(b: Box, o: Vec, d: Vec, t: number): number | null;
}

export type GameEvent =
  | { t: "shot"; id: string; weapon: string; from: Vec; to: Vec; hit: boolean }
  | { t: "hit"; id: string; by: string | null; dmg: number; head: boolean; wound?: Wound } // wound: bullets, blades and knives only
  | { t: "kill"; killer: string | null; victim: string; weapon: string; head: boolean }
  | { t: "ability"; id: string; key: AbilityKey; kind: AbilityKind; pos: Vec }
  | { t: "flash"; pos: Vec }
  | { t: "plant"; id: string; site: "A" | "B" }
  | { t: "defuse"; id: string }
  | { t: "explode"; pos: Vec }
  | { t: "round"; winner: Team; reason: string; round: number }
  | { t: "phase"; phase: Phase; round: number }
  | { t: "reload"; id: string }
  | { t: "match"; winner: Team | "draw"; reason: string; top?: string }
  | { t: "call"; id: string; team: Team; call: number }
  | { t: "nogift"; id: string; weapon: string }
  | { t: "respawn"; id: string }
  | { t: "ping"; id: string; team: Team; pos: Vec; kind: Ping["kind"] }
  | { t: "pickup"; id: string; item: string }
  | { t: "drop"; id: string; weapon: string }
  | { t: "request"; id: string; weapon: string }
  | { t: "gift"; id: string; to: string; weapon: string }
  | { t: "defusing"; id: string; on: boolean }
  | { t: "chargeDrop"; id: string }
  | { t: "chargeTake"; id: string }
  | { t: "cast"; id: string; key: AbilityKey; kind: AbilityKind; stage: "release" | "cancel"; pos: Vec; target?: string | null }
  | { t: "land"; eid: number; kind: AbilityKind; pos: Vec } // a thrown effect touches down
  | { t: "burst"; eid: number; kind: AbilityKind; pos: Vec; radius: number; part?: number; to?: Vec; target?: string }
  | { t: "broken"; eid: number; kind: AbilityKind; pos: Vec } // a device shot out, replaced or fizzled
  | { t: "recharge"; id: string; key: "E" | "X" } // Tailwind 2-kill refill, Talon Fan kill refill
  | { t: "refused"; id: string; key: AbilityKey; why?: "buy" | "noTarget" | "noSurface" }; // nothing spent

export interface Match {
  map: GameMap;
  time: number; clock: number; round: number; phase: Phase; phaseT: number;
  phaseTotal: number; // what phaseT started at in this phase
  score: [number, number]; lossStreak: [number, number];
  players: Player[]; charge: Charge; effects: Effect[]; events: GameEvent[];
  rng: number; nextId: number; over: boolean;
  result: null | { winner: Team | "draw"; reason: string; top?: string }; // top: deathmatch winner
  mode: Mode;
  rounds: { winner: Team; reason: string }[];
  drops: Drop[]; orbs: Orb[]; pings: Ping[];
  /** Practice range toggles: C/Q/E refill as soon as they're used, the ultimate is always charged. */
  practice?: { refill: boolean; ult: boolean };
  /** Online server: where every body was over the last LAG_COMP s, for rewinding to what a shooter saw (net.ts). */
  lagComp?: LagFrame[];
  /** Offline client only: what is on screen decides a hit (see Seen). */
  seen?: Seen;
  /** Online client: predicting your own player (predictPlayer). Nothing is done to anyone else or the world. */
  predict?: boolean;
}
/** Every body's position at one tick (lag compensation). */
export interface LagFrame { t: number; at: Record<string, { x: number; y: number; z: number; c: boolean; yaw: number; vx: number; vz: number }> }
/** How far back a shot may be judged (s). At 150 ms ping what the shooter saw is ~300 ms old by the time the
 *  server applies the shot (half the ping, the interpolation delay, the input queue), so 0.4 s covers that with room;
 *  a longer cap would let a high-ping player shoot people who are already behind cover. */
export const LAG_COMP = 0.4;

export interface PlayerSetup { id: string; name: string; team: Team; hero: string; bot: boolean; }

// ---------- helpers ----------

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const fin = (v: number, d: number) => (Number.isFinite(v) ? v : d);
export const dirFrom = (yaw: number, pitch: number): Vec => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });
export const eyeOf = (p: Player): Vec => ({ x: p.pos.x, y: p.pos.y + (p.crouching ? MOVE.crouchEye : MOVE.eye), z: p.pos.z });
export const heightOf = (p: Player) => (p.crouching ? MOVE.crouchHeight : MOVE.height);
export const chestOf = (p: Player): Vec => ({ x: p.pos.x, y: p.pos.y + heightOf(p) * 0.7, z: p.pos.z });
/** A hero's size next to POSES (measured at 1.8 m). */
const sizeOf = (p: Player) => heroById(p.hero).tall / 1.8;
/** The middle of the head, which leans ahead of the feet: more at a run. */
export const headOf = (p: Player): Vec => {
  const [x, y, z] = poseOf(p) as [number, number, number], s = Math.sin(p.yaw), c = Math.cos(p.yaw), k = sizeOf(p), r = (x / 100) * k, f = (z / 100 + 0.03) * k;
  return { x: p.pos.x + c * r - s * f, y: p.pos.y + (y / 100 + 0.11) * k, z: p.pos.z - s * r - c * f };
};
/**
 * The body without a renderer (the online host, tests): joints per stance, averaged over the six heroes' animations,
 * each brought to 1.8 m (sizeOf). cm to the player's right, up, ahead: head, chest, hips, left arm / elbow / hand, right the same, left hip / knee /
 * foot, right the same.
 */
const POSES = {
  stand: [6, 148, 11, -1, 129, -1, 0, 95, 0, -10, 139, 20, -6, 128, 42, 6, 142, 56, 17, 143, -7, 25, 123, 6, 16, 138, 23, -8, 90, 8, -15, 53, 23, -18, 9, 22, 9, 89, -7, 16, 49, -5, 9, 10, -21],
  run: [12, 137, 22, 1, 120, 9, 0, 88, 0, -3, 126, 32, -11, 103, 32, -10, 108, 55, 23, 127, 6, 25, 103, 14, 12, 117, 29, -9, 80, 6, -6, 49, 28, -11, 17, 10, 9, 84, -8, 18, 51, 8, 11, 18, -11],
  back: [7, 144, 12, 0, 125, -1, 0, 91, 0, -10, 135, 20, -6, 125, 42, 6, 137, 58, 19, 138, -5, 26, 118, 8, 17, 133, 25, -10, 86, 6, -7, 50, 19, -10, 13, 5, 10, 85, -5, 14, 50, 6, 6, 13, -11],
  strafe: [-5, 148, 12, 1, 127, 1, 2, 94, -1, -15, 145, -6, -18, 142, 19, -21, 141, 43, 9, 136, 22, 7, 114, 32, -2, 135, 39, -5, 88, -9, -12, 51, -7, 4, 13, -10, 8, 89, 9, -2, 53, 21, 6, 12, 14],
  crouch: [14, 91, 23, 4, 78, 4, 0, 49, 0, -6, 83, 26, 0, 74, 48, 11, 81, 67, 26, 88, 6, 32, 66, 16, 22, 79, 34, -7, 45, 9, 2, 51, 48, -4, 11, 31, 11, 44, -5, 34, 20, 19, 12, 18, -19],
  crouchWalk: [12, 133, 31, 6, 117, 14, 0, 87, 0, -5, 119, 33, 1, 116, 56, 11, 125, 75, 26, 124, 15, 32, 105, 30, 23, 124, 42, -11, 83, 4, -7, 50, 24, -9, 13, 6, 9, 81, -6, 14, 48, 15, 11, 14, -8],
  kneel: [1, 111, 9, 1, 89, 1, 0, 55, 0, -16, 98, 12, -8, 101, 35, 1, 109, 56, 19, 106, -2, 24, 86, 11, 14, 103, 25, -11, 50, 3, -5, 51, 43, -18, 11, 31, 11, 48, -4, 16, 9, 5, 17, 24, -36],
  jump: [24, 155, 7, 11, 135, 2, 0, 103, 0, 9, 149, 22, 11, 133, 40, 24, 147, 54, 29, 142, -9, 39, 124, 5, 31, 142, 20, -3, 97, 11, -1, 60, 27, -14, 21, 13, 0, 98, -12, 27, 68, -17, 10, 30, -30],
};
function poseOf(p: Player): number[] {
  if (p.acting) return POSES.kneel;
  if (!p.onGround) return POSES.jump;
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw), f = -p.vel.x * s - p.vel.z * c, r = p.vel.x * c - p.vel.z * s;
  const moving = Math.hypot(f, r) > 0.4;
  if (p.crouching) return moving ? POSES.crouchWalk : POSES.crouch;
  if (!moving) return POSES.stand;
  return Math.abs(r) > Math.abs(f) ? (r > 0 ? POSES.strafe : POSES.stand) : // to the left the body keeps its standing turn
    f > 0 ? POSES.run : POSES.back;
}
/** [part, joint, joint, radius in cm] */
const LIMBS: [0 | 1 | 2, number, number, number][] = [
  [1, 1, 2, 16], [1, 3, 6, 11], [1, 3, 4, 7.5], [1, 4, 5, 6.5], [1, 6, 7, 7.5], [1, 7, 8, 6.5],
  [2, 9, 10, 10.5], [2, 10, 11, 8], [2, 12, 13, 10.5], [2, 13, 14, 8],
];
const add = (a: Vec, d: Vec, t: number): Vec => ({ x: a.x + d.x * t, y: a.y + d.y * t, z: a.z + d.z * t });
const dist2d = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);
const copy = (v: Vec): Vec => ({ x: v.x, y: v.y, z: v.z });

export function rand(m: Match): number {
  // mulberry32
  let t = (m.rng = (m.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const sideOf = (m: Match, team: Team): Side => ((m.round <= MODES[m.mode].swapAfter) === (team === 0) ? "atk" : "def");
export const teamOf = (m: Match, side: Side): Team => (sideOf(m, 0) === side ? 0 : 1);
export const playerById = (m: Match, id: string | null) => m.players.find((p) => p.id === id);
export const currentWeapon = (p: Player): Weapon | null =>
  p.slot === "knife" ? null : WEAPONS[p.slot === "primary" && p.primary ? p.primary : p.sidearm] ?? null;

export function solids(m: Match): Box[] {
  const walls = m.effects.filter((e) => e.box && m.time >= e.start).map((e) => e.box!); // a Forge Wall is solid from its start
  return walls.length ? m.map.boxes.concat(walls) : m.map.boxes;
}

/** Line of sight: no box and no smoke between a and b (ignoreSmoke: Furnace glows through smoke). */
export function los(m: Match, a: Vec, b: Vec, boxes = solids(m), ignoreSmoke = false): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  const d = { x: dx / len, y: dy / len, z: dz / len };
  if (nearestBox(a, d, boxes, len).t < len) return false;
  if (!ignoreSmoke) for (const e of m.effects) if (e.kind === "smoke" && m.time >= e.start && raySphere(a, d, { ...e.pos, y: 1.2 }, e.radius) < len) return false;
  return true;
}

// ---------- setup ----------

function newPlayer(s: PlayerSetup): Player {
  return {
    ...s, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, recoilP: 0, recoilY: 0,
    hp: 100, armor: 0, alive: true, crouching: false, onGround: true, ads: 0,
    funds: ECONOMY.start, primary: null, sidearm: "pip", slot: "sidearm", ammo: {},
    reloadUntil: 0, nextFire: 0, spray: 0, lastShot: -9, prevFire: false, prevAbility: null,
    charges: { C: 0, Q: 0, E: 1 }, ult: 0, eReadyAt: 0,
    buffs: noBuffs(), cast: null, special: null, dashKills: 0, reviveUsed: false, thornM: 0,
    plant: 0, defuse: 0, acting: false, bought: {}, kept: {}, damagers: [],
    kills: 0, deaths: 0, assists: 0, headshots: 0, shots: 0, hits: 0, damage: 0,
    report: {}, killedBy: null, spotted: 0, orbT: 0, prevUse: false, prevPing: false, prevDrop: false, pingAt: -9, safeUntil: 0, request: null, diedAt: 0, prevReset: false, prevDropCharge: false, burstLeft: 0,
  };
}

export function createMatch(opts: { map?: keyof typeof MAPS; players: PlayerSetup[]; seed?: number; mode?: Mode; /** Match length in seconds, instead of the mode's own. */ clock?: number }): Match {
  const mode = opts.mode ?? "standard";
  const m: Match = {
    mode,
    map: MAPS[opts.map ?? "kiln"],
    time: 0, clock: opts.clock ?? MODES[mode].clock, round: 1, phase: "buy", phaseT: TIMINGS.buy, phaseTotal: TIMINGS.buy,
    score: [0, 0], lossStreak: [0, 0],
    players: (mode === "practice" ? opts.players.slice(0, 1) : opts.players).map(newPlayer),
    charge: { state: "carried", carrier: null, pos: { x: 0, y: 0, z: 0 }, site: null, plantedAt: 0, saved: 0, defuser: null },
    effects: [], events: [], rng: opts.seed ?? 1, nextId: 1, over: false, result: null, rounds: [],
    drops: [], orbs: [], pings: [],
    practice: mode === "practice" ? { refill: true, ult: true } : undefined,
  };
  startRound(m);
  if (freeMode(m)) startFree(m);
  return m;
}

function refill(p: Player, id: string) {
  const w = WEAPONS[id];
  if (w) p.ammo[id] = { mag: w.mag, reserve: w.reserve };
}

function startRound(m: Match) {
  const pistol = m.round === 1 || m.round === MODES[m.mode].swapAfter + 1;
  if (pistol) m.lossStreak = [0, 0];
  const bySide: Record<Side, number> = { atk: 0, def: 0 };
  for (const p of m.players) {
    const side = sideOf(m, p.team);
    const wasDead = !p.alive;
    if (pistol) { p.funds = ECONOMY.start; p.primary = null; p.sidearm = "pip"; p.armor = 0; p.charges.C = 0; p.charges.Q = 0; }
    if (wasDead) { p.primary = null; p.sidearm = "pip"; p.armor = 0; }
    if (m.mode === "fast") { p.funds = FAST_FUNDS; p.charges.C = heroById(p.hero).abilities.C.max ?? 1; p.charges.Q = heroById(p.hero).abilities.Q.max ?? 1; }
    const spawn = m.map.spawns[side][bySide[side]++ % m.map.spawns[side].length]!;
    p.pos = copy(spawn); p.vel = { x: 0, y: 0, z: 0 };
    p.yaw = side === "atk" ? 0 : Math.PI; p.pitch = 0;
    p.hp = 100; p.alive = true; p.crouching = false;
    for (const id of [p.primary, p.sidearm]) if (id) refill(p, id);
    p.slot = p.primary ? "primary" : "sidearm";
    p.reloadUntil = 0; p.nextFire = 0; p.spray = 0; p.recoilP = 0; p.recoilY = 0; p.burstLeft = 0;
    p.charges.E = 1; p.eReadyAt = 0;
    p.buffs = noBuffs(); p.cast = null; p.special = null; p.dashKills = 0; p.reviveUsed = false; p.thornM = 0;
    p.plant = 0; p.defuse = 0; p.acting = false; p.bought = {}; p.kept = {}; p.damagers = [];
    p.report = {}; p.killedBy = null; p.spotted = 0; p.orbT = 0; p.request = null;
  }
  const attackers = m.players.filter((p) => sideOf(m, p.team) === "atk");
  const carrier = attackers[Math.floor(rand(m) * attackers.length)] ?? null;
  if (!hasCharge(m.mode)) noCharge(m);
  else m.charge = { state: "carried", carrier: carrier?.id ?? null, pos: carrier ? copy(carrier.pos) : { x: 0, y: 0, z: 0 }, site: null, plantedAt: 0, saved: 0, defuser: null };
  m.effects = [];
  resetPickups(m);
  m.phase = "buy"; m.phaseTotal = m.phaseT = pistol && m.mode !== "fast" ? TIMINGS.buyPistol : TIMINGS.buy;
  m.events.push({ t: "phase", phase: "buy", round: m.round });
}

// ---------- buying ----------

export type BuyItem = string; // weapon id | "light" | "heavy" | "C" | "Q"
/** Own keys only: an online client's "toString" / "__proto__" must not read Object.prototype off WEAPONS or p.bought. */
const buyable = (item: string) => Object.hasOwn(WEAPONS, item) || item === "light" || item === "heavy" || item === "C" || item === "Q";

export function buy(m: Match, id: string, item: BuyItem): boolean {
  const p = playerById(m, id);
  const free = freeMode(m);
  if (!p || !p.alive || (m.phase !== "buy" && !free) || !buyable(item)) return false;
  if (free && (item === "C" || item === "Q") && m.mode !== "practice") return false; // team deathmatch: full again with every life
  const hero = heroById(p.hero);
  const pay = (price: number) => { if (free) price = 0; if (price > p.funds) return false; p.funds -= price; p.bought[item] = (p.bought[item] ?? 0) + price; return true; };
  const w = WEAPONS[item];
  if (w) {
    const current = w.slot === "primary" ? p.primary : p.sidearm;
    if (current === item) return false;
    const refund = current ? p.bought[current] : undefined; // bought this phase (the Pip for 0 too): sold back, not kept
    if (!free && w.price > p.funds + (refund ?? 0)) return false;
    if (current && refund !== undefined) { p.funds += refund; delete p.bought[current]; }
    if (!pay(w.price)) return false;
    if (current && refund === undefined && !free) {
      // last round's gun: selling the new one gives it back. One is already kept (this one was picked up)? Then this
      // one goes on the floor, never off the books.
      if (p.kept[w.slot]) { const a = p.ammo[current] ?? { mag: 0, reserve: 0 }; m.drops.push({ id: m.nextId++, weapon: current, pos: onFloor(m, p.pos), mag: a.mag, reserve: a.reserve, by: p.id }); m.events.push({ t: "drop", id: p.id, weapon: current }); }
      else p.kept[w.slot] = current;
    }
    if (w.slot === "primary") p.primary = item; else p.sidearm = item;
    refill(p, item);
    takeBest(p);
    return true;
  }
  if (item === "light" || item === "heavy") {
    const a = ARMOR[item as ArmorId];
    if (p.armor >= a.value) return false;
    // Heavy over a light bought this phase costs the difference and keeps the light on the books, so selling the
    // heavy puts you back in the light you paid for (never a free light). kept = last round's armor only.
    const kept = p.armor > 0 && !p.bought.light && !p.bought.heavy ? p.armor : 0;
    if (!pay(a.price - (item === "heavy" ? p.bought.light ?? 0 : 0))) return false;
    if (kept && !free) p.kept.armor = kept;
    p.armor = a.value;
    return true;
  }
  if (item === "C" || item === "Q") {
    const ab = hero.abilities[item];
    if (p.charges[item] >= (ab.max ?? 1) || !pay(ab.price ?? 0)) return false;
    p.charges[item]++;
    return true;
  }
  return false;
}

/** Sells back anything bought in this buy phase, at full price. */
export function sell(m: Match, id: string, item: BuyItem): boolean {
  const p = playerById(m, id);
  if (!p || m.phase !== "buy" || !buyable(item)) return false;
  const paid = p.bought[item];
  if (paid === undefined) return false; // 0 is a real purchase: the free Pip over last round's Needle sells back to the Needle
  if (WEAPONS[item]?.slot === "primary" && p.primary === item) {
    p.primary = p.kept.primary ?? null; delete p.kept.primary;
    if (p.primary) refill(p, p.primary);
    takeBest(p);
  }
  else if (WEAPONS[item]?.slot === "sidearm" && p.sidearm === item) { p.sidearm = p.kept.sidearm ?? "pip"; delete p.kept.sidearm; refill(p, p.sidearm); }
  else if (item === "heavy" && p.bought.light) p.armor = ARMOR.light.value; // back to this phase's light
  else if (item === "light" && p.bought.heavy) return false; // sell the heavy on top first
  else if (item === "light" || item === "heavy") { p.armor = p.kept.armor ?? 0; delete p.kept.armor; }
  else if (item === "C" || item === "Q") {
    const price = heroById(p.hero).abilities[item].price ?? 0;
    if (p.charges[item] <= 0) return false;
    p.charges[item]--; p.funds += price; p.bought[item] = paid - price;
    if (!p.bought[item]) delete p.bought[item];
    return true;
  }
  p.funds += paid; delete p.bought[item];
  return true;
}

// ---------- step ----------

/** `skip`: players left exactly as they are this tick (online: their next command hasn't arrived; net.ts). */
export function step(m: Match, dt: number, inputs: Record<string, InputCommand>, skip?: ReadonlySet<string>) {
  if (m.over || !(dt > 0)) return; // a 0 / negative / NaN tick: the body push divides by dt, the clock would run back
  const prev = m.time;
  m.time += dt;
  m.clock = Math.max(0, m.clock - dt);
  if (m.clock <= 0) return finish(m, "clock");

  const boxes = solids(m);
  if (m.mode === "practice") inputs = { ...inputs, ...dummyInputs(m) };
  for (const p of m.players) if (!skip?.has(p.id)) stepOne(m, p, inputs[p.id] ?? idleInput(p.yaw, p.pitch, p.slot), dt, boxes);
  separateBodies(m, dt, boxes);
  if (m.lagComp) recordLag(m);
  updateEffects(m, dt, prev, boxes);
  // A late command isn't a released key: what they held is still held (planting, defusing and taking a Cell go on), and
  // nothing counts as a new press. room.ts lets go for someone who stays silent.
  if (skip?.size) {
    inputs = { ...inputs };
    for (const p of m.players) if (skip.has(p.id)) inputs[p.id] = { ...idleInput(p.yaw, p.pitch, p.slot), use: p.prevUse, ping: p.prevPing, drop: p.prevDrop, reset: p.prevReset, dropCharge: p.prevDropCharge };
  }
  updateCharge(m, dt, inputs);
  updatePickups(m, dt, inputs);
  if (freeMode(m)) return stepFree(m);

  // This tick's deaths count before its timers: a last-tick kill wins the round, like a last-tick plant or defuse.
  if (m.phase === "combat" || m.phase === "planted") {
    const alive = (side: Side) => m.players.some((p) => p.alive && sideOf(m, p.team) === side);
    if (m.mode === "elim" && !(alive("def") && alive("atk"))) endRound(m, lastTeam(m), "eliminated");
    else if (!alive("def")) endRound(m, teamOf(m, "atk"), "eliminated");
    else if (m.phase === "combat" && !alive("atk")) endRound(m, teamOf(m, "def"), "eliminated");
  }
  m.phaseT -= dt;
  if (m.mode === "elim" && m.phase === "combat" && m.phaseT <= REVEAL_LAST) { // no hiding to the end
    for (const p of m.players) if (p.alive) { p.buffs.revealed = Math.max(p.buffs.revealed, m.time + 0.5); p.spotted = m.time + 0.5; }
  }
  if (m.phase === "buy" && m.phaseT <= 0) { m.phase = "combat"; m.phaseTotal = m.phaseT = TIMINGS.combat; m.events.push({ t: "phase", phase: "combat", round: m.round }); }
  else if (m.phase === "combat" && m.phaseT <= 0) endRound(m, m.mode === "elim" ? lastTeam(m) : teamOf(m, "def"), m.mode === "elim" ? "outlasted" : "time");
  else if (m.phase === "planted" && m.phaseT <= 0) {
    m.charge.state = "exploded";
    m.events.push({ t: "explode", pos: copy(m.charge.pos) });
    for (const p of m.players) if (p.alive && dist2d(p.pos, m.charge.pos) < 8) damage(m, p, 200, null, "charge", false);
    endRound(m, teamOf(m, "atk"), "detonated");
  } else if (m.phase === "end" && m.phaseT <= 0) {
    if (Math.max(...m.score) >= MODES[m.mode].winRounds) return finish(m, "rounds");
    m.round++;
    startRound(m);
  }
}

function stepOne(m: Match, p: Player, inp: InputCommand, dt: number, boxes: Box[]) {
  if (m.lagComp && inp.view !== undefined && Number.isFinite(inp.view)) rewound(m, p, inp.view, () => updatePlayer(m, p, inp, dt, boxes));
  else updatePlayer(m, p, inp, dt, boxes);
}

/** Online server: one extra command for one player within this tick (a backlog draining: net.ts RoomCore). */
export function stepPlayer(m: Match, p: Player, inp: InputCommand, dt: number) { stepOne(m, p, inp, dt, solids(m)); }

/** Lag compensation: this tick's bodies, kept for LAG_COMP s. */
function recordLag(m: Match) {
  const at: LagFrame["at"] = {};
  for (const p of m.players) at[p.id] = { x: p.pos.x, y: p.pos.y, z: p.pos.z, c: p.crouching, yaw: p.yaw, vx: p.vel.x, vz: p.vel.z };
  const f = m.lagComp!;
  f.push({ t: m.time, at });
  while (f.length > 2 && f[0]!.t < m.time - LAG_COMP - 0.05) f.shift();
}

/**
 * Runs `fn` (the shooter's tick) with every other body moved back to where it was at `view` (clamped to the last
 * LAG_COMP s, interpolated between ticks), then puts them back: shots, knife swings and aimed abilities land on what
 * the shooter saw on their screen. Only positions and stances are rewound; nobody comes back to life.
 */
export function rewound(m: Match, shooter: Player, view: number, fn: () => void) {
  const f = m.lagComp;
  const t = clamp(view, m.time - LAG_COMP, m.time);
  if (!f || f.length === 0 || t >= m.time - 1e-6) return fn();
  let i = f.length - 1;
  while (i > 0 && f[i]!.t > t) i--;
  const a = f[i]!, b = f[Math.min(f.length - 1, i + 1)]!, k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
  const saved: { p: Player; x: number; y: number; z: number; c: boolean; yaw: number; vx: number; vz: number }[] = [];
  for (const q of m.players) {
    const qa = a.at[q.id], qb = b.at[q.id];
    if (q === shooter || !qa || !qb || !q.alive) continue;
    saved.push({ p: q, x: q.pos.x, y: q.pos.y, z: q.pos.z, c: q.crouching, yaw: q.yaw, vx: q.vel.x, vz: q.vel.z });
    q.pos.x = qa.x + (qb.x - qa.x) * k; q.pos.y = qa.y + (qb.y - qa.y) * k; q.pos.z = qa.z + (qb.z - qa.z) * k;
    const near = k < 0.5 ? qa : qb; // its stance and the way it faced
    q.crouching = near.c; q.yaw = near.yaw; q.vel.x = near.vx; q.vel.z = near.vz;
  }
  try { fn(); } finally {
    for (const s of saved) { s.p.pos.x = s.x; s.p.pos.y = s.y; s.p.pos.z = s.z; s.p.crouching = s.c; s.p.yaw = s.yaw; s.p.vel.x = s.vx; s.p.vel.z = s.vz; }
  }
}

/**
 * Online client: one tick of your own player only (movement, jumps, crouch, the gun's timers and ammo, casts), for
 * prediction and replay. It does nothing to anyone else or the world: no damage, no effects, no devices (the server
 * decides those). Shots still make their events (the tracer and sound show at once).
 */
export function predictPlayer(m: Match, p: Player, inp: InputCommand, dt: number) {
  m.predict = true;
  try { updatePlayer(m, p, inp, dt, solids(m)); } finally { m.predict = false; }
}

function finish(m: Match, reason: string) {
  const [a, b] = m.score;
  if (Math.max(a, b) >= MODES[m.mode].winRounds) reason = "rounds"; // a team won, even if the clock ran out in the end phase
  let winner: Team | "draw" = a === b ? "draw" : a > b ? 0 : 1, top: string | undefined;
  if (m.mode === "deathmatch") { // most kills wins; a tie at the top is a draw
    const [first, second] = [...m.players].sort((x, y) => y.kills - x.kills);
    if (first && first.kills !== second?.kills) { top = first.id; winner = first.team; } else winner = "draw";
  }
  m.over = true; m.phase = "over";
  m.result = { winner, reason, top };
  m.events.push({ t: "match", winner, reason, top });
}

/** Last team standing: more players left, then more health, then the team that is behind, then a coin. */
function lastTeam(m: Match): Team {
  const left = (t: Team) => m.players.reduce((n, p) => n + (p.alive && p.team === t ? 1000 + p.hp : 0), 0);
  const d = left(0) - left(1) || m.score[1] - m.score[0] || rand(m) - 0.5;
  return d > 0 ? 0 : 1;
}

function endRound(m: Match, winner: Team, reason: string) {
  if (m.phase === "end" || m.over) return;
  const loser = (1 - winner) as Team;
  m.score[winner]++;
  for (const p of m.players) {
    const pay = p.team === winner ? ECONOMY.win : ECONOMY.loss[Math.min(m.lossStreak[loser], 2)]!;
    p.funds = Math.min(ECONOMY.cap, p.funds + pay);
  }
  m.lossStreak[loser]++;
  m.lossStreak[winner] = 0;
  for (const p of m.players) { cancelCast(m, p); p.special = null; } // round end: casts and specials stop
  m.rounds.push({ winner, reason });
  m.events.push({ t: "round", winner, reason, round: m.round });
  m.phase = "end"; m.phaseTotal = m.phaseT = TIMINGS.end;
}

function updatePlayer(m: Match, p: Player, inp: InputCommand, dt: number, boxes: Box[]) {
  if (!p.alive) { // a body killed mid-air or on a box drops to whatever is under it
    if (p.pos.y > 0) { p.vel.x = 0; p.vel.z = 0; p.vel.y -= MOVE.gravity * dt; moveAndCollide(p.pos, p.vel, dt, MOVE.radius, MOVE.crouchHeight, boxes); }
    return;
  }
  const now = m.time;
  // Never trust a command: one NaN / Infinity would poison pos and vel for the rest of the match.
  p.yaw = fin(inp.yaw, p.yaw);
  p.pitch = clamp(fin(inp.pitch, p.pitch), -1.45, 1.45);
  const mx = clamp(fin(inp.mx, 0), -1, 1), mz = clamp(fin(inp.mz, 0), -1, 1);
  if (now - p.lastShot > 0.12) { const k = Math.exp(-9 * dt); p.recoilP *= k; p.recoilY *= k; }
  if (p.charges.E === 0 && p.eReadyAt > 0 && now >= p.eReadyAt) { p.charges.E = 1; p.eReadyAt = 0; }
  const b = p.buffs;

  // cast: release on the first tick at or past its release time, with this tick's input
  let launch = false;
  // (TICK_EPS: m.time sums dt, so the tick meant to land on the release time can come 1e-13 s early)
  if (p.cast && !p.cast.released && now >= p.cast.release - TICK_EPS) launch = releaseCast(m, p, mx, mz, boxes);
  if (p.cast?.released && now >= p.cast.end - TICK_EPS) p.cast = null;
  const rooted = !!p.cast && !p.cast.released && !!heroById(p.hero).abilities[p.cast.key].cast.root;
  const noJump = rooted || b.tethered > now || b.concussed > now || b.mired > now;

  // movement
  p.crouching = inp.crouch && !launch;
  let speed: number = p.crouching ? MOVE.crouch : inp.walk ? MOVE.walk : MOVE.run;
  if (p.slot === "knife") speed *= 1.1;
  else if (p.slot === "primary" && p.primary && WEAPONS[p.primary]?.cls === "Heavy") speed *= 0.9;
  if (b.haste > now) speed *= STOKE_RUN;
  if (b.slow > now) speed *= 0.45;
  if (b.mired > now) speed *= 0.5;
  if (p.ads) speed *= currentWeapon(p)?.scoped ? ADS.scopedSpeed : ADS.speed;
  if (p.acting || rooted || b.tethered > now) speed = 0;
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
  let wx = fx * mz + rx * mx, wz = fz * mz + rz * mx;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) { wx /= wl; wz /= wl; }
  // Tailwind: exactly DASH.time of dash speed over the ticks after the release, whatever the tick rate
  const dashCov = b.dash > 0 ? Math.max(0, Math.min(now, b.dash) - Math.max(now - dt, b.dash - DASH.time)) : 0;
  if (dashCov > 0) { p.vel.x = b.dashX * DASH.speed * (dashCov / dt); p.vel.z = b.dashZ * DASH.speed * (dashCov / dt); }
  else {
    if (b.dash > 0 && now >= b.dash) { // dash over: no sliding on at dash speed
      b.dash = 0;
      const h = Math.hypot(p.vel.x, p.vel.z);
      if (h > MOVE.run) { p.vel.x *= MOVE.run / h; p.vel.z *= MOVE.run / h; }
    }
    const accel = p.onGround ? 14 : 2;
    p.vel.x += (wx * speed - p.vel.x) * Math.min(1, accel * dt);
    p.vel.z += (wz * speed - p.vel.z) * Math.min(1, accel * dt);
    if (rooted || b.tethered > now) { p.vel.x = 0; p.vel.z = 0; } // held in place at once, not slowed
  }
  // Half the gravity before the move and half after: the jump is the same height at 30 Hz (server) and 60 Hz (browser).
  p.vel.y -= MOVE.gravity * dt * 0.5;
  // Updraft: 9.5 m/s (apex ≈ 2.65 m off the floor), capped so the feet never pass LAUNCH_CEIL (5 m walls stay walls)
  if (launch) p.vel.y = Math.sqrt(2 * MOVE.gravity * clamp(LAUNCH_CEIL - p.pos.y, 0, LAUNCH_SPEED ** 2 / (2 * MOVE.gravity))) - MOVE.gravity * dt * 0.5;
  else if (inp.jump && p.onGround && !p.crouching && !p.acting && !noJump) p.vel.y = MOVE.jump - MOVE.gravity * dt * 0.5;
  p.onGround = moveAndCollide(p.pos, p.vel, dt, MOVE.radius, heightOf(p), boxes);
  p.vel.y -= MOVE.gravity * dt * 0.5;
  if (m.phase === "buy") {
    const z = m.map.spawnZone[sideOf(m, p.team)];
    // like a wall hit: stop the velocity too, or a player pushing the barrier runs in place (bob, bloom, footsteps)
    const cx = clamp(p.pos.x, z.x0 + MOVE.radius, z.x1 - MOVE.radius), cz = clamp(p.pos.z, z.z0 + MOVE.radius, z.z1 - MOVE.radius);
    if (cx !== p.pos.x) { p.pos.x = cx; p.vel.x = 0; }
    if (cz !== p.pos.z) { p.pos.z = cz; p.vel.z = 0; }
  }

  // healing and shields
  if (b.healUntil > now) p.hp = Math.min(100, p.hp + b.healRate * dt);
  if (b.overshieldUntil < now) b.overshield = 0;

  // weapons: a cast (windup and recover) or a special keeps the gun down; a dash or a detain stops firing
  const casting = p.cast !== null, special = p.special;
  if (inp.slot === p.slot) p.handed = false;
  if (special && (now >= special.until || special.left <= 0)) p.special = null;
  if (!casting && !p.special && !p.handed && inp.slot !== p.slot && !(inp.slot === "primary" && !p.primary)) {
    p.slot = inp.slot; p.reloadUntil = 0; p.nextFire = Math.max(p.nextFire, now + (b.haste > now ? 0.21 : 0.3)); p.spray = 0; p.burstLeft = 0;
  }
  const w = currentWeapon(p);
  if (w && p.reloadUntil && now >= p.reloadUntil) {
    const a = p.ammo[w.id]!;
    const take = Math.min(w.mag - a.mag, a.reserve);
    a.mag += take; a.reserve -= take; p.reloadUntil = 0;
  }
  if (w && inp.reload && !p.reloadUntil && !casting && !p.special) startReload(m, p, w);
  // Aiming down sights: not with the knife, while reloading (a swap or reload drops the scope), casting or concussed.
  p.ads = w && !p.reloadUntil && !casting && !p.special && b.concussed <= now ? clamp(Math.round(fin(inp.ads ?? 0, 0)), 0, zoomsOf(w).length) : 0;
  // Buy phase: people may test-fire (no ammo, no damage, see fire()); bots wait.
  const armed = m.phase === "combat" || m.phase === "planted" || m.phase === "end" || (m.phase === "buy" && !p.bot);
  const canFire = armed && !p.acting && !casting && b.dash <= now && b.detained <= now;
  if (p.special) {
    if (inp.fire && canFire && m.phase !== "buy") fireSpecial(m, p, boxes);
    if (p.special && (p.special.left <= 0 || now >= p.special.until)) p.special = null;
  } else if ((inp.fire || p.burstLeft > 0) && canFire) fire(m, p, w, boxes); // a burst finishes after the trigger is let go
  else if (!canFire) p.burstLeft = 0;
  p.prevFire = inp.fire;

  if (inp.ability && inp.ability !== p.prevAbility) useAbility(m, p, inp.ability, boxes, mx, inp.turn ?? 0);
  p.prevAbility = inp.ability;
}

/** Bodies don't pass through each other: every overlapping pair of living players on one level is pushed apart,
 *  half the overlap each, through moveAndCollide so nobody ends up in a wall. Fixed i<j order (deterministic). */
const sepVel: Vec = { x: 0, y: 0, z: 0 };
function separateBodies(m: Match, dt: number, boxes: Box[]) {
  const ps = m.players, min = MOVE.radius * 2;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]!;
    if (!p.alive) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const q = ps[j]!;
      if (!q.alive || Math.abs(p.pos.y - q.pos.y) > 1.5) continue;
      let dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d >= min) continue;
      if (d < 1e-6) { dx = 1; dz = 0; } else { dx /= d; dz /= d; } // exactly on top of each other: split along x
      const v = (min - d) / 2 / dt;
      push(m, p, -dx * v, -dz * v, dt, boxes);
      push(m, q, dx * v, dz * v, dt, boxes);
    }
  }
}
function push(m: Match, p: Player, vx: number, vz: number, dt: number, boxes: Box[]) {
  sepVel.x = vx; sepVel.y = 0; sepVel.z = vz;
  moveAndCollide(p.pos, sepVel, dt, MOVE.radius, heightOf(p), boxes);
  if (m.phase === "buy") { // still behind the spawn barrier
    const z = m.map.spawnZone[sideOf(m, p.team)];
    p.pos.x = clamp(p.pos.x, z.x0 + MOVE.radius, z.x1 - MOVE.radius); p.pos.z = clamp(p.pos.z, z.z0 + MOVE.radius, z.z1 - MOVE.radius);
  }
}

function startReload(m: Match, p: Player, w: Weapon) {
  const a = p.ammo[w.id];
  if (!a || a.mag >= w.mag || a.reserve <= 0) return;
  p.reloadUntil = m.time + w.reload * (p.buffs.haste > m.time ? 0.7 : 1);
  m.events.push({ t: "reload", id: p.id });
}

/** How far (radians) a shot fired now can stray from the crosshair. The crosshair's gap shows the same number. */
export function spreadOf(m: Match, p: Player, w: Weapon) {
  // Movement inaccuracy ramps in above 27.5% of run speed (the genre's deadzone): stop, or counter-strafe down to a
  // crawl, and the shot is as accurate as standing still. Running is the full penalty.
  const moving = clamp((Math.hypot(p.vel.x, p.vel.z) / MOVE.run - MOVE.accurate) / (1 - MOVE.accurate), 0, 1);
  let spread = w.spread + w.moveSpread * moving + (p.onGround ? 0 : 0.06);
  if (p.crouching) spread *= 0.75;
  if ((p.spray === 0 || m.time - p.lastShot > 0.35) && moving < 0.15) spread *= 0.3; // a first shot
  if (p.ads) spread *= ADS.spread;
  else if (w.scoped) spread += ADS.hipSniper; // snipers are for the scope
  return p.buffs.concussed > m.time ? spread * 3 : spread;
}
const wound = (o: Vec, d: Vec, hit: { part: 0 | 1 | 2; t: number }): Wound => ({ at: add(o, d, hit.t), d, part: hit.part });

function fire(m: Match, p: Player, w: Weapon | null, boxes: Box[]) {
  const now = m.time;
  if (p.reloadUntil) p.burstLeft = 0; // a reload ends a burst
  if (now < p.nextFire || p.reloadUntil) return;
  const o = m.seen?.eye(p) ?? eyeOf(p);
  const practice = m.phase === "buy"; // test shots: same recoil and spread, but free and harmless
  if (!w) { // knife
    p.nextFire = now + 1 / KNIFE.rate; p.safeUntil = 0;
    const d = dirFrom(p.yaw, p.pitch);
    const hit = practice ? null : hitPlayers(m, p, o, d, KNIFE.range);
    if (hit) damage(m, hit.target, KNIFE.damage[hit.part]!, p, "knife", hit.part === 0, wound(o, d, hit));
    m.events.push({ t: "shot", id: p.id, weapon: "knife", from: o, to: add(o, d, KNIFE.range), hit: !!hit });
    return;
  }
  const a = p.ammo[w.id]!;
  if (a.mag <= 0) { p.burstLeft = 0; if (!p.prevFire) startReload(m, p, w); return; }
  // Burst guns: the trigger starts a burst of w.burst shots at the fire rate, which runs out on its own; holding it
  // repeats bursts 0.25 s apart. Other semi-autos: one shot per click.
  if (w.burst) { if (p.burstLeft <= 0) p.burstLeft = w.burst; }
  else if (!w.auto && p.prevFire) return;
  if (now - p.lastShot > 0.35) p.spray = 0;
  const spread = spreadOf(m, p, w);
  if (!practice) { a.mag--; p.shots++; }
  p.safeUntil = 0;
  p.nextFire = now + 1 / (w.rate * (p.buffs.furnace > now ? 1.15 : 1));
  if (w.burst && --p.burstLeft <= 0) { p.burstLeft = 0; p.nextFire = now + 0.25; }
  p.lastShot = now;
  // The bullet goes where the view (and its crosshair) points now; its kick then moves the view for the next one.
  const rp = p.recoilP, ry = p.recoilY;
  p.spray++;
  [p.recoilP, p.recoilY] = recoilOf(w, p.spray);
  let landed = false; // hits count once per trigger pull (like shots), not per pellet: accuracy can't pass 100%
  for (let i = 0; i < (w.pellets ?? 1); i++) {
    const ang = rand(m) * Math.PI * 2, r = Math.sqrt(rand(m)) * spread;
    const d = dirFrom(p.yaw + ry + Math.cos(ang) * r, p.pitch + rp + Math.sin(ang) * r);
    const ray = traceBullet(boxes, o, d, w, m.seen);
    const hit = practice ? null : hitPlayers(m, p, o, d, ray.stop);
    if (hit) {
      const dmg = w.damage[hit.part]! * (hit.t > w.falloff[0] ? w.falloff[1] : 1) * ray.through(hit.t);
      damage(m, hit.target, dmg, p, w.id, hit.part === 0, wound(o, d, hit));
      landed = true;
    }
    if (!practice && !m.predict && ray.first?.box.kind === "ability" && (!hit || hit.t > ray.first.t)) {
      const e = m.effects.find((x) => x.box === ray.first!.box);
      if (e && e.hp !== undefined && e.hp > 0) { e.hp -= w.damage[1]; if (e.hp <= 0) breakDevice(m, e); }
    }
    if (!practice) shootDevices(m, p, o, d, hit ? hit.t : ray.stop, w.damage[1]);
    m.events.push({ t: "shot", id: p.id, weapon: w.id, from: o, to: add(o, d, hit ? hit.t : ray.stop), hit: !!hit });
  }
  if (landed) p.hits++;
  if (a.mag === 0) startReload(m, p, w);
}

/** How well each gun class shoots through cover: damage × PENETRATION ^ hardness for every box crossed. */
export const PENETRATION: Record<Weapon["cls"], number> = { Sidearm: 0.3, SMG: 0.3, Shotgun: 0.15, Rifle: 0.5, Heavy: 0.7, Sniper: 0.7 };
const HARDNESS: Record<Box["kind"], number> = { ability: 1, low: 1.5, high: 2, wall: Infinity }; // 5 m walls stop everything
const MIN_PEN = 0.15; // weaker than this and the bullet stops inside the cover

/** How far along a ray a box stops it (or Infinity): cover by what is drawn there, when there is a screen. */
function coverAt(b: Box, o: Vec, d: Vec, seen?: Seen) {
  const t = rayBox(o, d, b);
  return seen && t < Infinity && (b.kind === "low" || b.kind === "high") ? seen.cover(b, o, d, t) ?? Infinity : t;
}

/** A bullet's path: where it stops, the first box it meets, and the damage share left at distance t. */
export function traceBullet(boxes: Box[], o: Vec, d: Vec, w: Weapon, seen?: Seen) {
  const pen = PENETRATION[w.cls];
  const crossed: { t: number; box: Box }[] = [];
  for (const box of boxes) { const t = coverAt(box, o, d, seen); if (t < w.range) crossed.push({ t, box }); }
  crossed.sort((a, b) => a.t - b.t);
  // the floor stops everything (aimed down through low cover, a bullet ran on underground to its full range)
  let mult = 1, stop = d.y < -1e-6 ? Math.min(w.range, -o.y / d.y) : w.range;
  const steps: [number, number][] = []; // [distance, share left after it]
  for (const c of crossed) {
    mult *= pen ** HARDNESS[c.box.kind];
    if (mult < MIN_PEN) { stop = c.t; break; }
    steps.push([c.t, mult]);
  }
  const through = (t: number) => { let k = 1; for (const [st, sm] of steps) if (st < t) k = sm; return k; };
  return { stop, first: crossed[0] ?? null, through };
}

/** Nearest enemy hit along a ray before maxT: the body as drawn when there is a screen, else the stance's capsules. */
export function hitPlayers(m: Match, shooter: Player, o: Vec, d: Vec, maxT: number) {
  let best: { target: Player; part: 0 | 1 | 2; t: number } | null = null;
  for (const q of m.players) {
    if (!q.alive || !foes(m, q, shooter)) continue;
    const near: number = best?.t ?? maxT, drawn = m.seen?.hit(q, o, d, near);
    const hit = drawn === undefined ? hitPose(q, o, d, near) : drawn;
    if (hit) best = { target: q, part: hit.part, t: hit.t };
  }
  return best;
}

/** The ray against `q`'s capsules, turned the way it faces. */
export function hitPose(q: Player, o: Vec, d: Vec, maxT: number): { part: 0 | 1 | 2; t: number } | null {
  const x = o.x - q.pos.x, z = o.z - q.pos.z, along = -(x * d.x + (o.y - q.pos.y - 0.9) * d.y + z * d.z);
  if (Math.hypot(x + d.x * along, o.y - q.pos.y - 0.9 + d.y * along, z + d.z * along) > 1.3) return null; // nowhere near
  const s = Math.sin(q.yaw), c = Math.cos(q.yaw), P = poseOf(q), u = 100 / sizeOf(q); // metres → the poses' cm
  const O = { x: (x * c - z * s) * u, y: (o.y - q.pos.y) * u, z: (-x * s - z * c) * u }, D = { x: d.x * c - d.z * s, y: d.y, z: -d.x * s - d.z * c };
  const joint = (i: number): Vec => ({ x: P[i * 3]!, y: P[i * 3 + 1]!, z: P[i * 3 + 2]! });
  const head = joint(0); head.y += 11; head.z += 3;
  let best: { part: 0 | 1 | 2; t: number } | null = null, near = maxT * u;
  const take = (part: 0 | 1 | 2, t: number) => { if (t < near) { near = t; best = { part, t: t / u }; } };
  take(0, raySphere(O, D, head, 13));
  for (const [part, a, b, r] of LIMBS) take(part, rayCapsule(O, D, joint(a), joint(b), r));
  return best;
}

/** Distance along the unit ray to a capsule a-b of radius r, or Infinity. */
function rayCapsule(o: Vec, d: Vec, a: Vec, b: Vec, r: number) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, ox = o.x - a.x, oy = o.y - a.y, oz = o.z - a.z;
  const bb = bx * bx + by * by + bz * bz, bd = bx * d.x + by * d.y + bz * d.z, bo = bx * ox + by * oy + bz * oz;
  const od = ox * d.x + oy * d.y + oz * d.z, oo = ox * ox + oy * oy + oz * oz;
  const A = bb - bd * bd, B = bb * od - bo * bd, C = bb * oo - bo * bo - r * r * bb, h = B * B - A * C;
  if (A > 1e-9 && h >= 0) { const t = (-B - Math.sqrt(h)) / A, y = bo + t * bd; if (y > 0 && y < bb && t >= 0) return t; }
  return Math.min(raySphere(o, d, a, r), raySphere(o, d, b, r));
}

export function damage(m: Match, target: Player, amount: number, by: Player | null, weapon: string, head: boolean, wound?: Wound) {
  if (!target.alive || m.predict || target.safeUntil > m.time) return;
  if (target.buffs.exposed > m.time) amount *= EXPOSED; // Moth: +25 % damage taken
  let d = amount;
  if (target.buffs.overshield > 0) { const s = Math.min(target.buffs.overshield, d); target.buffs.overshield -= s; d -= s; }
  const absorb = Math.min(target.armor, d * 0.5);
  target.armor -= absorb; d -= absorb;
  target.hp -= d;
  if (by) { by.damage += amount; if (by.id !== target.id && !target.damagers.includes(by.id)) target.damagers.push(by.id); }
  if (by && foes(m, by, target)) report(by, target, amount + Math.min(0, target.hp), target.hp <= 0, weapon, head);
  if (by && (WEAPONS[weapon] || weapon === "knife")) target.buffs.slow = Math.max(target.buffs.slow, m.time + TAG_SLOW); // tagged: shots slow you
  m.events.push({ t: "hit", id: target.id, by: by?.id ?? null, dmg: Math.round(amount), head, ...(wound && { wound }) });
  if (target.hp > 0) return;
  if (m.charge.defuser === target.id) stopDefuse(m, target);
  target.hp = 0; target.alive = false; target.deaths++; target.acting = false; target.plant = 0; target.defuse = 0;
  cancelCast(m, target); target.special = null; target.thornM = 0;
  addUlt(target, 1);
  if (by && by !== target) target.killedBy = { id: by.id, weapon, hp: Math.ceil(by.hp) };
  target.diedAt = m.time;
  if (!freeMode(m)) dropWeapon(m, target);
  if (by && foes(m, by, target)) {
    by.kills++;
    if (m.mode === "teamdm") m.score[by.team]++;
    if (head) by.headshots++;
    by.funds = Math.min(ECONOMY.cap, by.funds + ECONOMY.kill);
    addUlt(by, 1);
    // Furnace refill, only for a living killer (a dead owner's firepot kill would leave a dead body at 100 hp)
    if (by.alive && by.buffs.furnace > m.time) { by.hp = 100; by.buffs.furnace += 4; const w = currentWeapon(by); if (w) by.ammo[w.id]!.mag = w.mag; }
    // Talon Fan: a kill refills the blades. Tailwind: two kills while it recharges make it ready.
    if (by.alive && by.special?.kind === "talons") { by.special.left = TALONS.blades; m.events.push({ t: "recharge", id: by.id, key: "X" }); }
    if (heroById(by.hero).abilities.E.kind === "dash" && by.charges.E === 0 && ++by.dashKills >= 2) {
      by.charges.E = 1; by.eReadyAt = 0; by.dashKills = 0;
      m.events.push({ t: "recharge", id: by.id, key: "E" });
    }
  }
  for (const id of target.damagers) if (id !== by?.id) { const a = playerById(m, id); if (a) a.assists++; }
  if (m.charge.state === "carried" && m.charge.carrier === target.id) { m.charge.state = "dropped"; m.charge.carrier = null; m.charge.pos = copy(target.pos); } // falls to the floor in updateCharge
  m.events.push({ t: "kill", killer: by?.id ?? null, victim: target.id, weapon, head });
}

// ---------- abilities ----------

/** Where a thrown effect is at `now`: from → pos along its arc / via curve / bounce; e.pos once landed. Pure, writes `out`. */
export function flightAt(e: Effect, now: number, out: Vec): Vec {
  const from = e.from, t0 = e.thrown;
  if (!from || t0 === undefined || now >= e.start || e.start <= t0) { out.x = e.pos.x; out.y = e.pos.y; out.z = e.pos.z; return out; }
  const s = clamp((now - t0) / (e.start - t0), 0, 1), to = e.pos, arc = e.arc ?? 0;
  if (e.via) {
    const a = (1 - s) * (1 - s), b = 2 * s * (1 - s), c = s * s, v = e.via;
    out.x = a * from.x + b * v.x + c * to.x; out.y = a * from.y + b * v.y + c * to.y; out.z = a * from.z + b * v.z + c * to.z;
    return out;
  }
  if (e.bounce) { // first hop to B (80 % of the way, on the floor) over 65 % of the time, then a small hop to pos
    const bx = from.x + (to.x - from.x) * 0.8, bz = from.z + (to.z - from.z) * 0.8, by = to.y;
    if (s < 0.65) {
      const u = s / 0.65;
      out.x = from.x + (bx - from.x) * u; out.z = from.z + (bz - from.z) * u; out.y = from.y + (by - from.y) * u + arc * 4 * u * (1 - u);
    } else {
      const u = (s - 0.65) / 0.35;
      out.x = bx + (to.x - bx) * u; out.z = bz + (to.z - bz) * u; out.y = by + (to.y - by) * u + arc * 0.25 * 4 * u * (1 - u);
    }
    return out;
  }
  out.x = from.x + (to.x - from.x) * s; out.z = from.z + (to.z - from.z) * s;
  out.y = from.y + (to.y - from.y) * s + arc * 4 * s * (1 - s);
  return out;
}

/** How far along a ray from o the floor (y = 0) is; Infinity when the ray doesn't go down. */
const floorT = (o: Vec, d: Vec) => (d.y < -1e-6 ? -o.y / d.y : Infinity);

/** The spot under the crosshair: where the aim ray meets the floor, or 0.4 m short of the first box, up to range
 *  (past range: the floor or cover top under the ray's end). */
export function aimPoint(m: Match, p: Player, range: number, boxes: Box[]): Vec {
  if (range <= 0) return copy(p.pos);
  const o = eyeOf(p), d = dirFrom(p.yaw, p.pitch);
  // the floor isn't a box: without it, aiming down at a spot 4 m away put the cast out at the full range, underground
  const t = Math.min(nearestBox(o, d, boxes, range).t - 0.4, floorT(o, d), range - 0.4);
  const pt = add(o, d, Math.max(0.5, t));
  // the floor or cover top under the point (map boxes only: ability walls expire and would leave it floating)
  return { x: pt.x, y: groundBelow(m.map.boxes, pt.x, pt.z, Math.max(0, pt.y)), z: pt.z };
}

export const DASH = { speed: 35, time: 0.2 } as const;
export const TICK_EPS = 1e-6;
export const LAUNCH_SPEED = 9.5;
export const LAUNCH_CEIL = 4.9; // highest the feet get on an Updraft (walls are 5 m)
export const TALONS = { damage: [150, 55, 45] as [number, number, number], every: 0.35, blades: 5, time: 15 } as const;
export const LANCE = { beams: 3, every: 0.8, warn: 0.6, show: 0.35, width: 0.45, length: 60, time: 6 } as const;
/** arm: seconds from landing until it unfolds, goes amber → red and starts looking (no detection or fire before). */
export const TURRET = { halfArc: (50 * Math.PI) / 180, lock: 0.5, every: 0.2, spread: 0.06, place: 5, hp: 150, life: 120, arm: 1.5 } as const;
/** Stoke: run speed ×1.2, reloads and swaps ×0.7 time. */
export const STOKE_RUN = 1.2;
/** Sunstroke: the burst also scorches for this much (and Dazes). */
export const SUNSTROKE = { damage: 15 } as const;
export const CLUSTER = { fuse: 0.5, bomblets: 0.4, edge: 15, out: 1.5, small: 25, smallR: 1.5 } as const;
export const MOTH_PLACE = 6;
export const EXPOSED = 1.25;
const BUY_REFUSED = new Set<AbilityKind>(["moth", "concuss", "reveal"]);
const SELF_KINDS = new Set<AbilityKind>(["launch", "dash", "talons", "haste", "furnace", "lance", "shield", "heal", "shift", "revive", "trap"]);

/** Where the cast hand is at release: the left hand (the right keeps the gun), left of and a little below the eye, ahead. */
export function handOf(p: Player): Vec {
  const e = eyeOf(p), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  return { x: e.x - Math.cos(p.yaw) * 0.15 + fx * 0.35, y: e.y - 0.1, z: e.z + Math.sin(p.yaw) * 0.15 + fz * 0.35 };
}

/** The ally the ray from the eye passes nearest (chest sphere, line of sight), else yourself. */
export function aimedAlly(m: Match, p: Player, range: number, boxes: Box[]): Player {
  const o = eyeOf(p), d = dirFrom(p.yaw, p.pitch);
  let best: Player = p, bt = range;
  for (const q of m.players) {
    if (q === p || !q.alive || q.team !== p.team || q.dummy) continue;
    const t = raySphere(o, d, chestOf(q), 0.5);
    if (t < bt && los(m, o, chestOf(q), boxes)) { bt = t; best = q; }
  }
  return best;
}

/** Second Spring: the nearest dead teammate within range, in front of you (or right at your feet). */
export function reviveBody(m: Match, p: Player, range: number): Player | null {
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  let best: Player | null = null, bd = range;
  for (const q of m.players) {
    if (q === p || q.alive || q.team !== p.team || q.dummy) continue;
    const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = Math.hypot(dx, dz);
    if (d > bd || (d > 1 && (dx * fx + dz * fz) / d < 0)) continue;
    bd = d; best = q;
  }
  return best;
}

/** A standing body fits here: no box overlaps it and it isn't on a wall top. */
export function bodyFits(m: Match, at: Vec, boxes: Box[], h: number = MOVE.height): boolean {
  if (cellAt(m.map, at.x, at.z) === "#") return false;
  const r = MOVE.radius;
  for (const b of boxes) {
    if (at.x + r > b.min[0] && at.x - r < b.max[0] && at.z + r > b.min[2] && at.z - r < b.max[2] && at.y + h > b.min[1] + 1e-6 && at.y < b.max[1] - 1e-6) return false;
  }
  return true;
}

/** Tide Shift: the aim point up to range, stepped back along the aim in 0.5 m steps until the body fits. */
export function shiftTarget(m: Match, p: Player, range: number, boxes: Box[]): Vec | null {
  const o = eyeOf(p), d = dirFrom(p.yaw, p.pitch);
  const t0 = Math.min(nearestBox(o, d, boxes, range).t, floorT(o, d), range) - 0.4;
  for (let t = t0; t >= 0.5; t -= 0.5) {
    const x = o.x + d.x * t, z = o.z + d.z * t;
    const at = { x, y: groundBelow(m.map.boxes, x, z, Math.max(0, o.y + d.y * t)), z };
    if (bodyFits(m, at, boxes)) return at;
  }
  return null;
}

const NORMALS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const wireO: Vec = { x: 0, y: 0, z: 0 }, wireD: Vec = { x: 0, y: 0, z: 0 };
/** Rivet: from an anchor 0.05 m off a box face (wire height 0.35), the far anchor on the facing box within 10 m. */
function wireFrom(boxes: Box[], a: Vec, span: number): Vec | null {
  wireO.x = a.x; wireO.y = a.y; wireO.z = a.z; wireD.y = 0;
  for (const [nx, nz] of NORMALS) { // the face behind the anchor gives the normal
    wireD.x = -nx; wireD.z = -nz;
    if (nearestBox(wireO, wireD, boxes, 0.1).t >= 0.1) continue;
    wireD.x = nx; wireD.z = nz;
    const t = nearestBox(wireO, wireD, boxes, span).t;
    if (t >= span || t < 0.5) return null;
    return { x: a.x + nx * (t - 0.05), y: a.y, z: a.z + nz * (t - 0.05) };
  }
  return null;
}
/** Rivet anchors: a box face the aim hits within range, and the box facing it within span. */
export function rivetAnchors(m: Match, p: Player, range: number, span: number, boxes: Box[]): { a: Vec; b: Vec } | null {
  const o = eyeOf(p), d = dirFrom(p.yaw, p.pitch);
  const hit = nearestBox(o, d, boxes, range);
  const box = hit.box;
  if (!box) return null;
  const px = o.x + d.x * hit.t, py = o.y + d.y * hit.t, pz = o.z + d.z * hit.t;
  // the face the hit point is on: the nearest side; the top face doesn't take a wire
  const faces: [number, number, number][] = [[Math.abs(px - box.min[0]), -1, 0], [Math.abs(px - box.max[0]), 1, 0], [Math.abs(pz - box.min[2]), 0, -1], [Math.abs(pz - box.max[2]), 0, 1]];
  let f = faces[0]!;
  for (const g of faces) if (g[0] < f[0]) f = g;
  if (Math.abs(py - box.max[1]) < f[0]) return null;
  const a = { x: px + f[1] * 0.05, y: 0.35, z: pz + f[2] * 0.05 };
  const b = wireFrom(boxes, a, span);
  return b ? { a, b } : null;
}

/** Sunstroke: the aim point up to range, passing through the first box (stops 0.4 m short of a second), and where the
 *  aim meets the floor (the floor isn't a box: without it, aiming at the ground 5 m out put the burst 15 m away). */
export function sunstrokePoint(m: Match, p: Player, range: number, boxes: Box[]): Vec {
  const o = eyeOf(p), d = dirFrom(p.yaw, p.pitch);
  const first = nearestBox(o, d, boxes, range), tf = floorT(o, d);
  let t = Math.min(range, tf);
  if (first.box && first.t < tf) {
    const b = first.box;
    let t1 = Infinity; // where the ray leaves the first box
    for (const [oo, dd, lo, hi] of [[o.x, d.x, b.min[0], b.max[0]], [o.y, d.y, b.min[1], b.max[1]], [o.z, d.z, b.min[2], b.max[2]]] as const) {
      if (Math.abs(dd) < 1e-12) continue;
      t1 = Math.min(t1, Math.max((lo - oo) / dd, (hi - oo) / dd));
    }
    if (t1 < range) {
      const past = add(o, d, t1 + 0.01);
      const rest = range - t1 - 0.01, second = nearestBox(past, d, boxes, rest).t;
      t = second >= rest ? range : Math.max(t1 + 0.05, t1 + 0.01 + second - 0.4); // 0.4 m short of a second box
      t = Math.max(t1 + 0.05, Math.min(t, tf)); // on the far side, down where the aim meets the floor
    }
  }
  const pt = add(o, d, t);
  return { x: pt.x, y: groundBelow(m.map.boxes, pt.x, pt.z, Math.max(0, pt.y)), z: pt.z };
}

/** Lantern: sticks 0.1 m short of what the aim ray hits first (a box or the floor) within range. */
export function lanternPoint(m: Match, p: Player, range: number, boxes: Box[]): Vec {
  const o = eyeOf(p), d = dirFrom(p.yaw, p.pitch);
  const tf = d.y < -1e-6 ? -o.y / d.y : Infinity;
  const t = Math.min(nearestBox(o, d, boxes, range).t, tf, range);
  if (t >= range) { const pt = add(o, d, range); return { x: pt.x, y: groundBelow(m.map.boxes, pt.x, pt.z, Math.max(0, pt.y)) + 0.1, z: pt.z }; }
  const pt = add(o, d, Math.max(0.3, t - 0.1));
  pt.y = Math.max(0.05, pt.y);
  return pt;
}

/** Glint: 9 m forward (or 0.4 m short of a box), then 3.5 m toward the strafe side (clipped short of a box); the
 *  forward point bends the curve. Pop height = eye. */
export function glintPath(p: Player, mx: number, boxes: Box[]): { pos: Vec; via: Vec } {
  const o = eyeOf(p), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  const fwd = { x: fx, y: 0, z: fz };
  const t1 = Math.max(0.5, Math.min(9, nearestBox(o, fwd, boxes, 9).t - 0.4));
  const f = { x: o.x + fx * t1, y: o.y, z: o.z + fz * t1 };
  const side = mx > 0.1 ? 1 : mx < -0.1 ? -1 : 0;
  if (!side) return { pos: f, via: { x: (o.x + f.x) / 2, y: o.y, z: (o.z + f.z) / 2 } };
  const r = { x: Math.cos(p.yaw) * side, y: 0, z: -Math.sin(p.yaw) * side };
  const t2 = Math.max(0, Math.min(3.5, nearestBox(f, r, boxes, 3.5).t - 0.4));
  return { pos: { x: f.x + r.x * t2, y: o.y, z: f.z + r.z * t2 }, via: f };
}

/** Where a cast lands (as aimed now): placed / thrown kinds; self kinds give the caster's feet. */
export function castPoint(m: Match, p: Player, kind: AbilityKind, range: number, boxes: Box[], mx: number): { pos: Vec; via?: Vec } {
  let r: { pos: Vec; via?: Vec };
  switch (kind) {
    case "flash": r = glintPath(p, mx, boxes); break;
    case "moth": { const at = aimPoint(m, p, MOTH_PLACE, boxes); at.y += 0.3; r = { pos: at }; break; }
    case "turret": r = { pos: aimPoint(m, p, TURRET.place, boxes) }; break;
    case "concuss": r = { pos: sunstrokePoint(m, p, range, boxes) }; break;
    case "reveal": r = { pos: lanternPoint(m, p, range, boxes) }; break;
    default: r = { pos: SELF_KINDS.has(kind) ? copy(p.pos) : aimPoint(m, p, range, boxes) };
  }
  if (m.phase === "buy" && !SELF_KINDS.has(kind)) { // placed effects (walls too: the box follows pos) stay inside your spawn
    const z = m.map.spawnZone[sideOf(m, p.team)];
    for (const v of r.via ? [r.pos, r.via] : [r.pos]) { v.x = clamp(v.x, z.x0 + 0.5, z.x1 - 0.5); v.z = clamp(v.z, z.z0 + 0.5, z.z1 - 0.5); }
  }
  return r;
}

/** What an aimed placement would put down: where, which way, its ring (radius) or its box. ok = false: refused there. */
export interface Placement { kind: AbilityKind; pos: Vec; yaw: number; radius: number; box?: Box; ok: boolean }
const PLACED = new Set<AbilityKind>(["wall", "smoke", "turret", "detain", "shift", "trap", "concuss"]);
const WALL = { thick: 0.4, height: 3 } as const;

/**
 * What a cast of `key` would place if pressed right now, or null for abilities that aren't aimed placements. The aim
 * preview draws this and useAbility() locks it in at the press, so the ghost and the result can't disagree.
 * `turn`: quarter turns asked for while aiming (right click); only a Forge Wall turns (odd: along your view instead of across).
 */
export function placementOf(m: Match, p: Player, key: AbilityKey, boxes: Box[] = solids(m), turn = 0): Placement | null {
  const ab = heroById(p.hero).abilities[key], kind = ab?.kind;
  if (!ab || !PLACED.has(kind)) return null;
  const range = ab.range ?? 0;
  if (kind === "trap") { // a wire between two facing box faces (axis-aligned): drawn as a thin box
    const w = rivetAnchors(m, p, range, ab.radius ?? 10, boxes), zone = m.map.spawnZone[sideOf(m, p.team)];
    if (!w) return { kind, pos: aimPoint(m, p, range, boxes), yaw: p.yaw, radius: 0.3, ok: false };
    const { a, b } = w, r = 0.05;
    const box: Box = { min: [Math.min(a.x, b.x) - r, a.y - r, Math.min(a.z, b.z) - r], max: [Math.max(a.x, b.x) + r, a.y + r, Math.max(a.z, b.z) + r], kind: "ability" };
    return { kind, pos: a, yaw: p.yaw, radius: 0.2, box, ok: m.phase !== "buy" || (inRect(zone, a.x, a.z) && inRect(zone, b.x, b.z)) };
  }
  if (kind === "shift") {
    const at = shiftTarget(m, p, range, boxes);
    return { kind, pos: at ?? aimPoint(m, p, range, boxes), yaw: p.yaw, radius: 1, ok: !!at };
  }
  const pos = castPoint(m, p, kind, range, boxes, 0).pos;
  if (kind !== "wall") return { kind, pos, yaw: p.yaw, radius: kind === "turret" ? 0.5 : ab.radius ?? 0, ok: true };
  // Forge Wall: across your line of sight, centred on the aim point. Boxes are axis-aligned, so it squares to the
  // nearer axis. It stands on the floor and tops out 3 m above what you aimed at (a crate top doesn't swallow it).
  const turned = Math.abs(Math.round(fin(turn, 0))) % 2 === 1;
  const alongZ = (Math.abs(Math.sin(p.yaw)) > Math.abs(Math.cos(p.yaw))) !== turned; // facing ±x: it spans z (turned: the other way)
  const yaw = (alongZ !== turned ? Math.sign(Math.sin(p.yaw)) * (Math.PI / 2) : Math.cos(p.yaw) > 0 ? 0 : Math.PI) + (turned ? Math.PI / 2 : 0);
  const half = (ab.amount ?? 6) / 2, t = WALL.thick / 2, hx = alongZ ? t : half, hz = alongZ ? half : t;
  const box: Box = { min: [pos.x - hx, 0, pos.z - hz], max: [pos.x + hx, pos.y + WALL.height, pos.z + hz], kind: "ability" };
  return { kind, pos: { x: pos.x, y: 0, z: pos.z }, yaw, radius: 0, box, ok: true };
}

function pushEffect(m: Match, p: Player, kind: AbilityKind, pos: Vec, start: number, until: number, extra: Partial<Effect> = {}): Effect {
  const e: Effect = { id: m.nextId++, kind, owner: p.id, team: p.team, pos, radius: 0, start, until, amount: 0, ...extra };
  if (!m.predict) m.effects.push(e); // predicting: the server's copy arrives with the next snapshot
  return e;
}

/** Key press: checks and refusals (nothing spent), then pay, start the windup. */
function useAbility(m: Match, p: Player, key: AbilityKey, boxes: Box[], mx: number, turn = 0) {
  const now = m.time;
  if (!p.alive || m.phase === "end" || m.phase === "over" || m.mode === "deathmatch" || p.cast || p.acting || p.buffs.detained > now || p.buffs.dash > now) return;
  // only C/Q/E/X (inputs are untrusted; "constructor" is a key of any object): one bad key must not throw out of step()
  if (key !== "C" && key !== "Q" && key !== "E" && key !== "X") return;
  const ab = heroById(p.hero).abilities[key], kind = ab.kind;
  if (kind === "launch" && !p.onGround) return; // Updraft pushes off the ground: no second one in the air
  const refuse = (why?: "buy" | "noTarget" | "noSurface") => { m.events.push({ t: "refused", id: p.id, key, why }); };
  // Buy phase: no ultimates, and nothing that scouts or hits through the barrier.
  if (m.phase === "buy" && (key === "X" || BUY_REFUSED.has(kind))) return refuse("buy");
  if (key === "X" ? p.ult < (ab.cost ?? 6) : key === "E" ? p.charges.E <= 0 : p.charges[key] <= 0) return;
  let aim: Vec, target: string | null = null;
  const place = placementOf(m, p, key, boxes, turn) ?? undefined; // what the aim preview showed: put down at the release
  if (place) {
    if (!place.ok) return refuse("noSurface"); // Rivet with no facing box (or past your spawn in the buy phase), Tide Shift with no spot
    aim = copy(place.pos);
  } else if (kind === "revive") {
    const body = p.reviveUsed ? null : reviveBody(m, p, ab.range ?? 3);
    if (!body) return refuse("noTarget");
    aim = copy(body.pos); target = body.id;
  } else {
    aim = castPoint(m, p, kind, ab.range ?? 0, boxes, mx).pos;
    if (kind === "shield" || kind === "heal") target = aimedAlly(m, p, ab.range ?? 20, boxes).id;
  }
  if (key === "X") p.ult -= ab.cost ?? 6;
  else if (key === "E") { p.charges.E--; p.eReadyAt = now + (ab.cooldown ?? 35); p.dashKills = 0; }
  else p.charges[key]--;
  const spec = ab.cast, release = now + spec.windup;
  p.cast = { key, kind, start: now, release, end: release + spec.recover, aim, target, released: false, place };
  p.burstLeft = 0;
  // press-time effects: the shade at the Tide Shift target, the pillar over the body
  if (kind === "shift") pushEffect(m, p, "shift", copy(aim), now, release + 0.4, { radius: 1, armAt: release, target: p.id });
  if (kind === "revive") pushEffect(m, p, "revive", copy(aim), now, release + 1, { radius: 1, armAt: release, target, amount: ab.amount ?? 60 });
  m.events.push({ t: "ability", id: p.id, key, kind, pos: copy(aim) });
}

/** Before release: death, a detain or the round ending drops the cast (no refund) and its press-time effect. */
function cancelCast(m: Match, p: Player) {
  const c = p.cast;
  if (!c) return;
  p.cast = null;
  if (c.released) return;
  if (c.kind === "shift" || c.kind === "revive") m.effects = m.effects.filter((e) => !(e.owner === p.id && e.kind === c.kind && e.start === c.start));
  m.events.push({ t: "cast", id: p.id, key: c.key, kind: c.kind, stage: "cancel", pos: copy(c.aim), target: c.target });
}

function detain(m: Match, q: Player, until: number) {
  q.buffs.detained = Math.max(q.buffs.detained, until);
  if (q.cast && !q.cast.released) cancelCast(m, q);
}

/** Release: the first tick at or past cast.release, with this tick's input. Returns true for Updraft (the jump code applies it). */
function releaseCast(m: Match, p: Player, mx: number, mz: number, boxes: Box[]): boolean {
  const c = p.cast!, now = m.time, ab = heroById(p.hero).abilities[c.key], spec = ab.cast, kind = c.kind;
  const R = now, radius = ab.radius ?? 0, amount = ab.amount ?? 0, dur = ab.duration ?? 1;
  c.released = true;
  let launch = false;
  const placed = (): Vec => (c.aim = c.place ? copy(c.place.pos) : castPoint(m, p, kind, ab.range ?? 0, boxes, mx).pos);
  const thrown = (pos: Vec, extra: Partial<Effect>) =>
    pushEffect(m, p, kind, pos, R + (spec.flight ?? 0), R, { radius, amount, from: handOf(p), thrown: R, arc: spec.arc, ...extra });
  switch (kind) {
    case "launch": launch = true; break;
    case "dash": {
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      let x = fx * mz + rx * mx, z = fz * mz + rz * mx;
      const l = Math.hypot(x, z);
      if (l < 1e-3) { x = fx; z = fz; } else { x /= l; z /= l; }
      p.buffs.dash = R + DASH.time; p.buffs.dashX = x; p.buffs.dashZ = z;
      break;
    }
    case "talons": p.special = { kind: "talons", until: R + (ab.duration ?? TALONS.time), left: ab.amount ?? TALONS.blades, next: R }; break;
    case "lance": p.special = { kind: "lance", until: R + (ab.duration ?? LANCE.time), left: LANCE.beams, next: R }; break;
    case "haste": p.buffs.haste = R + dur; break;
    case "furnace": p.buffs.furnace = R + dur; break;
    case "flash": {
      const g = castPoint(m, p, kind, 0, boxes, mx);
      c.aim = g.pos;
      const e = thrown(g.pos, { via: g.via, amount: dur });
      e.popAt = e.start; e.until = e.start + 0.25;
      break;
    }
    case "cluster": {
      const e = thrown(placed(), { bounce: true, yaw: p.yaw });
      e.popAt = R + 1.2; e.armAt = e.popAt + CLUSTER.bomblets; e.until = e.armAt + 0.3;
      break;
    }
    case "fire": { const e = thrown(placed(), {}); e.until = e.start + dur; break; }
    case "slow": { const e = thrown(placed(), {}); e.until = e.start + dur; break; }
    case "pull": { const e = thrown(placed(), {}); e.armAt = e.start + 0.8; e.until = e.armAt + dur; break; }
    case "thorns": { const e = thrown(placed(), {}); e.until = e.start + dur; break; }
    case "smoke": pushEffect(m, p, kind, placed(), R, R + dur, { radius, amount }); break;
    case "moth": { const e = thrown(placed(), { hp: 1, target: null, yaw: p.yaw, radius: ab.range ?? 20, amount: dur }); e.until = e.start + 3; break; }
    case "concuss": pushEffect(m, p, kind, placed(), R, R + 1.3, { radius, amount: dur, armAt: R + 1 }); break;
    case "reveal": { const e = thrown(placed(), { hp: 1, amount: dur }); e.armAt = e.start + 1.6; e.until = e.armAt + 0.5; break; }
    case "turret": {
      for (const o of m.effects) if (o.kind === "turret" && o.owner === p.id && o.until > now) breakDevice(m, o); // one at a time
      const e = thrown(placed(), { yaw: c.place?.yaw ?? p.yaw, hp: TURRET.hp, armAt: 0, target: null, next: 0, radius: ab.range ?? 25 });
      e.popAt = e.start + TURRET.arm; e.until = R + TURRET.life;
      break;
    }
    case "wall": {
      const pl = c.place ?? placementOf(m, p, c.key, boxes)!;
      c.aim = copy(pl.pos);
      pushEffect(m, p, kind, copy(pl.pos), R + 0.3, R + 0.3 + dur, { box: pl.box, hp: 600, yaw: pl.yaw, amount }); // the box is solid from start (solids())
      break;
    }
    case "detain": { const e = thrown(placed(), { hp: 200, amount: dur }); e.armAt = e.start + 4; e.until = e.armAt + 0.6; break; }
    case "trap": {
      const b = wireFrom(boxes, c.aim, ab.radius ?? 10) ?? copy(c.aim);
      pushEffect(m, p, kind, copy(c.aim), R, R + 120, { to: b, hp: 20, radius: 0.2, amount: dur, target: null });
      break;
    }
    case "shield": case "heal": {
      const t = aimedAlly(m, p, ab.range ?? 20, boxes);
      c.target = t.id;
      if (kind === "shield") { t.buffs.overshield = amount; t.buffs.overshieldUntil = R + dur; }
      else { const a = t === p ? amount / 2 : amount; t.buffs.healRate = a / dur; t.buffs.healUntil = R + dur; }
      break;
    }
    case "shift": {
      const e = m.effects.find((x) => x.kind === "shift" && x.owner === p.id && x.start === c.start);
      if (e && bodyFits(m, e.pos, boxes)) { p.pos = copy(e.pos); p.vel = { x: 0, y: 0, z: 0 }; p.onGround = true; p.crouching = false; }
      if (e) m.events.push({ t: "burst", eid: e.id, kind, pos: copy(p.pos), radius: e.radius });
      break;
    }
    case "revive": {
      const body = playerById(m, c.target), e = m.effects.find((x) => x.kind === "revive" && x.owner === p.id && x.start === c.start);
      if (body && !body.alive) { revive(m, body, amount || 60); p.reviveUsed = true; }
      if (e) m.events.push({ t: "burst", eid: e.id, kind, pos: copy(e.pos), radius: e.radius, target: c.target ?? undefined });
      break;
    }
  }
  m.events.push({ t: "cast", id: p.id, key: c.key, kind, stage: "release", pos: copy(c.aim), target: c.target });
  return launch;
}

/** Second Spring: the body stands up where it lies, with its guns (the dropped primary comes back off the floor). */
function revive(m: Match, q: Player, hp: number) {
  for (let i = m.drops.length - 1; i >= 0; i--) {
    const d = m.drops[i]!;
    if (d.by !== q.id) continue;
    const w = WEAPONS[d.weapon];
    const slot = w?.slot === "primary" ? !q.primary : q.sidearm === "pip"; // a slot the death emptied
    if (w && slot) { if (w.slot === "primary") q.primary = d.weapon; else q.sidearm = d.weapon; q.ammo[d.weapon] = { mag: d.mag, reserve: d.reserve }; m.drops.splice(i, 1); }
  }
  q.alive = true; q.hp = hp; q.armor = 0; q.buffs = noBuffs(); q.vel = { x: 0, y: 0, z: 0 }; q.crouching = false;
  q.cast = null; q.special = null; q.thornM = 0; q.reloadUntil = 0; q.burstLeft = 0; q.spray = 0; q.damagers = [];
  q.slot = q.primary ? "primary" : "sidearm";
  m.events.push({ t: "respawn", id: q.id });
}

/** A special replaces the gun: fire throws a blade (Talon Fan) or calls a beam (Solar Lance). */
function fireSpecial(m: Match, p: Player, boxes: Box[]) {
  const s = p.special!, now = m.time;
  if (now < s.next - TICK_EPS || s.left <= 0) return;
  const o = m.seen?.eye(p) ?? eyeOf(p);
  if (s.kind === "talons") {
    const moving = clamp(Math.hypot(p.vel.x, p.vel.z) / MOVE.run, 0, 1);
    const spread = (moving > 0.1 ? 0.02 * moving : 0) + (p.onGround ? 0 : 0.03);
    const ang = rand(m) * Math.PI * 2, r = spread ? Math.sqrt(rand(m)) * spread : 0;
    const d = dirFrom(p.yaw + Math.cos(ang) * r, p.pitch + Math.sin(ang) * r);
    const stop = boxes.reduce((t, b) => Math.min(t, coverAt(b, o, d, m.seen)), 80);
    s.left--; s.next = now + TALONS.every;
    const hit = hitPlayers(m, p, o, d, stop);
    shootDevices(m, p, o, d, hit ? hit.t : stop, TALONS.damage[1]);
    m.events.push({ t: "shot", id: p.id, weapon: "talons", from: o, to: add(o, d, hit ? hit.t : stop), hit: !!hit });
    p.shots++;
    if (hit) { p.hits++; damage(m, hit.target, TALONS.damage[hit.part], p, "talons", hit.part === 0, wound(o, d, hit)); }
    return;
  }
  const d = dirFrom(p.yaw, p.pitch);
  s.left--; s.next = now + LANCE.every;
  pushEffect(m, p, "lance", o, now, now + LANCE.warn + LANCE.show, { to: add(o, d, LANCE.length), armAt: now + LANCE.warn, amount: heroById(p.hero).abilities.X.amount ?? 75, radius: LANCE.width });
}

/** Placed things with hit points that bullets, blasts, fire and beams can break (an ability wall has its own hp rules). */
const DEVICES = new Set<AbilityKind>(["turret", "trap", "moth", "reveal", "detain"]);
/** Area damage to the other team's devices within r of c (2D, within 3 m up or down): blasts, fire, Sunstroke. */
function hurtDevices(m: Match, team: Team, c: Vec, r: number, dmg: number) {
  if (m.predict) return;
  for (const d of m.effects) {
    if (d.team === team || !DEVICES.has(d.kind) || d.hp === undefined || d.hp <= 0 || d.done || m.time < d.start) continue;
    if (dist2d(d.pos, c) > r || Math.abs(d.pos.y - c.y) > 3) continue;
    d.hp -= dmg;
    if (d.hp <= 0) breakDevice(m, d);
  }
}

/** Device shot out: broken event, gone at the end of this tick. */
function breakDevice(m: Match, e: Effect) {
  if (m.predict) return;
  e.hp = 0; e.until = m.time;
  m.events.push({ t: "broken", eid: e.id, kind: e.kind, pos: copy(e.pos) });
}

const devC: Vec = { x: 0, y: 0, z: 0 };
const sphereAt = (o: Vec, d: Vec, x: number, y: number, z: number, r: number) => { devC.x = x; devC.y = y; devC.z = z; return raySphere(o, d, devC, r); };
/** Bullets and blades hit enemy devices on their way (moth, lantern, rivet heads, turret, lockdown anvil). */
function shootDevices(m: Match, p: Player, o: Vec, d: Vec, maxT: number, dmg: number) {
  if (m.predict) return;
  for (const e of m.effects) {
    if (e.hp === undefined || e.box || e.hp <= 0 || e.done || m.time < e.start || e.team === p.team) continue;
    const q = e.pos;
    let t = Infinity;
    if (e.kind === "moth") t = sphereAt(o, d, q.x, q.y, q.z, 0.25);
    else if (e.kind === "reveal") t = sphereAt(o, d, q.x, q.y, q.z, 0.2);
    else if (e.kind === "trap") t = Math.min(sphereAt(o, d, q.x, q.y, q.z, 0.2), e.to ? sphereAt(o, d, e.to.x, e.to.y, e.to.z, 0.2) : Infinity);
    else if (e.kind === "turret") t = sphereAt(o, d, q.x, q.y + 0.4, q.z, 0.45);
    else if (e.kind === "detain") t = sphereAt(o, d, q.x, q.y + 0.3, q.z, 0.4);
    if (t < maxT) { e.hp -= dmg; if (e.hp <= 0) breakDevice(m, e); }
  }
}

/** Area effects spread over the floor: around low cover and a Bulwark, never through a wall, a tall ability wall
 *  or high cover. A level ray at AREA_Y (over 1.1 m cover, under 2.5 m) from the centre to the body, skipping a box
 *  the centre sits in. Reveals don't use this: they see through walls on purpose. */
const AREA_Y = 1.6;
const areaO: Vec = { x: 0, y: 0, z: 0 }, areaD: Vec = { x: 0, y: 0, z: 0 };
export function areaReaches(c: Vec, q: Player, boxes: Box[]): boolean {
  areaO.x = c.x; areaO.y = c.y + AREA_Y; areaO.z = c.z;
  const dx = q.pos.x - c.x, dy = q.pos.y - c.y, dz = q.pos.z - c.z, len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  areaD.x = dx / len; areaD.y = dy / len; areaD.z = dz / len;
  for (const b of boxes) {
    const o = areaO;
    if (o.x > b.min[0] && o.x < b.max[0] && o.y > b.min[1] && o.y < b.max[1] && o.z > b.min[2] && o.z < b.max[2]) continue;
    if (rayBox(o, areaD, b) < len) return false;
  }
  return true;
}

const pullV: Vec = { x: 0, y: 0, z: 0 }, turretO: Vec = { x: 0, y: 0, z: 0 }, bombC: Vec = { x: 0, y: 0, z: 0 };
const segDist = (a: Vec, b: Vec, q: Player) => { // 2D distance from the body axis to a segment, plus the beam height there
  const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
  const t = l2 < 1e-9 ? 0 : clamp(((q.pos.x - a.x) * ex + (q.pos.z - a.z) * ez) / l2, 0, 1);
  return { d: Math.hypot(a.x + ex * t - q.pos.x, a.z + ez * t - q.pos.z), y: a.y + (b.y - a.y) * t };
};

function updateEffects(m: Match, dt: number, prev: number, boxes: Box[]) {
  const now = m.time;
  const at = (t: number | undefined) => t !== undefined && prev < t && t <= now; // this tick crosses t
  const enemyIn = (e: Effect, q: Player, r: number, c: Vec = e.pos) =>
    q.alive && q.team !== e.team && dist2d(q.pos, c) <= r && Math.abs(q.pos.y - c.y) < 3 && areaReaches(c, q, boxes);
  for (const e of m.effects) {
    if (now < e.start || (e.hp !== undefined && e.hp <= 0)) continue; // in flight / not yet up, or shot out
    if (e.thrown !== undefined && at(e.start)) m.events.push({ t: "land", eid: e.id, kind: e.kind, pos: copy(e.pos) });
    const owner = playerById(m, e.owner) ?? null;
    switch (e.kind) {
      case "flash": {
        if (!at(e.popAt)) break;
        e.done = true;
        const pop = e.pos;
        m.events.push({ t: "flash", pos: copy(pop) });
        for (const q of m.players) {
          if (!q.alive || q.id === e.owner) continue;
          const eye = eyeOf(q), dx = pop.x - eye.x, dy = pop.y - eye.y, dz = pop.z - eye.z, len = Math.hypot(dx, dy, dz);
          if (len > e.radius || !los(m, eye, pop)) continue;
          const v = dirFrom(q.yaw, q.pitch), facing = len < 1e-6 ? 1 : (v.x * dx + v.y * dy + v.z * dz) / len;
          if (facing > 0.2) q.buffs.blind = Math.max(q.buffs.blind, now + e.amount * facing);
        }
        break;
      }
      case "cluster": {
        if (at(e.popAt)) {
          m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius, part: 0 });
          for (const q of m.players) if (enemyIn(e, q, e.radius)) damage(m, q, e.amount - (e.amount - CLUSTER.edge) * (dist2d(q.pos, e.pos) / e.radius), owner, "cluster", false);
          hurtDevices(m, e.team, e.pos, e.radius, e.amount);
        }
        if (at(e.armAt)) for (let i = 0; i < 3; i++) {
          const a = (e.yaw ?? 0) + (i * Math.PI * 2) / 3;
          bombC.x = e.pos.x - Math.sin(a) * CLUSTER.out; bombC.y = e.pos.y; bombC.z = e.pos.z - Math.cos(a) * CLUSTER.out;
          m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(bombC), radius: CLUSTER.smallR, part: i + 1 });
          for (const q of m.players) if (enemyIn(e, q, CLUSTER.smallR, bombC)) damage(m, q, CLUSTER.small, owner, "cluster", false);
          hurtDevices(m, e.team, bombC, CLUSTER.smallR, CLUSTER.small);
        }
        break;
      }
      case "fire":
        for (const q of m.players) if (enemyIn(e, q, e.radius)) damage(m, q, e.amount * dt, owner, "fire", false);
        hurtDevices(m, e.team, e.pos, e.radius, e.amount * dt);
        break;
      case "slow": for (const q of m.players) if (enemyIn(e, q, e.radius)) q.buffs.mired = now + 0.25; break;
      case "pull": {
        if (at(e.armAt)) m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius });
        if (now < (e.armAt ?? 0)) break;
        for (const q of m.players) {
          if (!enemyIn(e, q, e.radius)) continue;
          q.buffs.pulled = now + 0.1;
          const dx = e.pos.x - q.pos.x, dz = e.pos.z - q.pos.z, d = Math.hypot(dx, dz);
          if (d < 0.05) continue;
          const v = Math.min(e.amount, d / dt);
          pullV.x = (dx / d) * v; pullV.y = 0; pullV.z = (dz / d) * v;
          moveAndCollide(q.pos, pullV, dt, MOVE.radius, heightOf(q), boxes);
        }
        break;
      }
      case "concuss": {
        if (!at(e.armAt)) break;
        m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius });
        for (const q of m.players) {
          if (!enemyIn(e, q, e.radius)) continue;
          q.buffs.concussed = Math.max(q.buffs.concussed, now + e.amount);
          damage(m, q, SUNSTROKE.damage, owner, "concuss", false);
        }
        hurtDevices(m, e.team, e.pos, e.radius, SUNSTROKE.damage);
        break;
      }
      case "reveal": {
        const part = at(e.start) ? 0 : at(e.armAt) ? 1 : -1;
        if (part < 0) break;
        m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius, part });
        for (const q of m.players) {
          if (!q.alive || q.team === e.team) continue;
          const ch = chestOf(q);
          if (Math.hypot(ch.x - e.pos.x, ch.y - e.pos.y, ch.z - e.pos.z) <= e.radius && los(m, e.pos, ch, boxes)) q.buffs.revealed = Math.max(q.buffs.revealed, now + e.amount);
        }
        break;
      }
      case "lance": {
        if (!at(e.armAt) || !e.to) break;
        e.done = true;
        m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius, to: copy(e.to) });
        for (const q of m.players) {
          if (!q.alive || q.team === e.team) continue;
          const s = segDist(e.pos, e.to, q), y0 = q.pos.y, y1 = q.pos.y + heightOf(q);
          const dy = s.y < y0 ? y0 - s.y : s.y > y1 ? s.y - y1 : 0;
          if (Math.hypot(s.d, dy) <= e.radius) damage(m, q, e.amount, owner, "lance", false);
        }
        for (const d of m.effects) if (d.team !== e.team && DEVICES.has(d.kind) && d.hp !== undefined && d.hp > 0 && !d.done && now >= d.start) {
          const ex = e.to.x - e.pos.x, ez = e.to.z - e.pos.z, l2 = ex * ex + ez * ez;
          const k = l2 < 1e-9 ? 0 : clamp(((d.pos.x - e.pos.x) * ex + (d.pos.z - e.pos.z) * ez) / l2, 0, 1);
          if (Math.hypot(e.pos.x + ex * k - d.pos.x, e.pos.z + ez * k - d.pos.z) <= e.radius + 0.4) { d.hp -= e.amount; if (d.hp <= 0) breakDevice(m, d); }
        }
        break;
      }
      case "moth": updateMoth(m, e, dt, boxes); break;
      case "trap": {
        if (e.done || !e.to) break;
        for (const q of m.players) {
          if (!q.alive || q.team === e.team || q.pos.y > 0.35 || segDist(e.pos, e.to, q).d > MOVE.radius) continue;
          e.done = true; e.target = q.id; e.until = now + e.amount;
          q.buffs.tethered = Math.max(q.buffs.tethered, now + e.amount);
          m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(q.pos), radius: e.radius, target: q.id });
          const pos = { x: q.pos.x, y: q.pos.y + 1, z: q.pos.z };
          m.pings.push({ id: m.nextId++, owner: e.owner, team: e.team, pos, until: now + 2, kind: "enemy" });
          m.events.push({ t: "ping", id: e.owner, team: e.team, pos: copy(pos), kind: "enemy" });
          break;
        }
        break;
      }
      case "turret": // unfolds after landing; armed (amber → red, a ka-chunk) at popAt: no looking or shooting before
        if (at(e.popAt)) m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius, part: 1 });
        if (owner && now >= (e.popAt ?? e.start)) updateTurret(m, e, owner, boxes);
        break;
      case "detain": {
        if (!at(e.armAt)) break;
        e.done = true;
        m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius });
        for (const q of m.players) if (enemyIn(e, q, e.radius)) detain(m, q, now + e.amount);
        break;
      }
      default: break; // smoke (los), thorns (below), wall (solids), shift / revive (the cast)
    }
  }
  // Thornbed: per metre moved inside, 6 running, 2 walking, 0 crouched or still
  for (const q of m.players) {
    if (!q.alive) { q.thornM = 0; continue; }
    let th: Effect | null = null;
    for (const e of m.effects) if (e.kind === "thorns" && now >= e.start && e.until > now && enemyIn(e, q, e.radius)) { th = e; break; }
    if (!th) { q.thornM = 0; continue; }
    const v = Math.hypot(q.vel.x, q.vel.z);
    if (q.crouching || v < 0.1) continue;
    q.thornM += v * dt;
    while (q.thornM >= 1 && q.alive) {
      q.thornM -= 1;
      const per = v > MOVE.walk + 0.2 ? th.amount : 2;
      m.events.push({ t: "burst", eid: th.id, kind: "thorns", pos: copy(q.pos), radius: 0.5, target: q.id });
      damage(m, q, per, playerById(m, th.owner) ?? null, "thorns", false);
    }
  }
  m.effects = m.effects.filter((e) => e.until > now);
}

/** Moth: crawls a nav path toward the nearest enemy within its radius at 6 m/s (re-pathed every 0.5 s); 1 m → Exposed. */
function updateMoth(m: Match, e: Effect, dt: number, boxes: Box[]) {
  const now = m.time;
  if (e.done) return;
  if (now >= e.until) { breakDevice(m, e); return; } // ran out of time
  let quarry: Player | null = null, bd = e.radius;
  for (const q of m.players) {
    if (!q.alive || q.team === e.team) continue;
    const d = dist2d(q.pos, e.pos);
    if (d <= bd) { bd = d; quarry = q; }
  }
  if (!quarry) { breakDevice(m, e); return; } // fizzles with no enemy
  if (dist2d(quarry.pos, e.pos) <= 1 && Math.abs(quarry.pos.y - (e.pos.y - 0.3)) < 2) {
    quarry.buffs.exposed = Math.max(quarry.buffs.exposed, now + e.amount);
    e.done = true; e.target = quarry.id; e.until = now;
    m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: 1, target: quarry.id });
    return;
  }
  if (e.target !== quarry.id || !e.path || now >= (e.pathAt ?? 0)) {
    e.target = quarry.id; e.pathAt = now + 0.5;
    e.path = findPath(m.map, e.pos, quarry.pos, boxes.filter((b) => b.kind === "ability"));
  }
  let step = 6 * dt;
  while (step > 1e-6) {
    const to = e.path[0] ?? quarry.pos;
    const dx = to.x - e.pos.x, dz = to.z - e.pos.z, d = Math.hypot(dx, dz);
    if (d <= step) { e.pos.x = to.x; e.pos.z = to.z; step -= d; if (e.path.length) e.path.shift(); else break; }
    else { e.pos.x += (dx / d) * step; e.pos.z += (dz / d) * step; e.yaw = Math.atan2(-dx, -dz); step = 0; }
  }
  e.pos.y = groundBelow(m.map.boxes, e.pos.x, e.pos.z, e.pos.y) + 0.3;
}

/** Sentry: scan a 100° arc within range with line of sight; a 0.5 s lock-on, then 5 shots a second. */
function updateTurret(m: Match, e: Effect, owner: Player, boxes: Box[]) {
  const now = m.time, fx = -Math.sin(e.yaw ?? 0), fz = -Math.cos(e.yaw ?? 0), cosArc = Math.cos(TURRET.halfArc);
  turretO.x = e.pos.x; turretO.y = e.pos.y + 0.6; turretO.z = e.pos.z;
  const sees = (q: Player) => {
    if (!q.alive || q.team === e.team) return false;
    const ch = chestOf(q), dx = ch.x - turretO.x, dz = ch.z - turretO.z, d2 = Math.hypot(dx, dz);
    if (Math.hypot(d2, ch.y - turretO.y) > e.radius || (d2 > 0.1 && (dx * fx + dz * fz) / d2 < cosArc)) return false;
    return los(m, turretO, ch, boxes);
  };
  let t = playerById(m, e.target ?? null);
  if (t && !sees(t)) t = undefined;
  if (!t) {
    let bd = Infinity;
    for (const q of m.players) { const d = dist2d(q.pos, e.pos); if (d < bd && sees(q)) { bd = d; t = q; } }
    if (!t) { e.target = null; e.armAt = 0; return; }
    e.target = t.id; e.armAt = now + TURRET.lock; e.next = e.armAt;
    m.events.push({ t: "burst", eid: e.id, kind: e.kind, pos: copy(e.pos), radius: e.radius, target: t.id });
    return;
  }
  if (now < (e.armAt ?? 0) - TICK_EPS || now < (e.next ?? 0) - TICK_EPS) return;
  e.next = now + TURRET.every;
  const ch = chestOf(t), a = Math.atan2(-(ch.x - turretO.x), -(ch.z - turretO.z)), pitch = Math.atan2(ch.y - turretO.y, dist2d(ch, turretO));
  const ang = rand(m) * Math.PI * 2, r = Math.sqrt(rand(m)) * TURRET.spread;
  const d = dirFrom(a + Math.cos(ang) * r, pitch + Math.sin(ang) * r);
  const stop = nearestBox(turretO, d, boxes, e.radius + 2).t;
  const hit = hitPlayers(m, owner, turretO, d, stop);
  m.events.push({ t: "shot", id: `fx${e.id}`, weapon: "turret", from: copy(turretO), to: add(turretO, d, hit ? hit.t : stop), hit: !!hit });
  if (hit) damage(m, hit.target, e.amount, owner, "turret", false, wound(turretO, d, hit));
}

function updateCharge(m: Match, dt: number, inputs: Record<string, InputCommand>) {
  const c = m.charge;
  for (const p of m.players) p.acting = false;
  if (c.state === "carried") {
    const carrier = playerById(m, c.carrier);
    if (!carrier?.alive) { c.state = "dropped"; c.carrier = null; } else c.pos = copy(carrier.pos);
  }
  // A Charge dropped in mid-air (or left on an ability wall that's gone) falls to what's under it.
  if ((c.state === "dropped" || c.state === "planted") && c.pos.y > 0) {
    c.pos.y = Math.max(groundBelow(solids(m), c.pos.x, c.pos.z, c.pos.y), c.pos.y - 8 * dt);
  }
  if (m.phase === "combat" && c.state === "carried") {
    const p = playerById(m, c.carrier)!;
    const site = siteAt(m.map, p.pos.x, p.pos.z);
    if (inputs[p.id]?.use && p.onGround && site && p.buffs.detained <= m.time) {
      p.acting = true;
      p.plant += dt;
      if (p.plant >= TIMINGS.plant) {
        c.state = "planted"; c.site = site; c.plantedAt = m.time; c.pos = copy(p.pos); c.carrier = null; p.plant = 0; p.acting = false;
        for (const q of m.players) if (sideOf(m, q.team) === "atk") q.funds = Math.min(ECONOMY.cap, q.funds + ECONOMY.objective);
        addUlt(p, 1);
        m.phase = "planted"; m.phaseTotal = m.phaseT = TIMINGS.planted;
        m.events.push({ t: "plant", id: p.id, site }, { t: "phase", phase: "planted", round: m.round });
      }
    } else p.plant = 0;
  }
  if (m.phase === "planted" && c.state === "planted") {
    // One defender at a time: the first alive one holding use within reach, on the same floor. Progress past the half
    // checkpoint stays on the Charge for whoever defuses next.
    const reach = (p: Player) => p.alive && sideOf(m, p.team) === "def" && !!inputs[p.id]?.use && p.buffs.detained <= m.time && dist2d(p.pos, c.pos) < 1.6 && Math.abs(p.pos.y - c.pos.y) < 1.5;
    let p = playerById(m, c.defuser);
    if (p && !reach(p)) { stopDefuse(m, p); p = undefined; }
    if (!p && (p = m.players.find(reach))) { p.defuse = c.saved; c.defuser = p.id; m.events.push({ t: "defusing", id: p.id, on: true }); }
    if (p) {
      p.acting = true;
      p.defuse += dt;
      if (p.defuse >= TIMINGS.defuse) {
        c.state = "defused"; c.defuser = null;
        for (const q of m.players) if (q.team === p.team) q.funds = Math.min(ECONOMY.cap, q.funds + ECONOMY.objective);
        addUlt(p, 1);
        m.events.push({ t: "defusing", id: p.id, on: false }, { t: "defuse", id: p.id });
        endRound(m, p.team, "defused");
      }
    }
  }
}

/** The defuser let go, left or died: keep the half checkpoint on the Charge. */
function stopDefuse(m: Match, p: Player) {
  const c = m.charge;
  if (p.defuse >= TIMINGS.defuseHalf) c.saved = TIMINGS.defuseHalf;
  p.defuse = 0; c.defuser = null;
  m.events.push({ t: "defusing", id: p.id, on: false });
}

/** Can `p` take the dropped Charge from where they stand? (Attackers, with the use key.) */
export const canTakeCharge = (m: Match, p: Player) =>
  m.charge.state === "dropped" && p.alive && (m.phase === "buy" || m.phase === "combat") && sideOf(m, p.team) === "atk" && dist2d(p.pos, m.charge.pos) < TAKE_REACH && Math.abs(p.pos.y - m.charge.pos.y) < 1.5;

/** G (or key 4): the carrier puts the Charge down at their feet for a teammate. */
function dropCharge(m: Match, p: Player) {
  const c = m.charge;
  c.state = "dropped"; c.pos = copy(p.pos); c.carrier = null; // updateCharge lowers it to the ground
  p.plant = 0;
  m.events.push({ t: "chargeDrop", id: p.id });
}

// ---------- drops, Cells (ult orbs), pings, spotting, combat report ----------

/** Ult points, capped at what the hero's ultimate costs. */
export function addUlt(p: Player, n: number) {
  p.ult = Math.min(heroById(p.hero).abilities.X.cost ?? 6, p.ult + n);
}

export const blankLine = (): ReportLine => ({ dealt: 0, hitsDealt: 0, taken: 0, hitsTaken: 0, killed: false, killedMe: false, heads: 0, last: 0 });
function report(by: Player, target: Player, dealt: number, killed: boolean, weapon: string, head: boolean) {
  const a = (by.report[target.id] ??= blankLine()), b = (target.report[by.id] ??= blankLine());
  a.dealt += dealt; b.taken += dealt;
  if (WEAPONS[weapon] || weapon === "knife") { a.hitsDealt++; b.hitsTaken++; a.last = dealt; if (head) a.heads++; } // fire ticks count as damage, not hits
  if (killed) { a.killed = true; b.killedMe = true; }
}

/** Where a gun let go of at `at` comes to rest: the map floor or cover top below (someone killed mid-jump drops it there).
 *  Map boxes only, not ability walls, which expire and would leave it floating. */
const onFloor = (m: Match, at: Vec): Vec => ({ x: at.x, y: groundBelow(m.map.boxes, at.x, at.z, at.y + 0.05), z: at.z });

/** The primary goes on the floor (on death also a bought sidearm), at the feet or, swapped, where the other gun lay. */
function dropWeapon(m: Match, p: Player, at = p.pos) {
  const id = p.primary ?? (!p.alive && p.sidearm !== "pip" ? p.sidearm : null);
  if (!id) return;
  const a = p.ammo[id] ?? { mag: 0, reserve: 0 };
  m.drops.push({ id: m.nextId++, weapon: id, pos: onFloor(m, at), mag: a.mag, reserve: a.reserve, by: p.id });
  if (id === p.primary) { p.primary = null; if (p.slot === "primary") p.slot = "sidearm"; }
  else { p.sidearm = "pip"; refill(p, "pip"); } // the body keeps no copy: a revive takes it back off the floor, if it's still there
  delete p.bought[id]; // a gun handed to a teammate can't be sold back
  m.events.push({ t: "drop", id: p.id, weapon: id });
}

/** After a gun is bought or picked up: the strongest one with bullets left goes in your hand (a primary beats any sidearm). */
function takeBest(p: Player) {
  const a = p.primary ? p.ammo[p.primary] : null;
  p.slot = !p.primary || (a && a.mag + a.reserve <= 0) ? "sidearm" : "primary";
  p.handed = true;
}

function takeDrop(m: Match, p: Player, d: Drop) {
  const w = WEAPONS[d.weapon]!;
  if (w.slot === "primary") { if (p.primary) dropWeapon(m, p, d.pos); p.primary = d.weapon; }
  else {
    m.drops.push({ id: m.nextId++, weapon: p.sidearm, pos: onFloor(m, d.pos), mag: p.ammo[p.sidearm]?.mag ?? 0, reserve: p.ammo[p.sidearm]?.reserve ?? 0, by: p.id });
    m.events.push({ t: "drop", id: p.id, weapon: p.sidearm });
    delete p.bought[p.sidearm]; // like dropWeapon: a gun left on the floor can't be sold back
    p.sidearm = d.weapon;
  }
  p.ammo[d.weapon] = { mag: d.mag, reserve: d.reserve };
  takeBest(p); p.reloadUntil = 0; p.nextFire = Math.max(p.nextFire, m.time + 0.3); p.spray = 0;
  m.drops = m.drops.filter((x) => x !== d);
  m.events.push({ t: "pickup", id: p.id, item: d.weapon });
}

/** Two Cell spots per map: the open floor cells nearest the left and right of the middle. */
export function orbSpots(map: GameMap): Vec[] {
  return [0.22, 0.78].map((fx) => {
    const want = { x: map.size.x * fx, z: map.size.z / 2 };
    let best: Vec = { x: want.x, y: 0, z: want.z }, bd = Infinity;
    map.rows.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch !== ".") return;
      const x = (c + 0.5) * CELL, z = (r + 0.5) * CELL, d = Math.hypot(x - want.x, z - want.z);
      if (d < bd) { bd = d; best = { x, y: 0, z }; }
    }));
    return best;
  });
}

function resetPickups(m: Match) {
  m.drops = []; m.pings = [];
  m.orbs = orbSpots(m.map).map((pos) => ({ id: m.nextId++, pos, taken: false }));
}

export const ORB_TIME = 1; // seconds of holding F to take a Cell
const near = (p: Player, at: Vec, r: number) => dist2d(p.pos, at) < r && Math.abs(p.pos.y - at.y) < 1;

function updatePickups(m: Match, dt: number, inputs: Record<string, InputCommand>) {
  const now = m.time, fighting = m.phase === "combat" || m.phase === "planted";
  for (const p of m.players) {
    const inp = inputs[p.id], use = !!inp?.use, ping = !!inp?.ping, drop = !!inp?.drop, dropC = !!inp?.dropCharge;
    if (p.alive && m.phase !== "over") {
      const carries = m.charge.state === "carried" && m.charge.carrier === p.id && (m.phase === "buy" || m.phase === "combat");
      if (carries && ((drop && !p.prevDrop) || (dropC && !p.prevDropCharge))) dropCharge(m, p); // the Charge goes first, the gun on the next press
      else if (drop && !p.prevDrop && p.primary && p.slot === "primary" && !freeMode(m)) dropWeapon(m, p);
      if (inp?.reset && !p.prevReset && m.mode === "practice") resetPractice(m, p);
      if (inp?.call !== undefined) callout(m, p, inp.call);
      const mk = inp?.mark;
      if ((mk || (ping && !p.prevPing)) && now - p.pingAt > 0.5) {
        let pos: Vec;
        if (mk) { // on the map, clamped to it, standing on whatever is there
          const x = Math.max(0, Math.min(m.map.size.x, +mk.x || 0)), z = Math.max(0, Math.min(m.map.size.z, +mk.z || 0));
          pos = { x, y: groundBelow(m.map.boxes, x, z, 1e3), z };
        } else {
          const o = eyeOf(p), d = dirFrom(p.yaw, p.pitch), t = Math.min(nearestBox(o, d, solids(m), 150).t, 150);
          pos = add(o, d, Math.max(0, t - 0.05));
        }
        m.pings = m.pings.filter((x) => !(x.owner === p.id && x.kind === "mark"));
        m.pings.push({ id: m.nextId++, owner: p.id, team: p.team, pos, until: now + 4, kind: "mark" });
        m.events.push({ t: "ping", id: p.id, team: p.team, pos, kind: "mark" });
        p.pingAt = now;
      }
      // Cells: hold F next to one (planting and defusing come first)
      const orb = fighting && !p.acting ? m.orbs.find((o) => !o.taken && near(p, o.pos, 1.3)) : undefined;
      if (orb && use) {
        p.acting = true; p.orbT += dt;
        if (p.orbT >= ORB_TIME) { orb.taken = true; p.orbT = 0; addUlt(p, 1); m.events.push({ t: "pickup", id: p.id, item: "orb" }); }
      } else p.orbT = 0;
      // the Charge first, then guns: walk over one to fill an empty primary slot, press F to swap
      if (use && !p.prevUse && canTakeCharge(m, p)) {
        m.charge.state = "carried"; m.charge.carrier = p.id; m.charge.pos = copy(p.pos);
        m.events.push({ t: "chargeTake", id: p.id });
      } else if (!p.acting) {
        const auto = !p.primary && m.drops.find((d) => d.by !== p.id && WEAPONS[d.weapon]?.slot === "primary" && near(p, d.pos, 1.1));
        const swap = !auto && use && !p.prevUse ? nearestDrop(m, p, TAKE_REACH) : null;
        if (auto || swap) takeDrop(m, p, (auto || swap)!);
      }
    }
    p.prevUse = use; p.prevPing = ping; p.prevDrop = drop; p.prevReset = !!inp?.reset; p.prevDropCharge = dropC;
  }
  if (fighting && Math.floor(now * 4) !== Math.floor((now - dt) * 4)) spot(m);
  m.pings = m.pings.filter((x) => x.until > now);
}

/** How near a gun on the floor the use key reaches it (metres). */
export const TAKE_REACH = 1.8;
export function nearestDrop(m: Match, p: Player, r: number): Drop | null {
  let best: Drop | null = null, bd = r;
  for (const d of m.drops) { const dd = dist2d(p.pos, d.pos); if (dd < bd && near(p, d.pos, r)) { bd = dd; best = d; } }
  return best;
}

/** 4 times a second: enemies any opponent can see are "spotted" for that team; a fresh sighting is called out. */
function spot(m: Match) {
  const now = m.time, boxes = solids(m);
  for (const q of m.players) {
    if (!q.alive) continue;
    const seer = m.players.find((p) => {
      if (!p.alive || !foes(m, p, q) || p.buffs.blind > now) return false;
      const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, dist = Math.hypot(dx, dz);
      if (dist > 60) return false;
      const facing = dist < 1 ? 1 : (dx * -Math.sin(p.yaw) + dz * -Math.cos(p.yaw)) / dist;
      return facing > 0.62 && los(m, eyeOf(p), chestOf(q), boxes, q.buffs.furnace > now); // about a 100° view; Furnace glows through smoke
    });
    if (!seer) continue;
    if (q.spotted < now - 3) {
      const pos = { x: q.pos.x, y: q.pos.y + 1, z: q.pos.z };
      m.pings.push({ id: m.nextId++, owner: seer.id, team: seer.team, pos, until: now + 2, kind: "enemy" });
      m.events.push({ t: "ping", id: seer.id, team: seer.team, pos, kind: "enemy" });
    }
    q.spotted = now + 0.6;
  }
}

// ---------- tagging, gun requests ----------

export const TAG_SLOW = 0.2; // seconds of slow after taking a bullet or a knife

/** Ask the team for a primary (buy phase, only while you don't have one). */
export function requestGun(m: Match, id: string, weapon: string): boolean {
  const p = playerById(m, id);
  if (!p || !p.alive || m.phase !== "buy" || p.primary || !Object.hasOwn(WEAPONS, weapon) || WEAPONS[weapon]!.slot !== "primary") return false;
  p.request = { weapon, at: m.time };
  m.events.push({ t: "request", id, weapon });
  return true;
}

/** A teammate pays for a gun and drops it at the receiver's feet (they pick it up by standing there). */
export function buyFor(m: Match, buyerId: string, forId: string, weapon: string): boolean {
  const b = playerById(m, buyerId), p = playerById(m, forId), w = Object.hasOwn(WEAPONS, weapon) ? WEAPONS[weapon] : undefined;
  if (!b || !p || !w || w.slot !== "primary" || m.phase !== "buy" || !b.alive || !p.alive || b.team !== p.team || b === p || p.primary || b.funds < w.price) return false;
  b.funds -= w.price;
  m.drops.push({ id: m.nextId++, weapon, pos: onFloor(m, p.pos), mag: w.mag, reserve: w.reserve, by: b.id });
  if (p.request?.weapon === weapon) p.request = null;
  m.events.push({ t: "gift", id: b.id, to: p.id, weapon });
  return true;
}

// ---------- modes: standard, fast, team deathmatch, deathmatch, practice range ----------

export type Mode = "standard" | "elim" | "fast" | "teamdm" | "deathmatch" | "practice";
export const MODES: Record<Mode, { name: string; blurb: string; winRounds: number; swapAfter: number; clock: number; winKills: number }> = {
  standard: { name: "Plant & Defuse", blurb: "Plant the Charge or stop it · first to 5 rounds", winRounds: TIMINGS.winRounds, swapAfter: TIMINGS.swapAfter, clock: TIMINGS.matchClock, winKills: Infinity },
  elim: { name: "Last Team Standing", blurb: "No Charge, no respawn · first to 5 rounds", winRounds: TIMINGS.winRounds, swapAfter: TIMINGS.swapAfter, clock: TIMINGS.matchClock, winKills: Infinity },
  fast: { name: "Fast", blurb: "First to 3 · 8:00 · full abilities, fixed funds", winRounds: 3, swapAfter: 2, clock: 480, winKills: Infinity },
  teamdm: { name: "Team Deathmatch", blurb: "Team against team · first to 40 kills or 8:00", winRounds: Infinity, swapAfter: Infinity, clock: 480, winKills: 40 },
  deathmatch: { name: "Deathmatch", blurb: "Everyone for themselves · first to 30 kills or 8:00", winRounds: Infinity, swapAfter: Infinity, clock: 480, winKills: 30 },
  practice: { name: "Practice range", blurb: "Free guns, target dummies, no clock", winRounds: Infinity, swapAfter: Infinity, clock: Infinity, winKills: Infinity },
};
export const isMode = (x: unknown): x is Mode => typeof x === "string" && Object.hasOwn(MODES, x);
export const FAST_FUNDS = 3900; // fast mode: everyone gets this every round, win or lose
export const DM_RESPAWN = 2;
export const DUMMY_RESPAWN = 1.5;
export const DUMMY_DISTANCES = [10, 20, 30, 50];

/** Last team standing: everyone is visible for the last seconds of a round (s). */
export const REVEAL_LAST = 15;
/** What a party can play online: plant and defuse, the last team standing, team against team, everyone for themselves. */
export const PARTY_MODES = ["standard", "elim", "teamdm", "deathmatch"] as const satisfies readonly Mode[];
/** No rounds or economy: guns are free at any time, the dead come back. */
export const isFree = (mode: Mode) => mode === "practice" || mode === "deathmatch" || mode === "teamdm";
/** Rounds about the Charge: sites, a carrier, planting. */
export const hasCharge = (mode: Mode) => mode === "standard" || mode === "fast";
export const freeMode = (m: Match) => isFree(m.mode);
/** Who can hurt whom: the other team, or everyone else in deathmatch. */
export const foes = (m: Match, a: Player, b: Player) => (m.mode === "deathmatch" ? a.id !== b.id : a.team !== b.team);

/** No Charge in play: out of sight, and nothing can pick it up. */
function noCharge(m: Match) { m.charge = { state: "defused", carrier: null, pos: { x: 0, y: -50, z: 0 }, site: null, plantedAt: 0, saved: 0, defuser: null }; }

function startFree(m: Match) {
  noCharge(m);
  m.orbs = [];
  m.phase = "combat"; m.phaseTotal = m.phaseT = Infinity;
  m.events.push({ t: "phase", phase: "combat", round: m.round });
  if (m.mode === "practice") placeDummies(m);
  else for (const p of m.players) respawn(m, p);
}

function stepFree(m: Match) {
  for (const p of m.players) {
    for (const id of [p.primary, p.sidearm]) { const a = id ? p.ammo[id] : undefined; if (a) a.reserve = WEAPONS[id!]!.reserve; } // endless reserve
    if (!p.alive && m.time - p.diedAt >= (p.dummy ? DUMMY_RESPAWN : DM_RESPAWN)) respawn(m, p);
  }
  if (m.mode === "deathmatch" && m.players.some((p) => p.kills >= MODES.deathmatch.winKills)) finish(m, "kills");
  if (m.mode === "teamdm" && Math.max(...m.score) >= MODES.teamdm.winKills) finish(m, "kills");
  const t = m.practice;
  if (t) for (const p of m.players) if (!p.dummy) refillAbilities(p, t.refill, t.ult);
}

/** Back in, full health, own guns refilled: at the dummy's post, or a deathmatch spawn nobody is watching. */
function respawn(m: Match, p: Player) {
  p.pos = copy(p.dummy ? p.dummy.anchor : safeSpawn(m, p)); p.vel = { x: 0, y: 0, z: 0 };
  if (!p.dummy) { p.yaw = openYaw(m, p.pos); p.pitch = 0; }
  if (m.mode !== "practice" && !p.bot) p.safeUntil = m.time + (m.time ? 2 : 3); // people only: a bot's would look like missed shots
  p.hp = 100; p.armor = m.mode !== "practice" ? ARMOR.heavy.value : 0; p.alive = true; p.crouching = false;
  for (const id of [p.primary, p.sidearm]) if (id) refill(p, id);
  p.slot = p.primary ? "primary" : "sidearm";
  p.reloadUntil = 0; p.nextFire = 0; p.spray = 0; p.recoilP = 0; p.recoilY = 0; p.burstLeft = 0; p.acting = false; p.damagers = []; p.killedBy = null;
  p.buffs = noBuffs(); p.cast = null; p.special = null; p.dashKills = 0; p.reviveUsed = false; p.thornM = 0;
  if (m.mode === "teamdm") refillAbilities(p, true, false);
  m.events.push({ t: "respawn", id: p.id });
}

/** The way with the longest clear view: nobody comes back facing a wall. */
function openYaw(m: Match, at: Vec): number {
  const eye = { ...at, y: 1.5 }, boxes = solids(m);
  let best = 0, far = -1;
  for (let i = 0; i < 16; i++) {
    const yaw = (i / 16) * Math.PI * 2, d = dirFrom(yaw, 0);
    let near = Infinity;
    for (const b of boxes) near = Math.min(near, rayBox(eye, d, b));
    if (near > far) { far = near; best = yaw; }
  }
  return best;
}

/** A random open floor cell at least 12 m from every living enemy and out of their sight (else the farthest one tried). */
export function safeSpawn(m: Match, p: Player): Vec {
  const cells: Vec[] = [];
  m.map.rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== "#" && ch !== "o" && ch !== "m" && ch !== "O") cells.push({ x: (c + 0.5) * CELL, y: 0, z: (r + 0.5) * CELL }); }));
  const enemies = m.players.filter((q) => q.alive && q !== p && foes(m, p, q));
  const boxes = solids(m);
  let best = cells[0]!, bestD = -1;
  for (let i = 0; i < 40; i++) {
    const at = cells[Math.floor(rand(m) * cells.length)]!;
    const d = Math.min(Infinity, ...enemies.map((q) => dist2d(q.pos, at)));
    if (d >= 12 && !enemies.some((q) => los(m, eyeOf(q), { ...at, y: 1.2 }, boxes))) return at;
    if (d > bestD) { bestD = d; best = at; }
  }
  return best;
}

/** Practice targets: for each distance, the open cell in plain sight of the spawn closest to it (named by its real distance); every other one strafes. */
function placeDummies(m: Match) {
  const me = m.players[0]!, eye = eyeOf(me), boxes = solids(m);
  const cells: Vec[] = [];
  m.map.rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === "." || ch === "a" || ch === "b") cells.push({ x: (c + 0.5) * CELL, y: 0, z: (r + 0.5) * CELL }); }));
  const visible = cells.filter((c) => los(m, eye, { ...c, y: 1.2 }, boxes));
  DUMMY_DISTANCES.forEach((dist, i) => {
    const at = visible.reduce((a, c) => (Math.abs(dist2d(c, me.pos) - dist) < Math.abs(dist2d(a, me.pos) - dist) ? c : a), visible[0] ?? me.pos);
    const strafe = i % 2 === 1;
    const real = Math.round(dist2d(at, me.pos)); // the map may not have a clear line that long
    const d = newPlayer({ id: `dummy${dist}`, name: `${real} m${strafe ? " · strafing" : ""}`, team: 1, hero: "guard", bot: false });
    d.dummy = { anchor: copy(at), strafe, label: d.name };
    d.yaw = Math.atan2(at.x - me.pos.x, at.z - me.pos.z); // face the shooter
    m.players.push(d);
    respawn(m, d);
  });
}

/** Strafing dummies sway 1.6 m either side of their post. The stick follows the sway's speed (as a share of a run),
 *  plus a gentle pull back to the path: a position spring made the stick push harder whenever the body lagged, so a
 *  Drizzle, a tag slow or an Undertow never showed on a dummy. Now a slowed dummy visibly crawls. */
function dummyInputs(m: Match): Record<string, InputCommand> {
  const out: Record<string, InputCommand> = {};
  for (const d of m.players) {
    if (!d.dummy) continue;
    const inp = idleInput(d.yaw, 0, "sidearm");
    if (d.dummy.strafe && d.alive) {
      const rx = Math.cos(d.yaw), rz = -Math.sin(d.yaw);
      const off = (d.pos.x - d.dummy.anchor.x) * rx + (d.pos.z - d.dummy.anchor.z) * rz;
      const v = Math.cos(m.time * 1.6) * 1.6 * 1.6; // d/dt of 1.6·sin(1.6 t): ±2.56 m/s
      inp.mx = clamp(v / MOVE.run + (Math.sin(m.time * 1.6) * 1.6 - off) * 0.15, -1, 1);
    }
    out[d.id] = inp;
  }
  return out;
}

/** Practice range reset: every dummy back up, the counts cleared, your guns refilled. */
export function resetPractice(m: Match, p: Player) {
  p.report = {};
  for (const id of [p.primary, p.sidearm]) if (id) refill(p, id);
  for (const d of m.players) if (d.dummy) respawn(m, d);
  refillAbilities(p, true, true); // T also resets cooldowns
}

/** Full C/Q charges and a ready E (refill), a charged ultimate (ult). */
function refillAbilities(p: Player, refill: boolean, ult: boolean) {
  const h = heroById(p.hero);
  if (refill) { p.charges.C = h.abilities.C.max ?? 1; p.charges.Q = h.abilities.Q.max ?? 1; p.charges.E = 1; p.eReadyAt = 0; }
  if (ult) p.ult = h.abilities.X.cost ?? 6;
}

/** Practice range only: play as another agent on the spot (abilities refilled, their effects cleared). */
export function practiceHero(m: Match, id: string, hero: string): boolean {
  const p = playerById(m, id);
  if (m.mode !== "practice" || !p || p.dummy || heroById(hero).id !== hero) return false;
  p.hero = hero;
  p.buffs = noBuffs(); p.cast = null; p.special = null; p.dashKills = 0; p.reviveUsed = false; p.thornM = 0;
  m.effects = m.effects.filter((e) => e.owner !== id);
  refillAbilities(p, true, true);
  return true;
}

// ---------- comm wheel ----------

export const CALLS = ["Rushing A", "Rushing B", "Need help", "Rotating", "Watch mid", "Nice!"] as const;

/** A quick call for the team (one a second); most also drop a ping where they apply. */
function callout(m: Match, p: Player, call: number) {
  if (!Number.isInteger(call) || call < 0 || call >= CALLS.length || m.time - p.pingAt < 1) return;
  p.pingAt = m.time;
  m.events.push({ t: "call", id: p.id, team: p.team, call });
  const site = (s: "A" | "B") => { const r = m.map.sites[s]; return { x: (r.x0 + r.x1) / 2, y: 0.5, z: (r.z0 + r.z1) / 2 }; };
  const where = [site("A"), site("B"), { ...p.pos, y: p.pos.y + 1 }, null, { x: m.map.size.x / 2, y: 0.5, z: m.map.size.z / 2 }, null][call];
  if (!where) return;
  m.pings = m.pings.filter((x) => !(x.owner === p.id && x.kind === "mark"));
  m.pings.push({ id: m.nextId++, owner: p.id, team: p.team, pos: where, until: m.time + 4, kind: "mark" });
}
