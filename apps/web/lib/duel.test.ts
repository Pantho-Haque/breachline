import { describe, expect, it } from "vitest";
import { DUEL_MAPS, duelQuery, duelScore, newDuel, parseDuel, type Duel } from "./duel";

const read = (s: string) => parseDuel(new URLSearchParams(s));

describe("duel links", () => {
  it("carry the same duel to a friend, Bangla name included", () => {
    const d: Duel = { map: "uttara", seed: 4242, difficulty: "hard", rival: { name: "রাফি & Co", hero: "ammu", score: 1225 } };
    expect(read(duelQuery(d))).toEqual(d);
    expect(read(duelQuery(newDuel("easy", () => 0.999999)))).toEqual({ map: "uttara", seed: 99999, difficulty: "easy" });
    for (const r of [0, 0.4, 0.99]) expect(DUEL_MAPS).toContain(newDuel("easy", () => r).map);
  });
  it("made before the heroes got their own names still open", () => {
    expect(read("m=mirpur&s=5&p=10&h=anvil")!.rival!.hero).toBe("guard");
  });
  it("refuse or repair whatever else is in a link", () => {
    for (const bad of ["", "m=kiln&s=5", "m=__proto__&s=5", "m=mirpur", "m=mirpur&s=0", "m=mirpur&s=1e9", "m=mirpur&s=-4"]) expect(read(bad), bad).toBeNull();
    expect(read("m=mirpur&s=5&d=zzz&p=99999")).toEqual({ map: "mirpur", seed: 5, difficulty: "easy" }); // an impossible score: no rival
    expect(read(`m=mirpur&s=5&p=10&h=nobody&n=${"x".repeat(80)}`)!.rival).toEqual({ name: "x".repeat(16), hero: "mama", score: 10 });
    expect(read("m=mirpur&s=5&p=10&fbclid=abc")!.rival!.name).toBe("Player"); // social apps add their own fields
  });
});

it("scores kills, headshots and deaths, never below zero", () => {
  expect(duelScore({ kills: 6, headshots: 3, deaths: 2 })).toBe(625);
  expect(duelScore({ kills: 0, headshots: 0, deaths: 5 })).toBe(0);
});

it("plays where the player asked, or anywhere", () => {
  expect(newDuel("hard", () => 0, "uttara")).toMatchObject({ map: "uttara", difficulty: "hard" });
  expect(newDuel("easy", () => 0, "kiln").map).toBe(DUEL_MAPS[0]); // a 3v3 map saved in the profile isn't a duel map
});
