// The training card, hero mastery badges and list, and the match summary's XP and mastery panels, rendered to markup
// from real data; plus the game wiring: only a practice match asked for it gets the training.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HEROES, createMatch, type Match, type Mode, type PlayerSetup } from "@tokkor/game";
import { DEFAULTS, type MatchXp } from "../lib/storage";
import { masteryOf, masteryToNext } from "../lib/progress";
import type { HudState } from "../client/game";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {} }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: unknown }) => createElement("a", { href, ...p }, children as never) }));
vi.mock("@/lib/storage", () => import("../lib/storage"));
vi.mock("@/lib/progress", () => import("../lib/progress"));
vi.mock("@/lib/team", () => import("../lib/team"));
vi.mock("@/client/music", () => import("../client/music"));
vi.mock("@/client/objective", () => import("../client/objective"));
vi.mock("@/client/tutorial", () => import("../client/tutorial"));
vi.mock("../client/render", () => ({
  Renderer: class { camera = new THREE.PerspectiveCamera(); resize() {} warm() { return Promise.resolve(); } dispose() {} onEvents() {} render() {} forgetAvatar() {} sites = { hide() {} }; preview() {} },
}));

const doc = { pointerLockElement: null, fullscreenElement: null, documentElement: {}, exitPointerLock() {}, addEventListener() {}, removeEventListener() {} };
beforeEach(() => { (globalThis as { document?: unknown }).document = doc; });
afterEach(() => { delete (globalThis as { document?: unknown }).document; });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("training card", () => {
  it("a step: its number, title, what to do, the bar's fill and a counter; ticked when done", async () => {
    const { TutorialCard } = await import("./TutorialCard");
    const html = renderToStaticMarkup(createElement(TutorialCard, { t: { n: 6, total: 12, id: "shoot", title: "Shoot the targets", text: "Click to fire.", progress: 0.4, count: "2 / 5 hits", done: false } }));
    expect(text(html)).toContain("Training 6 / 12 Shoot the targets Click to fire. 2 / 5 hits");
    expect(html).toContain("scaleX(0.4)");
    const ok = renderToStaticMarkup(createElement(TutorialCard, { t: { n: 6, total: 12, id: "shoot", title: "Shoot the targets", text: "", progress: 1, count: null, done: true } }));
    expect(ok).toContain("tut-ok");
    expect(text(ok)).toContain("✓ Shoot the targets");
  });
  it("the end: no bar, what's next and the keys for it", async () => {
    const { TutorialCard } = await import("./TutorialCard");
    const { Tutorial } = await import("../client/tutorial");
    const t = new Tutorial();
    t.step = 12;
    const html = renderToStaticMarkup(createElement(TutorialCard, { t: t.view(String) }));
    expect(html).not.toContain("tut-bar");
    expect(text(html)).toMatch(/Training complete.*Enter play a match vs bots/);
  });
});

describe("hero mastery views", () => {
  it("a badge shows the level, coloured by tier, with the XP to go on hover", async () => {
    const { MasteryBadge } = await import("./Mastery");
    const gold = Array.from({ length: 10 }, (_, i) => masteryToNext(i + 1)).reduce((a, b) => a + b, 0) + 5; // level 11
    expect(renderToStaticMarkup(createElement(MasteryBadge, { xp: 0 }))).toMatch(/class="mastery bronze"[^>]*title="Bronze · level 1 · 0 \/ 800 XP to the next">1</);
    expect(text(renderToStaticMarkup(createElement(MasteryBadge, { xp: gold, long: true })))).toBe("Gold · Lv 11");
  });
  it("the Career list: every hero, most played first, unplayed ones say so", async () => {
    const { MasteryList } = await import("./Mastery");
    const html = renderToStaticMarkup(createElement(MasteryList, { mastery: { mend: 5000, anvil: 100 } }));
    const names = [...html.matchAll(/<b>([A-Z][A-Za-z -]+)<\/b>/g)].map((m) => m[1]);
    expect(names.slice(0, 2)).toEqual(["Ammu", "Darwan Chacha"]);
    expect(names).toHaveLength(HEROES.length);
    expect(html.match(/Not played yet/g)).toHaveLength(HEROES.length - 2);
    expect(html).toContain(`${masteryOf(5000).into.toLocaleString("en")} / ${masteryOf(5000).need.toLocaleString("en")} XP`); // 600 / 1,600
  });
});

/** A finished match's summary state from a real match, with what it earned. */
async function summary(xp: MatchXp, net = false) {
  const { LocalGame } = await import("../client/game");
  let hud: HudState | null = null;
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
  const g = new LocalGame(canvas, {} as never, { hero: "kestrel", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings) }, (s) => { hud = s; }, { blind: el(), crosshair: el(), perf: el() });
  const p = g as unknown as { m: Match; pushHud(): void };
  p.m = createMatch({ players: six(), seed: 3 });
  p.pushHud();
  const s = hud! as HudState;
  s.over = { result: "win", us: 5, them: 2, kills: 9, deaths: 3, assists: 2, headshots: 4, accuracy: 30, seconds: 610, mvp: null, highlights: { firstBloods: 1, multiKills: 0, clutches: 0 }, history: [], xp };
  if (net) s.net = { ping: 40, lost: false, host: false };
  const { MatchSummary } = await import("./MatchSummary");
  return renderToStaticMarkup(createElement(MatchSummary, { s, onAgain() {} }));
}
const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: ["Ada", "Rook", "Sable", "Vane", "Fen", "Iris"][i]!, team: i < 3 ? 0 : 1, hero: ["kestrel", "ember", "murk", "lumen", "anvil", "mend"][i]!, bot: i > 0 }));

describe("match summary: what the match earned", () => {
  const gain = { match: 100, rounds: 150, combat: 145, result: 250, firstWin: 645, total: 1290 };
  it("account XP line by line, the level change and a level-up badge; the hero's mastery with its new tier", async () => {
    const html = await summary({ gain, before: 900, after: 1900, hero: { id: "lumen", gain: 645, before: 5800, after: 6445 } }); // account 1 → 2; mastery 5 → 6 (6,000 XP), Silver
    const t = text(html);
    expect(t).toContain("Account level Level 1 → 2 +1,290 XP");
    expect(t).toMatch(/Match played \+100.*Rounds won \+150.*Kills and assists \+145.*Result \+250.*First win today ×2 \+645/);
    expect(t).toContain("Level up");
    expect(t).toMatch(/News Reader mastery Silver · Lv 6 Level 5 → 6 \+645 XP/);
    expect(t).toContain("Silver reached");
  });
  it("no level change: no badges; a zero line (no first win) isn't listed", async () => {
    const html = await summary({ gain: { ...gain, firstWin: 0, total: 645 }, before: 100, after: 745, hero: { id: "kestrel", gain: 645, before: 0, after: 645 } });
    const t = text(html);
    expect(t).not.toContain("Level up");
    expect(t).not.toContain("Mastery up");
    expect(t).not.toContain("First win today");
    expect(t).toContain("Delivery Bhai mastery Bronze · Lv 1 Level 1 +645 XP");
  });
  it("online: back to the party instead of Play again / Change hero", async () => {
    const html = await summary({ gain, before: 0, after: 100, hero: { id: "kestrel", gain: 50, before: 0, after: 50 } }, true);
    expect(html).toContain('href="/online"');
    expect(text(html)).not.toContain("Play again");
  });
});

describe("the game only coaches a practice match that asked for it", () => {
  const make = async (mode: Mode, tutorial: boolean) => {
    const { LocalGame } = await import("../client/game");
    let hud: HudState | null = null;
    const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
    const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
    const g = new LocalGame(canvas, {} as never, { hero: "mend", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings), mode, tutorial }, (s) => { hud = s; }, { blind: el(), crosshair: el(), perf: el() });
    (g as unknown as { pushHud(): void }).pushHud();
    return hud! as HudState;
  };
  it("practice + tutorial: the first step, naming the hero's own ultimate later", async () => {
    const s = await make("practice", true);
    expect(s.tutorial).toMatchObject({ id: "look", n: 1, total: 12 });
  });
  it("a standard match, or practice without the flag: no training", async () => {
    expect((await make("standard", true)).tutorial).toBeNull();
    expect((await make("practice", false)).tutorial).toBeNull();
  });
});
