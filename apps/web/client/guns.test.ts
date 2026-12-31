import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { HEROES, WEAPONS } from "@tokkor/game";
import { buildGuns, gunMesh, holdKind, nearGun, viewOf } from "./guns";
import { HANDLED, Handling, doing, gunData, handAt0, handRest, type Doing } from "./handling";

const ids = [...Object.keys(WEAPONS), "knife"];

/** A gun file as tools/guns/pack.py writes them: a node per part, a mesh in some of them. */
function file(id: string, prefix = "") {
  const s = new THREE.Group();
  for (const k of ["root", "mag", ...Object.keys(gunData(id)!.home)]) {
    if (s.getObjectByName(`at_${k}`)) continue;
    const at = new THREE.Group(); at.name = `at_${k}`;
    if (k === "root" || k === "mag") { const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() })); m.name = prefix + k; at.add(m); }
    s.add(at);
  }
  return s;
}
/** A T-pose hand like the Mixamo rigs: fingers along -x (right) / +x (left), palm down, index toward +z. */
function rig() {
  const model = new THREE.Group();
  for (const [side, m] of [["Right", -1], ["Left", 1]] as const) {
    const h = new THREE.Bone(); h.name = `mixamorig${side}Hand`; model.add(h);
    for (const [f, x, z] of [["Thumb", 0.02, 0.03], ["Index", 0.09, 0.025], ["Middle", 0.095, 0.005], ["Ring", 0.09, -0.015], ["Pinky", 0.08, -0.035]] as const) {
      let p: THREE.Object3D = h;
      for (let i = 1; i <= 3; i++) { const b = new THREE.Bone(); b.name = `mixamorig${side}Hand${f}${i}`; b.position.set(m * (i === 1 ? x : 0.03), 0, i === 1 ? z : 0); p.add(b); p = b; }
    }
  }
  return model;
}

it("every weapon is modelled, handled, and seen from somewhere", () => {
  expect([...HANDLED].sort()).toEqual([...ids].sort());
  for (const id of ids) { expect(viewOf(id).pos, id).toHaveLength(3); expect(["knife", "pistol", "long"]).toContain(holdKind(id)); }
});

describe("gun models", () => {
  it("the light gun until the full one is unpacked; only the last few stay, and the oldest gives its pictures back", async () => {
    const load = vi.fn(async (id: string) => file(id)), guns = buildGuns(new Map(ids.map((id) => [id, file(id, "far_")])), load);
    expect(gunMesh("ranger", guns, true).getObjectByName("far_root")).toBeDefined();
    await nearGun("ranger", guns);
    const g = gunMesh("ranger", guns, true);
    expect(g.getObjectByName("root")).toBeDefined(); expect(g.getObjectByName("far_root")).toBeUndefined();
    expect(gunMesh("ranger", guns).getObjectByName("far_root")).toBeDefined(); // everyone else's stays light
    expect((g.userData.muzzle as THREE.Vector3).z).toBeLessThan(-0.1); // the barrel looks along -z
    const freed = vi.fn(); ((guns.get("ranger")!.near!.getObjectByName("root") as THREE.Mesh).material as THREE.MeshStandardMaterial).map!.addEventListener("dispose", freed);
    for (const id of ["knife", "pip", "kite", "brute", "gale"]) await nearGun(id, guns);
    expect(guns.get("ranger")!.near).toBeNull(); expect(freed).toHaveBeenCalled(); expect(guns.get("gale")!.near).not.toBeNull();
    await nearGun("ranger", guns); expect(load).toHaveBeenCalledTimes(7);
  });
  it("a weapon without a file is a plain bar, not a crash", () => { expect(gunMesh("ranger", new Map(), true).children).toHaveLength(1); });
});

describe("hands", () => {
  const model = rig(), d: Doing = { T: 0, since: -1 };
  for (const { id: who } of HEROES) it(`${who}: every weapon is drawn from out of sight into the ready pose, and no hand jumps on the way`, () => {
    const hands = { Right: handRest(who, model, "Right")!, Left: handRest(who, model, "Left")! }, v = [0, 0, 0, 0, 0, 0];
    for (const id of ids) {
      const h = new Handling(id, who, hands), a = handAt0(), last = new THREE.Vector3(), [t0, t1] = gunData(id)!.clips.draw!, ready = doing(id, -1, false, -1, { T: 0, since: -1 }), steps = Math.ceil((t1 - t0) * 120);
      expect(h.tilt({ T: t0, since: -1 }, v)[2], id).toBeLessThan(-0.25);
      h.eye = new THREE.Matrix4();
      for (const side of ["Right", "Left"] as const) {
        for (let i = 0; i <= steps; i++) {
          h.hand(side, { T: t0 + ((t1 - t0) * i) / steps, since: -1 }, a);
          if (i) expect(a.wrist.distanceTo(last), `${id} ${side} at ${(i / 120).toFixed(2)} s`).toBeLessThan(0.15);
          last.copy(a.wrist);
        }
        expect(last.distanceTo(h.hand(side, ready, a).wrist), `${id} ${side} ends ready`).toBeLessThan(0.01);
      }
      h.tilt({ T: t1, since: -1 }, v);
      for (let j = 0; j < 6; j++) expect(Math.abs(j < 3 ? v[j]! * 100 : v[j]! - 360 * Math.round(v[j]! / 360)), `${id} ends ready`).toBeLessThan(1);
    }
  });
  for (const { id: who } of HEROES) it(`${who}: on every gun, through every reload, the hands never jump, and end where they began`, () => {
    const hands = { Right: handRest(who, model, "Right")!, Left: handRest(who, model, "Left")! };
    for (const id of ids) {
      if (id === "knife") continue;
      const h = new Handling(id, who, hands), a = handAt0(), last = new THREE.Vector3(), first = new THREE.Vector3(), secs = WEAPONS[id]!.reload;
      for (const empty of [false, true]) for (const side of ["Right", "Left"] as const) {
        const steps = Math.ceil(secs * 60);
        for (let i = 0; i <= steps; i++) {
          h.hand(side, doing(id, i / steps, empty, -1, d), a);
          expect(Number.isFinite(a.wrist.x + a.turn.w + a.elbow.x + a.fingers.reduce((s, x) => s + x, 0)), `${id} ${side}`).toBe(true);
          if (i) expect(a.wrist.distanceTo(last), `${id} ${side} ${empty ? "empty " : ""}at ${(i / steps).toFixed(2)}`).toBeLessThan(0.15); // 9 m/s is a quick hand
          else first.copy(a.wrist);
          last.copy(a.wrist);
        }
        expect(last.distanceTo(first), `${id} ${side}`).toBeLessThan(0.01);
      }
    }
  });
});
