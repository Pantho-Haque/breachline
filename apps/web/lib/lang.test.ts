import { describe, expect, it } from "vitest";
import { HEROES, MODES, WEAPONS } from "@tokkor/game";
import { BN_RE } from "./bn";
import { toBangla } from "./lang";

describe("toBangla", () => {
  it("finds a line whatever its case, spaces or bullet", () => {
    expect(toBangla("Lock in")).toBe("লক করো");
    expect(toBangla("  Settings ")).toBe("  সেটিংস ");
    expect(toBangla("ROUND WON")).toBe("রাউন্ড জিতেছ");
    expect(toBangla("· back in 2 s")).toBe("· 2 সেকেন্ডে ফিরছ");
  });
  it("puts names and numbers where they belong, and translates them too", () => {
    expect(toBangla("Killed by Rakib")).toBe("রাকিব মেরেছে");
    expect(toBangla("Killed by রাফি · back in 2 s")).toBe("রাফি মেরেছে · 2 সেকেন্ডে ফিরছ");
    expect(toBangla("First to 5 · sides swap after round 4")).toBe("আগে 5 রাউন্ড জিতলেই জয় · 4 রাউন্ড পর পক্ষ বদল");
    expect(toBangla("plant (team)")).toBe("চার্জ বসানো (দল)");
    expect(toBangla("12.5 m")).toBe("12.5 মিটার");
    expect(toBangla("2 of 3 ready · waiting for you")).toBe("3 জনের মধ্যে 2 জন রেডি · শুধু তুমি বাকি");
  });
  it("leaves alone what it doesn't know, digits and Bangla", () => {
    for (const s of ["Zorblax", "Settings · Zorblax", "1,200", "খেলো", ""]) expect(toBangla(s), s).toBeNull();
  });
  it("knows every hero, ability, gun and mode in the game", () => {
    const all = [...HEROES.flatMap((h) => [h.name, h.role, h.blurb, ...Object.values(h.abilities).flatMap((a) => [a.name, a.desc])]), ...Object.values(WEAPONS).map((w) => w.name), ...Object.values(MODES).flatMap((m) => [m.name, m.blurb])];
    expect(all.filter((s) => toBangla(s) === null)).toEqual([]);
  });
  it("uses only groups its patterns have", () => {
    for (const [re, to] of BN_RE) { const groups = new RegExp(`${re.source}|`).exec("")!.length - 1; for (const m of to.matchAll(/\$(\d)/g)) expect(+m[1]!, re.source).toBeLessThanOrEqual(groups); }
  });
});

it("has Bangla for every gun on the floor", () => {
  for (const w of Object.values(WEAPONS)) for (const line of [`Swap for your ${w.name}`, `Pick up · ${w.cls}`]) expect(toBangla(line) ?? line, line).not.toMatch(/[A-Za-z]/);
});
