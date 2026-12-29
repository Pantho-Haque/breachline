import { describe, expect, it } from "vitest";
import { WEAPONS, type Player } from "@tokkor/game";
import { reloadCues, reloadProgress, wasEmpty } from "./reload";

it("every reload sounds: each cue inside it, in order, heard once as it plays; an empty gun's action is worked last", () => {
  for (const id of Object.keys(WEAPONS).filter((id) => id !== "knife")) for (const empty of [false, true]) {
    const all = [...reloadCues(id, 0, 1, empty)], heard: string[] = [];
    expect(all.length, id).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) heard.push(...reloadCues(id, i / 60, (i + 1) / 60, empty));
    expect(heard, id).toEqual(all);
  }
  expect([...reloadCues("ranger", 0, 1, true)].at(-1)).toBe("rack");
  expect(reloadCues("ranger", 0, 1)).not.toContain("rack");
});

it("a gun was empty until its reload ends", () => {
  expect(wasEmpty({ ammo: { pip: { mag: 0 } } } as unknown as Player, "pip")).toBe(true);
  expect(wasEmpty({ ammo: { pip: { mag: 3 } } } as unknown as Player, "pip")).toBe(false);
});

describe("reloadProgress", () => {
  const p = (over: Partial<Player>) => ({ slot: "primary", primary: "ranger", sidearm: "pip", reloadUntil: 0, buffs: { haste: 0 }, ...over }) as unknown as Player;
  it("is -1 when not reloading, 0 → 1 across the weapon's reload, faster hasted", () => {
    expect(reloadProgress(p({}), 5)).toBe(-1);
    expect(reloadProgress(p({ reloadUntil: 5 + 2.4 }), 5)).toBeCloseTo(0);
    expect(reloadProgress(p({ reloadUntil: 5 + 1.2 }), 5)).toBeCloseTo(0.5);
    expect(reloadProgress(p({ reloadUntil: 5 + 0.84, buffs: { haste: 9 } } as Partial<Player>), 5)).toBeCloseTo(0.5);
    expect(reloadProgress(p({ slot: "sidearm", reloadUntil: 5 + 0.75 }), 5)).toBeCloseTo(0.5);
  });
});
