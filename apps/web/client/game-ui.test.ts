// Menu guards around LocalGame.toggleBuy and Controls: the Buy key over the pause menu or the match summary, the
// mouse's side buttons in a match, and the Settings rebind swap (lib/storage rebind). Same stubbed renderer as game-hud.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createMatch, type Match, type PlayerSetup } from "@breachline/game";
import { DEFAULTS, DEFAULT_KEYS, rebind, type Action } from "../lib/storage";
import { Controls } from "./input";
import type { LocalGame as LocalGameT } from "./game";

vi.mock("@/lib/storage", () => import("../lib/storage"));
vi.mock("./render", () => ({
  Renderer: class {
    camera = new THREE.PerspectiveCamera();
    sites = { hide() {} };
    resize() {} warm() { return Promise.resolve(); } dispose() {} onEvents() {} render() {} forgetAvatar() {} preview() {}
  },
}));

type Handler = (e: Record<string, unknown>) => void;
let handlers: Map<string, Set<Handler>>;
const doc = {
  pointerLockElement: null as unknown, fullscreenElement: null, documentElement: {},
  exitPointerLock() { doc.pointerLockElement = null; },
  addEventListener: (t: string, f: Handler) => { if (!handlers.has(t)) handlers.set(t, new Set()); handlers.get(t)!.add(f); },
  removeEventListener: (t: string, f: Handler) => { handlers.get(t)?.delete(f); },
};
const fire = (type: string, init: Record<string, unknown> = {}) => {
  let prevented = false;
  const e = { type, timeStamp: 0, repeat: false, preventDefault: () => { prevented = true; }, ...init };
  for (const f of [...(handlers.get(type) ?? [])]) f(e);
  return prevented;
};
beforeEach(() => { handlers = new Map(); doc.pointerLockElement = null; (globalThis as { document?: unknown }).document = doc; });
afterEach(() => { delete (globalThis as { document?: unknown }).document; });

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["kestrel", "ember", "murk", "lumen", "anvil", "mend"][i]!, bot: i > 0 }));
type Priv = { m: Match; paused: boolean; buyOpen: boolean };

async function game() {
  const { LocalGame } = await import("./game");
  const locks = { n: 0 };
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() { locks.n++; } } as unknown as HTMLCanvasElement;
  const g = new LocalGame(canvas, {} as never, { hero: "kestrel", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings) }, () => {}, { blind: el(), crosshair: el(), perf: el() });
  const p = g as unknown as Priv;
  p.m = createMatch({ players: six(), seed: 7 });
  return { g: g as LocalGameT, p, locks };
}

describe("the Buy key and the menus", () => {
  it("opens and closes in the buy phase; only closing takes the mouse back", async () => {
    const { g, p, locks } = await game();
    expect(p.m.phase).toBe("buy");
    g.toggleBuy();
    expect(p.buyOpen).toBe(true);
    expect(locks.n).toBe(0);
    g.toggleBuy();
    expect(p.buyOpen).toBe(false);
    expect(locks.n).toBe(1);
  });

  it("over the pause menu: no Armory (the sim is stopped, its timer would freeze) and no un-pausing lock", async () => {
    const { g, p, locks } = await game();
    p.paused = true;
    g.toggleBuy();
    expect(p.buyOpen).toBe(false);
    expect(locks.n).toBe(0);
    p.m.phase = "combat"; // outside the buy phase B used to fall through to lock() and resume the match
    g.toggleBuy();
    expect(locks.n).toBe(0);
  });

  it("on the match summary: no Armory, no pointer grab", async () => {
    const { g, p, locks } = await game();
    p.m.over = true;
    g.toggleBuy();
    expect(p.buyOpen).toBe(false);
    expect(locks.n).toBe(0);
  });
});

describe("mouse side buttons", () => {
  it("back / forward (3, 4) are cancelled while playing, so they don't navigate away from the match", () => {
    const canvas = { requestPointerLock() {} } as unknown as HTMLCanvasElement;
    const c = new Controls(canvas, structuredClone(DEFAULTS.settings), { onBuy() {}, onScoreboard() {}, onLockChange() {} });
    expect(fire("mouseup", { button: 3 })).toBe(false); // menus: the browser's own behaviour
    doc.pointerLockElement = canvas; fire("pointerlockchange");
    for (const button of [3, 4]) {
      expect(fire("mousedown", { button })).toBe(true);
      expect(fire("mouseup", { button })).toBe(true);
    }
    c.dispose();
  });
});

describe("Settings rebind", () => {
  it("binding a key that's in use swaps: no two actions share it and the other action keeps a key", () => {
    const k = rebind(DEFAULT_KEYS, "reload", "KeyE");
    expect(k.reload).toBe("KeyE");
    expect(k.abilityE).toBe("KeyR");
    const bound = Object.values(k).filter(Boolean);
    expect(new Set(bound).size).toBe(bound.length);
  });

  it("an unbound action taking a used key leaves the other one unbound, not on a stray code", () => {
    const k = rebind({ ...DEFAULT_KEYS, dropCharge: "" }, "dropCharge", "KeyM");
    expect(k.dropCharge).toBe("KeyM");
    expect(k.tacmap).toBe("");
    expect((Object.keys(k) as Action[]).filter((a) => k[a] === "KeyM")).toEqual(["dropCharge"]);
  });
});
