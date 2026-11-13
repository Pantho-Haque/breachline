import { describe, expect, it } from "vitest";
import { createMatch } from "@breachline/game";
import { statusOf } from "./status";

const me = () => createMatch({ seed: 1, players: [{ id: "a", name: "A", team: 0, hero: "kestrel", bot: false }, { id: "b", name: "B", team: 1, hero: "anvil", bot: false }] }).players[0]!;

describe("status pills", () => {
  it("none when nothing acts on you, or when dead", () => {
    const p = me();
    expect(statusOf(p, 10)).toEqual([]);
    p.buffs.exposed = 20; p.alive = false;
    expect(statusOf(p, 10)).toEqual([]);
  });

  it("each timed status counts down; area ones have no timer; buffs are good", () => {
    const p = me(), b = p.buffs;
    b.detained = 13; b.tethered = 11; b.blind = 10.5; b.concussed = 12; b.exposed = 14; b.revealed = 11.5; b.mired = 10.2; b.pulled = 10.1;
    b.furnace = 18; b.haste = 16; b.healUntil = 12; b.overshield = 37.4; b.overshieldUntil = 19;
    const s = statusOf(p, 10);
    expect(s.map((x) => x.id)).toEqual(["detained", "tethered", "blind", "concussed", "exposed", "revealed", "mired", "pulled", "furnace", "haste", "healing", "shield"]);
    expect(s.find((x) => x.id === "detained")!.left).toBeCloseTo(3);
    expect(s.find((x) => x.id === "mired")!.left).toBeNull();
    expect(s.find((x) => x.id === "shield")!.label).toBe("Shield 38");
    expect(s.filter((x) => x.good).map((x) => x.id)).toEqual(["furnace", "haste", "healing", "shield"]);
  });

  it("an expired status is gone, and a spent shield doesn't show", () => {
    const p = me();
    p.buffs.exposed = 9.99; p.buffs.overshield = 0; p.buffs.overshieldUntil = 50;
    expect(statusOf(p, 10)).toEqual([]);
  });
});
