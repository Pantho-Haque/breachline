import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULTS, DEFAULT_CROSSHAIR, DEFAULT_KEYS, load, recordMatch, save, type MatchRecord } from "./storage";
import { MASTERY_TIERS, levelOf, masteryOf, masteryToNext, today, xpFor, xpToNext } from "./progress";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

describe("local storage", () => {
  beforeEach(() => { (globalThis as { localStorage?: unknown }).localStorage = memory(); });

  it("returns defaults when empty, round-trips a save", () => {
    expect(load("profile").name).toBe("Player");
    save("profile", { name: "Ada", hero: "helper", difficulty: "hard", mode: "fast", trained: true, map: "mirpur", thumbs: false });
    expect(load("profile")).toEqual({ name: "Ada", hero: "helper", difficulty: "hard", mode: "fast", trained: true, map: "mirpur", thumbs: false });
    localStorage.setItem("tokkor:v1:profile", JSON.stringify({ name: "Old" })); // a save from before training existed
    expect(load("profile").trained).toBe(false);
  });

  it("a save from when the game was called Breachline carries over, until there is a newer one", () => {
    localStorage.setItem("breachline:v1:profile", JSON.stringify({ name: "Purono" }));
    expect(load("profile").name).toBe("Purono");
    save("profile", { ...load("profile"), name: "Notun" });
    expect(load("profile").name).toBe("Notun");
  });

  it("fills keys added after an old save", () => {
    localStorage.setItem("tokkor:v1:settings", JSON.stringify({ fov: 100, keys: { jump: "KeyJ" } }));
    const s = load("settings");
    expect(s.fov).toBe(100);
    expect(s.keys.jump).toBe("KeyJ");
    expect(s.keys.forward).toBe(DEFAULT_KEYS.forward);
  });

  it("an old key map without the Charge-drop and tactical-map keys gets them", () => {
    const { dropCharge: _d, tacmap: _t, ...old } = DEFAULT_KEYS;
    localStorage.setItem("tokkor:v1:settings", JSON.stringify({ keys: { ...old, use: "KeyE" } }));
    const k = load("settings").keys;
    expect(k.dropCharge).toBe("Digit4");
    expect(k.tacmap).toBe("KeyM");
    expect(k.use).toBe("KeyE");
    // the player already put their ultimate on 4: it stays theirs and Drop the Charge starts unbound
    localStorage.setItem("tokkor:v1:settings", JSON.stringify({ keys: { ...old, abilityX: "Digit4" } }));
    const k2 = load("settings").keys;
    expect(k2.abilityX).toBe("Digit4");
    expect(k2.dropCharge).toBe("");
    expect(k2.tacmap).toBe("KeyM");
  });

  it("thumb settings: an old save gets the defaults, odd values are pulled back in range", () => {
    localStorage.setItem("tokkor:v1:settings", JSON.stringify({ sensitivity: 2 }));
    expect(load("settings").touch).toEqual(DEFAULTS.settings.touch);
    localStorage.setItem("tokkor:v1:settings", JSON.stringify({ touch: { gyro: "sideways", opacity: 0, layout: { fire: { x: -0.1, y: 9, s: 40 }, aim: "no" } } }));
    expect(load("settings").touch).toEqual({ ...DEFAULTS.settings.touch, opacity: 0.3, layout: { fire: { x: -0.1, y: 1, s: 1.8 } } });
  });
  it("keeps a saved crosshair and fills crosshair fields an old save lacks", () => {
    expect(load("settings").crosshair).toEqual(DEFAULT_CROSSHAIR);
    localStorage.setItem("tokkor:v1:settings", JSON.stringify({ crosshair: { color: "#ff00ff", gap: 2 } }));
    expect(load("settings").crosshair).toEqual({ ...DEFAULT_CROSSHAIR, color: "#ff00ff", gap: 2 });
  });

  it("never throws when storage is blocked or holds junk", () => {
    (globalThis as { localStorage?: unknown }).localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    expect(load("stats").matches).toBe(0);
    expect(() => save("stats", load("stats"))).not.toThrow();
    (globalThis as { localStorage?: unknown }).localStorage = memory();
    localStorage.setItem("tokkor:v1:history", "{not json");
    expect(load("history")).toEqual([]);
  });

  it("keeps the last 20 matches and running totals", () => {
    for (let i = 0; i < 25; i++) recordMatch({ at: i, result: i % 2 ? "win" : "loss", score: [5, 3], hero: "rider", map: "kiln", difficulty: "normal", kills: 2, deaths: 1, assists: 0, headshots: 1, seconds: 600 }, 10, 4);
    expect(load("history")).toHaveLength(20);
    expect(load("history")[0]!.at).toBe(24);
    const s = load("stats");
    expect(s.matches).toBe(25);
    expect(s.wins).toBe(12);
    expect(s.kills).toBe(50);
  });

  it("hero mastery: each hero levels on its own from its matches' XP, without the first-win doubling", () => {
    const rec = (hero: string, result: MatchRecord["result"], at: number): MatchRecord => ({ at, result, score: [5, 3], hero, map: "kiln", difficulty: "normal", kills: 4, deaths: 2, assists: 1, headshots: 1, seconds: 600 });
    const day = new Date(2026, 10, 14, 12).getTime();
    const first = recordMatch(rec("rider", "win", day), 10, 4); // the day's first win: account XP doubles, mastery doesn't
    expect(first.gain.firstWin).toBeGreaterThan(0);
    expect(first.hero).toEqual({ id: "rider", gain: first.gain.total - first.gain.firstWin, before: 0, after: first.gain.total - first.gain.firstWin });
    const second = recordMatch(rec("rider", "win", day + 1000), 10, 4);
    expect(second.gain.firstWin).toBe(0);
    expect(second.hero.before).toBe(first.hero.after);
    expect(second.hero.after).toBe(first.hero.after + second.gain.total);
    const other = recordMatch(rec("guard", "loss", day + 2000), 10, 4);
    expect(other.hero.before).toBe(0);
    expect(load("mastery")).toEqual({ rider: second.hero.after, guard: other.hero.after });
  });

  it("a save from before the heroes got their own names keeps its hero, history and mastery; a player called ember stays ember", () => {
    localStorage.setItem("tokkor:v1:profile", JSON.stringify({ name: "ember", hero: "murk" }));
    localStorage.setItem("tokkor:v1:mastery", JSON.stringify({ kestrel: 500, mend: 40 }));
    localStorage.setItem("tokkor:v1:history", JSON.stringify([{ at: 1, result: "win", score: [5, 2], hero: "lumen", map: "kiln" }]));
    expect(load("profile")).toMatchObject({ name: "ember", hero: "helper" });
    expect(load("mastery")).toEqual({ rider: 500, ammu: 40 });
    expect(load("history")[0]!.hero).toBe("news");
  });

  it("a corrupt mastery save keeps only real non-negative numbers", () => {
    localStorage.setItem("tokkor:v1:mastery", JSON.stringify({ rider: 500, guard: "lots", ammu: -4, news: null, helper: 1e400 }));
    expect(load("mastery")).toEqual({ rider: 500 });
    localStorage.setItem("tokkor:v1:mastery", "[1,2]");
    expect(load("mastery")).toEqual({});
    localStorage.setItem("tokkor:v1:mastery", "{not json");
    expect(load("mastery")).toEqual({});
  });
});

describe("mastery levels", () => {
  it("800 XP to level 2, 200 more each level; a tier every five levels, Master from 21 on", () => {
    expect(masteryOf(0)).toEqual({ level: 1, into: 0, need: 800, tier: "Bronze" });
    expect(masteryOf(799).level).toBe(1);
    expect(masteryOf(800)).toMatchObject({ level: 2, into: 0, need: 1000 });
    const at = (level: number) => Array.from({ length: level - 1 }, (_, i) => masteryToNext(i + 1)).reduce((a, b) => a + b, 0);
    expect(masteryOf(at(5)).tier).toBe("Bronze");
    expect(masteryOf(at(6)).tier).toBe("Silver");
    expect(masteryOf(at(16)).tier).toBe("Platinum");
    expect(masteryOf(at(21)).tier).toBe(MASTERY_TIERS.at(-1));
    expect(masteryOf(at(60)).tier).toBe("Master");
    expect(masteryOf(-50).level).toBe(1);
  });
});

describe("account XP and levels", () => {
  const rec = (o: Partial<MatchRecord> = {}): MatchRecord => ({ at: 0, result: "win", score: [5, 2], hero: "rider", map: "kiln", difficulty: "normal", kills: 10, deaths: 3, assists: 4, headshots: 2, seconds: 600, ...o });
  it("a match is worth 100, 30 a round won, 15 a kill and 5 an assist, 250 a win or 100 a draw; the day's first win doubles it", () => {
    expect(xpFor(rec(), false)).toEqual({ match: 100, rounds: 150, combat: 170, result: 250, firstWin: 0, total: 670 });
    expect(xpFor(rec(), true)).toMatchObject({ firstWin: 670, total: 1340 });
    expect(xpFor(rec({ result: "loss", score: [2, 5] }), true)).toMatchObject({ result: 0, rounds: 60, firstWin: 0, total: 330 }); // a loss can't be a first win
    expect(xpFor(rec({ result: "draw", score: [4, 4], kills: 0, assists: 0 }), false).total).toBe(100 + 120 + 100);
    expect(xpFor(rec({ result: "loss", score: [0, 5], kills: 0, assists: 0 }), false).total).toBe(100); // turning up still counts
  });
  it("1,000 XP to level 2, 150 more each level; the bar never shows past full", () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 1000 });
    expect(levelOf(999).level).toBe(1);
    expect(levelOf(1000)).toEqual({ level: 2, into: 0, need: 1150 });
    expect(levelOf(2149)).toMatchObject({ level: 2, into: 1149 });
    expect(levelOf(2150).level).toBe(3);
    expect(xpToNext(10)).toBe(2350);
    for (let xp = 0; xp < 200_000; xp += 777) { const l = levelOf(xp); expect(l.into).toBeLessThan(l.need); expect(l.into).toBeGreaterThanOrEqual(0); }
    expect(levelOf(-5).level).toBe(1);
    expect(levelOf(1000.9).level).toBe(2);
  });
  it("the first-win day is the local calendar day, zero-padded", () => {
    expect(today(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(today(new Date(2026, 11, 31, 0, 0))).toBe("2026-12-31");
  });
});
