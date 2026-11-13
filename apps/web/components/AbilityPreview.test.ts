import { describe, expect, it } from "vitest";
import { HEROES, type AbilityKey } from "@breachline/game";
import { costOf, explain } from "./AbilityPreview";

const has = (text: string, n: number) => expect(text, `${n} in "${text}"`).toMatch(new RegExp(`(^|[^\\d.])${String(n).replace(".", "\\.")}([^\\d]|$)`));

describe("agent select ability captions", () => {
  for (const h of HEROES) for (const k of ["C", "Q", "E", "X"] as AbilityKey[]) {
    const a = h.abilities[k];
    it(`${h.name} ${k} (${a.name}) quotes its numbers from data.ts`, () => {
      const text = explain(a), cost = costOf(a);
      if (a.duration) has(text, a.duration);
      if (a.radius && a.radius < 999) has(text, a.radius);
      if (a.range && a.kind !== "dash") has(text, a.range);
      if (a.amount && ["fire", "heal", "shield", "healArea", "wall"].includes(a.kind)) has(text, a.amount);
      if (a.cost) has(cost, a.cost);
      else if (a.cooldown) has(cost, a.cooldown);
      else { has(cost, a.price ?? 0); if (a.max) has(cost, a.max); }
    });
  }
});
