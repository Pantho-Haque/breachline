import { describe, expect, it } from "vitest";
import { createMatch, type PlayerSetup } from "@tokkor/game";
import { lineOf, resultRows, type Tally } from "./results";

const six: PlayerSetup[] = ["a", "b", "c", "x", "y", "z"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: "rider", bot: i > 0 }));
const table = (set: Record<string, Partial<Record<"kills" | "damage" | "assists" | "deaths", number>>>, tally: Record<string, Partial<Tally>> = {}, rounds = 1, ffa = false, me = "a") => {
  const m = createMatch({ players: six, seed: 1, mode: ffa ? "deathmatch" : "standard" });
  for (const id in set) Object.assign(m.players.find((p) => p.id === id)!, set[id]);
  return resultRows(m.players, new Map(Object.entries(tally).map(([k, t]) => [k, { fb: 0, plants: 0, defuses: 0, ...t }])), m.players.find((p) => p.id === me)!, rounds, ffa);
};

describe("the end-of-match table", () => {
  it("lists both teams together, best first, with one match MVP and the other team's best", () => {
    const r = table({ y: { kills: 5 }, b: { kills: 4 }, x: { kills: 3 }, a: { kills: 1 } });
    expect(r.map((p) => p.id)).toEqual(["y", "b", "x", "a", "c", "z"]);
    expect(r.map((p) => p.mvp)).toEqual(["match", "team", null, null, null, null]);
    expect(r.map((p) => p.ally)).toEqual([false, true, false, true, true, false]);
  });
  it("shows the score per round and counts plants, defuses and assists", () => {
    const r = table({ a: { kills: 2, damage: 200, assists: 4 } }, { a: { plants: 1, defuses: 1, fb: 1 } }, 5);
    expect(r[0]).toMatchObject({ id: "a", me: true, score: 160, plants: 1, defuses: 1, fb: 1 }); // 300 + 200 + 100 + 200 over 5
  });
  it("has no MVP when nobody scored", () => { expect(table({}).every((p) => !p.mvp)).toBe(true); });
  it("orders a free-for-all by kills, with one MVP", () => {
    const r = table({ x: { kills: 3 }, b: { kills: 2, damage: 900 } }, {}, 0, true);
    expect(r.slice(0, 2).map((p) => [p.id, p.mvp])).toEqual([["x", "match"], ["b", null]]);
    expect(lineOf(r, true).map((p) => p.id)).toEqual(["b", "x", "a"]);
  });
  it("lines up each side's own team, its best in the middle", () => {
    const set = { y: { kills: 5 }, b: { kills: 4 }, x: { kills: 3 }, a: { kills: 1 } };
    expect(lineOf(table(set), false).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(lineOf(table(set, {}, 1, false, "z"), false).map((p) => p.id)).toEqual(["x", "y", "z"]);
  });
});
