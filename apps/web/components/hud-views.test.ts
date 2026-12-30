// HUD views rendered to markup (no DOM): the buy menu's prices and states against the real buy() rules, the compass
// bearings, the objective tracker text. The HUD state comes from a real LocalGame.pushHud on a seeded match.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ARMOR, ECONOMY, HEROES, MODES, WEAPONS, buy, createMatch, type Match, type Mode, type PlayerSetup } from "@tokkor/game";
import { DEFAULTS } from "../lib/storage";
import type { HudState } from "../client/game";

vi.mock("@/lib/storage", () => import("../lib/storage"));
vi.mock("@/lib/team", () => import("../lib/team"));
vi.mock("@/client/music", () => import("../client/music"));
vi.mock("@/client/objective", () => import("../client/objective"));
vi.mock("../client/render", () => ({
  Renderer: class { camera = new THREE.PerspectiveCamera(); resize() {} warm() { return Promise.resolve(); } dispose() {} onEvents() {} render() {} forgetAvatar() {} sites = { hide() {} }; preview() {} },
}));

const doc = { pointerLockElement: null, fullscreenElement: null, documentElement: {}, exitPointerLock() {}, addEventListener() {}, removeEventListener() {} };
beforeEach(() => { (globalThis as { document?: unknown }).document = doc; });
afterEach(() => { delete (globalThis as { document?: unknown }).document; });

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: ["Ada", "Rakib", "Shuvo", "Tanvir", "Nila", "Mitu"][i]!, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: i > 0 }));
async function game(mode: Mode = "standard") {
  const { LocalGame } = await import("../client/game");
  let hud: HudState | null = null;
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
  const g = new LocalGame(canvas, {} as never, { hero: "rider", difficulty: "normal", name: "Ada", settings: structuredClone(DEFAULTS.settings), mode }, (s) => { hud = s; }, { blind: el(), crosshair: el(), perf: el() });
  const p = g as unknown as { m: Match; pushHud(): void };
  p.m = createMatch({ players: six(), seed: 7, mode });
  const m = p.m, me = m.players.find((x) => x.id === "me")!;
  return { m, me, hud: () => { p.pushHud(); return hud!; } };
}

// ---------- buy menu ----------
async function buyMenu(s: HudState) {
  const { BuyMenu } = await import("./BuyMenu");
  return renderToStaticMarkup(createElement(BuyMenu, { s, onBuy() {}, onSell() {}, onRequest() {}, onClose() {} }));
}
/** Per gun card: its classes, the credits its label quotes (null when owned/free) and its tag. */
function cards(html: string) {
  const out = new Map<string, { cls: string; credits: number | null; owned: boolean; free: boolean; tag: string | null }>();
  for (const mm of html.matchAll(/<button type="button" class="([^"]*bx-gun[^"]*)"[^>]*aria-label="([^"]*)"[^>]*data-buy="([^"]+)"[^>]*>(.*?)<\/button>/g)) {
    const [, cls, label, id, inner] = mm;
    const c = /, (-?[\d,]+) credits$/.exec(label!);
    out.set(id!, { cls: cls!, credits: c ? Number(c[1]!.replace(/,/g, "")) : null, owned: label!.endsWith("owned"), free: label!.endsWith("free"), tag: /class="bx-tag">([^<]*)</.exec(inner!)?.[1] ?? null });
  }
  return out;
}
/** What buy() actually charges for `item` on a copy of the match (null = refused). */
function charge(m: Match, item: string) {
  const copy = structuredClone(m), p = copy.players.find((x) => x.id === "me")!, before = p.funds;
  return buy(copy, "me", item) ? before - p.funds : null;
}

describe("buy menu vs the rules", () => {
  const scenarios: [string, (m: Match, me: Match["players"][number]) => void][] = [
    ["pistol round, 800", () => {}],
    ["3,900 credits, nothing owned", (_, me) => { me.funds = 3900; }],
    ["a Hornet bought this phase, then 300 left", (m, me) => { me.funds = 1900; buy(m, "me", "hornet"); me.funds = 300; }],
    ["last round's Lancer kept, 1,000 credits", (_, me) => { me.primary = "lancer"; me.funds = 1000; }],
    ["a Needle bought this phase", (m, me) => { me.funds = 2000; buy(m, "me", "needle"); }],
  ];
  for (const [name, setup] of scenarios) {
    it(`${name}: each gun card's price is what buy() charges, and 'can't afford' matches a refusal`, async () => {
      const { m, me, hud } = await game();
      setup(m, me);
      const html = await buyMenu(hud());
      const cs = cards(html);
      expect(cs.size).toBe(Object.keys(WEAPONS).length);
      for (const [id, c] of cs) {
        if (c.owned) { expect([me.primary, me.sidearm], id).toContain(id); continue; }
        const real = charge(m, id);
        if (real === null) expect(c.cls, `${id} refused by the rules but not shown as unaffordable`).toMatch(/\bno\b/);
        else {
          expect(c.cls, `${id} affordable but greyed`).not.toMatch(/\bno\b/);
          expect(c.credits, id).toBe(real);
        }
      }
    });
  }

  it("armor: light then heavy over it costs the difference, and the cards follow", async () => {
    const { m, me, hud } = await game();
    me.funds = 1000;
    expect(charge(m, "light")).toBe(ARMOR.light.price);
    buy(m, "me", "light");
    expect(charge(m, "heavy")).toBe(ARMOR.heavy.price - ARMOR.light.price);
    const html = await buyMenu(hud());
    expect(html).toMatch(/bx-armor own eq[^"]*"[^>]*data-buy="light"/);
    expect(html).not.toMatch(/class="[^"]*bx-armor[^"]*\bno\b[^"]*"[^>]*data-buy="heavy"/); // 600 left covers the 600 difference
  });

  it("owned vs equipped tags follow the gun in hand", async () => {
    const { me, hud } = await game();
    me.primary = "lancer"; me.slot = "primary";
    let cs = cards(await buyMenu(hud()));
    expect(cs.get("lancer")!.tag).toBe("Equipped");
    expect(cs.get("pip")!.tag).toBe("Owned");
    me.slot = "sidearm";
    cs = cards(await buyMenu(hud()));
    expect(cs.get("lancer")!.tag).toBe("Owned");
    expect(cs.get("pip")!.tag).toBe("Equipped");
  });

  it("the suggested loadout is affordable as a whole, and buying it in order succeeds item by item", async () => {
    for (const funds of [800, 1500, 2600, 3200, 4500, 9000]) {
      const { m, me, hud } = await game();
      me.funds = funds;
      const html = await buyMenu(hud());
      const names = /<span class="eyebrow">Suggested<\/span><b>([^<]*)<\/b>/.exec(html)?.[1]?.split(" + ") ?? [];
      const hero = HEROES.find((h) => h.id === me.hero)!;
      const idOf = (n: string) => Object.values(WEAPONS).find((w) => w.name === n)?.id ?? (Object.keys(ARMOR) as (keyof typeof ARMOR)[]).find((a) => ARMOR[a].name === n) ?? (["C", "Q"] as const).find((k) => hero.abilities[k].name === n);
      for (const n of names) {
        const id = idOf(n);
        expect(id, `${funds}: "${n}"`).toBeDefined();
        expect(buy(m, "me", id!), `${funds}: buy ${n}`).toBe(true);
      }
      expect(me.funds).toBeGreaterThanOrEqual(0);
    }
  });

  for (const mode of ["practice", "deathmatch"] as const) {
    it(`${mode}: everything free, no timer, no credits, and buy() agrees`, async () => {
      const { m, hud } = await game(mode);
      const html = await buyMenu(hud());
      expect(html).not.toContain("bx-timer");
      expect(html).not.toContain("bx-funds");
      for (const [id, c] of cards(html)) {
        if (c.owned) continue;
        expect(c.free, id).toBe(true);
        expect(c.cls, id).not.toMatch(/\bno\b/);
        expect(charge(m, id), id).toBe(0);
      }
      expect(html.includes("bx-ab-row")).toBe(mode !== "deathmatch");
    });
  }
});

// ---------- compass ----------
async function compassMarks(s: HudState) {
  const { Compass } = await import("./Compass");
  const html = renderToStaticMarkup(createElement(Compass, { s }));
  const out: { cls: string; text: string; b: number }[] = [];
  for (const mm of html.matchAll(/<span class="mark ([^"]*)" style="transform:translateX\(([-\d.]+)px\)">([^<]*)<\/span>/g)) {
    const x = Number(mm[2]) / 2.2 - 360;
    if (x >= 0 && x < 360) out.push({ cls: mm[1]!, text: mm[3]!, b: x });
  }
  return out;
}
const bearing = (dx: number, dz: number) => (((Math.atan2(dx, -dz) * 180) / Math.PI) % 360 + 360) % 360;

describe("compass", () => {
  it("sites sit at their true bearing from the watched player; north is -z", async () => {
    const { m, hud } = await game();
    const s = hud();
    const marks = await compassMarks(s);
    for (const site of ["A", "B"] as const) {
      const r = m.map.sites[site], b = bearing((r.x0 + r.x1) / 2 - s.view.x, (r.z0 + r.z1) / 2 - s.view.z);
      const mk = marks.find((x) => x.text === site)!;
      expect(Math.abs(((mk.b - b + 540) % 360) - 180), site).toBeLessThan(0.1);
    }
    expect(bearing(0, -1)).toBe(0);
    expect(bearing(1, 0)).toBe(90);
  });

  it("a planted Charge on a site merges into one ◆A mark; pings get their own", async () => {
    const { m, hud } = await game();
    m.phase = "planted";
    const r = m.map.sites.A;
    m.charge.state = "planted"; m.charge.site = "A"; m.charge.pos = { x: (r.x0 + r.x1) / 2, y: 0, z: (r.z0 + r.z1) / 2 };
    m.pings.push({ id: 1, owner: "b1", team: 0, pos: { x: 0, y: 0, z: 0 }, until: 99, kind: "enemy" });
    const marks = await compassMarks(hud());
    expect(marks.map((x) => x.text).sort()).toEqual(["B", "●", "◆A"].sort());
    expect(marks.find((x) => x.text === "●")!.cls).toBe("ping enemy");
  });

  it("free modes show no sites", async () => {
    const { hud } = await game("practice");
    expect((await compassMarks(hud())).filter((x) => x.cls.startsWith("site"))).toEqual([]);
  });
});

// ---------- objective tracker ----------
async function objective(s: HudState) {
  const { Objective } = await import("./Objective");
  return renderToStaticMarkup(createElement(Objective, { s }));
}
const lineOf = (html: string) => /<div class="obj-line [^"]*">(.*?)<\/div>/.exec(html)?.[1]?.replace(/<[^>]+>/g, "|") ?? null;

describe("objective tracker", () => {
  it("attacking without the Charge: who has it; dropped: go get it; round end: nothing", async () => {
    const { m, hud } = await game();
    m.phase = "combat";
    m.charge.state = "carried"; m.charge.carrier = "b1";
    expect(lineOf(await objective(hud()))).toBe("Charge carried by Rakib");
    m.charge.state = "dropped"; m.charge.carrier = null;
    expect(lineOf(await objective(hud()))).toMatch(/^Charge dropped/);
    m.phase = "end";
    expect(lineOf(await objective(hud()))).toBeNull();
  });

  it("the carrier is told the drop key; defenders never hear where it is", async () => {
    const { m, hud } = await game();
    m.phase = "combat";
    m.charge.state = "carried"; m.charge.carrier = "me";
    expect(lineOf(await objective(hud()))).toBe("You carry the Charge — plant it at A or B · G drops it");
    m.round = MODES.standard.swapAfter + 1;
    m.charge.carrier = "b3";
    expect(lineOf(await objective(hud()))).toBe("Hold A and B — stop the plant");
  });

  it("planted: the timer, and a defuse in progress for each side", async () => {
    const { m, hud } = await game();
    m.phase = "planted"; m.phaseT = 31.6;
    m.charge.state = "planted"; m.charge.site = "B";
    expect(lineOf(await objective(hud()))).toBe("Charge planted at B — guard it|0:31|");
    const d = m.players.find((x) => x.id === "b3")!;
    d.acting = true; d.defuse = 1;
    expect(lineOf(await objective(hud()))).toMatch(/^They(&#x27;|')re defusing/);
  });

  it("free modes render nothing", async () => {
    const { hud } = await game("deathmatch");
    expect(await objective(hud())).toBe("");
  });
});

// ---------- minimap location line ----------
async function placeLine(s: HudState) {
  const { Minimap } = await import("./Minimap");
  const d = (globalThis as { document?: unknown }).document;
  delete (globalThis as { document?: unknown }).document; // a server render: the canvas layers are skipped
  const html = renderToStaticMarkup(createElement(Minimap, { s }));
  (globalThis as { document?: unknown }).document = d;
  return /<div class="map-loc"[^>]*>([^<]*)<\/div>/.exec(html)?.[1] ?? null;
}

describe("minimap location", () => {
  it("names the site, your spawn and theirs (by side), else the nearest callout", async () => {
    const { m, me, hud } = await game();
    const mid = (r: { x0: number; x1: number; z0: number; z1: number }) => ({ x: (r.x0 + r.x1) / 2, y: 0, z: (r.z0 + r.z1) / 2 });
    me.pos = mid(m.map.sites.A);
    expect(await placeLine(hud())).toBe("A SITE");
    me.pos = mid(m.map.spawnZone.atk);
    expect(await placeLine(hud())).toBe("YOUR SPAWN"); // round 1: team 0 attacks
    me.pos = mid(m.map.spawnZone.def);
    expect(await placeLine(hud())).toBe("ENEMY SPAWN");
    m.round = MODES.standard.swapAfter + 1;
    expect(await placeLine(hud())).toBe("YOUR SPAWN");
  });

  it("while spectating it names where the watched teammate is", async () => {
    const { m, me, hud } = await game();
    m.phase = "combat";
    me.alive = false;
    const mate = m.players.find((x) => x.id === "b1")!;
    const r = m.map.sites.B;
    mate.pos = { x: (r.x0 + r.x1) / 2, y: 0, z: (r.z0 + r.z1) / 2 };
    expect(await placeLine(hud())).toBe("B SITE");
  });

  it("mapLocBottom falls back to Kiln for an unknown map", async () => {
    const { mapLocBottom } = await import("./Minimap");
    expect(mapLocBottom("nowhere")).toBe(mapLocBottom("kiln"));
    expect(mapLocBottom("kiln")).toBeGreaterThan(12);
  });

  it("the tactical map shows while held (not under the pause menu) and says a click pings, while you're alive", async () => {
    const { Minimap } = await import("./Minimap");
    const { me, hud } = await game();
    const tac = (s: HudState) => { // a fresh render each time: mounted only if open now
      const d = (globalThis as { document?: unknown }).document;
      delete (globalThis as { document?: unknown }).document;
      try { return /<div class="tacmap"( style="display:none")?.*?<\/div><\/div>/.exec(renderToStaticMarkup(createElement(Minimap, { s })))?.[0] ?? ""; }
      finally { (globalThis as { document?: unknown }).document = d; }
    };
    const s = hud();
    expect(tac(s)).toBe(""); // never opened: not mounted
    expect(tac({ ...s, tac: { open: true, x: 1, z: 1 } })).toMatch(/^<div class="tacmap">.*Click: ping for your team/);
    expect(tac({ ...s, tac: { open: true, x: 1, z: 1 }, paused: true })).toBe("");
    me.alive = false;
    expect(tac({ ...hud(), tac: { open: true, x: 1, z: 1 } })).not.toContain("Click: ping");
  });
});

// ---------- deep dive: the HUD, the round card, the Armory's credit line, the scoreboard ----------
async function hudHtml(s: HudState) {
  const { Hud } = await import("./Hud");
  const d = (globalThis as { document?: unknown }).document;
  delete (globalThis as { document?: unknown }).document; // a server render: the minimap's canvas layers are skipped
  try { return renderToStaticMarkup(createElement(Hud, { s })); } finally { (globalThis as { document?: unknown }).document = d; }
}
const text = (html: string, cls: string) => new RegExp(`<div class="${cls}">(.*?)</div>`).exec(html)?.[1]?.replace(/<[^>]+>/g, "") ?? null;
const roundEnd = (over: Partial<NonNullable<HudState["roundEnd"]>> = {}): NonNullable<HudState["roundEnd"]> => ({
  round: 2, won: false, reason: "eliminated", mvp: null, nextLoss: 2200,
  earned: { round: 1700, kills: 250, objective: 0, total: 1950, objectiveFor: "objective" }, ...over,
});

describe("round-end card", () => {
  it("a lost round: the money line and what the next loss pays, as the HUD state says", async () => {
    const { m, hud } = await game();
    m.phase = "end"; m.round = 2;
    const s = { ...hud(), roundEnd: roundEnd() };
    const html = await hudHtml(s);
    expect(html).toContain("Round lost");
    expect(text(html, "pn-money")).toBe("Round+1,700Kills+250objective+0Total+1,950");
    expect(text(html, "pn-rend-next")).toBe("If you lose next round: +2,200");
  });

  it("the last round before the swap: everyone restarts on the start money, not the loss bonus", async () => {
    const { m, hud } = await game();
    m.phase = "end"; m.round = MODES.standard.swapAfter;
    const html = await hudHtml({ ...hud(), roundEnd: roundEnd({ round: MODES.standard.swapAfter }) });
    expect(text(html, "pn-rend-next")).toBe(`Sides swap · everyone restarts on ${ECONOMY.start}`);
  });

  it("the round that wins the match has no 'next round' line; fast mode has no money at all", async () => {
    const { m, hud } = await game();
    m.phase = "end"; m.score = [MODES.standard.winRounds, 2];
    let html = await hudHtml({ ...hud(), roundEnd: roundEnd({ won: true }) });
    expect(html).toContain("Round won");
    expect(text(html, "pn-rend-next")).toBeNull();
    const f = await game("fast");
    f.m.phase = "end";
    html = await hudHtml({ ...f.hud(), roundEnd: roundEnd() });
    expect(html).not.toContain("pn-money");
  });
});

describe("HUD readouts", () => {
  it("the timer's caption follows the phase; a finished match shows a dash, not 0:00", async () => {
    const { m, hud } = await game();
    const cap = async () => /<small class="cap">([^<]*)</.exec(await hudHtml(hud()))?.[1] ?? null;
    m.phase = "buy";
    expect(await cap()).toBe("BUY");
    m.phase = "combat"; m.round = 3;
    expect(await cap()).toBe("ROUND 3");
    m.phase = "planted";
    expect(await cap()).toBe("CHARGE");
    m.phase = "over";
    const html = await hudHtml(hud());
    expect(/<span class="tnum">([^<]*)</.exec(html)?.[1]).toBe("—");
  });

  it("ammo: an empty mag asks for the bound reload key; the knife has no ammo; free modes have endless reserve", async () => {
    const { me, hud } = await game();
    me.ammo.pip = { mag: 0, reserve: 24 };
    let html = await hudHtml(hud());
    expect(html).toContain("[R] RELOAD");
    expect(html).toMatch(/>0<\/span><span class="muted"[^>]*> \/ 24</);
    me.slot = "knife";
    html = await hudHtml(hud());
    expect(html).not.toContain("RELOAD");
    expect(html).toMatch(/>—<\/span>/);
    const dm = await game("deathmatch");
    html = await hudHtml(dm.hud());
    expect(html).toContain(" / ∞");
    expect(html).not.toContain('class="funds"');
  });

  it("funds are shown with separators and match the state", async () => {
    const { me, hud } = await game();
    me.funds = 9500;
    expect(text(await hudHtml(hud()), "funds")).toBe("◆ 9,500");
  });

  it("dead: says you are out and whose view it is; none of your own health, abilities or guns", async () => {
    const { m, me, hud } = await game();
    m.phase = "combat"; me.alive = false; me.hp = 0;
    const html = await hudHtml(hud());
    expect(html).toContain("You are out until the next round");
    expect(html).toContain("Click: next teammate");
    expect(html).toMatch(/Watching<\/small>.*<b translate="no">Rakib<\/b>/s);
    for (const c of ["stack", "vitals", "abar", "ammo"]) expect(html).not.toContain(`class="${c}"`);
  });
});

describe("Armory credit line", () => {
  const line = (html: string) => /<div class="bx-funds">.*?<small>(.*?)<\/small><\/div>/.exec(html)?.[1]?.replace(/<[^>]+>/g, "") ?? null;
  it("'next round at least' is funds plus the loss bonus, never past the credit cap", async () => {
    const { me, hud } = await game();
    me.funds = 2000;
    let s = hud();
    expect(line(await buyMenu(s))).toBe(`Next round at least ${(2000 + s.lossBonus).toLocaleString("en-US")}`);
    me.funds = 9000;
    s = hud();
    expect(line(await buyMenu(s))).toBe(`Next round at least ${ECONOMY.cap.toLocaleString("en-US")}`);
  });

  it("in the last round before the swap it says everyone restarts, not a loss bonus that won't come", async () => {
    const { m, hud } = await game();
    m.round = MODES.standard.swapAfter;
    expect(line(await buyMenu(hud()))).toBe(`Sides swap next round · everyone restarts on ${ECONOMY.start.toLocaleString("en-US")}`);
  });

  it("fast mode: the same credits every round", async () => {
    const { hud } = await game("fast");
    expect(line(await buyMenu(hud()))).toBe("Same credits every round");
  });

  it("a primary you can't afford, with a teammate who can: 'Ask team', and the click requests it", async () => {
    const { m, me, hud } = await game();
    me.funds = 800;
    m.players.find((x) => x.id === "b1")!.funds = 5000;
    const html = await buyMenu(hud());
    const lancer = cards(html).get("lancer")!;
    expect(lancer.tag).toBe("Ask team ↗");
    expect(lancer.cls).toMatch(/\bask\b/);
    // nobody can pay for it: plain can't-afford, no ask
    m.players.find((x) => x.id === "b1")!.funds = 100;
    expect(cards(await buyMenu(hud())).get("lancer")!.tag).toBeNull();
  });
});

describe("scoreboard", () => {
  async function board(s: HudState) {
    const { Scoreboard } = await import("./Scoreboard");
    const html = renderToStaticMarkup(createElement(Scoreboard, { s }));
    const bodies = [...html.matchAll(/<tbody>(.*?)<\/tbody>/g)].map((b) => b[1]!);
    return bodies.map((b) => ({
      head: /<span class="pn-team-h">([^<]*)<span class="pn-tag[^"]*">([^<]*)<\/span><b>(\d+)<\/b>/.exec(b)?.slice(1),
      names: [...b.matchAll(/<span class="nm"><b>([^<]*)/g)].map((x) => x[1]),
      funds: [...b.matchAll(/<td class="pn-num funds">(.*?)<\/td>/g)].map((x) => x[1]!.replace(/<[^>]+>/g, "")),
    }));
  }

  it("your team first with its side and score; each team by kills; enemy money stays hidden", async () => {
    const { m, hud } = await game();
    const pl = (id: string) => m.players.find((x) => x.id === id)!;
    pl("b2").kills = 3; pl("me").kills = 1; pl("b5").kills = 4; pl("b4").kills = 2;
    pl("b5").funds = 7777;
    m.score = [2, 1];
    const [ours, theirs] = await board(hud());
    expect(ours!.head).toEqual(["Your team", "Attack", "2"]);
    expect(ours!.names).toEqual(["Shuvo", "Ada", "Rakib"]);
    expect(theirs!.head).toEqual(["Enemy team", "Defense", "1"]);
    expect(theirs!.names).toEqual(["Mitu", "Nila", "Tanvir"]);
    expect(theirs!.funds).toEqual(["—", "—", "—"]);
    expect(ours!.funds).toContain(pl("me").funds.toLocaleString("en-US"));
  });

  it("after the swap the side tags flip with you", async () => {
    const { m, hud } = await game();
    m.round = MODES.standard.swapAfter + 1;
    const [ours, theirs] = await board(hud());
    expect([ours!.head![1], theirs!.head![1]]).toEqual(["Defense", "Attack"]);
  });
});

describe("coach tips", () => {
  const tips = async () => import("./Objective");
  const keys = DEFAULTS.settings.keys;

  it("round 1 on attack, in order, one at a time: side → buy → barriers → go; each waits for the last to be seen", async () => {
    const { nextTip } = await tips();
    const { m, me, hud } = await game();
    const seen: string[] = [];
    const next = () => nextTip(hud(), seen);
    expect(next()?.id).toBe("atk-side");
    seen.push("atk-side");
    expect(next()?.text(hud(), keys)).toBe("Press B and buy a gun");
    buy(m, "me", "needle"); // the pistol round's 800 buys no primary: a sidearm counts
    expect(next()?.id).toBe("atk-barriers");
    seen.push("atk-barriers");
    expect(next()).toBeNull(); // nothing left for the buy phase
    m.phase = "combat";
    m.charge.state = "carried"; m.charge.carrier = "me";
    expect(next()).toBeNull(); // the carrier has a card of their own, and the big prompt on the site
    m.charge.carrier = m.players.find((p) => p.team === me.team && p !== me)!.id;
    expect(next()?.id).toBe("atk-go");
  });

  it("no tip while you're dead (the spectate line has the spot)", async () => {
    const { nextTip } = await tips();
    const { m, me, hud } = await game();
    m.phase = "combat"; me.alive = false;
    expect(nextTip(hud(), [])).toBeNull();
  });

  it("defending: the side tip, then 'go defuse' only while a full defuse still fits", async () => {
    const { nextTip } = await tips();
    const { m, hud } = await game();
    m.round = MODES.standard.swapAfter + 1;
    m.phase = "planted"; m.charge.state = "planted"; m.charge.site = "B"; m.charge.carrier = null;
    m.phaseT = 20;
    expect(nextTip(hud(), ["def-side"])?.text(hud(), keys)).toBe("They planted at B · go there and hold F on the Charge");
    m.phaseT = 5; // too late: don't send a new player to die in the blast
    expect(nextTip(hud(), ["def-side"])).toBeNull();
  });

  it("the tips name your keys, not the defaults", async () => {
    const { nextTip } = await tips();
    const { hud } = await game();
    const mine = { ...keys, buy: "KeyJ" };
    expect(nextTip(hud(), ["atk-side"])!.text(hud(), mine)).toBe("Press J and buy a gun");
  });

  it("only the first two matches; old, junk or blocked storage never shows them forever", async () => {
    const { readTips } = await tips();
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    try {
      expect(readTips()).toEqual({ matches: 0, seen: [] });
      mem.set("tokkor:v1:tips", "1"); // the first version stored "1" after match one
      expect(readTips()).toEqual({ matches: 1, seen: [] });
      mem.set("tokkor:v1:tips", JSON.stringify({ matches: 2, seen: ["atk-side", 5, null] }));
      expect(readTips()).toEqual({ matches: 2, seen: ["atk-side"] });
      mem.set("tokkor:v1:tips", JSON.stringify({ matches: "lots" }));
      expect(readTips().matches).toBe(0);
      (globalThis as { localStorage?: unknown }).localStorage = { getItem() { throw new Error("blocked"); } };
      expect(readTips().matches).toBeGreaterThanOrEqual(2);
    } finally { delete (globalThis as { localStorage?: unknown }).localStorage; }
  });
});
