import { describe, expect, it } from "vitest";
import { STEPS, Tutorial, type Sense } from "./tutorial";

const idle = (): Sense => ({ yaw: 0, pitch: 0, x: 10, z: 10, onGround: true, vy: 0, crouching: false, ads: 0, reloading: false, slot: "sidearm", hasPrimary: false, hits: 0, heads: 0, ult: 7, cast: [], refused: [] });
const keys = (a: string) => a.toUpperCase();

/** Runs frames of 1/60 s through `t`, `make(i)` giving each frame's sense; returns the clock after. */
function frames(t: Tutorial, n: number, make: (i: number) => Partial<Sense>, clock: { now: number }, base: Sense) {
  for (let i = 0; i < n; i++) { clock.now += 1 / 60; Object.assign(base, make(i)); t.update({ ...base, cast: base.cast, refused: base.refused }, 1 / 60, clock.now); base.cast = []; base.refused = []; }
}

describe("guided training", () => {
  it("each step finishes only by doing it, ticks for a moment, then the next shows; the end card follows the last", () => {
    const t = new Tutorial(), clock = { now: 0 }, s = idle();
    const settle = () => frames(t, 60, () => ({}), clock, s); // the ticked step's linger
    const expectStep = (id: string) => expect(t.view(keys).id).toBe(id);
    expectStep("look");
    frames(t, 120, () => ({}), clock, s); // standing still does nothing
    expect(t.view(keys).progress).toBe(0);
    frames(t, 40, (i) => ({ yaw: Math.sin(i / 10) * 2 }), clock, s); // looking about: done (it lingers 0.8 s)
    expect(t.view(keys).done).toBe(true);
    settle(); expectStep("move");
    frames(t, 200, (i) => ({ x: 10 + i * 0.05 }), clock, s); // 10 m at 3 m/s
    settle(); expectStep("jump");
    frames(t, 2, (i) => (i === 0 ? { onGround: false, vy: -2 } : { onGround: true, vy: 0 }), clock, s); // a fall off a ledge isn't a jump
    expect(t.view(keys).progress).toBe(0);
    frames(t, 2, (i) => (i === 0 ? { onGround: false, vy: 5 } : {}), clock, s);
    settle(); expectStep("crouch");
    frames(t, 30, () => ({ crouching: true }), clock, s);
    settle(); expectStep("buy");
    frames(t, 2, () => ({ hasPrimary: true, slot: "primary", crouching: false }), clock, s);
    settle(); expectStep("shoot");
    frames(t, 3, (i) => ({ hits: i + 1 }), clock, s);
    expect(t.view(keys).count).toBe("3 / 5 hits");
    frames(t, 2, (i) => ({ hits: 4 + i }), clock, s);
    settle(); expectStep("head");
    frames(t, 1, () => ({ hits: 6, heads: 1 }), clock, s);
    settle(); expectStep("aim");
    frames(t, 1, () => ({ hits: 7 }), clock, s); // a hit from the hip doesn't count
    expect(t.view(keys).count).toBe("0 / 2 hits");
    frames(t, 2, (i) => ({ ads: 1, hits: 8 + i }), clock, s);
    settle(); expectStep("reload");
    frames(t, 1, () => ({ reloading: true, ads: 0 }), clock, s);
    settle(); expectStep("swap");
    frames(t, 2, (i) => ({ reloading: false, slot: i === 0 ? "knife" : "sidearm" }), clock, s); // away, not back yet
    expect(t.view(keys).done).toBe(false);
    frames(t, 1, () => ({ slot: "primary" }), clock, s);
    settle(); expectStep("ability");
    frames(t, 1, () => ({ cast: ["X"] }), clock, s); // the ult isn't "an ability" step
    expect(t.view(keys).done).toBe(false);
    frames(t, 1, () => ({ cast: ["Q"] }), clock, s);
    settle(); expectStep("ult");
    frames(t, 1, () => ({ ult: 0 }), clock, s); // spent its points (some ults put a weapon in your hands)
    settle();
    expect(t.done).toBe(true);
    expect(t.view(keys)).toMatchObject({ id: "done", n: STEPS.length, done: true, title: "Training complete" });
  });
  it("names your own key bindings", () => {
    const k = (a: string) => (a === "forward" ? "Z" : a === "left" ? "Q" : a.slice(0, 1).toUpperCase());
    expect(STEPS.find((x) => x.id === "move")!.text(k, "kestrel")).toContain("Z Q B R");
    expect(new Tutorial().view(k).text).toBe("Move the mouse to look around.");
  });
  it("the ult card names the hero's ultimate; a revive ult (nobody down on the range) is done by trying it", () => {
    const ult = STEPS.find((x) => x.id === "ult")!, k = (a: string) => a.toUpperCase();
    expect(ult.text(k, "kestrel")).toContain("Talon Fan");
    expect(ult.text(k, "mend")).toMatch(/Second Spring.*nobody down on the range/);
    const s = idle(), p = idle();
    expect(ult.count({ ...s, refused: ["X"] }, p, 1 / 60)).toBe(1);
    expect(ult.count({ ...s, refused: ["Q"] }, p, 1 / 60)).toBe(0);
    expect(STEPS.find((x) => x.id === "ability")!.count({ ...s, refused: ["Q"] }, p, 1 / 60)).toBe(0); // an ability turned down isn't using one
  });
  it("a teleport (reset) doesn't count as walking", () => {
    const t = new Tutorial(), clock = { now: 0 }, s = idle();
    frames(t, 120, (i) => ({ yaw: Math.sin(i / 10) * 2 }), clock, s);
    frames(t, 60, () => ({}), clock, s);
    frames(t, 1, () => ({ x: 60 }), clock, s); // T: back to spawn, 50 m in one frame
    expect(t.view(keys).progress).toBeLessThan(0.2);
  });
});
