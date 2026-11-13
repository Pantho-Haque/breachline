// Untrusted item names (online clients send any string) and per-viewer event filtering.
import { describe, expect, it } from "vitest";
import { buy, buyFor, createMatch, requestGun, sell, snapshot, step, visibleEvents, type GameEvent, type PlayerSetup } from "./index";

const six = (): PlayerSetup[] => ["p0", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["kestrel", "anvil", "murk", "ember", "lumen", "mend"][i]!, bot: i > 0 }));

describe("untrusted item names", () => {
  it("prototype names (toString, __proto__, constructor, hasOwnProperty) neither buy, sell, request nor gift anything", () => {
    const m = createMatch({ players: six(), seed: 1 });
    const p = m.players[0]!, funds = p.funds, sidearm = p.sidearm;
    for (const item of ["toString", "__proto__", "constructor", "hasOwnProperty", "valueOf"]) {
      expect(buy(m, "p0", item)).toBe(false);
      expect(sell(m, "p0", item)).toBe(false);
      expect(requestGun(m, "p0", item)).toBe(false);
      expect(buyFor(m, "b1", "p0", item)).toBe(false);
    }
    expect([typeof p.funds, p.funds, p.sidearm]).toEqual(["number", funds, sidearm]);
    expect(() => { for (let i = 0; i < 300; i++) step(m, 1 / 30, {}); }).not.toThrow();
  });
});

describe("visibleEvents", () => {
  it("team talk (ping, call, request, gift, nogift) only reaches the sender's team; everything else reaches all", () => {
    const m = createMatch({ players: six(), seed: 1 });
    const pos = { x: 0, y: 0, z: 0 };
    const events: GameEvent[] = [
      { t: "ping", id: "b3", team: 1, pos, kind: "mark" },
      { t: "call", id: "b3", team: 1, call: 0 },
      { t: "request", id: "b3", weapon: "lancer" },
      { t: "gift", id: "b4", to: "b3", weapon: "lancer" },
      { t: "nogift", id: "b3", weapon: "lancer" },
      { t: "call", id: "b1", team: 0, call: 1 },
    ] as GameEvent[];
    expect(visibleEvents(m, events, "p0").map((e) => `${e.t}:${"id" in e ? e.id : ""}`)).toEqual(["call:b1"]);
    expect(visibleEvents(m, events, "b5")).toHaveLength(5);
    expect(visibleEvents(m, events)).toHaveLength(6); // offline / no viewer: everything
    m.events = events;
    expect(snapshot(m, "p0").events).toHaveLength(1);
  });
});
