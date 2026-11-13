import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CROSSHAIR, DEFAULT_KEYS, load, recordMatch, save } from "./storage";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

describe("local storage", () => {
  beforeEach(() => { (globalThis as { localStorage?: unknown }).localStorage = memory(); });

  it("returns defaults when empty, round-trips a save", () => {
    expect(load("profile").name).toBe("Player");
    save("profile", { name: "Ada", hero: "murk", difficulty: "hard", mode: "fast" });
    expect(load("profile")).toEqual({ name: "Ada", hero: "murk", difficulty: "hard", mode: "fast" });
  });

  it("fills keys added after an old save", () => {
    localStorage.setItem("breachline:v1:settings", JSON.stringify({ fov: 100, keys: { jump: "KeyJ" } }));
    const s = load("settings");
    expect(s.fov).toBe(100);
    expect(s.keys.jump).toBe("KeyJ");
    expect(s.keys.forward).toBe(DEFAULT_KEYS.forward);
  });

  it("an old key map without the Charge-drop and tactical-map keys gets them", () => {
    const { dropCharge: _d, tacmap: _t, ...old } = DEFAULT_KEYS;
    localStorage.setItem("breachline:v1:settings", JSON.stringify({ keys: { ...old, use: "KeyE" } }));
    const k = load("settings").keys;
    expect(k.dropCharge).toBe("Digit4");
    expect(k.tacmap).toBe("KeyM");
    expect(k.use).toBe("KeyE");
    // the player already put their ultimate on 4: it stays theirs and Drop the Charge starts unbound
    localStorage.setItem("breachline:v1:settings", JSON.stringify({ keys: { ...old, abilityX: "Digit4" } }));
    const k2 = load("settings").keys;
    expect(k2.abilityX).toBe("Digit4");
    expect(k2.dropCharge).toBe("");
    expect(k2.tacmap).toBe("KeyM");
  });

  it("keeps a saved crosshair and fills crosshair fields an old save lacks", () => {
    expect(load("settings").crosshair).toEqual(DEFAULT_CROSSHAIR);
    localStorage.setItem("breachline:v1:settings", JSON.stringify({ crosshair: { color: "#ff00ff", gap: 2 } }));
    expect(load("settings").crosshair).toEqual({ ...DEFAULT_CROSSHAIR, color: "#ff00ff", gap: 2 });
  });

  it("never throws when storage is blocked or holds junk", () => {
    (globalThis as { localStorage?: unknown }).localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    expect(load("stats").matches).toBe(0);
    expect(() => save("stats", load("stats"))).not.toThrow();
    (globalThis as { localStorage?: unknown }).localStorage = memory();
    localStorage.setItem("breachline:v1:history", "{not json");
    expect(load("history")).toEqual([]);
  });

  it("keeps the last 20 matches and running totals", () => {
    for (let i = 0; i < 25; i++) recordMatch({ at: i, result: i % 2 ? "win" : "loss", score: [5, 3], hero: "kestrel", map: "kiln", difficulty: "normal", kills: 2, deaths: 1, assists: 0, headshots: 1, seconds: 600 }, 10, 4);
    expect(load("history")).toHaveLength(20);
    expect(load("history")[0]!.at).toBe(24);
    const s = load("stats");
    expect(s.matches).toBe(25);
    expect(s.wins).toBe(12);
    expect(s.kills).toBe(50);
  });
});
