import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { Renderer, cloakChain, fallFor, flinchAt, hangCloak, makeOrb, teamMaterial } from "./render";
import { groundFit, stripRootMotion } from "./assets";
import { ALLY, ENEMY } from "../lib/team";

vi.mock("@/lib/team", () => import("../lib/team"));

describe("teamMaterial", () => {
  const team = { ally: ALLY, enemy: ENEMY };
  const src = () => new THREE.MeshStandardMaterial({ emissiveMap: new THREE.Texture(), map: new THREE.Texture() });

  it("an enemy glows its team colour everywhere: no emissive map masking it (Murk's had one)", () => {
    const m = teamMaterial(src(), true, team) as THREE.MeshStandardMaterial;
    expect(m.emissiveMap).toBeNull();
    expect(m.emissiveIntensity).toBeGreaterThan(0);
    expect(`#${m.emissive.getHexString()}`).toBe(ENEMY);
  });

  it("an ally keeps its look (no glow) and the source material is never changed", () => {
    const s = src(), m = teamMaterial(s, false, team) as THREE.MeshStandardMaterial;
    expect(m).not.toBe(s);
    expect(m.emissiveIntensity).toBe(0);
    expect(s.emissiveMap).not.toBeNull();
    expect(m.map).toBe(s.map);
  });
});

describe("makeOrb", () => {
  it("every Cell shares one geometry and disc material: a new round allocates nothing to dispose", () => {
    const mat = new THREE.MeshStandardMaterial(), a = makeOrb(mat), b = makeOrb(mat);
    expect(a.children).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      const ma = a.children[i] as THREE.Mesh, mb = b.children[i] as THREE.Mesh;
      expect(ma.geometry).toBe(mb.geometry);
      expect(ma.material).toBe(mb.material);
    }
    expect((a.children[0] as THREE.Mesh).material).toBe(mat);
  });
});

/** A cloak like Kestrel's: 7 bones off a spine bone at `top` m, each 0.18 m on along its +y, hanging `lean` rad back. */
function cloakRig(top: number, lean: number) {
  const root = new THREE.Group(), spine = new THREE.Bone();
  spine.name = "mixamorigSpine2";
  spine.position.y = top;
  spine.rotation.x = lean - Math.PI; // +y turned to point down and back (-z)
  root.add(spine);
  let parent: THREE.Object3D = spine;
  for (let i = 1; i <= 7; i++) {
    const b = new THREE.Bone();
    b.name = `mixamorigCloak${i}`;
    b.position.y = i === 1 ? 0 : 0.18;
    parent.add(b);
    parent = b;
  }
  root.updateMatrixWorld(true);
  return { root, chain: cloakChain(root)! };
}
const ends = (chain: NonNullable<ReturnType<typeof cloakChain>>) => chain.bones.map((b, i) => {
  const p = b.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(0, 1, 0).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()));
  return { p, d, end: p.clone().addScaledVector(d, chain.lens[i]!) };
});

describe("hangCloak", () => {
  it("finds the chain top first with each bone's length", () => {
    const { chain } = cloakRig(1.3, 0.3);
    expect(chain.bones.map((b) => b.name)).toEqual([1, 2, 3, 4, 5, 6, 7].map((i) => `mixamorigCloak${i}`));
    for (const l of chain.lens) expect(l).toBeCloseTo(0.18, 5);
  });

  it("leaves a cloak that already hangs (standing) alone", () => {
    const { chain } = cloakRig(1.3, 0.3);
    const before = chain.bones.map((b) => b.quaternion.clone());
    hangCloak(chain, 0);
    chain.bones.forEach((b, i) => expect(b.quaternion.angleTo(before[i]!)).toBeLessThan(1e-6));
  });

  it("crouched (leaning a metre out behind like a board), it hangs down instead", () => {
    const { chain } = cloakRig(0.9, 1.0);
    const reach0 = Math.max(...ends(chain).map((e) => Math.hypot(e.end.x, e.end.z)));
    hangCloak(chain, 0);
    const after = ends(chain);
    for (const e of after) expect(Math.acos(-e.d.y) < 0.41 || e.end.y < 0.08).toBe(true); // CLOAK_LEAN, or folded on the floor
    for (const e of after) expect(e.end.y).toBeGreaterThan(0);
    expect(Math.max(...after.map((e) => Math.hypot(e.end.x, e.end.z)))).toBeLessThan(reach0 - 0.2);
  });

  it("kneeling (hanging into the floor), it folds back along the floor, never under it", () => {
    const { chain } = cloakRig(0.8, 0.1);
    expect(Math.min(...ends(chain).map((e) => e.end.y))).toBeLessThan(-0.3);
    hangCloak(chain, 0);
    const after = ends(chain);
    for (const e of after) expect(e.end.y).toBeGreaterThanOrEqual(0.07 - 1e-6);
    expect(after.at(-1)!.d.y).toBeCloseTo(0, 5); // the hem lies flat
    for (const e of after) expect(e.end.z).toBeLessThanOrEqual(e.p.z + 1e-6); // folded back, not forward through the legs
  });

});

describe("clip preparation (assets.ts)", () => {
  const hips = (values: number[]) => new THREE.AnimationClip("c", 1, [new THREE.VectorKeyframeTrack("mixamorigHips.position", values.map((_, i) => i).filter((i) => i % 3 === 0).map((i) => i / 3), values)]);

  it("death clips lose their slide: the hips keep falling but stay over the player (and the blob shadow and dropped gun)", () => {
    // Blender armature: up is z (-96 at rest); the fall slides 1.4 m (140 units) along -y
    const c = hips([0, 0, -96, 0, -70, -60, 0, -140, -15]);
    stripRootMotion(c);
    const v = Array.from(c.tracks[0]!.values);
    expect(v).toEqual([0, 0, -96, 0, 0, -60, 0, 0, -15]);
  });

  it("jump keeps nothing (the game lifts the player)", () => {
    const c = hips([1, 90, 2, 3, 120, 4]);
    stripRootMotion(c, true);
    expect(Array.from(c.tracks[0]!.values)).toEqual([1, 90, 2, 1, 90, 2]);
  });

  it("groundFit puts both measured poses, and every hips height between, on the floor", () => {
    // Ember before the fix: standing 4.7 cm under the floor, crouched 14.7 cm
    const stand = { lowest: -0.047, hips: 0.937 }, crouch = { lowest: -0.147, hips: 0.445 };
    const fit = groundFit(stand, crouch)!;
    const lowest = (h: number) => stand.lowest + ((stand.lowest - crouch.lowest) / (stand.hips - crouch.hips)) * (h - stand.hips);
    for (const h of [crouch.hips, 0.5, 0.7, stand.hips]) expect(lowest(h) + (h * fit.scale + fit.lift - h)).toBeCloseTo(0, 6);
  });

  it("groundFit changes nothing for a rig already on the floor, and gives up when the poses can't tell", () => {
    const fit = groundFit({ lowest: 0, hips: 0.93 }, { lowest: 0, hips: 0.44 })!;
    expect(fit.scale).toBeCloseTo(1, 9);
    expect(fit.lift).toBeCloseTo(0, 9);
    expect(groundFit({ lowest: -0.1, hips: 0.9 }, { lowest: -0.05, hips: 0.88 })).toBeNull();
  });
});

describe("adaptive resolution", () => {
  it("a GPU that can't hold the sharper step: retries back off instead of resizing every ~10 s", () => {
    const gl = { pr: 1, sets: 0, getPixelRatio() { return this.pr; }, setPixelRatio(v: number) { this.pr = v; this.sets++; } };
    const r = { adaptive: true, frameMs: 16, adaptT: 0, upWait: 8, steppedUp: false, baseRatio: 1, minRatio: 0.6, fastest: 1000 / 120, before: 0, vsyncMs: 1000 / 60, renderer: gl };
    const adapt = (Renderer.prototype as unknown as { adaptResolution(this: typeof r, dt: number): void }).adaptResolution;
    // holds 60 fps up to a pixel ratio of 0.85; anything sharper runs at 40 fps
    for (let t = 0; t < 300; t += 1 / 60) adapt.call(r, gl.pr > 0.85 ? 0.025 : 1 / 60);
    expect(gl.pr).toBeLessThanOrEqual(0.85 + 1e-9);
    expect(gl.sets).toBeLessThanOrEqual(12); // 2 down, then tries at 8, 16, 32, 64, 120 s; retrying every 8 s: ~60 resizes
  });

  it("on a 120 Hz screen, frames that miss every other refresh (12 ms work → 16.7 ms frames) drop the resolution", () => {
    const gl = { pr: 2, sets: 0, getPixelRatio() { return this.pr; }, setPixelRatio(v: number) { this.pr = v; this.sets++; } };
    const r = { adaptive: true, frameMs: 8, adaptT: 0, upWait: 8, steppedUp: false, baseRatio: 2, minRatio: 0.6, fastest: 1000 / 120, before: 0, vsyncMs: 1000 / 60, renderer: gl };
    const adapt = (Renderer.prototype as unknown as { adaptResolution(this: typeof r, dt: number): void }).adaptResolution;
    // a 120 Hz display; the GPU fits a frame in 8.3 ms only at a pixel ratio of 1.5 or less, else every other refresh
    for (let t = 0; t < 30; t += 1 / 120) adapt.call(r, gl.pr > 1.5 ? (t * 120) % 2 < 1 ? 1 / 120 : 2 / 120 : 1 / 120);
    expect(r.vsyncMs).toBeCloseTo(1000 / 120, 0);
    expect(gl.pr).toBeLessThanOrEqual(1.5 + 1e-9);
    // the same frames on a 60 Hz screen are fine: nothing changes
    const gl60 = { pr: 2, sets: 0, getPixelRatio() { return this.pr; }, setPixelRatio(v: number) { this.pr = v; this.sets++; } };
    const r60 = { ...r, frameMs: 16, adaptT: 0, vsyncMs: 1000 / 60, renderer: gl60 };
    for (let t = 0; t < 30; t += 1 / 60) adapt.call(r60, 1 / 60);
    expect(gl60.sets).toBe(0);
  });

  const phone = (cost: (pr: number) => number, secs = 60) => {
    const gl = { pr: 2, sets: 0, getPixelRatio() { return this.pr; }, setPixelRatio(v: number) { this.pr = v; this.sets++; } };
    const r = { adaptive: true, frameMs: 16, adaptT: 0, upWait: 8, steppedUp: false, baseRatio: 2, minRatio: 1.25, fastest: 1000 / 60, before: 0, vsyncMs: 1000 / 60, renderer: gl };
    let low = 2;
    for (let t = 0; t < secs;) { const dt = cost(gl.pr); (Renderer.prototype as unknown as { adaptResolution(this: typeof r, dt: number): void }).adaptResolution.call(r, dt); t += dt; low = Math.min(low, gl.pr); }
    return { pr: gl.pr, low };
  };
  it("a phone that shows 60 or 30 fps and nothing between still finds the size that gives 60", () => {
    expect(phone((pr) => (pr > 1.65 ? 1 / 30 : 1 / 60), 20).pr).toBeCloseTo(1.6, 1);
  });
  it("a phone whose processor is the slow part gets its sharp picture back, and never goes blurrier than 1.25", () => {
    const { pr, low } = phone(() => 1 / 40);
    expect(low).toBeGreaterThanOrEqual(1.25); expect(pr).toBe(2);
  });
});

describe("struck bodies", () => {
  it("fall the way the shot was going", () => {
    // `way`: the shot's direction, as a turn from where the body faces (π: from the front, 0: in the back)
    expect(fallFor(Math.PI)).toMatchObject({ clip: "death-backward" });
    expect(fallFor(0)).toMatchObject({ clip: "death-back" });
    expect(fallFor(Math.PI / 2)).toMatchObject({ clip: "death-right" }); // from its right, falling left
    for (let w = -3; w < 3; w += 0.1) { const { turn } = fallFor(w); expect(Math.abs(turn)).toBeLessThanOrEqual(1.2); }
  });
  it("flinch at once, settle within half a second, and don't restart from rest when hit again", () => {
    expect(flinchAt(0)).toBe(0);
    expect(flinchAt(0.04)).toBeCloseTo(1);
    expect(flinchAt(0.5)).toBeLessThan(0.03);
    expect(flinchAt(0, 0.6)).toBe(0.6);
  });
});
