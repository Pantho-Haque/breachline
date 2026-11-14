// Every number the game is tuned by. Original names only.

export type Team = 0 | 1;
export type Side = "atk" | "def";
export type Slot = "primary" | "sidearm" | "knife";
export type AbilityKey = "C" | "Q" | "E" | "X";
export type HitPart = 0 | 1 | 2; // head, body, leg

export const TIMINGS = {
  buy: 15,
  buyPistol: 25, // pistol rounds (1 and the first after the swap), standard mode
  combat: 70,
  planted: 30,
  end: 5,
  plant: 3.5,
  defuse: 6,
  defuseHalf: 3,
  matchClock: 900, // 15:00 hard stop
  winRounds: 5,
  swapAfter: 4,
} as const;

export const ECONOMY = {
  start: 800,
  win: 2800,
  loss: [1700, 2200, 2700],
  kill: 250,
  objective: 300,
  cap: 9500,
} as const;

export const ARMOR = {
  light: { name: "Light armor", price: 400, value: 25 },
  heavy: { name: "Heavy armor", price: 1000, value: 50 },
} as const;
export type ArmorId = keyof typeof ARMOR;

export const MOVE = {
  run: 5.4,
  walk: 2.6,
  crouch: 2.0,
  jump: 6.5, // apex ≈ 1.24 m: enough to get onto low cover (1.1 m), not high cover (2.5 m), even from low cover
  gravity: 17,
  height: 1.8,
  crouchHeight: 1.2,
  radius: 0.35,
  eye: 1.62,
  crouchEye: 1.05,
  accurate: 0.275, // share of run speed you can move at and still shoot as if standing (match.ts fire)
} as const;

export interface Weapon {
  id: string;
  name: string;
  cls: "Sidearm" | "SMG" | "Shotgun" | "Rifle" | "Sniper" | "Heavy";
  slot: "primary" | "sidearm";
  price: number;
  damage: [number, number, number]; // head, body, leg
  falloff: [number, number]; // beyond this many metres, damage × multiplier
  rate: number; // shots per second
  mag: number;
  reserve: number;
  reload: number; // seconds
  auto: boolean;
  pellets?: number;
  spread: number; // radians, standing still
  moveSpread: number; // added at full run speed
  kick: number; // recoil per shot, radians
  sway: number; // sideways recoil after the 4th shot
  range: number;
  burst?: number;
  scoped?: boolean;
  zoom?: number[]; // aim-down-sights zoom levels; defaults in zoomsOf()
}

const w = (x: Weapon) => x;
export const WEAPONS: Record<string, Weapon> = {
  pip: w({ id: "pip", name: "Pip", cls: "Sidearm", slot: "sidearm", price: 0, damage: [78, 26, 22], falloff: [30, 0.8], rate: 6.75, mag: 12, reserve: 36, reload: 1.5, auto: false, spread: 0.006, moveSpread: 0.03, kick: 0.012, sway: 0.004, range: 60 }),
  needle: w({ id: "needle", name: "Needle", cls: "Sidearm", slot: "sidearm", price: 600, damage: [145, 42, 36], falloff: [30, 0.85], rate: 3.5, mag: 8, reserve: 24, reload: 1.7, auto: false, spread: 0.004, moveSpread: 0.04, kick: 0.03, sway: 0.006, range: 70 }),
  hornet: w({ id: "hornet", name: "Hornet", cls: "SMG", slot: "primary", price: 1100, damage: [66, 23, 19], falloff: [20, 0.8], rate: 16, mag: 22, reserve: 66, reload: 2, auto: true, spread: 0.012, moveSpread: 0.015, kick: 0.006, sway: 0.006, range: 50 }),
  wasp: w({ id: "wasp", name: "Wasp", cls: "SMG", slot: "primary", price: 1500, damage: [72, 25, 21], falloff: [20, 0.85], rate: 13, mag: 30, reserve: 90, reload: 2.2, auto: true, spread: 0.008, moveSpread: 0.01, kick: 0.006, sway: 0.004, range: 50 }),
  brute: w({ id: "brute", name: "Brute", cls: "Shotgun", slot: "primary", price: 1700, damage: [33, 22, 18], falloff: [10, 0.5], rate: 1.1, mag: 6, reserve: 24, reload: 2.6, auto: false, pellets: 11, spread: 0.07, moveSpread: 0.02, kick: 0.05, sway: 0.01, range: 30 }),
  ranger: w({ id: "ranger", name: "Ranger", cls: "Rifle", slot: "primary", price: 2100, damage: [150, 38, 32], falloff: [50, 0.9], rate: 9, mag: 20, reserve: 60, reload: 2.4, auto: false, burst: 3, spread: 0.004, moveSpread: 0.05, kick: 0.012, sway: 0.004, range: 90 }),
  lancer: w({ id: "lancer", name: "Lancer", cls: "Rifle", slot: "primary", price: 2900, damage: [156, 39, 33], falloff: [50, 0.9], rate: 10.5, mag: 25, reserve: 75, reload: 2.5, auto: true, spread: 0.003, moveSpread: 0.06, kick: 0.011, sway: 0.006, range: 100 }),
  halberd: w({ id: "halberd", name: "Halberd", cls: "Rifle", slot: "primary", price: 3100, damage: [148, 37, 31], falloff: [50, 0.9], rate: 11.5, mag: 30, reserve: 90, reload: 2.3, auto: true, spread: 0.004, moveSpread: 0.05, kick: 0.009, sway: 0.005, range: 100 }),
  kite: w({ id: "kite", name: "Kite", cls: "Sniper", slot: "primary", price: 1000, damage: [190, 90, 76], falloff: [80, 1], rate: 1.6, mag: 7, reserve: 21, reload: 2.4, auto: false, spread: 0.002, moveSpread: 0.08, kick: 0.04, sway: 0.004, range: 150, scoped: true }),
  longbow: w({ id: "longbow", name: "Longbow", cls: "Sniper", slot: "primary", price: 4600, damage: [255, 150, 128], falloff: [100, 1], rate: 0.7, mag: 5, reserve: 10, reload: 3.6, auto: false, spread: 0.0008, moveSpread: 0.12, kick: 0.06, sway: 0.004, range: 200, scoped: true, zoom: [2.5, 5] }),
  gale: w({ id: "gale", name: "Gale", cls: "Heavy", slot: "primary", price: 1800, damage: [72, 30, 25], falloff: [30, 0.85], rate: 10, mag: 40, reserve: 80, reload: 3.4, auto: true, spread: 0.01, moveSpread: 0.04, kick: 0.007, sway: 0.007, range: 70 }),
  mauler: w({ id: "mauler", name: "Mauler", cls: "Heavy", slot: "primary", price: 3200, damage: [64, 32, 27], falloff: [40, 0.9], rate: 12, mag: 60, reserve: 120, reload: 4.5, auto: true, spread: 0.012, moveSpread: 0.04, kick: 0.005, sway: 0.008, range: 80 }),
};

/** Aiming down sights (right mouse): every gun zooms a little; snipers look through a scope. */
export const ADS = {
  speed: 0.75, // move speed while aiming
  scopedSpeed: 0.55, // ... while looking through a sniper scope
  spread: 0.75, // spread multiplier while aiming
  hipSniper: 0.05, // extra spread for a sniper fired without the scope
} as const;
export const zoomsOf = (w: Weapon): number[] =>
  w.zoom ?? (w.scoped ? [2.5] : [w.cls === "Rifle" ? 1.25 : w.cls === "Heavy" ? 1.2 : 1.15]);

export const KNIFE = { damage: [75, 50, 50] as [number, number, number], range: 2.2, rate: 2 };

/** Recoil offset (pitch up, yaw sideways) of the nth shot in a spray: the same every time, so it can be learned. */
export function recoilOf(weapon: Weapon, shot: number): [number, number] {
  const n = Math.min(shot, 12);
  const pitch = weapon.kick * Math.min(n, 6) + weapon.kick * 0.35 * Math.max(0, n - 6);
  const yaw = n < 4 ? 0 : weapon.sway * Math.sin((n - 3) * 0.9) * (n - 3);
  return [pitch, yaw];
}

export type AbilityKind =
  | "launch" | "flash" | "dash" | "talons" // Kestrel C Q E X
  | "cluster" | "haste" | "fire" | "furnace" // Ember
  | "slow" | "pull" | "smoke" | "shift" // Murk
  | "moth" | "concuss" | "reveal" | "lance" // Lumen
  | "trap" | "turret" | "wall" | "detain" // Anvil
  | "thorns" | "shield" | "heal" | "revive"; // Mend

/** The body motion a cast plays; views map gesture → motion and never switch on hero names. */
export type Gesture = "pushDown" | "sidearm" | "sweep" | "fan" | "underarm" | "clap" | "overarm" | "roar" | "flick"
  | "twist" | "raise" | "kneelPress" | "palmUp" | "punch" | "wristShot" | "palmOut" | "kneelHammer" | "tossKick"
  | "slam" | "heave" | "scatter" | "squeeze" | "kneelChannel";
/** What the hand holds from press to release (thrown props then fly). */
export type Prop = "shard" | "ironBall" | "clayPot" | "capsule" | "orb" | "moth" | "wristBow" | "rivetGun"
  | "turret" | "anvil" | "seeds" | "vial" | "blades";

/** press ──windup──▶ release ──recover──▶ end. The sim owns these times (Player.cast); every view reads them. */
export interface CastSpec {
  windup: number; // s, press → release (channels: the whole channel)
  recover: number; // s, release → end (gun comes back up)
  gesture: Gesture;
  /** left: the right hand keeps the gun, lowered; the left hand performs. both: the gun drops out of view (like
   *  planting). right: Solar Lance only (gun holstered, right palm out). */
  hand: "left" | "right" | "both";
  prop?: Prop;
  root?: boolean; // can't move or jump during the windup
  flight?: number; // s, release → landing (thrown kinds)
  arc?: number; // m, flight apex over the straight line
}

export interface Ability {
  name: string;
  desc: string;
  kind: AbilityKind;
  price?: number; // C and Q are bought
  max?: number; // most charges you can hold
  cost?: number; // X: ultimate points needed
  cooldown?: number; // E: seconds to recharge
  radius?: number;
  duration?: number;
  range?: number;
  amount?: number; // damage, heal, shield, speed, wall size: depends on kind
  cast: CastSpec;
}

export interface Hero {
  id: string;
  name: string;
  role: "Entry" | "Control" | "Intel" | "Anchor";
  color: string;
  blurb: string;
  abilities: Record<AbilityKey, Ability>;
}

type G = Gesture;
const c = (windup: number, recover: number, gesture: G, hand: CastSpec["hand"], more: Omit<CastSpec, "windup" | "recover" | "gesture" | "hand"> = {}): CastSpec =>
  ({ windup, recover, gesture, hand, ...more });

export const HEROES: Hero[] = [
  { id: "kestrel", name: "Kestrel", role: "Entry", color: "#3be0aa", blurb: "Gets high, gets in, gets the first pick. All air and speed.", abilities: {
    C: { name: "Updraft", desc: "Launch yourself straight up.", kind: "launch", price: 150, max: 2, amount: 9.5, cast: c(0.08, 0.3, "pushDown", "both") },
    Q: { name: "Glint", desc: "A flash that bends around corners.", kind: "flash", price: 250, max: 2, range: 25, radius: 30, duration: 1.8, cast: c(0.22, 0.25, "sidearm", "left", { prop: "shard", flight: 0.35, arc: 0.3 }) },
    E: { name: "Tailwind", desc: "Dash a short way in the direction you're moving. Two kills recharge it.", kind: "dash", cooldown: 30, range: 7, duration: 0.2, cast: c(0.05, 0.25, "sweep", "left") },
    X: { name: "Talon Fan", desc: "Swap your gun for five thrown blades. Kills refill them.", kind: "talons", cost: 7, amount: 5, duration: 15, cast: c(0.45, 0, "fan", "both", { prop: "blades" }) },
  } },
  { id: "ember", name: "Ember", role: "Entry", color: "#ff8a3d", blurb: "Burns people out of corners, hits harder the longer the fight runs.", abilities: {
    C: { name: "Cinder Cluster", desc: "A bomb that bursts and scatters three bomblets.", kind: "cluster", price: 200, max: 1, range: 20, radius: 5, amount: 55, cast: c(0.3, 0.25, "underarm", "left", { prop: "ironBall", flight: 0.7, arc: 1.5 }) },
    Q: { name: "Stoke", desc: "Burn hotter: run and reload faster for 6 s.", kind: "haste", price: 150, max: 2, duration: 6, cast: c(0.25, 0.15, "clap", "left") },
    E: { name: "Kindling", desc: "A firepot that sets the floor alight.", kind: "fire", cooldown: 35, range: 22, radius: 3, duration: 6, amount: 30, cast: c(0.35, 0.3, "overarm", "left", { prop: "clayPot", flight: 0.65, arc: 2.5 }) },
    X: { name: "Furnace", desc: "10 s of faster fire. Every kill refills health and magazine.", kind: "furnace", cost: 6, duration: 10, cast: c(0.6, 0.2, "roar", "both") },
  } },
  { id: "murk", name: "Murk", role: "Control", color: "#8f8cff", blurb: "Shrinks the map, pulls people where they don't want to be, turns up where nobody expects.", abilities: {
    C: { name: "Drizzle", desc: "A rain puddle that slows anyone in it.", kind: "slow", price: 150, max: 2, range: 25, radius: 4, duration: 7, cast: c(0.2, 0.2, "flick", "left", { prop: "capsule", flight: 0.5, arc: 1.2 }) },
    Q: { name: "Undertow", desc: "A whirlpool that drags enemies to its centre.", kind: "pull", price: 250, max: 1, range: 30, radius: 4.5, duration: 1.5, amount: 3.5, cast: c(0.3, 0.35, "twist", "left", { prop: "orb", flight: 0.55, arc: 1.5 }) },
    E: { name: "Fog Bank", desc: "A thick smoke that blocks sight for 15 s.", kind: "smoke", cooldown: 25, range: 40, radius: 3.5, duration: 15, cast: c(0.35, 0.25, "raise", "left") },
    X: { name: "Tide Shift", desc: "Sink into the floor and come up anywhere you aim.", kind: "shift", cost: 7, range: 60, duration: 2, cast: c(2, 0.3, "kneelPress", "both", { root: true }) },
  } },
  { id: "lumen", name: "Lumen", role: "Intel", color: "#ffe14a", blurb: "Finds you, marks you, then lights you up through the walls.", abilities: {
    C: { name: "Moth", desc: "A glowing moth that hunts the nearest enemy and makes them take more damage.", kind: "moth", price: 200, max: 2, range: 20, duration: 4, amount: 25, cast: c(0.3, 0.2, "palmUp", "left", { prop: "moth", flight: 0.4, arc: 0.6 }) },
    Q: { name: "Sunstroke", desc: "A blast through a wall that scorches and dazes anyone behind it.", kind: "concuss", price: 250, max: 1, range: 15, radius: 3, duration: 2.5, cast: c(0.35, 0.3, "punch", "left") },
    E: { name: "Lantern", desc: "A lamp-dart that reveals enemies it can see. Shoot it out.", kind: "reveal", cooldown: 35, range: 30, radius: 15, duration: 2, cast: c(0.25, 0.25, "wristShot", "left", { prop: "wristBow", flight: 0.35, arc: 0.4 }) },
    X: { name: "Solar Lance", desc: "Three beams of light that pierce every wall.", kind: "lance", cost: 7, range: 60, duration: 6, amount: 75, cast: c(0.4, 0, "palmOut", "right") },
  } },
  { id: "anvil", name: "Anvil", role: "Anchor", color: "#c9d2dc", blurb: "Rivets, steel and a gun that never sleeps. Holds a site alone.", abilities: {
    C: { name: "Rivet", desc: "A tripwire that pins the first enemy who crosses it.", kind: "trap", price: 200, max: 2, range: 6, radius: 10, duration: 2, cast: c(0.6, 0.25, "kneelHammer", "both", { prop: "rivetGun", root: true }) },
    Q: { name: "Sentry", desc: "A sentry that arms after 1.5 s and guards an angle. 150 HP: it can be destroyed.", kind: "turret", price: 300, max: 1, range: 25, amount: 7, cast: c(0.5, 0.3, "tossKick", "left", { prop: "turret", flight: 0.35, arc: 0.4 }) },
    E: { name: "Forge Wall", desc: "A tall steel wall that rises out of the floor.", kind: "wall", cooldown: 40, range: 12, duration: 20, amount: 6, cast: c(0.4, 0.3, "slam", "both", { root: true }) },
    X: { name: "Lockdown", desc: "An anvil that, if it isn't destroyed, disarms everyone near it.", kind: "detain", cost: 8, range: 20, radius: 12, duration: 5, cast: c(0.55, 0.35, "heave", "both", { prop: "anvil", flight: 0.6, arc: 2 }) },
  } },
  { id: "mend", name: "Mend", role: "Anchor", color: "#7be36b", blurb: "Thorns for the enemy, life for the team, and a seed that brings a fallen friend back.", abilities: {
    C: { name: "Thornbed", desc: "Brambles that cut anyone who runs through them.", kind: "thorns", price: 200, max: 2, range: 20, radius: 3.5, duration: 10, amount: 6, cast: c(0.25, 0.25, "scatter", "left", { prop: "seeds", flight: 0.5, arc: 1.5 }) },
    Q: { name: "Graft", desc: "Wrap yourself or an aimed ally in a 50-point bark shield.", kind: "shield", price: 250, max: 1, range: 20, amount: 50, duration: 10, cast: c(0.25, 0.2, "palmOut", "left") },
    E: { name: "Salve", desc: "Heal an aimed ally by 60, or yourself by 30.", kind: "heal", cooldown: 40, range: 20, amount: 60, duration: 3, cast: c(0.35, 0.2, "squeeze", "left", { prop: "vial" }) },
    X: { name: "Second Spring", desc: "Bring a fallen teammate back to life.", kind: "revive", cost: 7, range: 3, duration: 1.5, amount: 60, cast: c(1.5, 0.4, "kneelChannel", "both", { root: true }) },
  } },
];

export const heroById = (id: string) => HEROES.find((h) => h.id === id) ?? HEROES[0]!;

/** Ability sources that can deal damage, by kind: the kill feed names them. */
const DAMAGE_KINDS = ["cluster", "fire", "thorns", "turret", "talons", "lance"] as const;
/** Kill-feed label for a damage source: a gun's name, "Knife", "Charge", or the ability's name. */
export function sourceName(weapon: string): string {
  if (Object.hasOwn(WEAPONS, weapon)) return WEAPONS[weapon]!.name;
  if (weapon === "knife") return "Knife";
  if (weapon === "charge") return "Charge";
  if ((DAMAGE_KINDS as readonly string[]).includes(weapon)) {
    for (const h of HEROES) for (const k of ["C", "Q", "E", "X"] as const) if (h.abilities[k].kind === weapon) return h.abilities[k].name;
  }
  return weapon;
}
