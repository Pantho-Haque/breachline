import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TIMINGS, type Match, type Player } from "@tokkor/game";
import { ChargeModel, chargeWork, heat, workProgress } from "./charge";

/** charge.glb in small: a body and its lights, a leg, a crown and the hands' bones, with the three clips. */
function asset() {
  const scene = new THREE.Group(), clip = (name: string, s: number, crown: number, leg: number) => new THREE.AnimationClip(name, s, [
    new THREE.VectorKeyframeTrack("crown.position", [0, s], [0, 0, 0, 0, crown, 0]),
    new THREE.VectorKeyframeTrack("leg_0.position", [0, s], [name === "defuse" ? leg : 0, 0, 0, leg, 0, 0]),
  ]);
  for (const n of ["charge", "crown", "leg_0", "wristLeft", "wristRight", "touchLeft", "touchRight"]) { const b = new THREE.Bone(); b.name = n; scene.add(b); }
  scene.getObjectByName("wristRight")!.position.set(-0.2, 0.3, 0.1); // the clips' own side: the player at -z
  scene.getObjectByName("touchRight")!.position.set(-0.2, 0.3, 0);
  for (const n of ["charge_body", "charge_lights"]) { const x = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); x.name = n; scene.add(x); }
  return { scene, clips: [clip("folded", 0.03, 0, 0), clip("plant", TIMINGS.plant + 0.7, 0, 1), clip("defuse", TIMINGS.defuse + 0.7, 0.2, 1)] };
}
const part = (c: ChargeModel, name: string) => c.group.getObjectByName(name)!;

const geometries = (g: THREE.Object3D) => { const s = new Map<THREE.Object3D, THREE.BufferGeometry>(); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) s.set(o, (o as THREE.Mesh).geometry); }); return s; };

describe("ChargeModel", () => {
  it("every look (dropped beacon, planted ring, blast) is its own mesh from the start: no geometry first drawn mid-game", () => {
    const c = new ChargeModel(asset()), start = geometries(c.group);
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

  it("the lights go from violet to red as the code is in, and to white as the core dies", () => {
    expect([heat("plant", 0), heat("plant", 3.4), heat("defuse", 0), heat("defuse", 3), heat("defuse", 6)]).toEqual([0, 1, 1, 1, 2]);
  });

  it("goes down where the rules plant it and stays as the hands left it, facing them (no fold, no jump)", () => {
    const c = new ChargeModel(asset()), p = player({ plant: 0.1 }), m = match({}, [p]), at = { x: 5, y: 0, z: 5, yaw: 0.7 };
    const leg = () => part(c, "leg_0").position.x;
    c.update(m, "viewer", at, 0.016);
    expect(c.group.visible).toBe(true);
    expect(leg()).toBeLessThan(0.1);
    expect(c.group.rotation.y).toBe(0.7); // keypad to the planter
    let was = leg();
    for (; p.plant < TIMINGS.plant; p.plant += 0.1) { c.update(m, "viewer", at, 0.1); expect(leg()).toBeGreaterThanOrEqual(was); was = leg(); }
    expect(c.group.position.toArray()).toEqual([5, 0, 5]);
    Object.assign(m.charge, { state: "planted", carrier: null, pos: { x: 5, y: 0, z: 5 }, plantedAt: m.time });
    p.acting = false; p.plant = 0;
    c.update(m, "viewer", null, 0.016);
    expect(c.group.position.toArray()).toEqual([5, 0, 5]);
    expect(c.group.rotation.y).toBe(0.7);
    expect(leg()).toBeGreaterThanOrEqual(was);
  });

  it("defusing: the core comes up with the progress, back down to the saved half when let go; the defuser sees the copy in their hands", () => {
    const p = player({ defuse: 5, pos: { x: 1, y: 0, z: 0 } } as Partial<Player>), m = match({ state: "planted", carrier: null, defuser: "p", saved: 0 }, [p]);
    const c = new ChargeModel(asset()), up = () => part(c, "crown").position.y;
    for (let i = 0; i < 60; i++) c.update(m, "viewer", null, 0.016);
    const high = up();
    expect(high).toBeGreaterThan(0.1);
    expect(part(c, "charge_body").parent!.parent!.visible).toBe(true);
    expect(Math.sin(c.group.rotation.y)).toBeCloseTo(1, 1); // its keypad has come round to the defuser
    c.update(m, "p", null, 0.016);
    expect(part(c, "charge_body").parent!.parent!.visible).toBe(false);
    Object.assign(m.charge, { defuser: null, saved: TIMINGS.defuseHalf }); p.defuse = 0;
    for (let i = 0; i < 60; i++) c.update(m, "viewer", null, 0.016);
    expect(up()).toBeCloseTo((0.2 * TIMINGS.defuseHalf) / (TIMINGS.defuse + 0.7), 3);
  });

  it("hand(): the clips' own hand gets the clip's wrist; a smaller one comes nearer, so it touches the same spot", () => {
    const c = new ChargeModel(asset()), at = new THREE.Vector3(), q = new THREE.Quaternion();
    c.hand("Right", 0.116, at, q);
    expect(at.x).toBeCloseTo(0.2); expect(at.z).toBeCloseTo(-0.1); // turned to the player on +z
    c.hand("Right", 0.058, at, q);
    expect(at.z).toBeCloseTo(-0.05);
  });
});
