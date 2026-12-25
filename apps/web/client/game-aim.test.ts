// LocalGame's aimed placements: the ability key shows a ghost (Renderer.preview) instead of casting, a left click
// places it (exactly the previewed box, no shot), right click / the key again / death cancel. Renderer stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createMatch, placementOf, type Match, type Placement, type PlayerSetup } from "@breachline/game";
import { DEFAULTS } from "../lib/storage";

const previews: (Placement | null)[] = [];
vi.mock("@/lib/storage", () => import("../lib/storage"));
vi.mock("./render", () => ({
  Renderer: class {
    camera = new THREE.PerspectiveCamera();
    sites = { hide() {} };
    resize() {} warm() { return Promise.resolve(); } dispose() {} onEvents() {} render() {} forgetAvatar() {}
    preview(p: Placement | null) { previews.push(p && structuredClone(p)); }
  },
}));

type Handler = (e: Record<string, unknown>) => void;
let handlers: Map<string, Set<Handler>>;
const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
const doc = {
  pointerLockElement: null as unknown, fullscreenElement: null, documentElement: {}, exitPointerLock() {},
  addEventListener: (t: string, f: Handler) => { if (!handlers.has(t)) handlers.set(t, new Set()); handlers.get(t)!.add(f); },
  removeEventListener: (t: string, f: Handler) => { handlers.get(t)?.delete(f); },
};
const fire = (type: string, init: Record<string, unknown> = {}) => { for (const f of [...(handlers.get(type) ?? [])]) f({ type, timeStamp: 0, repeat: false, preventDefault() {}, ...init }); };
beforeEach(() => { handlers = new Map(); previews.length = 0; (globalThis as { document?: unknown }).document = doc; });
afterEach(() => { delete (globalThis as { document?: unknown }).document; });

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["anvil", "ember", "murk", "lumen", "kestrel", "mend"][i]!, bot: i > 0 }));
type Priv = { m: Match; last: number; frame(t: number): void; bots: { think(): object }; controls: { aiming: string | null; turn: number; yaw: number; pitch: number } };

async function game() {
  const { LocalGame } = await import("./game");
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const g = new LocalGame(canvas, {} as never, { hero: "anvil", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings) }, () => {}, { blind: el(), crosshair: el(), perf: el() });
  const p = g as unknown as Priv;
  const m = (p.m = createMatch({ players: six(), seed: 7, mode: "standard" }));
  m.phase = "combat"; m.phaseT = 99; m.events.length = 0; // (the queued round-1 "phase" event would drop the aim)
  p.bots.think = () => ({}); // nobody else moves or shoots
  const me = m.players[0]!;
  p.controls.yaw = me.yaw; p.controls.pitch = -0.3; // at the floor ~5 m ahead
  doc.pointerLockElement = canvas; fire("pointerlockchange");
  let t = 0;
  p.last = 0;
  const frames = (n: number) => { for (let i = 0; i < n; i++) p.frame((t += 50)); };
  return { p, m, me, frames };
}

describe("LocalGame aimed placements", () => {
  it("E aims (ghost, no cast); a left click places exactly the previewed wall, and fires no shot", async () => {
    const { p, m, me, frames } = await game();
    fire("keydown", { code: "KeyE" }); fire("keyup", { code: "KeyE" });
    frames(3);
    expect(p.controls.aiming).toBe("E");
    expect(me.cast).toBeNull();
    const ghost = previews.at(-1)!;
    expect(ghost).toMatchObject({ kind: "wall", ok: true });
    expect(ghost.box).toEqual(placementOf(m, me, "E")!.box);
    fire("mousedown", { button: 0 }); fire("mouseup", { button: 0 });
    frames(1);
    expect(p.controls.aiming).toBeNull();
    expect(previews.at(-1)).toBeNull();
    expect(me.cast?.key).toBe("E");
    expect(me.shots).toBe(0);
    frames(20);
    const wall = m.effects.find((e) => e.kind === "wall" && e.owner === "me")!;
    expect(wall.box).toEqual(ghost.box);
    expect(me.shots).toBe(0);
  });

  it("right click turns a Forge Wall (the ghost turns with it) and cancels other placements", async () => {
    const { p, me, frames } = await game();
    me.charges.Q = 1; // Sentry (Q): right click cancels, nothing spent
    fire("keydown", { code: "KeyQ" }); fire("keyup", { code: "KeyQ" });
    expect(p.controls.aiming).toBe("Q");
    fire("mousedown", { button: 2 });
    expect(p.controls.aiming).toBeNull();
    expect(me.charges.Q).toBe(1);
    fire("keydown", { code: "KeyE" }); fire("keyup", { code: "KeyE" });
    frames(1);
    const flat = previews.at(-1)!.box!;
    fire("mousedown", { button: 2 });
    frames(1);
    expect(p.controls.aiming).toBe("E");
    expect(p.controls.turn).toBe(1);
    const turned = previews.at(-1)!.box!;
    expect(turned.max[0] - turned.min[0]).toBeCloseTo(flat.max[2] - flat.min[2], 5); // a quarter turn: its span swaps axes
    fire("mousedown", { button: 0 }); // placed turned
    frames(1);
    expect(me.cast?.place?.box).toEqual(turned);
  });

  it("the key again or dying cancels: nothing cast", async () => {
    const { p, me, frames } = await game();
    fire("keydown", { code: "KeyE" }); fire("keyup", { code: "KeyE" });
    expect(p.controls.aiming).toBe("E");
    fire("keydown", { code: "KeyE" });
    expect(p.controls.aiming).toBeNull();
    fire("keyup", { code: "KeyE" }); fire("keydown", { code: "KeyE" });
    me.alive = false; me.hp = 0;
    frames(1);
    expect(p.controls.aiming).toBeNull();
    expect(previews.at(-1)).toBeNull();
    expect(me.cast).toBeNull();
    expect(me.charges.E).toBe(1);
  });
});
