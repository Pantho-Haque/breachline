import { describe, expect, it } from "vitest";
import { WEAPONS, type Player } from "@breachline/game";
import { FORE, LOAD, newSample, reloadCues, reloadPlan, reloadProgress, samplePlan, type Plan } from "./reload";

const ids = Object.keys(WEAPONS).filter((id) => id !== "knife");
const len = (v: number[]) => Math.hypot(v[0]!, v[1]!, v[2]!);
const shown = (p: Plan, t: number) => p.show.filter((x) => x.t <= t).at(-1)!.on;
const tracks = (p: Plan) => ({ tilt: p.tiltK, hand: p.hand, right: p.right, load: p.load, loadRot: p.loadRot, action: p.action, actionRot: p.actionRot });

describe("reload plans", () => {
  it("every weapon but the knife has one", () => {
    for (const id of ids) expect(reloadPlan(id), id).not.toBeNull();
    expect(reloadPlan("knife")).toBeNull();
  });

  it("start and end at rest: load seated, action home, the left hand on its grip, the right on its own, the gun untilted", () => {
    const s = newSample();
    for (const id of ids) for (const k of [0, 1]) {
      samplePlan(reloadPlan(id)!, k, s);
      expect(len(s.load) + len(s.loadRot) + len(s.action) + len(s.actionRot), `${id} k=${k}`).toBe(0);
      expect(s.tilt + s.right + len(s.hand), `${id} k=${k}`).toBe(0);
      expect(s.handE === 0 ? s.handA : s.handE === 1 ? s.handB : -1, `${id} k=${k}`).toBe(FORE);
    }
  });

  it("magazine guns: the magazine leaves the well mid-reload, the hand takes it and brings the new one", () => {
    const s = newSample();
    for (const id of ids) {
      const p = reloadPlan(id)!;
      if (p.style !== "mag" && p.style !== "drop") continue;
      let out = false, held = false;
      for (let k = 0; k <= 1; k += 0.01) {
        samplePlan(p, k, s);
        out ||= len(s.load) > 0.05 || !s.show;
        held ||= s.handA === LOAD && s.handB === LOAD && s.show && len(s.load) > 0.05 && len(s.hand.map((x, i) => x - s.load[i]!)) < 1e-9;
      }
      expect(out, id).toBe(true);
      expect(held, id).toBe(true);
    }
  });

  it("keys are in time order inside 0..1, and every move lasts long enough to read (≥ 50 ms, hasted)", () => {
    for (const id of ids) {
      const p = reloadPlan(id)!, secs = WEAPONS[id]!.reload * 0.7;
      for (const [name, keys] of Object.entries(tracks(p))) {
        for (let i = 0; i < keys.length; i++) {
          const a = keys[i - 1], b = keys[i]!;
          expect(b.t, `${id} ${name}`).toBeGreaterThanOrEqual(0);
          expect(b.t, `${id} ${name}`).toBeLessThanOrEqual(1);
          if (!a) continue;
          expect(b.t, `${id} ${name} key ${i}`).toBeGreaterThanOrEqual(a.t);
          const hidden = (name === "load" || name === "loadRot") && !shown(p, (a.t + b.t) / 2); // moved unseen (dropped → in the pouch)
          if (!hidden && JSON.stringify(a.v) !== JSON.stringify(b.v) && b.t > a.t) expect((b.t - a.t) * secs, `${id} ${name} key ${i}`).toBeGreaterThanOrEqual(0.05);
        }
      }
    }
  });

  it("eased: within a segment every value moves one way, slowly off the ends (no linear motion)", () => {
    const s = newSample();
    for (const id of ids) {
      const p = reloadPlan(id)!;
      for (const key of p.load.slice(1)) {
        const i = p.load.indexOf(key), a = p.load[i - 1]!;
        if (key.t - a.t < 0.02 || key.t === a.t) continue;
        const at = (f: number) => (samplePlan(p, a.t + (key.t - a.t) * f, s), [...s.load]);
        for (let j = 0; j < 3; j++) {
          const d = key.v[j]! - a.v[j]!;
          if (Math.abs(d) < 1e-6) continue;
          let last = at(0)[j]!;
          for (let f = 0.1; f < 1; f += 0.1) { const v = at(f)[j]!; expect(Math.sign(v - last) * Math.sign(d), `${id} load seg ${i}`).toBeGreaterThanOrEqual(0); last = v; }
          // eased: the first tenth covers less than a tenth of the way, or (an "out" snap) the last tenth does
          const first = Math.abs(at(0.1)[j]! - a.v[j]!), lastTenth = Math.abs(key.v[j]! - at(0.9)[j]!);
          expect(Math.min(first, lastTenth), `${id} load seg ${i}`).toBeLessThan(Math.abs(d) * 0.1);
        }
      }
    }
  });

  it("sound cues sit inside the reload and each fires once as it plays", () => {
    for (const id of ids) {
      const p = reloadPlan(id)!;
      expect(p.cues.length, id).toBeGreaterThan(0);
      for (const c of p.cues) { expect(c.t, id).toBeGreaterThan(0); expect(c.t, id).toBeLessThan(0.97); }
      const heard: string[] = [];
      let k0 = -1;
      for (let step = 1; step <= 60; step++) { const k = step / 60; heard.push(...reloadCues(id, k0, k)); k0 = k; }
      expect(heard, id).toEqual([...p.cues].sort((a, b) => a.t - b.t).map((c) => c.cue));
    }
  });
});

describe("third person reloads", () => {
  it("every plan says where the new load is fetched (render.ts moves that to the belt on a body)", () => {
    for (const id of ids) expect(reloadPlan(id)!.pouch, id).toBeDefined();
  });

  it("a magazine or speedloader the hand carries is in sight (shells and rounds go back to the pouch hidden: the next one)", () => {
    const s = newSample();
    for (const id of ids) {
      const p = reloadPlan(id)!;
      if (p.style === "shells" || p.style === "rounds") continue;
      for (let k = 0.01; k < 1; k += 0.01) {
        samplePlan(p, k, s);
        const onLoad = (s.handA === LOAD ? 1 - s.handE : 0) + (s.handB === LOAD ? s.handE : 0);
        const carried = s.handA === LOAD && s.handB === LOAD && len([s.load[0] - s.hand[0], s.load[1] - s.hand[1], s.load[2] - s.hand[2]]) < 1e-6 && len(s.load) > 0.03;
        if (carried) expect(s.show, `${id} k=${k.toFixed(2)}`).toBe(true);
      }
    }
  });
});

describe("reloadProgress", () => {
  const p = (over: Partial<Player>) => ({ slot: "primary", primary: "ranger", sidearm: "pip", reloadUntil: 0, buffs: { haste: 0 }, ...over }) as unknown as Player;
  it("is -1 when not reloading, 0 → 1 across the weapon's reload, faster hasted", () => {
    expect(reloadProgress(p({}), 5)).toBe(-1);
    expect(reloadProgress(p({ reloadUntil: 5 + 2.4 }), 5)).toBeCloseTo(0);
    expect(reloadProgress(p({ reloadUntil: 5 + 1.2 }), 5)).toBeCloseTo(0.5);
    expect(reloadProgress(p({ reloadUntil: 5 + 0.84, buffs: { haste: 9 } } as Partial<Player>), 5)).toBeCloseTo(0.5);
    expect(reloadProgress(p({ slot: "sidearm", reloadUntil: 5 + 0.75 }), 5)).toBeCloseTo(0.5);
  });
});
