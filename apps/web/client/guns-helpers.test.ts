// guns.ts pure helpers over every weapon in data.ts: hold kind, aim pose, grips.
import { describe, expect, it } from "vitest";
import { WEAPONS } from "@breachline/game";
import { ADS_POSE, VIEW_POSE, adsPose, grips, holdClip, holdKind } from "./guns";

const IDS = [...Object.keys(WEAPONS), "knife"];
const len = (v: readonly number[]) => Math.hypot(...v);
const dot = (a: readonly number[], b: readonly number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);

describe("holdKind / adsPose", () => {
  it("sidearms are pistols, the knife is the knife, every other gun is long", () => {
    for (const [id, w] of Object.entries(WEAPONS)) expect(holdKind(id), id).toBe(w.cls === "Sidearm" ? "pistol" : "long");
    expect(holdKind("knife")).toBe("knife");
    expect(holdKind("no-such-gun")).toBe("long");
  });

  it("every weapon has a view pose, an aim pose and a hold clip", () => {
    for (const id of IDS) {
      const k = holdKind(id);
      expect(VIEW_POSE[k], id).toBeDefined();
      const a = adsPose(id);
      expect(a.dist, id).toBeGreaterThan(0);
      expect(a.below, id).toBeGreaterThanOrEqual(0);
      expect(typeof holdClip(k), id).toBe("string");
    }
    expect(adsPose("brute")).not.toEqual(ADS_POSE.long); // the per-gun override
    expect(adsPose("lancer")).toBe(ADS_POSE.long);
    expect(adsPose("pip")).toBe(ADS_POSE.pistol);
  });
});

describe("grips", () => {
  for (const id of IDS) {
    it(`${id}: unit-ish, perpendicular palm and knuckle line, a sane radius`, () => {
      const g = grips(id);
      for (const [side, h] of [["right", g.right], ["left", g.left]] as const) {
        if (!h) continue;
        expect(len(h.palm), `${id} ${side} palm`).toBeGreaterThan(0.5);
        expect(len(h.index), `${id} ${side} index`).toBeGreaterThan(0.5);
        // gripPose builds the hand frame from these two: nearly parallel ones give a degenerate (flipped) hand
        expect(Math.abs(dot(h.palm, h.index)) / len(h.palm) / len(h.index), `${id} ${side} palm·index`).toBeLessThan(0.3);
        expect(h.r, `${id} ${side} r`).toBeGreaterThan(0.01);
        expect(h.r, `${id} ${side} r`).toBeLessThan(0.08);
        for (const f of ["thumb", "index", "middle", "ring", "pinky"] as const) for (const a of h.curl[f]) {
          expect(a, `${id} ${side} ${f}`).toBeGreaterThanOrEqual(0);
          expect(a, `${id} ${side} ${f}`).toBeLessThanOrEqual(120);
        }
      }
      expect(g.left === null, id).toBe(id === "knife");
    });
  }

  it("each weapon's left grip is its own object or a shared preset, never mutated by another lookup", () => {
    const a = grips("ranger").left!, before = JSON.stringify(a);
    grips("lancer"); grips("ranger");
    expect(JSON.stringify(grips("ranger").left)).toBe(before);
  });
});

describe("grip parts", () => {
  it("every hand on every weapon closes on a measured part; gun hands sit up under the guard with the thumb aimed round the grip", () => {
    for (const id of IDS) {
      const g = grips(id);
      for (const [side, h] of [["right", g.right], ["left", g.left]] as const) {
        if (!h) continue;
        expect(h.part, `${id} ${side} part`).toBeDefined();
        for (const x of h.part!.half) expect(x, `${id} ${side} half`).toBeGreaterThan(0.005), expect(x, `${id} ${side} half`).toBeLessThan(0.05);
        // the palm presses on the part's surface: r is its half thickness plus a hand's
        expect(h.r - h.part!.half[0], `${id} ${side} r`).toBeGreaterThan(0.005);
      }
      if (holdKind(id) === "knife") continue;
      if (id !== "brute" && id !== "kite") expect(g.right.top, `${id} top`).toBeDefined(); // those two hold the stock's wrist
      expect(g.right.thumb, `${id} thumb`).toHaveLength(3);
    }
    expect(grips("pip").right.thumb).not.toEqual(grips("lancer").right.thumb); // along the frame vs round the grip
  });
});
