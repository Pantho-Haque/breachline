import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TIMINGS, type Match, type Player } from "@breachline/game";
import { ChargeModel, chargeWork, plantLegs, plantLift, workProgress } from "./charge";

const geometries = (g: THREE.Object3D) => { const s = new Map<THREE.Object3D, THREE.BufferGeometry>(); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) s.set(o, (o as THREE.Mesh).geometry); }); return s; };

describe("ChargeModel", () => {
  it("every look (dropped beacon, planted ring, blast) is its own mesh from the start: no geometry first drawn mid-game", () => {
    const c = new ChargeModel(), start = geometries(c.group);
    const m = { time: 10, phaseT: 3, players: [], charge: { state: "dropped", pos: { x: 1, y: 0, z: 1 }, carrier: null, plantedAt: 0 } } as unknown as Match;
    const seen = new Set<string>();
    for (const state of ["dropped", "planted", "dropped", "planted"]) {
      (m.charge as { state: string }).state = state;
      c.update(m, "me", null, 0.016);
      expect(geometries(c.group)).toEqual(start);
      c.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) seen.add(o.uuid); });
    }
    expect(seen.size).toBe(start.size); // and each of them is shown in some state
  });
});

describe("planting and defusing", () => {
  const player = (o: Partial<Player>) => ({ id: "p", alive: true, acting: true, plant: 0, defuse: 0, ...o }) as Player;
  const match = (charge: Partial<Match["charge"]>, players: Player[] = []) =>
    ({ time: 10, phaseT: 20, players, charge: { state: "carried", carrier: "p", defuser: null, pos: { x: 0, y: 0, z: 0 }, plantedAt: 0, ...charge } }) as unknown as Match;

  it("chargeWork: the carrier planting, the defuser defusing; a Cell pickup (acting, no plant) or a corpse is neither", () => {
    expect(chargeWork(match({}), player({ plant: 0.5 }))).toBe("plant");
    expect(chargeWork(match({}), player({ plant: 0 }))).toBeNull(); // acting on a Cell while carrying
    expect(chargeWork(match({}), player({ plant: 0.5, acting: false }))).toBeNull(); // let go
    expect(chargeWork(match({ state: "planted", carrier: null, defuser: "p" }), player({ defuse: 1 }))).toBe("defuse");
    expect(chargeWork(match({ state: "planted", carrier: null, defuser: "q" }), player({ defuse: 1 }))).toBeNull();
    expect(chargeWork(match({ state: "planted", carrier: null, defuser: "p" }), player({ alive: false }))).toBeNull();
    expect(workProgress(player({ plant: TIMINGS.plant / 2 }), "plant")).toBeCloseTo(0.5);
    expect(workProgress(player({ defuse: TIMINGS.defuse * 2 }), "defuse")).toBe(1);
  });

  it("plantLift / plantLegs: lifted in the hands at the start, on the floor with its legs out at the end", () => {
    expect(plantLift(0)).toBeGreaterThan(0.2);
    expect(plantLegs(0)).toBe(0);
    expect([plantLift(1), plantLegs(1)]).toEqual([0, 1]);
  });

  it("is pressed down where the rules plant it, and planted from the hands its legs are already out (no fold, no jump)", () => {
    const c = new ChargeModel(), p = player({ plant: 0.1 }), m = match({}, [p]), at = { x: 5, y: 0, z: 5, yaw: 0.7 };
    const legs = () => (c.group.children[0]!.children[0] as THREE.Mesh).morphTargetInfluences![0];
    c.update(m, "viewer", at, 0.016);
    expect(c.group.visible).toBe(true);
    expect(c.group.position.y).toBeGreaterThan(0.2); // in the hands
    expect(c.group.rotation.y).toBe(0.7); // status panel to the planter
    for (; p.plant < TIMINGS.plant; p.plant += 0.1) c.update(m, "viewer", at, 0.1);
    expect(c.group.position.toArray()).toEqual([5, 0, 5]);
    expect(legs()).toBe(1);
    Object.assign(m.charge, { state: "planted", carrier: null, pos: { x: 5, y: 0, z: 5 }, plantedAt: m.time });
    p.acting = false; p.plant = 0;
    c.update(m, "viewer", null, 0.016);
    expect(c.group.position.toArray()).toEqual([5, 0, 5]);
    expect(c.group.rotation.y).toBe(0.7);
    expect(legs()).toBe(1);
  });
});
