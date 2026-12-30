// Everything a player keeps, in this browser's local storage, under versioned keys.
// Blocked or empty storage (private windows, cleared data) never breaks the game: reads fall back to defaults.
import { MAPS, heroId, type Difficulty, type Mode } from "@tokkor/game";
import { today, xpFor, type XpGain } from "./progress";

export type Action =
  | "forward" | "back" | "left" | "right" | "jump" | "crouch" | "walk" | "reload" | "use"
  | "buy" | "scoreboard" | "primary" | "sidearm" | "knife" | "abilityC" | "abilityQ" | "abilityE" | "abilityX" | "ping" | "drop" | "comms" | "reset" | "dropCharge" | "tacmap" | "inspect" | "aim" | "fire";

/** `trained`: finished the guided training (the menu stops offering it first). `map`: a map id, or "random". `thumbs`: has walked, looked and shot on a touch screen once. */
export interface Profile { name: string; hero: string; difficulty: Difficulty; mode: Mode; trained: boolean; map: string; thumbs: boolean }
export interface Settings {
  sensitivity: number; // 1 = 0.0022 rad per pixel
  aimSensitivity: number; // times that while zoomed
  fov: number; // degrees across a 16:9 screen
  volume: number; // 0..1
  musicVolume: number; // 0..1, menu and hero-select music
  menuSound: boolean; // the menu's sound on/off toggle (music and UI blips)
  voice: boolean; // the heroes' and the announcer's spoken lines, on top of the stings
  preset: "low" | "medium" | "high";
  highlight: string; // enemy highlight colour
  reducedFlash: boolean;
  aimToggle: boolean; // right mouse toggles aim instead of hold (snipers always click through their zoom levels)
  minimapRotate: boolean; // minimap turns with you instead of staying north-up
  keys: Record<Action, string>;
  crosshair: Crosshair;
  touch: TouchSettings;
}
/** Thumbs (components/TouchControls.tsx). `layout`: buttons moved from where they start, as a share of the screen, and their size. */
export interface TouchSettings {
  autoFire: boolean; // shoots by itself when the crosshair is on an enemy
  help: "off" | "normal" | "strong"; // slower turning on an enemy, and a light pull (client/aim.ts)
  leftFire: boolean; // a second fire button, for the other hand
  gyro: "off" | "aim" | "always"; gyroSpeed: number; // tilting the phone turns the view
  buzz: boolean; opacity: number;
  layout: Record<string, { x: number; y: number; s: number }>;
}
export const DEFAULT_TOUCH: TouchSettings = { autoFire: false, help: "normal", leftFire: false, gyro: "off", gyroSpeed: 1, buzz: true, opacity: 1, layout: {} };
/** Crosshair look, in CSS pixels. Length 0 hides the four lines. */
export interface Crosshair { color: string; length: number; gap: number; thickness: number; dot: boolean; outline: boolean; }
export const DEFAULT_CROSSHAIR: Crosshair = { color: "#7dffd0", length: 9, gap: 6, thickness: 2, dot: true, outline: true };
export interface MatchRecord {
  at: number; result: "win" | "loss" | "draw"; score: [number, number]; hero: string; map: string;
  difficulty: Difficulty; kills: number; deaths: number; assists: number; headshots: number; seconds: number;
}
/** Lifetime totals; `xp` is the account's (lib/progress.ts), `winDay` the last day a match was won (first-win bonus). */
export interface Stats { matches: number; wins: number; losses: number; draws: number; kills: number; deaths: number; headshots: number; shots: number; hits: number; xp: number; winDay: string; }

export const DEFAULT_KEYS: Record<Action, string> = {
  forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", jump: "Space", crouch: "ControlLeft", walk: "ShiftLeft",
  reload: "KeyR", use: "KeyF", buy: "KeyB", scoreboard: "Tab", primary: "Digit1", sidearm: "Digit2", knife: "Digit3",
  abilityC: "KeyC", abilityQ: "KeyQ", abilityE: "KeyE", abilityX: "KeyX", ping: "KeyZ", drop: "KeyG", comms: "KeyV", reset: "KeyN",
  dropCharge: "Digit4", tacmap: "KeyM", inspect: "KeyY", aim: "KeyT", fire: "KeyH",
};
export const DEFAULTS = {
  profile: { name: "Player", hero: "rider", difficulty: "easy", mode: "standard", trained: false, map: "random", thumbs: false } as Profile,
  settings: { sensitivity: 1, aimSensitivity: 1, fov: 103, volume: 0.6, musicVolume: 0.5, menuSound: true, voice: true, preset: "medium", highlight: "#ff3b6b", reducedFlash: false, aimToggle: false, minimapRotate: false, keys: DEFAULT_KEYS, crosshair: DEFAULT_CROSSHAIR, touch: DEFAULT_TOUCH } as Settings,
  history: [] as MatchRecord[],
  stats: { matches: 0, wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, headshots: 0, shots: 0, hits: 0, xp: 0, winDay: "" } as Stats,
  /** hero id → mastery XP (lib/progress.ts masteryOf) */
  mastery: {} as Record<string, number>,
  /** Best duel score at each bot level. */
  best: {} as Record<string, number>,
};
type Key = keyof typeof DEFAULTS;
const storageKey = (k: Key) => `tokkor:v1:${k}`;
/** The saved text under a `tokkor:` key, or under the game's first name (Breachline, until December 2026): players keep their progress. */
export const savedItem = (key: string) => globalThis.localStorage?.getItem(key) ?? globalThis.localStorage?.getItem(key.replace("tokkor", "breachline"));

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** A saved object over its defaults, field by field: a saved field only counts when it has the default's type. */
function typed<T extends object>(def: T, saved: unknown): T {
  const out = structuredClone(def) as Record<string, unknown>;
  if (isObj(saved)) for (const [f, d] of Object.entries(def)) {
    const v = saved[f];
    if (typeof d === "number") { const n = typeof v === "string" && v.trim() ? Number(v) : v; if (typeof n === "number" && Number.isFinite(n)) out[f] = n; } // "5" from an old save counts as 5
    else if (typeof v === typeof d && !isObj(d)) out[f] = v;
  }
  return out as T;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const oneOf = <T>(v: T, list: readonly T[], def: T) => (list.includes(v) ? v : def);
const isRecord = (h: unknown): h is MatchRecord => isObj(h) && typeof h.at === "number" && Array.isArray(h.score) && typeof h.result === "string";

export function load<K extends Key>(k: K): (typeof DEFAULTS)[K] {
  const fallback = DEFAULTS[k];
  try {
    const raw = savedItem(storageKey(k));
    if (!raw) return structuredClone(fallback);
    const value = JSON.parse(raw.replace(/([{,]\s*"(?:hero":\s*")?)([a-z]+)(?=")/g, (_, before: string, id: string) => before + heroId(id))); // heroes saved under their first ids
    if (k === "history") return (Array.isArray(value) ? value.filter(isRecord) : []) as (typeof DEFAULTS)[K];
    if (k === "mastery" || k === "best") return Object.fromEntries(Object.entries(isObj(value) ? value : {}).filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v >= 0)) as (typeof DEFAULTS)[K];
    const merged = typed(fallback as object, value) as Record<string, unknown>;
    if (k === "profile") {
      merged.difficulty = oneOf(merged.difficulty, ["easy", "normal", "hard"], DEFAULTS.profile.difficulty);
      merged.mode = oneOf(merged.mode, ["standard", "elim", "fast", "teamdm", "deathmatch", "practice"], DEFAULTS.profile.mode);
      merged.map = oneOf(merged.map, ["random", ...Object.keys(MAPS)], DEFAULTS.profile.map);
    }
    if (k === "settings") {
      const s = merged as unknown as Settings, v = isObj(value) ? value : {};
      s.volume = clamp(s.volume, 0, 1); s.musicVolume = clamp(s.musicVolume, 0, 1);
      s.sensitivity = clamp(s.sensitivity, 0.2, 3); s.aimSensitivity = clamp(s.aimSensitivity, 0.2, 2); s.fov = clamp(s.fov, 70, 110); // the Settings sliders' ranges
      s.preset = oneOf(s.preset, ["low", "medium", "high"], DEFAULTS.settings.preset);
      // a key added since the save (4, M) stays unbound if the player already uses its default for something else
      const saved = Object.fromEntries(Object.entries(isObj(v.keys) ? v.keys : {}).filter(([a, c]) => Object.hasOwn(DEFAULT_KEYS, a) && typeof c === "string"));
      if (!("aim" in saved) && saved.reset === "KeyT") delete saved.reset; // T was the practice range's until scoping needed it (30 December 2026)
      const used = new Set(Object.values(saved));
      s.keys = { ...DEFAULT_KEYS, ...saved };
      for (const [a, code] of Object.entries(DEFAULT_KEYS)) if (!(a in saved) && used.has(code)) s.keys[a as Action] = "";
      const t = (s.touch = typed(DEFAULT_TOUCH, v.touch)), moved = isObj(v.touch) && isObj(v.touch.layout) ? v.touch.layout : {};
      t.help = oneOf(t.help, ["off", "normal", "strong"], "normal");
      t.gyro = oneOf(t.gyro, ["off", "aim", "always"], "off"); t.gyroSpeed = clamp(t.gyroSpeed, 0.2, 3); t.opacity = clamp(t.opacity, 0.3, 1);
      t.layout = Object.fromEntries(Object.entries(moved).filter(([, b]) => isObj(b)).map(([k, b]) => { const p = typed({ x: 0, y: 0, s: 1 }, b); return [k, { x: clamp(p.x, -1, 1), y: clamp(p.y, -1, 1), s: clamp(p.s, 0.6, 1.8) }]; }));
      const x = (s.crosshair = typed(DEFAULT_CROSSHAIR, v.crosshair)); // the Crosshair sliders' ranges; a colour the picker can show
      x.length = clamp(x.length, 0, 20); x.gap = clamp(x.gap, 0, 20); x.thickness = clamp(x.thickness, 1, 6);
      if (!/^#[0-9a-f]{6}$/i.test(x.color)) x.color = DEFAULT_CROSSHAIR.color;
    }
    return merged as unknown as (typeof DEFAULTS)[K];
  } catch {
    return structuredClone(fallback);
  }
}

/** Bind `action` to `code`; an action that already held `code` takes the old key (a swap), so no key drives two
 *  actions and none is silently lost. */
export function rebind(keys: Record<Action, string>, action: Action, code: string): Record<Action, string> {
  if (!code) return keys; // IME / virtual / media keys report code "": not a binding (it would hand the old key to every unbound action)
  const out = { ...keys, [action]: code };
  for (const a of Object.keys(out) as Action[]) if (a !== action && out[a] === code) out[a] = keys[action];
  return out;
}
export function save<K extends Key>(k: K, value: (typeof DEFAULTS)[K]) {
  try { globalThis.localStorage?.setItem(storageKey(k), JSON.stringify(value)); } catch { /* storage full or blocked: keep playing */ }
}

/** The name shown in a match: no invisible or control characters, single spaces, at most 16 characters; blank is
 *  "Player". The menu stores what was typed; every screen that shows the name goes through this. */
export function callsign(raw: string | null | undefined): string {
  const s = [...String(raw ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim()].slice(0, 16).join("").trim();
  return s || "Player";
}

/** What a finished match earned: account XP (and the total before and after), and the hero's mastery XP. */
export interface MatchXp { gain: XpGain; before: number; after: number; hero: { id: string; gain: number; before: number; after: number } }

/** Saves a finished match; returns the XP it earned, the account and hero mastery totals before and after. */
export function recordMatch(rec: MatchRecord, shots: number, hits: number): MatchXp {
  save("history", [rec, ...load("history")].slice(0, 20));
  const s = load("stats"), day = today(new Date(rec.at));
  const gain = xpFor(rec, s.winDay !== day), before = s.xp;
  s.matches++;
  if (rec.result === "win") { s.wins++; s.winDay = day; } else if (rec.result === "loss") s.losses++; else s.draws++;
  s.kills += rec.kills; s.deaths += rec.deaths; s.headshots += rec.headshots; s.shots += shots; s.hits += hits;
  s.xp += gain.total;
  save("stats", s);
  const mastery = load("mastery"), was = mastery[rec.hero] ?? 0, earned = gain.total - gain.firstWin;
  save("mastery", { ...mastery, [rec.hero]: was + earned });
  return { gain, before, after: s.xp, hero: { id: rec.hero, gain: earned, before: was, after: was + earned } };
}

/** The map a profile plays next: its chosen one, or a random one. */
export const pickMap = (p: Profile) => (Object.hasOwn(MAPS, p.map) ? p.map : Object.keys(MAPS)[Math.floor(Math.random() * Object.keys(MAPS).length)]!);
