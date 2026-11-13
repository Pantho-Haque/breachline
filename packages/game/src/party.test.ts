import { describe, expect, it } from "vitest";
import { PartyCore } from "./party";

describe("PartyCore (the lobby a peer-to-peer host runs)", () => {
  it("seats six, three a side, with no two teammates on one hero; a seventh is turned away", () => {
    const p = new PartyCore();
    for (let i = 0; i < 6; i++) expect(p.join(`p${i}`, `P${i}`, i)).toBeNull();
    expect(p.join("p6", "late", 9)).toMatch(/full/);
    for (const team of [0, 1]) {
      const on = p.members.filter((m) => m.team === team);
      expect(on.length).toBe(3);
      expect(new Set(on.map((m) => m.hero)).size).toBe(3);
    }
    expect(p.view()[0]).toMatchObject({ pid: "p0", host: true });
  });

  it("refuses a full team and a teammate's hero; switching teams frees a clashing hero", () => {
    const p = new PartyCore();
    for (let i = 0; i < 4; i++) p.join(`p${i}`, `P${i}`, i); // p0-p2 on A, p3 on B
    const p3 = p.members[3]!;
    p.apply("p3", { t: "team", team: 0 });
    expect(p3.team).toBe(1);
    p.apply("p1", { t: "hero", hero: p.members[0]!.hero });
    expect(p.members[1]!.hero).not.toBe(p.members[0]!.hero);
    p.apply("p3", { t: "hero", hero: p.members[0]!.hero }); // fine on the other team
    p.leave("p2");
    p.apply("p3", { t: "team", team: 0 });
    expect(p3.team).toBe(0);
    expect(p3.hero).not.toBe(p.members[0]!.hero);
    p.apply("p3", null); p.apply("nobody", { t: "ready", ready: true }); // junk changes nothing
  });

  it("only the host starts, only when everyone is ready, and the next match needs a new ready", () => {
    const p = new PartyCore();
    p.join("h", "Host", 0); p.join("g", "Guest", 1);
    expect(p.cantStart("g")).toMatch(/host/);
    p.apply("h", { t: "ready", ready: true });
    expect(p.cantStart("h")).toMatch(/ready/);
    p.apply("g", { t: "ready", ready: true });
    expect(p.cantStart("h")).toBeNull();
    expect(p.seat().map((s) => s.pid)).toEqual(["h", "g"]);
    expect(p.cantStart("h")).toMatch(/ready/);
  });
});
