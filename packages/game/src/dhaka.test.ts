// The Dhaka maps as a competitive space, measured on the shipped grid (tools/maps/layouts.py): both sides get a fair
// start, no spawn sees the other, nothing traps a player, and a human can run every named street to both sites without snagging.
import { describe, expect, it } from "vitest";
import { CELL, DHAKA_CALLOUTS, MAPS, createMatch, findPath, idleInput, los, playerById, siteAt, step, walkable, type GameMap, type MapId, type Vec } from "./index";

const at = (r: number, c: number): Vec => ({ x: (c + 0.5) * CELL, y: 0, z: (r + 0.5) * CELL });
const cells = (map: GameMap, ok: (ch: string) => boolean) => map.rows.flatMap((row, r) => [...row].flatMap((ch, c) => (ok(ch) ? [[r, c] as const] : [])));

/** Walking distance (m) from a set of cells to every floor cell, four ways. */
function flood(map: GameMap, from: (readonly [number, number])[]) {
  const d = new Map(from.map(([r, c]) => [r * map.w + c, 0])), q = [...from];
  for (let i = 0; i < q.length; i++) {
    const [r, c] = q[i]!;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const k = (r + a) * map.w + c + b;
      if (!walkable(map, r + a, c + b) || d.has(k)) continue;
      d.set(k, d.get(r * map.w + c)! + CELL); q.push([r + a, c + b]);
    }
  }
  return d;
}

describe.each(Object.keys(DHAKA_CALLOUTS) as MapId[])("%s", (id) => {
  const map = MAPS[id], floor = cells(map, (ch) => ".abTD".includes(ch)), T = cells(map, (ch) => ch === "T"), D = cells(map, (ch) => ch === "D");

  it("every floor cell is reachable, and no gap is a single cell wide", () => {
    expect(flood(map, T).size).toBe(floor.length);
    const run = (r: number, c: number, a: number, b: number) => { let n = 1; for (const s of [1, -1]) for (let k = 1; walkable(map, r + a * k * s, c + b * k * s); k++) n++; return n; };
    expect(floor.filter(([r, c]) => Math.min(run(r, c, 0, 1), run(r, c, 1, 0)) < 2)).toEqual([]);
  });

  it("the spawns can't see each other, and no site can be seen from the attackers' spawn", () => {
    const m = createMatch({ players: [], map: id, seed: 1 });
    const eye = ([r, c]: readonly [number, number]) => ({ ...at(r, c), y: 1.6 });
    for (const t of T) {
      for (const d of D) expect(los(m, eye(t), eye(d)), `spawn ${t} sees spawn ${d}`).toBe(false);
      for (const s of cells(map, (ch) => ch === "a" || ch === "b")) expect(los(m, eye(t), eye(s)), `spawn ${t} sees site cell ${s}`).toBe(false);
    }
  });

  it("defenders reach both sites well before attackers, and A and B are about as far", () => {
    const dT = flood(map, T), dD = flood(map, D), run = 5.4, secs: number[] = [];
    for (const ch of ["a", "b"]) {
      const site = cells(map, (x) => x === ch), near = (d: Map<number, number>) => Math.min(...site.map(([r, c]) => d.get(r * map.w + c)!)) / run;
      expect(near(dT) - near(dD)).toBeGreaterThan(3.5);
      expect(near(dT) - near(dD)).toBeLessThan(10); // four-way distance: a diagonal run is ~2 s shorter
      secs.push(near(dT));
    }
    expect(Math.abs(secs[0]! - secs[1]!)).toBeLessThan(4);
  });

  it("a player running from spawn through every named street to both sites never snags", { timeout: 60_000 }, () => {
    for (const [name, c, r] of DHAKA_CALLOUTS[id]!) for (const site of ["A", "B"] as const) {
      const m = createMatch({ players: [{ id: "h", name: "H", team: 0, hero: "kestrel", bot: false }, { id: "e", name: "E", team: 1, hero: "anvil", bot: false }], map: id, seed: 1 });
      m.phase = "combat"; m.phaseT = m.phaseTotal = 200;
      const h = playerById(m, "h")!, rect = map.sites[site];
      const inSite = floor.filter(([a, b]) => map.rows[a]![b] === site.toLowerCase()).map(([a, b]) => at(a, b));
      const goal = inSite.reduce((p, q) => (Math.hypot(q.x - (rect.x0 + rect.x1) / 2, q.z - (rect.z0 + rect.z1) / 2) < Math.hypot(p.x - (rect.x0 + rect.x1) / 2, p.z - (rect.z0 + rect.z1) / 2) ? q : p));
      const [vr, vc] = floor.reduce((p, q) => (Math.hypot(q[0] - r, q[1] - c) < Math.hypot(p[0] - r, p[1] - c) ? q : p)), via = at(vr, vc);
      const path = [...findPath(map, h.pos, via), ...findPath(map, via, goal)];
      let stuck = 0, worst = 0;
      for (let t = 0; t < 90 && path.length; t += 1 / 60) {
        const n = path[0]!, dx = n.x - h.pos.x, dz = n.z - h.pos.z, was = { ...h.pos };
        if (Math.hypot(dx, dz) < 0.5) { path.shift(); continue; }
        step(m, 1 / 60, { h: { ...idleInput(Math.atan2(-dx, -dz)), mz: 1 } });
        stuck = Math.hypot(h.pos.x - was.x, h.pos.z - was.z) < 0.02 ? stuck + 1 / 60 : 0;
        worst = Math.max(worst, stuck);
      }
      expect(path.length, `${name} → ${site}: arrived`).toBe(0);
      expect(worst, `${name} → ${site}: longest snag (s)`).toBeLessThan(0.5);
      expect(siteAt(map, h.pos.x, h.pos.z)).toBe(site);
    }
  });
});
