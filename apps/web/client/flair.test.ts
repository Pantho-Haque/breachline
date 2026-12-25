// HudState.flair: the kill badge (streaks, headshots, ace), the credits pop, the ultimate-ready toast, the 1-v-N tag,
// and the crosshair's three marker tiers. LocalGame on a seeded match, renderer stubbed (as in game-hud.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { ECONOMY, createMatch, heroById, type GameEvent, type Match, type Mode, type PlayerSetup } from "@breachline/game";
import { DEFAULTS } from "../lib/storage";
import type { HudState } from "./game";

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

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: ["Ada", "Rook", "Sable", "Vane", "Fen", "Iris"][i]!, team: i < 3 ? 0 : 1, hero: ["kestrel", "ember", "murk", "lumen", "anvil", "mend"][i]!, bot: i > 0 }));
type Priv = { m: Match; pushHud(): void; handle(e: GameEvent[]): void; sound: { kill: (n?: number, head?: boolean) => void; ultReady: () => void; hit: (h: boolean) => void } };

async function game(mode: Mode = "standard") {
  const { LocalGame } = await import("./game");
  let hud: HudState | null = null;
  const classes = new Set<string>();
  const cross = { style: { setProperty() {} }, classList: { add: (...c: string[]) => c.forEach((x) => classes.add(x)), remove: (...c: string[]) => c.forEach((x) => classes.delete(x)) } } as unknown as HTMLElement;
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
  const g = new LocalGame(canvas, {} as never, { hero: "kestrel", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings), mode }, (s) => { hud = s; }, { blind: el(), crosshair: cross, perf: el() });
  const p = g as unknown as Priv;
  p.m = createMatch({ players: six(), seed: 7, mode });
  const sounds: string[] = [];
  p.sound.kill = (n = 1, head = false) => { sounds.push(`kill ${n}${head ? " head" : ""}`); };
  p.sound.ultReady = () => { sounds.push("ult"); };
  p.sound.hit = (h) => { sounds.push(h ? "hit head" : "hit"); };
  const m = p.m, pl = (id: string) => m.players.find((x) => x.id === id)!;
  m.phase = "combat"; m.phaseT = 60;
  const push = () => { p.pushHud(); return hud!.flair; };
  /** `killer` kills `victim` (the rules' state plus the event the game reads). */
  const kill = (victim: string, killer = "me", head = false) => {
    const v = pl(victim); v.alive = false; v.hp = 0;
    p.handle([{ t: "hit", id: victim, by: killer, dmg: 100, head } as unknown as GameEvent, { t: "kill", killer, victim, weapon: "lancer", head } as GameEvent]);
  };
  return { p, m, pl, push, kill, sounds, classes };
}

describe("kill badge", () => {
  it("counts your kills this round, names the streak and lights the newest pip", async () => {
    const { push, kill, sounds } = await game();
    kill("b3"); expect(push().kill).toMatchObject({ n: 1, head: false, ace: false });
    kill("b4", "me", true); expect(push().kill).toMatchObject({ n: 2, head: true, ace: false });
    expect(sounds.filter((s) => s.startsWith("kill"))).toEqual(["kill 1", "kill 2 head"]);
  });
  it("is an ace when you alone take the whole enemy team", async () => {
    const { push, kill } = await game();
    kill("b3"); kill("b4"); kill("b5");
    expect(push().kill).toMatchObject({ n: 3, ace: true });
  });
  it("isn't an ace when a teammate got one of them", async () => {
    const { push, kill } = await game();
    kill("b3", "b1"); kill("b4"); kill("b5");
    expect(push().kill).toMatchObject({ n: 2, ace: false });
  });
  it("shows nothing for teammates' kills, and nothing for killing a teammate", async () => {
    const { push, kill } = await game();
    kill("b3", "b1"); expect(push().kill).toBeNull();
    kill("b2"); expect(push().kill).toBeNull();
  });
  it("each new kill gets a new id (restarts the animation)", async () => {
    const { push, kill } = await game();
    kill("b3"); const a = push().kill!.id;
    kill("b4"); expect(push().kill!.id).not.toBe(a);
  });
  it("leaves after 1.8 s of match time, and a pause holds it", async () => {
    const { m, push, kill } = await game();
    kill("b3");
    m.time += 1.7; expect(push().kill).not.toBeNull();
    m.time += 0.2; expect(push().kill).toBeNull();
  });
  it("starts counting again each round", async () => {
    const { p, m, push, kill } = await game();
    kill("b3"); kill("b4");
    m.players.forEach((q) => { q.alive = true; q.hp = 100; });
    p.handle([{ t: "phase", phase: "combat", round: 2 } as GameEvent]);
    kill("b5"); expect(push().kill!.n).toBe(1);
  });
  it("in deathmatch counts this life: dying resets it, and there's no ace", async () => {
    const { push, kill, pl } = await game("deathmatch");
    kill("b3"); kill("b4"); expect(push().kill!.n).toBe(2);
    kill("me", "b5"); pl("me").alive = true; pl("b3").alive = true;
    kill("b3"); expect(push().kill).toMatchObject({ n: 1, ace: false });
  });
});

describe("crosshair marker tiers", () => {
  it("body hit: white diamond; headshot: gold; kill: the cross replaces the diamond", async () => {
    const { p, classes, kill } = await game();
    p.handle([{ t: "hit", id: "b3", by: "me", dmg: 30, head: false } as unknown as GameEvent]);
    expect([...classes].some((c) => c === "hit" || c === "hit2")).toBe(true);
    expect(classes.has("hs")).toBe(false);
    p.handle([{ t: "hit", id: "b3", by: "me", dmg: 30, head: true } as unknown as GameEvent]);
    expect(classes.has("hs")).toBe(true);
    kill("b4");
    expect([...classes].some((c) => c === "kill" || c === "kill2")).toBe(true);
    expect([...classes].some((c) => c === "hit" || c === "hit2")).toBe(false);
    expect(classes.has("hs")).toBe(false); // the killing shot was a body shot
  });
  it("alternates kill / kill2 so back-to-back kills restart the animation", async () => {
    const { classes, kill } = await game();
    kill("b3"); const a = [...classes].find((c) => c.startsWith("kill"));
    kill("b4"); const b = [...classes].find((c) => c.startsWith("kill"));
    expect(a).not.toBe(b);
  });
});

describe("credits pop", () => {
  it("shows what you just earned in combat, not refunds in the buy phase", async () => {
    const { m, pl, push } = await game();
    push();
    pl("me").funds += ECONOMY.kill; expect(push().gain).toMatchObject({ amount: ECONOMY.kill });
    m.phase = "buy"; push();
    pl("me").funds += 500; expect(push().gain?.amount).not.toBe(500);
  });
  it("ignores money going down and leaves after 1.6 s", async () => {
    const { m, pl, push } = await game();
    push(); pl("me").funds -= 300; expect(push().gain).toBeNull();
    pl("me").funds += 200; expect(push().gain).not.toBeNull();
    m.time += 1.7; expect(push().gain).toBeNull();
  });
  it("never pops on the first HUD push (no 'before')", async () => {
    const { push } = await game();
    expect(push().gain).toBeNull();
  });
  it("isn't shown in free modes (no money there)", async () => {
    const { pl, push } = await game("deathmatch");
    push(); pl("me").funds += 200; expect(push().gain).toBeNull();
  });
});

describe("ultimate ready", () => {
  it("toasts once, with a chime, when the ultimate fills", async () => {
    const { pl, push, sounds } = await game();
    const cost = heroById("kestrel").abilities.X.cost!;
    pl("me").ult = cost - 1; expect(push().ult).toBeNull();
    pl("me").ult = cost; const id = push().ult; expect(id).not.toBeNull();
    expect(push().ult).toBe(id); // still the same toast
    expect(sounds.filter((s) => s === "ult")).toHaveLength(1);
  });
  it("toasts again after it's spent and refilled, and leaves after 2.6 s", async () => {
    const { m, pl, push } = await game();
    const cost = heroById("kestrel").abilities.X.cost!;
    pl("me").ult = cost; const a = push().ult;
    m.time += 2.7; expect(push().ult).toBeNull();
    pl("me").ult = 0; push(); pl("me").ult = cost;
    const b = push().ult; expect(b).not.toBeNull(); expect(b).not.toBe(a);
  });
  it("stays quiet when dead, in deathmatch and in practice (refilled ultimates)", async () => {
    for (const mode of ["deathmatch", "practice"] as Mode[]) {
      const { pl, push } = await game(mode);
      pl("me").ult = 99; expect(push().ult, mode).toBeNull();
    }
    const { pl, push } = await game();
    pl("me").alive = false; pl("me").ult = 99; expect(push().ult).toBeNull();
  });
});

describe("1 v N", () => {
  it("shows when you're the last of your team alive, with the enemies left", async () => {
    const { pl, push } = await game();
    expect(push().clutch).toBeNull();
    pl("b1").alive = false; expect(push().clutch).toBeNull();
    pl("b2").alive = false; expect(push().clutch).toBe(3);
    pl("b4").alive = false; expect(push().clutch).toBe(2);
  });
  it("not when you're dead, the enemies are all down, in the buy or end phase, or in free modes", async () => {
    const { m, pl, push } = await game();
    pl("b1").alive = pl("b2").alive = false;
    m.phase = "buy"; expect(push().clutch).toBeNull();
    m.phase = "end"; expect(push().clutch).toBeNull();
    m.phase = "planted"; expect(push().clutch).toBe(3);
    pl("me").alive = false; expect(push().clutch).toBeNull();
    pl("me").alive = true; pl("b3").alive = pl("b4").alive = pl("b5").alive = false; expect(push().clutch).toBeNull();
    const dm = await game("deathmatch");
    dm.pl("b1").alive = dm.pl("b2").alive = false; expect(dm.push().clutch).toBeNull();
  });
});
