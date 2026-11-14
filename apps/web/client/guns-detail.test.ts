import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { SUPPRESSED, buildGuns, gunMesh, hardEdges } from "./guns";

/** A stand-in pack model: a long box, subdivided along its length (receiver and barrel along the pack's +x), one matte and one metal material. */
function packGun() {
  const s = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ name: "Metal" }), matte = new THREE.MeshStandardMaterial({ name: "Polymer" });
  const box = (w: number, h: number, d: number) => { const g = new THREE.BoxGeometry(w, h, d, 40); g.clearGroups(); return g; }; // corners all along it, as a real model has
  s.add(new THREE.Mesh(box(2, 0.3, 0.1).translate(0.5, 0.15, 0), metal)); // barrel end at x = 1.5
  s.add(new THREE.Mesh(box(0.2, 0.5, 0.1).translate(0, -0.25, 0), matte)); // grip at the origin
  return s;
}
const scenes = () => new Map<string, THREE.Object3D>(["SubmachineGun_2", "SubmachineGun_3", "AssaultRifle_4"].map((f) => [f, packGun()]));
const zRange = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return [g.boundingBox!.min.z, g.boundingBox!.max.z]; };

describe("hard edges (worn-metal lines)", () => {
  it("a box: its 12 edges are hard, each face's diagonal is not", () => {
    const tri = hardEdges(new THREE.BoxGeometry(1, 1, 1).toNonIndexed().getAttribute("position").array);
    let hard = 0, soft = 0;
    for (let f = 0; f < tri.length / 9; f++) for (let j = 0; j < 3; j++) {
      // edge j (opposite corner j): 1 at the other two corners and 0 at corner j when hard; 0 everywhere when soft
      const at = (v: number) => tri[(f * 3 + v) * 3 + j]!;
      if (at((j + 1) % 3) === 1) { hard++; expect([at((j + 2) % 3), at(j)]).toEqual([1, 0]); } else { soft++; expect([at(0), at(1), at(2)]).toEqual([0, 0, 0]); }
    }
    expect(hard).toBe(24); // 12 edges, each shared by 2 triangles
    expect(soft).toBe(12); // 6 diagonals × 2
  });
  it("a smooth cylinder's side has no hard edges between its facets; its rims are hard", () => {
    const tri = hardEdges(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true).toNonIndexed().getAttribute("position").array);
    const n = tri.length / 9;
    let hardCorners = 0;
    for (let i = 0; i < tri.length; i++) hardCorners += tri[i]!;
    // open tube: only its two rims (48 edges each, one triangle per edge, 2 corners per edge) count
    expect(hardCorners).toBe(2 * 48 * 2);
    expect(n).toBe(48 * 2);
  });
});

describe("gun attachments", () => {
  const models = buildGuns(scenes());
  it("suppressed guns: the muzzle sits at the can's front, the gun grows by its length, nothing else moves", () => {
    expect([...SUPPRESSED].sort()).toEqual(["halberd", "wasp"]);
    const wasp = models.get("wasp")!, hornet = models.get("hornet")!; // same stand-in model, one with a can
    expect(wasp.can).toBeCloseTo(0.13, 6);
    expect(hornet.can).toBeUndefined();
    const [front, back] = zRange(wasp.geometry), [plain, plainBack] = zRange(hornet.geometry);
    // the stand-in's barrel ends 3/4 of its length ahead of the grip: wasp 0.5 m, hornet 0.55 m
    expect(wasp.muzzle.z).toBeCloseTo(-0.75 * 0.5 - 0.13, 6); // the bare gun's muzzle, then the can
    expect(hornet.muzzle.z).toBeCloseTo(-0.75 * 0.55, 6);
    expect(front).toBeCloseTo(wasp.muzzle.z, 3);
    expect(plain).toBeCloseTo(hornet.muzzle.z, 3);
    expect([back, plainBack]).toEqual([expect.closeTo(0.25 * 0.5, 6), expect.closeTo(0.25 * 0.55, 6)]); // the stock didn't move
    expect(wasp.muzzle.y / 0.5).toBeCloseTo(hornet.muzzle.y / 0.55, 6); // the bore height: the can is on the barrel
    expect(gunMesh("wasp", models, "#fff").userData.can).toBeCloseTo(0.13, 6);
    expect(gunMesh("hornet", models, "#fff").userData.can).toBeUndefined();
  });
  it("a handstop hangs under the lancer's handguard just behind the support hand", () => {
    // the stand-in box has corners only at its ends: any corner just under the handguard (lancer: centre 10.1 cm up,
    // 3.4 cm half deep, hand at z -0.3) behind the hand is the handstop's; the hornet (no handstop) has none there
    const near = (id: string) => {
      const p = models.get(id)!.geometry.getAttribute("position");
      let n = 0;
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.01 && p.getY(i) > 0.03 && p.getY(i) < 0.068 && p.getZ(i) > -0.28 && p.getZ(i) < -0.21) n++;
      return n;
    };
    expect(near("lancer")).toBeGreaterThan(0);
    expect(near("hornet")).toBe(0);
  });
  it("every gun geometry carries the edge attribute, one value per corner", () => {
    for (const [id, m] of models) for (const g of [m.geometry, m.load?.geometry, m.action?.geometry]) {
      if (!g) continue;
      expect(g.getAttribute("edge")?.count, id).toBe(g.getAttribute("position").count);
    }
  });
});
