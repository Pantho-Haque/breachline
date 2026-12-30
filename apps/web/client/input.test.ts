// Controls (keys, mouse, wheel, aim) and the comm wheel, against a fake `document` that only routes events.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALLS, createMatch, type Player, type PlayerSetup } from "@tokkor/game";
import { DEFAULT_KEYS, DEFAULTS, rebind, type Action, type Settings } from "../lib/storage";
import { CommWheel, MapPing } from "./comms";
import { Controls } from "./input";

type Handler = (e: Record<string, unknown>) => void;
let handlers: Map<string, Set<Handler>>;
let doc: { pointerLockElement: unknown; fullscreenElement: unknown; exitPointerLock: () => void; documentElement: object; addEventListener: (t: string, f: Handler) => void; removeEventListener: (t: string, f: Handler) => void };
const canvas = { requestPointerLock: () => {} } as unknown as HTMLCanvasElement;
let prevented = 0;
/** Dispatch a document event; returns the event so a test can check what the handler did to it. */
function fire(type: string, init: Record<string, unknown> = {}) {
  const e = { type, timeStamp: 0, repeat: false, preventDefault: () => { prevented++; }, ...init };
  for (const f of [...(handlers.get(type) ?? [])]) f(e);
  return e;
}
const lock = (on = true) => { doc.pointerLockElement = on ? canvas : null; fire("pointerlockchange"); };

beforeEach(() => {
  handlers = new Map();
  prevented = 0;
  doc = {
    pointerLockElement: null, fullscreenElement: null, documentElement: {},
    exitPointerLock: () => { doc.pointerLockElement = null; },
    addEventListener: (t, f) => { if (!handlers.has(t)) handlers.set(t, new Set()); handlers.get(t)!.add(f); },
    removeEventListener: (t, f) => { handlers.get(t)?.delete(f); },
  };
  (globalThis as { document?: unknown }).document = doc;
});
afterEach(() => { delete (globalThis as { document?: unknown }).document; });

const settings = (over: Partial<Settings> = {}): Settings => ({ ...structuredClone(DEFAULTS.settings), ...over });
const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: i > 0 }));
/** A real rules player, with the given primary in hand (null = sidearm only). */
function player(primary: string | null, slot: Player["slot"] = primary ? "primary" : "sidearm") {
  const p = createMatch({ players: six(), seed: 3 }).players[0]!;
  p.primary = primary; p.slot = slot;
  return p;
}
function make(over: Partial<Settings> = {}) {
  const hooks = { buy: 0, board: [] as boolean[], locks: [] as boolean[] };
  const c = new Controls(canvas, settings(over), { onBuy: () => hooks.buy++, onScoreboard: (o) => hooks.board.push(o), onLockChange: (l) => hooks.locks.push(l) });
  return { c, hooks };
}
let t = 1000;
const wheel = (deltaY: number, gap = 200) => fire("wheel", { deltaY, timeStamp: (t += gap) });

describe("keys", () => {
  it("held movement keys map to mx/mz, and unlocked keys are ignored except buy and scoreboard", () => {
    const { c, hooks } = make();
    fire("keydown", { code: "KeyW" });
    expect(c.sample().mz).toBe(0); // not locked yet
    fire("keydown", { code: "KeyB" });
    fire("keydown", { code: "Tab" });
    fire("keyup", { code: "Tab" });
    expect(hooks.buy).toBe(1);
    expect(hooks.board).toEqual([true, false]);
    lock();
    expect(hooks.locks).toEqual([true]);
    fire("keydown", { code: "KeyW" }); fire("keydown", { code: "KeyD" });
    let s = c.sample();
    expect([s.mx, s.mz]).toEqual([1, 1]);
    fire("keydown", { code: "KeyA" });
    expect(c.sample().mx).toBe(0); // both strafe keys cancel
    fire("keyup", { code: "KeyW" });
    s = c.sample();
    expect(s.mz).toBe(0);
  });

  it("rebinds follow the settings, and a key repeat neither re-triggers nor leaks to the page", () => {
    const keys = { ...DEFAULTS.settings.keys, jump: "KeyJ", buy: "KeyU" };
    const { c, hooks } = make({ keys });
    lock();
    fire("keydown", { code: "Space" });
    expect(c.sample().jump).toBe(false);
    fire("keydown", { code: "KeyJ" });
    expect(c.sample().jump).toBe(true);
    fire("keydown", { code: "KeyU" }); fire("keydown", { code: "KeyU", repeat: true });
    expect(hooks.buy).toBe(1);
    expect(prevented).toBe(3); // the repeat is still swallowed (no page scroll / browser shortcut)
  });

  it("an unbound action (\"\" after the key-map migration) is never triggered by a key with no code", () => {
    // load() leaves dropCharge = "" when the player already put something on 4. Some keys and IME/virtual keyboards
    // report KeyboardEvent.code === "": that must not drop the Charge (or open the tactical map).
    const { c } = make({ keys: { ...DEFAULTS.settings.keys, abilityX: "Digit4", dropCharge: "" } });
    lock();
    fire("keydown", { code: "" });
    const s = c.sample();
    expect(s.dropCharge).toBe(false);
  });

  it("a key bound to two actions (the settings panel allows it) drives both, not just the last one", () => {
    const { c } = make({ keys: { ...DEFAULTS.settings.keys, jump: "KeyW" } });
    lock();
    fire("keydown", { code: "KeyW" });
    const s = c.sample();
    expect([s.mz, s.jump]).toEqual([1, true]);
  });

  it("with the mouse free (pause menu, summary), Tab still moves keyboard focus: it isn't swallowed", () => {
    make();
    const before = prevented;
    fire("keydown", { code: "Tab" }); fire("keyup", { code: "Tab" });
    fire("keydown", { code: "Tab" });
    expect(prevented).toBe(before);
    lock();
    fire("keydown", { code: "Tab" }); // in game it's the scoreboard: no browser focus jump
    expect(prevented).toBe(before + 1);
  });

  it("Esc while playing gives the mouse back (in full screen the browser leaves that to the game); one a panel took doesn't", () => {
    make();
    lock();
    fire("keydown", { code: "Escape", defaultPrevented: true });
    expect(doc.pointerLockElement).not.toBeNull();
    fire("keydown", { code: "Escape" });
    expect(doc.pointerLockElement).toBeNull();
  });

  it("a held scoreboard key whose keyup is lost (window blur → lock lost) doesn't leave the board stuck open", () => {
    const { hooks } = make();
    lock();
    fire("keydown", { code: "Tab" });
    lock(false); // alt-tab: pointer lock goes, the keyup never arrives
    lock();
    expect(hooks.board.at(-1)).toBe(false);
    hooks.board.length = 0;
    lock(false); lock(); // nothing held: no spurious close calls
    expect(hooks.board).toEqual([]);
  });

  it("a click or ability tap shorter than one rule step still lands, once", () => {
    const { c } = make();
    lock();
    fire("mousedown", { button: 0 }); fire("mouseup", { button: 0 });
    expect(c.sample().fire).toBe(true);
    expect(c.sample().fire).toBe(false);
    fire("keydown", { code: "KeyQ" }); fire("keyup", { code: "KeyQ" });
    expect(c.sample().ability).toBe("Q");
    expect(c.sample().ability).toBeNull();
    fire("keydown", { code: "KeyE" });
    expect(c.sample().ability).toBe("E");
    expect(c.sample().ability).toBe("E"); // still held
  });

  it("number keys pick a slot and drop the aim; losing the pointer lock releases everything held", () => {
    const { c } = make();
    lock();
    c.sync(player("lancer"));
    fire("mousedown", { button: 2 });
    expect(c.ads).toBe(1);
    fire("keydown", { code: "Digit2" });
    expect(c.slot).toBe("sidearm");
    expect(c.ads).toBe(0);
    fire("keydown", { code: "KeyW" }); fire("mousedown", { button: 0 }); c.sample();
    lock(false);
    const s = c.sample();
    expect([s.mz, s.fire, s.ads, s.ability]).toEqual([0, false, 0, null]);
  });
});

describe("mouse look", () => {
  it("turns by sensitivity, divided by the zoom; pitch clamps; frozen and absurd jumps are ignored", () => {
    const { c } = make({ sensitivity: 2 });
    lock();
    fire("mousemove", { movementX: 100, movementY: 0 });
    expect(c.yaw).toBeCloseTo(-100 * 0.0022 * 2, 9);
    c.sync(player("longbow"));
    fire("mousedown", { button: 2 }); // 2.5×
    expect(c.zoom).toBe(2.5);
    const y0 = c.yaw;
    fire("mousemove", { movementX: 100, movementY: 0 });
    expect(c.yaw - y0).toBeCloseTo((-100 * 0.0022 * 2) / 2.5, 9);
    fire("mousemove", { movementX: 0, movementY: -399 });
    fire("mousemove", { movementX: 0, movementY: -399 });
    fire("mousemove", { movementX: 0, movementY: -399 });
    expect(c.pitch).toBeLessThanOrEqual(1.45);
    const y1 = c.yaw;
    fire("mousemove", { movementX: 500, movementY: 0 });
    expect(c.yaw).toBe(y1);
    c.frozen = true;
    fire("mousemove", { movementX: 50, movementY: 0 });
    expect(c.yaw).toBe(y1);
  });
});

describe("mouse wheel", () => {
  it("walks primary → sidearm → knife and wraps, both ways", () => {
    const { c } = make();
    lock();
    c.sync(player("lancer"));
    const seq: string[] = [];
    for (let i = 0; i < 4; i++) { wheel(1); seq.push(c.slot); }
    expect(seq).toEqual(["sidearm", "knife", "primary", "sidearm"]);
    wheel(-1); expect(c.slot).toBe("primary");
    wheel(-1); expect(c.slot).toBe("knife");
  });

  it("skips the missing primary", () => {
    const { c } = make();
    lock();
    c.sync(player(null));
    const seq: string[] = [];
    for (let i = 0; i < 3; i++) { wheel(1); seq.push(c.slot); }
    expect(seq).toEqual(["knife", "sidearm", "knife"]);
    wheel(-1); expect(c.slot).toBe("sidearm");
    wheel(-1); expect(c.slot).toBe("knife");
  });

  it("one switch per notch (a trackpad burst within 120 ms is one), none when unlocked or for a sideways scroll", () => {
    const { c } = make();
    c.sync(player("lancer"));
    wheel(1);
    expect(c.slot).toBe("primary");
    lock();
    wheel(1); wheel(1, 30); wheel(1, 30);
    expect(c.slot).toBe("sidearm");
    wheel(0);
    expect(c.slot).toBe("sidearm");
  });

  it("a wheel switch drops the aim", () => {
    const { c } = make();
    lock();
    c.sync(player("lancer"));
    fire("mousedown", { button: 2 });
    wheel(1);
    expect(c.ads).toBe(0);
  });
});

describe("aim down sights", () => {
  it("hold: right button down aims, up drops it", () => {
    const { c } = make();
    lock();
    c.sync(player("lancer"));
    fire("mousedown", { button: 2 });
    expect(c.sample().ads).toBe(1);
    fire("mouseup", { button: 2 });
    expect(c.sample().ads).toBe(0);
  });

  it("toggle: each press flips it, release does nothing", () => {
    const { c } = make({ aimToggle: true });
    lock();
    c.sync(player("lancer"));
    fire("mousedown", { button: 2 }); fire("mouseup", { button: 2 });
    expect(c.ads).toBe(1);
    fire("mousedown", { button: 2 }); fire("mouseup", { button: 2 });
    expect(c.ads).toBe(0);
  });

  it("snipers click through every zoom level and back out, whatever the aim setting", () => {
    for (const aimToggle of [false, true]) {
      const { c } = make({ aimToggle });
      lock();
      c.sync(player("longbow"));
      const zooms: number[] = [];
      for (let i = 0; i < 3; i++) { fire("mousedown", { button: 2 }); fire("mouseup", { button: 2 }); zooms.push(c.zoom); }
      expect(zooms).toEqual([2.5, 5, 1]);
      c.dispose();
    }
  });

  it("the knife has no aim; a reload or a slot change from the rules drops it", () => {
    const { c } = make();
    lock();
    c.sync(player("lancer", "knife"));
    fire("mousedown", { button: 2 });
    expect(c.ads).toBe(0);
    const p = player("lancer");
    c.sync(p);
    fire("mousedown", { button: 2 });
    expect(c.ads).toBe(1);
    p.reloadUntil = 5;
    c.sync(p);
    expect(c.ads).toBe(0);
    p.reloadUntil = 0;
    c.sync(p);
    fire("mousedown", { button: 2 });
    p.slot = "sidearm"; // a failed buy / swap: follow what the rules hold
    c.sync(p);
    expect([c.slot, c.ads]).toEqual(["sidearm", 0]);
  });

  it("dispose removes every listener", () => {
    const { c } = make();
    c.dispose();
    for (const set of handlers.values()) expect(set.size).toBe(0);
  });
});

describe("comm wheel", () => {
  const open = () => {
    const { c } = make();
    let changes = 0;
    const picks: number[] = [];
    const w = new CommWheel("KeyV", c, () => changes++, (n) => picks.push(n));
    return { c, w, picks, changes: () => changes };
  };

  it("hold, swing toward a call, release sends it; the mouse doesn't turn meanwhile", () => {
    const { c, w, picks } = open();
    lock();
    fire("keydown", { code: "KeyV" });
    expect([w.open, c.frozen]).toEqual([true, true]);
    const yaw = c.yaw;
    fire("mousemove", { movementX: 0, movementY: -60 }); // straight up: the first call
    expect(w.sel).toBe(0);
    expect(c.yaw).toBe(yaw);
    fire("mousemove", { movementX: 200, movementY: 60 }); // now to the right
    expect(w.sel).toBe(Math.round(CALLS.length / 4) % CALLS.length);
    fire("keyup", { code: "KeyV" });
    expect([w.open, c.frozen]).toEqual([false, false]);
    expect(picks).toEqual([Math.round(CALLS.length / 4) % CALLS.length]);
  });

  it("every slice is reachable and the dead zone sends nothing", () => {
    const { w, picks } = open();
    lock();
    for (let i = 0; i < CALLS.length; i++) {
      fire("keydown", { code: "KeyV" });
      const a = (i / CALLS.length) * Math.PI * 2; // clockwise from up
      fire("mousemove", { movementX: Math.sin(a) * 80, movementY: -Math.cos(a) * 80 });
      expect(w.sel).toBe(i);
      fire("keyup", { code: "KeyV" });
    }
    expect(picks).toEqual(CALLS.map((_, i) => i));
    fire("keydown", { code: "KeyV" });
    fire("mousemove", { movementX: 10, movementY: -10 });
    expect(w.sel).toBe(-1);
    fire("keyup", { code: "KeyV" });
    expect(picks).toHaveLength(CALLS.length);
  });

  it("the swing is capped, so reversing direction takes a short move, not a long one back", () => {
    const { w } = open();
    lock();
    fire("keydown", { code: "KeyV" });
    fire("mousemove", { movementX: 0, movementY: -5000 });
    expect(w.sel).toBe(0);
    fire("mousemove", { movementX: 0, movementY: 300 }); // 120 cap → now 180 down: the bottom call
    expect(w.sel).toBe(Math.round(CALLS.length / 2) % CALLS.length);
  });

  it("unbound (\"\") never opens on a key with no code", () => {
    const { c } = make();
    const w = new CommWheel("", c, () => {}, () => {});
    lock();
    fire("keydown", { code: "" });
    expect([w.open, c.frozen]).toEqual([false, false]);
  });

  it("losing the pointer lock closes it without sending; unlocked or repeated key presses don't open it", () => {
    const { c, w, picks } = open();
    fire("keydown", { code: "KeyV" });
    expect(w.open).toBe(false);
    lock();
    fire("keydown", { code: "KeyV" });
    fire("mousemove", { movementX: 0, movementY: -80 });
    lock(false);
    expect([w.open, c.frozen]).toEqual([false, false]);
    fire("keyup", { code: "KeyV" });
    expect(picks).toEqual([]);
    lock();
    fire("keydown", { code: "KeyV" });
    fire("mousemove", { movementX: 0, movementY: -80 });
    fire("keydown", { code: "KeyV", repeat: true }); // auto-repeat must not reset the selection
    expect(w.sel).toBe(0);
    w.dispose(); c.dispose();
    for (const set of handlers.values()) expect(set.size).toBe(0);
  });
});

describe("tactical map pings", () => {
  const open = (code = "KeyM") => {
    const { c } = make();
    let changes = 0;
    const picks: [number, number][] = [];
    // a 100 × 50 m map drawn 500 px wide: one mouse count = 0.2 m; you stand at (40, 20)
    const t = new MapPing(code, c, { x: 100, z: 50 }, 500, () => ({ x: 40, z: 20 }), () => changes++, (x, z) => picks.push([x, z]));
    return { c, t, picks, changes: () => changes };
  };

  it("hold M: the cursor starts on you and follows the mouse (clamped to the map) instead of turning; a click pings there, not shoots", () => {
    const { c, t, picks, changes } = open();
    lock();
    fire("keydown", { code: "KeyM" });
    expect([t.open, c.frozen, t.x, t.z, changes()]).toEqual([true, true, 40, 20, 1]);
    const yaw = c.yaw;
    fire("mousemove", { movementX: 50, movementY: -25 });
    expect([t.x, t.z, c.yaw]).toEqual([50, 15, yaw]);
    fire("mousedown", { button: 0 }); fire("mouseup", { button: 0 });
    expect(picks).toEqual([[50, 15]]);
    expect(c.sample().fire).toBe(false);
    fire("mousedown", { button: 2 }); // no aiming either
    expect(c.ads).toBe(0);
    fire("mousemove", { movementX: 9999, movementY: -9999 });
    expect([t.x, t.z]).toEqual([100, 0]);
    fire("keyup", { code: "KeyM" });
    expect([t.open, c.frozen]).toEqual([false, false]);
    fire("mousedown", { button: 0 }); // closed: clicks shoot again and ping nothing
    expect(c.sample().fire).toBe(true);
    expect(picks).toHaveLength(1);
  });

  it("a trigger held as the map opens stops firing; a repeat keeps the cursor where it is", () => {
    const { c, t } = open();
    lock();
    fire("mousedown", { button: 0 });
    fire("keydown", { code: "KeyM" });
    expect(c.sample().fire).toBe(false);
    fire("mousemove", { movementX: 10, movementY: 0 });
    fire("keydown", { code: "KeyM", repeat: true });
    expect(t.x).toBe(42);
  });

  it("needs the pointer lock, closes with it, not over the comm wheel, never on an unbound key", () => {
    const { c, t, picks } = open();
    fire("keydown", { code: "KeyM" });
    expect(t.open).toBe(false);
    lock();
    fire("keydown", { code: "KeyM" });
    lock(false);
    expect([t.open, c.frozen]).toEqual([false, false]);
    fire("mousedown", { button: 0 });
    expect(picks).toEqual([]);
    lock();
    const w = new CommWheel("KeyV", c, () => {}, () => {});
    fire("keydown", { code: "KeyV" });
    fire("keydown", { code: "KeyM" });
    expect([w.open, t.open]).toEqual([true, false]);
    fire("keyup", { code: "KeyV" });
    fire("keydown", { code: "KeyM" });
    fire("keydown", { code: "KeyV" }); // and the wheel not over the map
    expect([w.open, t.open, c.frozen]).toEqual([false, true, true]);
    const u = open("");
    fire("keydown", { code: "" });
    expect(u.t.open).toBe(false);
    t.dispose(); w.dispose(); u.t.dispose(); c.dispose(); u.c.dispose();
    for (const set of handlers.values()) expect(set.size).toBe(0);
  });
});

describe("a quick tap on a key", () => {
  it("shorter than a step still counts, once", () => {
    const { c } = make();
    lock();
    fire("keydown", { code: DEFAULT_KEYS.use }); fire("keyup", { code: DEFAULT_KEYS.use });
    expect([c.sample().use, c.sample().use]).toEqual([true, false]);
    fire("keydown", { code: DEFAULT_KEYS.drop }); fire("keyup", { code: DEFAULT_KEYS.drop });
    expect([c.sample().drop, c.sample().drop]).toEqual([true, false]);
    c.dispose();
  });
});

describe("every action, rebound", () => {
  /** What one action does when its key goes down, as Controls reports it (comms and tacmap: their own listeners). */
  const effect = (c: Controls, hooks: { buy: number; board: boolean[] }) => {
    const s = c.sample();
    return JSON.stringify({ ads: c.ads, fire: s.fire, mx: s.mx, mz: s.mz, jump: s.jump, crouch: s.crouch, walk: s.walk, reload: s.reload, use: s.use, inspect: c.inspect, ping: s.ping, drop: s.drop, reset: s.reset, dropCharge: s.dropCharge, ability: s.ability, slot: c.slot, buy: hooks.buy, board: hooks.board.join() });
  };
  const own = (a: Action) => a === "comms" || a === "tacmap";

  it("each action moves to a new key: the new key does what the old one did, the old one does nothing", () => {
    for (const a of Object.keys(DEFAULT_KEYS) as Action[]) {
      if (own(a)) continue;
      const base = make();
      const from = a === "aim" ? "primary" : a === "knife" ? "sidearm" : "knife"; // a primary to switch to, a slot the number key changes
      base.c.sync(player("lancer", from));
      lock();
      const idle = effect(base.c, base.hooks);
      fire("keydown", { code: DEFAULT_KEYS[a] });
      const want = effect(base.c, base.hooks);
      expect(want, `${a} does something by default`).not.toBe(idle);
      base.c.dispose();

      const moved = make({ keys: rebind(DEFAULT_KEYS, a, "KeyJ") });
      moved.c.sync(player("lancer", from));
      lock();
      fire("keydown", { code: DEFAULT_KEYS[a] });
      expect(effect(moved.c, moved.hooks), `${a}: old key`).toBe(idle);
      fire("keyup", { code: DEFAULT_KEYS[a] });
      fire("keydown", { code: "KeyJ" });
      expect(effect(moved.c, moved.hooks), `${a}: new key`).toBe(want);
      moved.c.dispose();
    }
  });

  it("a swap (forward ↔ back) swaps what the two keys do", () => {
    const { c } = make({ keys: rebind(DEFAULT_KEYS, "forward", "KeyS") });
    lock();
    fire("keydown", { code: "KeyS" });
    expect(c.sample().mz).toBe(1);
    fire("keyup", { code: "KeyS" }); fire("keydown", { code: "KeyW" });
    expect(c.sample().mz).toBe(-1);
  });

  it("modifier keys work as bindings (no special casing of Shift / Ctrl / Alt)", () => {
    let k = rebind(DEFAULT_KEYS, "jump", "AltLeft");
    k = rebind(k, "use", "ShiftRight");
    const { c } = make({ keys: k });
    lock();
    fire("keydown", { code: "AltLeft" }); fire("keydown", { code: "ShiftRight" });
    const s = c.sample();
    expect([s.jump, s.use]).toEqual([true, true]);
  });

  it("opposite keys held together cancel, and letting one go leaves the other", () => {
    const { c } = make();
    lock();
    fire("keydown", { code: "KeyA" }); fire("keydown", { code: "KeyD" }); fire("keydown", { code: "KeyW" }); fire("keydown", { code: "KeyS" });
    expect([c.sample().mx, c.sample().mz]).toEqual([0, 0]);
    fire("keyup", { code: "KeyA" }); fire("keyup", { code: "KeyS" });
    expect([c.sample().mx, c.sample().mz]).toEqual([1, 1]);
  });
});

describe("nothing sticks across Esc / alt-tab", () => {
  it("a click or ability tap in the same step as losing the lock doesn't fire when you come back", () => {
    const { c } = make();
    lock();
    fire("mousedown", { button: 0 }); fire("mouseup", { button: 0 }); // latched, not yet sampled
    fire("keydown", { code: "KeyQ" }); fire("keyup", { code: "KeyQ" });
    lock(false);
    lock(); // resume: the match was paused, so the next sample is the first since
    const s = c.sample();
    expect([s.fire, s.ability]).toEqual([false, null]);
  });

  it("every held action is let go; a key released while unlocked isn't pressed again; keys pressed while unlocked do nothing", () => {
    const { c, hooks } = make();
    lock();
    for (const code of ["KeyW", "KeyD", "Space", "ControlLeft", "ShiftLeft", "KeyR", "KeyF", "KeyZ", "KeyG", "KeyT", "Digit4", "KeyE"]) fire("keydown", { code });
    fire("mousedown", { button: 0 }); fire("mousedown", { button: 1 });
    lock(false);
    const s = c.sample();
    expect([s.mx, s.mz, s.jump, s.crouch, s.walk, s.reload, s.use, s.ping, s.drop, s.reset, s.dropCharge, s.fire, s.ability]).toEqual([0, 0, false, false, false, false, false, false, false, false, false, false, null]);
    fire("keyup", { code: "KeyW" }); fire("mouseup", { button: 0 }); // the keyups arrive while the menu is up
    fire("keydown", { code: "KeyA" }); fire("keydown", { code: "KeyC" }); fire("mousedown", { button: 0 }); // unlocked: ignored
    lock();
    const r = c.sample();
    expect([r.mx, r.mz, r.fire, r.ability]).toEqual([0, 0, false, null]);
    expect(hooks.buy).toBe(0);
  });

  it("sensitivity changed in the pause menu applies at once (the settings object is shared)", () => {
    const s = settings({ sensitivity: 1 });
    const c = new Controls(canvas, s, { onBuy() {}, onScoreboard() {}, onLockChange() {} });
    lock();
    fire("mousemove", { movementX: 100, movementY: 0 });
    const one = -c.yaw;
    s.sensitivity = 2.5;
    fire("mousemove", { movementX: 100, movementY: 0 });
    expect(-c.yaw - one).toBeCloseTo(one * 2.5, 9);
  });
});

describe("aim across a death and a new round", () => {
  it("toggle aim: dying drops it, so a respawn (deathmatch keeps your gun) isn't scoped in", () => {
    const { c } = make({ aimToggle: true });
    lock();
    const p = player("lancer");
    c.sync(p);
    fire("mousedown", { button: 2 });
    expect(c.ads).toBe(1);
    p.alive = false;
    c.sync(p);
    expect(c.ads).toBe(0);
    p.alive = true;
    c.sync(p);
    expect(c.sample().ads).toBe(0);
  });

  it("a sniper's scope level is dropped by death too", () => {
    const { c } = make();
    lock();
    const p = player("longbow");
    c.sync(p);
    fire("mousedown", { button: 2 }); fire("mouseup", { button: 2 }); fire("mousedown", { button: 2 });
    expect(c.ads).toBe(2);
    p.alive = false;
    c.sync(p);
    expect(c.ads).toBe(0);
  });

  it("hold aim: the button let go while dead leaves no aim; held through, it needs a new press", () => {
    const { c } = make();
    lock();
    const p = player("lancer");
    c.sync(p);
    fire("mousedown", { button: 2 });
    p.alive = false; c.sync(p);
    fire("mouseup", { button: 2 });
    p.alive = true; c.sync(p);
    expect(c.ads).toBe(0);
    fire("mousedown", { button: 2 });
    expect(c.ads).toBe(1);
  });
});

describe("a refused pointer lock", () => {
  const hooks = (log: boolean[]) => ({ onBuy() {}, onScoreboard() {}, onLockChange: (l: boolean) => { log.push(l); } });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  it("reports unlocked when the browser refuses both tries (no gesture), so the match pauses", async () => {
    const log: boolean[] = [];
    const c = { requestPointerLock: () => Promise.reject(new Error("no user gesture")) } as unknown as HTMLCanvasElement;
    new Controls(c, settings(), hooks(log)).lock();
    await flush();
    expect(log).toEqual([false]);
  });
  it("stays quiet when the plain retry works (unadjustedMovement unsupported)", async () => {
    const log: boolean[] = [];
    let n = 0;
    const c = { requestPointerLock: () => (n++ === 0 ? Promise.reject(new Error("unsupported")) : Promise.resolve()) } as unknown as HTMLCanvasElement;
    new Controls(c, settings(), hooks(log)).lock();
    await flush();
    expect(n).toBe(2);
    expect(log).toEqual([]);
  });
  it("doesn't report a refusal that raced a lock that went through", async () => {
    const log: boolean[] = [];
    const c = { requestPointerLock: () => Promise.reject(new Error("late")) } as unknown as HTMLCanvasElement;
    const ctl = new Controls(c, settings(), hooks(log));
    ctl.lock();
    doc.pointerLockElement = c; fire("pointerlockchange");
    await flush();
    expect(log).toEqual([true]);
  });
});

describe("aimed placements (Forge Wall, Fog Bank…): the key aims, a click places", () => {
  const aimer = () => {
    const c = new Controls(canvas, settings(), { onBuy: () => {}, onScoreboard: () => {}, onLockChange: () => {}, aimable: (k) => k === "E" });
    lock();
    return c;
  };

  it("the key aims without casting; a left click sends the ability once and doesn't shoot", () => {
    const c = aimer();
    fire("keydown", { code: "KeyE" });
    expect(c.aiming).toBe("E");
    expect(c.sample().ability).toBeNull();
    fire("mousedown", { button: 0 }); fire("mouseup", { button: 0 });
    expect(c.aiming).toBeNull();
    const s = c.sample();
    expect(s.ability).toBe("E");
    expect(s.fire).toBe(false);
    expect(c.sample().ability).toBeNull(); // once
    fire("mousedown", { button: 0 });
    expect(c.sample().fire).toBe(true); // the next click shoots again
  });

  it("right click, the key again, a weapon key or losing the mouse (Esc) cancels: nothing sent, no zoom", () => {
    const c = aimer();
    c.sync(player("lancer"));
    fire("keydown", { code: "KeyE" });
    fire("mousedown", { button: 2 });
    expect(c.aiming).toBeNull();
    expect(c.ads).toBe(0);
    fire("keydown", { code: "KeyE" }); fire("keyup", { code: "KeyE" });
    fire("keydown", { code: "KeyE" });
    expect(c.aiming).toBeNull();
    fire("keydown", { code: "KeyE" });
    fire("keydown", { code: "Digit2" });
    expect(c.aiming).toBeNull();
    fire("keydown", { code: "KeyE" });
    lock(false);
    expect(c.aiming).toBeNull();
    expect(c.sample().ability).toBeNull();
  });

  it("death drops it; a key that doesn't aim still casts at once", () => {
    const c = aimer();
    fire("keydown", { code: "KeyE" });
    const p = player("lancer");
    p.alive = false;
    c.sync(p);
    expect(c.aiming).toBeNull();
    fire("keydown", { code: "KeyQ" });
    expect(c.sample().ability).toBe("Q");
    expect(c.aiming).toBeNull();
  });
});

describe("thumbs", () => {
  const thumbs = () => {
    const locks: boolean[] = [];
    const c = new Controls(canvas, settings(), { onBuy() {}, onScoreboard() {}, onLockChange: (l) => locks.push(l) }, true);
    return { c, locks };
  };
  it("an ability that aims first: its button cancels, the fire button places it without a shot, the aim button turns or cancels", () => {
    const turnable = vi.fn(() => true);
    const c = new Controls(canvas, settings(), { onBuy() {}, onScoreboard() {}, onLockChange() {}, aimable: (k) => k === "E", turnable }, true);
    (c as unknown as { play(on: boolean): void }).play(true);
    c.cast("C", true); expect(c.aiming).toBeNull(); expect(c.sample().ability).toBe("C"); c.cast(null, false); expect(c.sample().ability).toBeNull();
    c.cast("E", true); c.cast(null, false); expect(c.aiming).toBe("E"); expect(c.sample().ability).toBeNull();
    c.cast("E", true); expect(c.aiming).toBeNull();
    c.cast("E", true); c.auto = true; expect(c.sample().fire).toBe(false); c.auto = false; // automatic fire waits
    c.aim(); expect(c.turn).toBe(1);
    c.fire(true); c.fire(false);
    const s = c.sample(); expect([s.ability, s.turn, s.fire]).toEqual(["E", 1, false]);
    c.cast("E", true); turnable.mockReturnValue(false); c.aim(); expect(c.aiming).toBeNull();
  });
  it("play without a pointer lock; stick, look and buttons work together", () => {
    const { c, locks } = thumbs();
    c.look(100, 0);
    expect(c.yaw).toBe(0); // not playing yet
    (c as unknown as { play(on: boolean): void }).play(true);
    expect(locks).toEqual([true]);
    c.sync(player("lancer"));
    c.move(0.3, 0.5); c.look(100, 0); c.fire(true); c.hold("jump", true);
    const s = c.sample();
    expect([s.mx, s.mz, s.fire, s.jump]).toEqual([0.3, 0.5, true, true]);
    expect(s.yaw).toBeCloseTo(-0.6);
    c.grip = 0.5; c.look(100, 0);
    expect(c.yaw).toBeCloseTo(-0.9); // slower on a target
    expect(c.swipe.yaw).toBeLessThan(-100); // to the right, like the yaw
    c.swap(); expect(c.sample().slot).toBe("sidearm");
    c.swap(); expect(c.sample().slot).toBe("primary");
  });
  it("a tap's made-up mouse click doesn't shoot; stopping lets everything go", () => {
    const { c, locks } = thumbs();
    (c as unknown as { play(on: boolean): void }).play(true);
    fire("mousedown", { button: 0 });
    expect(c.sample().fire).toBe(false);
    c.move(0, 1); c.finger(true); c.fire(true);
    c.unlock();
    expect(locks).toEqual([true, false]);
    const s = c.sample();
    expect([s.mz, s.fire, c.engaged]).toEqual([0, false, false]);
  });
});

describe("thumbs", () => {
  const thumbs = (touch: Partial<Settings["touch"]> = {}, primary: string | null = "lancer") => {
    const s = settings(); Object.assign(s.touch, touch);
    const c = new Controls(canvas, s, { onBuy() {}, onScoreboard() {}, onLockChange() {} }, true);
    c.sync(player(primary)); c.lock();
    return c;
  };
  it("holding fire keeps every gun shooting: a pistol gets clicks, a rifle a held trigger", () => {
    const shots = (c: Controls) => { c.fire(true); return Array.from({ length: 32 }, () => c.sample().fire); };
    expect(shots(thumbs()).every(Boolean)).toBe(true);
    const p = shots(thumbs({}, null));
    expect(p[0]).toBe(true);
    expect(p.filter((f, i) => f && !p[i - 1]).length).toBe(4);
    const c = thumbs({}, null); c.fire(true); c.fire(false); // a tap shorter than a step still shoots
    expect(c.sample().fire).toBe(true); expect(c.sample().fire).toBe(false);
  });
  it("crouch is a tap; a second tap, a jump or a pause stands you up", () => {
    const c = thumbs();
    c.crouch(); expect(c.sample().crouch).toBe(true);
    c.crouch(); expect(c.sample().crouch).toBe(false);
    c.crouch(); c.hold("jump", true); expect(c.sample()).toMatchObject({ crouch: false, jump: true });
    c.crouch(); c.unlock(); expect(c.low).toBe(false);
  });
  it("tilting turns the view the way the phone turns, either way up, only when asked for", () => {
    const left = (angle: number, c: Controls) => { c.tilt({ rotationRate: { alpha: angle === 90 ? 50 : -50, beta: 0, gamma: 0 }, interval: 16 }, angle); return c.yaw; };
    expect(left(90, thumbs())).toBe(0); // off
    expect(left(90, thumbs({ gyro: "aim" }))).toBe(0); // from the hip
    const y = left(90, thumbs({ gyro: "always" }));
    expect(y).toBeGreaterThan(0.01); // left is up, as with the thumb
    expect(left(270, thumbs({ gyro: "always" }))).toBeCloseTo(y, 9);
    const c = thumbs({ gyro: "always" }); c.tilt({ rotationRate: { alpha: 0, beta: -50, gamma: 0 }, interval: 16 }, 90);
    expect(c.pitch).toBeGreaterThan(0.01); // the top edge towards you looks up
    const z = thumbs({ gyro: "aim" }); z.aim(); expect(left(90, z)).toBeGreaterThan(0);
  });
});
