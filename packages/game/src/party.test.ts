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

  it("hero select: hover anything a teammate hasn't locked, Lock In fixes it, and time-out locks the rest without clashes", () => {
    const p = new PartyCore();
    for (let i = 0; i < 3; i++) p.join(`p${i}`, `P${i}`, i); // one team of three
    p.beginSelect();
    p.apply("p0", { t: "hero", hero: "anvil" }, true); p.apply("p0", { t: "lock" }, true);
    p.apply("p1", { t: "hero", hero: "anvil" }, true); // locked by a teammate: refused
    expect(p.members[1]!.hero).not.toBe("anvil");
    p.apply("p0", { t: "hero", hero: "mend" }, true); // locked: can't change
    expect(p.members[0]!.hero).toBe("anvil");
    p.apply("p1", { t: "hero", hero: "mend" }, true); p.apply("p2", { t: "hero", hero: "mend" }, true); // both hover Mend
    p.apply("p1", { t: "ready", ready: true }, true); // team and ready don't change during select
    expect(p.members[1]!.ready).toBe(false);
    expect(p.allLocked).toBe(false);
    p.lockAll();
    expect(p.allLocked).toBe(true);
    expect(new Set(p.members.map((m) => m.hero)).size).toBe(3);
    p.seat();
    expect(p.members.some((m) => m.locked || m.ready)).toBe(false);
  });

  it("5,000 random joins, leaves, team switches, readies, hovers and locks: the lobby's rules always hold", () => {
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
    const heroes = ["kestrel", "ember", "murk", "lumen", "anvil", "mend", "nobody", "__proto__"];
    for (let run = 0; run < 25; run++) {
      const p = new PartyCore();
      let selecting = false, n = 0;
      for (let i = 0; i < 200; i++) {
        const ids = p.members.map((m) => m.pid), who = ids.length && rnd() < 0.85 ? pick(ids) : `x${n++}`;
        const op = Math.floor(rnd() * 8);
        if (op === 0) p.join(who, rnd() < 0.1 ? "   " : `N${i}`.repeat(Math.ceil(rnd() * 5)), i);
        else if (op === 1 && rnd() < 0.3) p.leave(who);
        else if (op === 2) p.apply(who, { t: "team", team: pick([0, 1, 2, -1, "0"]) }, selecting);
        else if (op === 3) p.apply(who, { t: "ready", ready: pick([true, false, "yes"]) }, selecting);
        else if (op === 4) p.apply(who, { t: "hero", hero: pick(heroes) }, selecting);
        else if (op === 5) p.apply(who, { t: "lock" }, selecting);
        else if (op === 6 && !selecting && p.members.length && rnd() < 0.2) { p.beginSelect(); selecting = true; }
        else if (op === 7 && selecting && rnd() < 0.3) { p.lockAll(); expect(p.allLocked).toBe(true); p.seat(); selecting = false; }
        // the rules, after every change
        expect(p.members.length).toBeLessThanOrEqual(6);
        expect(new Set(p.members.map((m) => m.pid)).size).toBe(p.members.length);
        for (const team of [0, 1]) {
          const on = p.members.filter((m) => m.team === team);
          expect(on.length).toBeLessThanOrEqual(3);
          const locked = on.filter((m) => m.locked).map((m) => m.hero);
          expect(new Set(locked).size).toBe(locked.length); // never two teammates locked on one hero
          if (!selecting) expect(new Set(on.map((m) => m.hero)).size).toBe(on.length); // in the lobby, no clash at all
        }
        for (const m of p.members) {
          expect(["kestrel", "ember", "murk", "lumen", "anvil", "mend"]).toContain(m.hero);
          expect([0, 1]).toContain(m.team);
          expect(typeof m.ready).toBe("boolean");
          expect(m.name.length).toBeGreaterThan(0);
          expect(m.name.length).toBeLessThanOrEqual(16);
          if (!selecting) expect(m.locked).toBe(false);
        }
        if (p.members.length) expect(p.view()[0]!.host).toBe(true);
        expect(p.view().filter((v) => v.host)).toHaveLength(p.members.length ? 1 : 0);
      }
    }
  });
});
