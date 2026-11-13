import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { WEAPONS } from "@breachline/game";
import { RETICLE, makeReticle, setReticle } from "./reticle";

describe("aimed sights", () => {
  it("every gun without a scope has a sight; snipers and the knife have none", () => {
    for (const w of Object.values(WEAPONS)) expect(RETICLE[w.id] !== undefined, w.id).toBe(!w.scoped);
    expect(RETICLE.knife).toBeUndefined();
  });

  it("switching guns only moves the atlas UVs (one texture, one material)", () => {
    (globalThis as { document?: unknown }).document ??= { createElement: () => ({ getContext: () => null }) }; // no DOM here: a blank atlas
    const mesh = makeReticle(1), mat = mesh.material as THREE.MeshBasicMaterial, map = mat.map!;
    const offsets = new Set<string>();
    for (const id of Object.keys(RETICLE)) { expect(setReticle(mesh, id)).toBe(true); offsets.add(map.offset.toArray().join()); expect(mesh.material).toBe(mat); expect(mat.map).toBe(map); }
    expect(offsets.size).toBe(new Set(Object.values(RETICLE)).size);
    expect(setReticle(mesh, "kite")).toBe(false);
  });
});
