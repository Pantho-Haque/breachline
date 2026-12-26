// Every storage key against corrupt, foreign or outdated saves, plus the team colours that read the settings.
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CROSSHAIR, DEFAULT_KEYS, DEFAULTS, load, rebind, recordMatch, save, type Action, type MatchRecord } from "./storage";
import { ALLY, ENEMY, HIGHLIGHTS, teamColors, teamVars } from "./team";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0, m };
};
let store: ReturnType<typeof memory>;
const put = (k: string, raw: string) => store.setItem(`tokkor:v1:${k}`, raw);
const KEYS = ["profile", "settings", "history", "stats", "mastery"] as const;
const JUNK = ["{not json", "null", "42", "\"text\"", "true", "[]", "{}", "[1,2,3]", "{\"keys\":null,\"crosshair\":null}"];
const rec = (over: Partial<MatchRecord> = {}): MatchRecord => ({ at: 1, result: "win", score: [5, 3], hero: "kestrel", map: "kiln", difficulty: "normal", kills: 2, deaths: 1, assists: 0, headshots: 1, seconds: 600, ...over });

beforeEach(() => { store = memory(); (globalThis as { localStorage?: unknown }).localStorage = store; });

describe("storage: every key survives junk", () => {
  for (const k of KEYS) for (const raw of JUNK) {
    it(`${k} ← ${raw}`, () => {
      put(k, raw);
      const v = load(k) as unknown;
      // the shape the game reads is always there
      if (Array.isArray(DEFAULTS[k])) { expect(Array.isArray(v)).toBe(true); return; }
      expect(v && typeof v === "object" && !Array.isArray(v)).toBe(true);
      for (const [field, def] of Object.entries(DEFAULTS[k])) expect(typeof (v as Record<string, unknown>)[field], `${k}.${field}`).toBe(typeof def);
      // a root that isn't an object (a string, an array) is not a save: no "0", "1", … fields spread in from it
      expect(Object.keys(v as object).filter((f) => /^\d+$/.test(f))).toEqual([]);
      if (k === "settings") {
        const s = v as typeof DEFAULTS.settings;
        expect(Object.keys(s.keys).sort()).toEqual(Object.keys(DEFAULT_KEYS).sort());
        expect(s.crosshair).toEqual(DEFAULT_CROSSHAIR);
      }
    });
  }
});

describe("storage: values of the wrong type fall back per field", () => {
  it("settings with wrong field types never reach the game as NaN, strings or out-of-range numbers", () => {
    put("settings", JSON.stringify({ fov: "wide", sensitivity: null, volume: 7, musicVolume: -1, voice: "yes", preset: "ultra", keys: { jump: 42 }, crosshair: { length: "long" } }));
    const s = load("settings");
    expect(typeof s.fov).toBe("number");
    expect(Number.isFinite(s.sensitivity)).toBe(true);
    expect(s.volume).toBeGreaterThanOrEqual(0); expect(s.volume).toBeLessThanOrEqual(1);
    expect(s.musicVolume).toBeGreaterThanOrEqual(0); expect(s.musicVolume).toBeLessThanOrEqual(1);
    expect(typeof s.voice).toBe("boolean");
    expect(["low", "medium", "high"]).toContain(s.preset);
    expect(typeof s.keys.jump).toBe("string");
    expect(typeof s.crosshair.length).toBe("number");
  });

  it("stats with string counters keep counting as numbers", () => {
    put("stats", JSON.stringify({ ...DEFAULTS.stats, kills: "5", matches: "1" }));
    recordMatch(rec({ kills: 2 }), 10, 4);
    const s = load("stats");
    expect(s.kills).toBe(7);
    expect(s.matches).toBe(2);
  });

  it("history drops entries that aren't match records", () => {
    put("history", JSON.stringify([null, 5, rec({ at: 9 }), { foo: 1 }]));
    const h = load("history");
    expect(h).toHaveLength(1);
    expect(h[0]!.at).toBe(9);
  });

  it("a profile with an unknown mode or difficulty falls back to the default", () => {
    put("profile", JSON.stringify({ name: "Ada", hero: "kestrel", difficulty: "nightmare", mode: "battle-royale", map: "atlantis" }));
    const p = load("profile");
    expect(p.name).toBe("Ada");
    expect(p.map).toBe("random"); // a map that no longer exists plays a random one
    expect(["easy", "normal", "hard"]).toContain(p.difficulty);
    expect(["standard", "fast", "practice", "deathmatch"]).toContain(p.mode);
  });
});

describe("storage: key-map migration", () => {
  it("never leaves two actions on one key", () => {
    // an old save from before Charge-drop (4) and the tactical map (M): the player had M on reload and 4 on the ult
    put("settings", JSON.stringify({ keys: { reload: "KeyM", abilityX: "Digit4" } }));
    const k = load("settings").keys;
    const bound = Object.values(k).filter(Boolean);
    expect(new Set(bound).size).toBe(bound.length);
    expect(k.reload).toBe("KeyM");
    expect(k.tacmap).toBe("");
    expect(k.dropCharge).toBe("");
  });

  it("defaults are deep copies: changing what load() returned never changes the defaults", () => {
    const s = load("settings");
    s.keys.jump = "KeyJ"; s.crosshair.gap = 99;
    expect(DEFAULTS.settings.keys.jump).toBe("Space");
    expect(DEFAULT_CROSSHAIR.gap).toBe(6);
    put("settings", JSON.stringify({ fov: 100 }));
    const s2 = load("settings");
    s2.keys.forward = "KeyZ"; s2.crosshair.color = "#000";
    expect(DEFAULT_KEYS.forward).toBe("KeyW");
    expect(DEFAULT_CROSSHAIR.color).toBe("#7dffd0");
    put("stats", "{}");
    const st = load("stats");
    st.kills = 5;
    expect(DEFAULTS.stats.kills).toBe(0);
  });

  it("save then load round-trips every key", () => {
    const values = {
      profile: { name: "Ada", hero: "murk", difficulty: "hard", mode: "fast", trained: true, map: "uttara", thumbs: false },
      settings: { ...structuredClone(DEFAULTS.settings), fov: 105, keys: { ...DEFAULT_KEYS, jump: "KeyJ" }, crosshair: { ...DEFAULT_CROSSHAIR, dot: false } },
      history: [rec()],
      stats: { ...DEFAULTS.stats, kills: 3 },
      mastery: { kestrel: 1200, mend: 40 },
    } as const;
    for (const k of KEYS) { save(k, values[k] as never); expect(load(k)).toEqual(values[k]); }
  });

  it("no localStorage at all (server render) is the defaults", () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    for (const k of KEYS) expect(load(k)).toEqual(DEFAULTS[k]);
    expect(() => save("stats", DEFAULTS.stats)).not.toThrow();
  });

  it("a full quota on save keeps playing", () => {
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => { throw new DOMException("full", "QuotaExceededError"); } };
    expect(() => recordMatch(rec(), 1, 1)).not.toThrow();
  });
});

describe("team colours", () => {
  it("allies are always azure; the enemy takes an offered highlight, anything else is red", () => {
    expect(teamColors({ highlight: "#ffb000" })).toEqual({ ally: ALLY, enemy: "#ffb000" });
    for (const h of ["#ffe14d", "#b56cff", "", "red", "#FF3B6B"]) expect(teamColors({ highlight: h }).enemy, h).toBe(ENEMY);
    for (const h of HIGHLIGHTS) expect(teamColors({ highlight: h.value }).enemy).toBe(h.value);
    expect(teamVars({ highlight: "#ffb000" })).toEqual({ "--ally": ALLY, "--enemy": "#ffb000" });
    expect(teamVars(DEFAULTS.settings)).toEqual({ "--ally": ALLY, "--enemy": ENEMY });
  });

  it("no highlight reads as the ally colour", () => {
    for (const h of HIGHLIGHTS) expect(h.value.toLowerCase()).not.toBe(ALLY.toLowerCase());
  });
});

describe("settings: every value the game reads is in range after a reload", () => {
  const settings = (raw: object) => { put("settings", JSON.stringify(raw)); return load("settings"); };

  it("sensitivity and FOV clamp to the sliders' ranges; the bounds themselves are kept", () => {
    expect([settings({ sensitivity: 0, fov: 10 }).sensitivity, settings({ sensitivity: 0, fov: 10 }).fov]).toEqual([0.2, 70]);
    expect([settings({ sensitivity: 50, fov: 400 }).sensitivity, settings({ sensitivity: 50, fov: 400 }).fov]).toEqual([3, 110]);
    expect([settings({ sensitivity: 0.2, fov: 110 }).sensitivity, settings({ sensitivity: 3, fov: 70 }).fov]).toEqual([0.2, 70]);
    expect(settings({ sensitivity: -1 }).sensitivity).toBe(0.2); // a negative one would turn the view the wrong way
  });

  it("non-finite numbers (\"Infinity\", NaN as a string, a blank string) are the defaults, not a clamp edge", () => {
    for (const v of ["Infinity", "-Infinity", "NaN", "", "  ", "1e999"]) {
      const s = settings({ sensitivity: v, fov: v, volume: v });
      expect([s.sensitivity, s.fov, s.volume], v).toEqual([DEFAULTS.settings.sensitivity, DEFAULTS.settings.fov, DEFAULTS.settings.volume]);
    }
  });

  it("switches of the wrong type keep their defaults (no truthy \"false\")", () => {
    const s = settings({ reducedFlash: "false", aimToggle: 1, minimapRotate: null, menuSound: "no", voice: 0 });
    expect([s.reducedFlash, s.aimToggle, s.minimapRotate, s.menuSound, s.voice]).toEqual([false, false, false, true, true]);
  });

  it("the crosshair clamps to the editor's ranges (length 0–20, gap 0–20, thickness 1–6)", () => {
    let c = settings({ crosshair: { length: 999, gap: -40, thickness: 0 } }).crosshair;
    expect([c.length, c.gap, c.thickness]).toEqual([20, 0, 1]); // thickness 0 would hide the dot and every line
    c = settings({ crosshair: { length: -3, gap: 500, thickness: 99 } }).crosshair;
    expect([c.length, c.gap, c.thickness]).toEqual([0, 20, 6]);
    c = settings({ crosshair: { length: 0, gap: 20, thickness: 6 } }).crosshair;
    expect([c.length, c.gap, c.thickness]).toEqual([0, 20, 6]);
  });

  it("a crosshair colour the picker can't show (or an empty one, an invisible crosshair) is the default", () => {
    for (const bad of ["", "red", "#fff", "#12345", "#1234567", "url(x)", "#ggg000"]) expect(settings({ crosshair: { color: bad } }).crosshair.color, bad).toBe(DEFAULT_CROSSHAIR.color);
    expect(settings({ crosshair: { color: "#AbCd09" } }).crosshair.color).toBe("#AbCd09");
  });

  it("an enemy highlight that isn't a string is the default; an old offered one reads as red", () => {
    expect(settings({ highlight: 7 }).highlight).toBe(DEFAULTS.settings.highlight);
    expect(teamColors(settings({ highlight: "#b56cff" })).enemy).toBe(ENEMY);
  });

  it("keys: unknown actions are dropped, a key the player left unbound stays unbound, an array is no key map", () => {
    const k = settings({ keys: { fly: "KeyJ", jump: "", toString: "KeyK" } }).keys;
    expect(Object.keys(k).sort()).toEqual(Object.keys(DEFAULT_KEYS).sort());
    expect(k.jump).toBe("");
    expect(Object.values(k)).not.toContain("KeyJ");
    expect(settings({ keys: ["KeyW", "KeyS"] }).keys).toEqual(DEFAULT_KEYS);
  });
});

describe("rebind: every action", () => {
  const ACTIONS = Object.keys(DEFAULT_KEYS) as Action[];
  const dupes = (k: Record<Action, string>) => { const b = Object.values(k).filter(Boolean); return b.length - new Set(b).size; };

  it("each action can take a free key; nothing else moves", () => {
    for (const a of ACTIONS) {
      const k = rebind(DEFAULT_KEYS, a, "KeyJ");
      expect(k[a], a).toBe("KeyJ");
      for (const b of ACTIONS) if (b !== a) expect(k[b], `${a} moved ${b}`).toBe(DEFAULT_KEYS[b]);
    }
  });

  it("each action can take every other action's key: the two swap, no key drives two actions", () => {
    for (const a of ACTIONS) for (const b of ACTIONS) {
      if (a === b) continue;
      const k = rebind(DEFAULT_KEYS, a, DEFAULT_KEYS[b]);
      expect([k[a], k[b]], `${a} ← ${b}'s key`).toEqual([DEFAULT_KEYS[b], DEFAULT_KEYS[a]]);
      expect(dupes(k)).toBe(0);
    }
  });

  it("the key it already has changes nothing; it never edits the map it was given", () => {
    const before = structuredClone(DEFAULT_KEYS);
    expect(rebind(DEFAULT_KEYS, "jump", "Space")).toEqual(DEFAULT_KEYS);
    rebind(DEFAULT_KEYS, "jump", "KeyW");
    expect(DEFAULT_KEYS).toEqual(before);
  });

  it("a key with no code (IME, media keys report \"\") is no binding: it doesn't hand the old key to the unbound actions", () => {
    const keys = { ...DEFAULT_KEYS, tacmap: "", dropCharge: "" };
    const k = rebind(keys, "forward", "");
    expect(k).toEqual(keys);
    expect(dupes(k)).toBe(0);
  });

  it("modifier keys bind like any other, and a rebound map survives a save and a reload", () => {
    let k = rebind(DEFAULT_KEYS, "jump", "AltLeft");
    k = rebind(k, "walk", "MetaRight");
    k = rebind(k, "crouch", "ShiftLeft"); // walk's old key: walk already moved off it, so nothing to swap
    save("settings", { ...structuredClone(DEFAULTS.settings), keys: k });
    expect(load("settings").keys).toEqual(k);
    expect(dupes(load("settings").keys)).toBe(0);
  });
});
