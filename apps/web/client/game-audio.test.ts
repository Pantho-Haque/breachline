// LocalGame's sound and input plumbing: one hit tone per shotgun blast, nothing ticking over the pause menu, no stale
// comm call from a dead player. The renderer is a stub; the Sound is swapped for a recorder; the match is seeded.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createMatch, type GameEvent, type Match, type PlayerSetup } from "@tokkor/game";
import { DEFAULTS } from "../lib/storage";

vi.mock("@/lib/storage", () => import("../lib/storage"));
vi.mock("./render", () => ({
  Renderer: class {
    camera = new THREE.PerspectiveCamera();
    sites = { hide() {} };
    resize() {} warm() { return Promise.resolve(); } dispose() {} onEvents() {} render() {} forgetAvatar() {} preview() {}
  },
}));

const doc = { pointerLockElement: null, fullscreenElement: null, documentElement: {}, exitPointerLock() {}, addEventListener() {}, removeEventListener() {} };
beforeEach(() => { (globalThis as { document?: unknown }).document = doc; });
afterEach(() => { delete (globalThis as { document?: unknown }).document; });

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: i > 0 }));
type Calls = { said: string[]; hit: boolean[]; beep: number; cues: string[]; ping: boolean[] };
type Priv = {
  m: Match; paused: boolean; call: number | null; last: number;
  handle(e: GameEvent[]): void; frame(t: number): void;
  controls: { hooks: { onLockChange(l: boolean): void; onScoreboard(o: boolean): void } };
  boardOpen: boolean;
};

async function game() {
  const { LocalGame } = await import("./game");
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
  const g = new LocalGame(canvas, {} as never, { hero: "rider", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings) }, () => {}, { blind: el(), crosshair: el(), perf: el() });
  const p = g as unknown as Priv;
  p.m = createMatch({ players: six(), seed: 7, mode: "standard" });
  const calls: Calls = { said: [], hit: [], beep: 0, cues: [], ping: [] };
  const rec = new Proxy({}, { get: (_, k) => k === "hit" ? (h: boolean) => calls.hit.push(h) : k === "beep" ? () => calls.beep++ : k === "cue" ? (c: string) => calls.cues.push(c) : k === "ping" ? (e: boolean) => calls.ping.push(e) : k === "say" ? (h: string, l: string) => calls.said.push(`${h} ${l}`) : () => {} });
  (g as unknown as { sound: unknown }).sound = rec;
  return { p, m: p.m, calls, game: g, canvas };
}

describe("LocalGame audio", () => {
  it("heroes speak at their moments: start, ultimates, kills, low health once", async () => {
    const { p, m, calls } = await game();
    p.handle([]);
    p.handle([{ t: "ability", id: "b3", key: "X", kind: "lance", pos: { x: 0, y: 0, z: 0 } }, { t: "ability", id: "b3", key: "C", kind: "moth", pos: { x: 0, y: 0, z: 0 } }]);
    p.handle([{ t: "kill", killer: "b1", victim: "b3", weapon: "lancer", head: false }]);
    for (const victim of ["b3", "b4", "b5"]) p.handle([{ t: "kill", killer: "me", victim, weapon: "lancer", head: false }]);
    m.players[0]!.hp = 20;
    for (let i = 0; i < 2; i++) p.handle([{ t: "hit", id: "me", by: "b4", dmg: 5, head: false }]);
    p.handle([{ t: "match", winner: 0, reason: "" }]);
    expect(calls.said).toEqual(["rider start", "news ult", "mama kill", "rider kill", "rider kill", "rider multi", "rider low"]); // the end: the line-up's talk (components/Victory.tsx)
  });
  it("every line a hero can say has a recording", async () => {
    const { existsSync } = await import("node:fs");
    const cast = (await import("../../../tools/cast/cast.json")).default as Record<string, { lines: Record<string, string> }>;
    for (const [who, c] of Object.entries(cast)) for (const l of Object.keys(c.lines)) expect(existsSync(new URL(`../public/voice/heroes/${who}/${l}.mp3`, import.meta.url)), `${who}/${l}`).toBe(true);
  });
  it("a shotgun blast (11 pellet hits in one step) plays one hit tone, a headshot tone if any pellet hit the head", async () => {
    const { p, calls } = await game();
    const hit = (head: boolean): GameEvent => ({ t: "hit", id: "b3", by: "me", head } as unknown as GameEvent);
    p.handle([...Array.from({ length: 10 }, () => hit(false)), hit(true)]);
    expect(calls.hit).toEqual([true]);
    p.handle([hit(false), hit(false)]);
    expect(calls.hit).toEqual([true, false]);
  });

  it("the planted Charge doesn't beep while paused", async () => {
    const { p, m, calls } = await game();
    m.phase = "planted"; m.phaseT = 8;
    p.paused = true; p.last = 0;
    for (let t = 100; t < 6000; t += 100) p.frame(t);
    expect(calls.beep).toBe(0);
    p.paused = false;
    p.frame(6100);
    expect(calls.beep).toBe(1);
  });

  it("pausing mid-defuse hushes the hiss and resuming brings it back", async () => {
    const { p, m, calls } = await game();
    m.phase = "planted"; m.charge.defuser = "b1";
    p.controls.hooks.onLockChange(false);
    expect(p.paused).toBe(true);
    expect(calls.cues).toEqual(["defuseOff"]);
    p.controls.hooks.onLockChange(true);
    expect(calls.cues).toEqual(["defuseOff", "defuseOn"]);
    m.charge.defuser = null; // no defuse: pausing plays nothing
    p.controls.hooks.onLockChange(false); p.controls.hooks.onLockChange(true);
    expect(calls.cues).toHaveLength(2);
  });

  it("Tab on the pause menu doesn't open the scoreboard over it", async () => {
    const { p } = await game();
    p.controls.hooks.onLockChange(false);
    p.controls.hooks.onScoreboard(true);
    expect(p.boardOpen).toBe(false);
  });

  it("a comm call picked while dead is dropped, not sent when the next round starts", async () => {
    const { p, m } = await game();
    m.phase = "combat";
    const me = m.players.find((x) => x.id === "me")!;
    me.alive = false; me.hp = 0;
    p.call = 2; p.last = 0;
    p.frame(50);
    expect(p.call).toBeNull();
  });

  it("hold M, move, click: a ping on that spot for the team with the ping sound, and the click doesn't shoot", async () => {
    // a document that routes events, and just enough window for start()
    const on = new Map<string, Set<(e: unknown) => void>>();
    const routed = { ...doc, pointerLockElement: null as unknown,
      addEventListener: (t: string, f: (e: unknown) => void) => { if (!on.has(t)) on.set(t, new Set()); on.get(t)!.add(f); },
      removeEventListener: (t: string, f: (e: unknown) => void) => { on.get(t)?.delete(f); } };
    const fire = (type: string, init: Record<string, unknown> = {}) => { for (const f of [...(on.get(type) ?? [])]) f({ type, repeat: false, timeStamp: 0, preventDefault() {}, ...init }); };
    const g = globalThis as { document?: unknown; window?: unknown; requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown };
    g.document = routed; g.window = { addEventListener() {}, removeEventListener() {} }; g.requestAnimationFrame = () => 0; g.cancelAnimationFrame = () => {};
    try {
      const { p, m, calls, game: lg, canvas } = await game();
      lg.start();
      m.phase = "combat"; m.phaseT = 60;
      const me = m.players.find((x) => x.id === "me")!, mag = me.ammo[me.sidearm]!.mag;
      routed.pointerLockElement = canvas; fire("pointerlockchange");
      fire("keydown", { code: "KeyM" });
      fire("mousemove", { movementX: 78, movementY: -39 }); // a tenth of the map's 780 px across, half that up
      fire("mousedown", { button: 0 }); fire("mouseup", { button: 0 });
      p.last = 0; p.frame(20);
      const ping = m.pings.find((x) => x.owner === "me" && x.kind === "mark")!;
      expect(ping.pos.x).toBeCloseTo(me.pos.x + m.map.size.x / 10, 0);
      expect(ping.pos.z).toBeCloseTo(me.pos.z - m.map.size.x / 20, 0);
      expect(calls.ping).toEqual([false]);
      expect(me.ammo[me.sidearm]!.mag).toBe(mag);
      fire("keyup", { code: "KeyM" });
      fire("mousedown", { button: 0 }); fire("mouseup", { button: 0 });
      p.frame(40);
      expect(me.ammo[me.sidearm]!.mag).toBe(mag - 1); // map closed: clicks shoot again
      lg.stop();
    } finally { delete g.window; delete g.requestAnimationFrame; delete g.cancelAnimationFrame; }
  });
});
