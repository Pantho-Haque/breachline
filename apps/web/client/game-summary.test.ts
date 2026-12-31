// LocalGame.finish: the end-of-match summary's MVP, result and stats, on a seeded match with the renderer stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createMatch, type Match, type PlayerSetup } from "@tokkor/game";
import { DEFAULTS } from "../lib/storage";
import type { HudState } from "./game";

vi.mock("@/lib/storage", () => import("../lib/storage"));
vi.mock("./render", () => ({
  Renderer: class {
    camera = new THREE.PerspectiveCamera();
    sites = { hide() {} };
    resize() {} warm() { return Promise.resolve(); } dispose() {} onEvents() {} render() {} lineUp() {} forgetAvatar() {} preview() {}
  },
}));
const doc = { pointerLockElement: null, fullscreenElement: null, documentElement: {}, exitPointerLock() {}, addEventListener() {}, removeEventListener() {} };
beforeEach(() => { (globalThis as { document?: unknown }).document = doc; });
afterEach(() => { delete (globalThis as { document?: unknown }).document; });

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: ["Ada", "Rakib", "Shuvo", "Tanvir", "Nila", "Mitu"][i]!, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: i > 0 }));
type Priv = { m: Match; finish(): void; tally: Map<string, { fb: number; plants: number; defuses: number }> };

async function ended(setup: (m: Match, p: Priv) => void) {
  const { LocalGame } = await import("./game");
  let hud: HudState | null = null;
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
  const g = new LocalGame(canvas, {} as never, { hero: "rider", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings) }, (s) => { hud = s; }, { blind: el(), crosshair: el(), perf: el() });
  const p = g as unknown as Priv;
  p.m = createMatch({ players: six(), seed: 7, mode: "standard" });
  setup(p.m, p);
  p.finish();
  return hud!.over!;
}
const mvp = (o: NonNullable<HudState["over"]>) => o.rows.find((r) => r.mvp === "match");
const pl = (m: Match, id: string) => m.players.find((x) => x.id === id)!;

describe("match MVP", () => {
  it("is nobody when nobody scored (all rounds ran out the clock)", async () => {
    const o = await ended((m) => { m.score = [0, 0]; m.result = { winner: "draw" } as Match["result"]; });
    expect(mvp(o)).toBeUndefined();
    expect(o.result).toBe("draw");
  });

  it("goes to the only player who did anything, even with damage alone", async () => {
    const o = await ended((m) => { pl(m, "b4").damage = 12; });
    expect(mvp(o)).toMatchObject({ name: "Nila", ally: false, kills: 0, damage: 12 });
  });

  it("weighs a kill as 150 damage and a plant or defuse as 100", async () => {
    const kills = await ended((m) => { pl(m, "b1").kills = 1; pl(m, "b2").damage = 149; });
    expect(mvp(kills)?.name).toBe("Rakib");
    const dmg = await ended((m) => { pl(m, "b1").kills = 1; pl(m, "b2").damage = 151; });
    expect(mvp(dmg)?.name).toBe("Shuvo");
    const obj = await ended((m, p) => { pl(m, "b1").damage = 150; pl(m, "me").damage = 60; p.tally.set("me", { fb: 0, plants: 1, defuses: 0 }); });
    expect(mvp(obj)).toMatchObject({ name: "Ada", ally: true });
  });

  it("keeps the first of a tie (roster order) and rounds damage", async () => {
    const o = await ended((m) => { pl(m, "b3").damage = 99.6; pl(m, "b5").damage = 99.6; });
    expect(mvp(o)).toMatchObject({ name: "Tanvir", damage: 100 });
  });

  it("skips practice dummies", async () => {
    const o = await ended((m) => { const d = pl(m, "b5"); d.dummy = { anchor: d.pos, strafe: false, label: "Dummy" }; d.damage = 900; pl(m, "b1").damage = 5; });
    expect(mvp(o)?.name).toBe("Rakib");
  });
});

describe("summary stats", () => {
  it("reports 0% accuracy with no shots, not NaN", async () => {
    const o = await ended(() => {});
    expect(o.accuracy).toBe(0);
  });
  it("rounds accuracy and the match length", async () => {
    const o = await ended((m) => { const me = pl(m, "me"); me.shots = 3; me.hits = 2; m.time = 312.6; });
    expect(o.accuracy).toBe(67);
    expect(o.seconds).toBe(313);
  });
  it("reads the result from your side of the score", async () => {
    const o = await ended((m) => { m.score = [5, 3]; m.result = { winner: 0 } as Match["result"]; });
    expect(o).toMatchObject({ result: "win", us: 5, them: 3 });
    const l = await ended((m) => { m.score = [2, 5]; m.result = { winner: 1 } as Match["result"]; });
    expect(l).toMatchObject({ result: "loss", us: 2, them: 5 });
  });
});
