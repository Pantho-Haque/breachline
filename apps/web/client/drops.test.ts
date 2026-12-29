import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TAKE_REACH, WEAPONS, createMatch, nearestDrop, step } from "@tokkor/game";
import { Drops, REACH, fallHeight, fallTime } from "./drops";

describe("guns on the floor", () => {
  it("fall from the hand, bounce once and lie still", () => {
    const h = 1.15, T = fallTime(h);
    expect(fallHeight(0, h)).toBeCloseTo(h);
    expect(fallHeight(T - 1e-6, h)).toBeCloseTo(0, 3);
    expect(fallHeight(T + 0.12, h)).toBeGreaterThan(0.05);
    expect(fallHeight(T + 0.5, h)).toBe(0);
    for (let t = 0; t < 2; t += 0.01) expect(fallHeight(t, h)).toBeGreaterThanOrEqual(-1e-9);
  });

  it("swapped: the old gun lies where the new one was, and each is told about", () => {
    const m = createMatch({ map: "kiln", players: [{ id: "a", name: "A", hero: "rider", team: 0 }, { id: "b", name: "B", hero: "news", team: 1 }] as never, seed: 1 }), a = m.players[0]!;
    const at = { x: a.pos.x + 1.2, y: a.pos.y, z: a.pos.z };
    a.primary = "hornet"; a.slot = "primary"; a.ammo.hornet = { mag: 5, reserve: 9 };
    m.drops = [{ id: 900, weapon: "lancer", pos: at, mag: 7, reserve: 50, by: "b" }];
    expect(nearestDrop(m, a, TAKE_REACH)?.weapon).toBe("lancer");
    step(m, 1 / 60, { a: { mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, crouch: false, walk: false, fire: false, reload: false, use: true, slot: "primary", ability: null, ads: 0, ping: false, drop: false, reset: false, dropCharge: false } as never });
    expect(a.primary).toBe("lancer");
    expect(m.drops.map((d) => [d.weapon, d.mag, d.pos.x])).toEqual([["hornet", 5, at.x]]);
    expect(m.events.filter((e) => e.t === "drop" || e.t === "pickup").map((e) => e.t)).toEqual(["drop", "pickup"]);
  });

  it("a gun swept away with the round is gone at once; a taken one flies to the hand first", () => {
    const scene = new THREE.Group(), d = new Drops(scene, new Map()), eye = new THREE.Vector3(5, 1.7, 5), hand = () => true;
    // no canvas here: put the item in by hand
    const item = (weapon: string) => ({ root: new THREE.Group(), gun: new THREE.Group(), label: new THREE.Sprite(), glow: new THREE.Mesh(), halo: new THREE.Sprite(), edge: new THREE.MeshBasicMaterial(), edges: [], weapon, from: { at: new THREE.Vector3(), turn: new THREE.Quaternion() }, start: { at: new THREE.Vector3(), turn: new THREE.Quaternion() }, at: new THREE.Vector3(), yaw: 0, t: 9, up: 0, seen: 0, taker: "", left: 0 });
    d.items.set(1, item("lancer")); d.items.set(2, item("hornet"));
    d.event({ t: "pickup", id: "a", item: "lancer" });
    d.update({ drops: [] } as never, 0.01, 0, eye, hand);
    expect([...d.items.keys()]).toEqual([1]);
    d.update({ drops: [] } as never, REACH, 0, eye, hand);
    expect(d.items.size).toBe(0);
    expect(WEAPONS.lancer).toBeTruthy();
  });
});
