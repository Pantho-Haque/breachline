// LocalGame.pushHud: the HUD state derived from the match (death recap, spectating, round end, free modes).
// The WebGL renderer is replaced by a stub with a camera; everything else is the real class on a seeded match.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { ARMOR, ECONOMY, HEROES, MODES, TIMINGS, WEAPONS, createMatch, step, type GameEvent, type Match, type Mode, type PlayerSetup } from "@tokkor/game";
import { DEFAULTS, type Settings } from "../lib/storage";
import type { HudState, LocalGame as LocalGameT } from "./game";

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

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: ["Ada", "Rakib", "Shuvo", "Tanvir", "Nila", "Mitu"][i]!, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: i > 0 }));
type Priv = { m: Match; pushHud(): void; handle(e: GameEvent[]): void; nextSpectate(): void; frame(t: number): void };

async function game(opts: { mode?: Mode; settings?: Partial<Settings> } = {}) {
  const { LocalGame } = await import("./game");
  let hud: HudState | null = null;
  const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }), requestPointerLock() {} } as unknown as HTMLCanvasElement;
  const settings = { ...structuredClone(DEFAULTS.settings), ...opts.settings };
  const g = new LocalGame(canvas, {} as never, { hero: "rider", difficulty: "normal", name: "Ada", settings, mode: opts.mode }, (s) => { hud = s; }, { blind: el(), crosshair: el(), perf: el() });
  const p = g as unknown as Priv;
  p.m = createMatch({ players: six(), seed: 7, mode: opts.mode ?? "standard" }); // seeded, not Date.now()
  const m = p.m, pl = (id: string) => m.players.find((x) => x.id === id)!;
  const push = () => { p.pushHud(); return hud!; };
  return { g: g as LocalGameT, p, m, pl, push };
}
const kill = (m: Match, victim: string, killer: string, weapon = "lancer") => {
  const v = m.players.find((x) => x.id === victim)!;
  v.alive = false; v.hp = 0;
  if (victim === "me") v.killedBy = { id: killer, weapon, hp: 42 };
};

describe("pushHud", () => {
  it("buy phase: the buy hint, nobody spectated, no recap or round card", async () => {
    const { push } = await game();
    const s = push();
    expect(s.phase).toBe("buy");
    expect(s.hint).toMatch(/^B to buy/);
    expect([s.spectating, s.report, s.roundEnd, s.over]).toEqual([null, null, null, null]);
    expect(s.keys).toMatchObject({ use: "F", reload: "R", primary: "1", sidearm: "2", knife: "3", dropCharge: "4" });
    expect(s.board.filter((b) => b.me)).toHaveLength(1);
  });

  it("dead in combat: watch a living teammate (their vitals, your money), cycle with a click, the death recap names the killer", async () => {
    const { p, m, pl, push } = await game();
    m.phase = "combat";
    pl("b1").hp = 64; pl("b2").hp = 81;
    pl("me").funds = 1234;
    kill(m, "me", "b3");
    let s = push();
    expect(s.spectating?.name).toBe("Rakib");
    expect(s.me.hp).toBe(64);
    expect(s.me.funds).toBe(1234);
    expect(s.me.alive).toBe(false);
    expect(s.report?.killedBy).toMatchObject({ name: "Tanvir", weapon: WEAPONS.lancer!.name, hp: 42 });
    expect(s.report?.rows.map((r) => r.name)).toEqual(["Tanvir", "Nila", "Mitu"]); // enemies only
    p.nextSpectate();
    s = push();
    expect(s.spectating?.name).toBe("Shuvo");
    expect(s.me.hp).toBe(81);
    kill(m, "b2", "b4");
    s = push();
    expect(s.spectating?.name).toBe("Rakib"); // the one you watched died: the next living mate
    kill(m, "b1", "b4");
    s = push();
    expect(s.spectating).toBeNull(); // nobody left: your own (dead) view
  });

  it("a recap with a killer who left the match, or a world death, still shows", async () => {
    const { m, pl, push } = await game();
    m.phase = "combat";
    kill(m, "me", "b3");
    pl("me").killedBy = { id: "gone", weapon: "fall", hp: 0 };
    const s = push();
    expect(s.report).not.toBeNull();
    expect(s.report!.killedBy).toBeNull();
  });

  it("the round card: won, the money line adds up, MVP is the top damage dealer", async () => {
    const { p, m, pl, push } = await game();
    const me = pl("me");
    m.phase = "combat";
    p.handle([{ t: "phase", phase: "combat", round: 1 }]); // snapshot of what you went in with
    const before = me.funds;
    me.kills += 2;
    p.handle([{ t: "plant", id: "me", site: "A" } as GameEvent]);
    pl("b1").report = { b3: { dealt: 180, hitsDealt: 3, taken: 0, hitsTaken: 0, killed: true, killedMe: false, heads: 0, last: 0 } } as never;
    me.funds += ECONOMY.win + 2 * ECONOMY.kill + ECONOMY.objective;
    p.handle([{ t: "round", winner: 0, reason: "elim", round: 1 }]);
    m.phase = "end";
    let s = push();
    expect(s.roundEnd).toMatchObject({ round: 1, won: true, reason: "elim" });
    expect(s.roundEnd!.earned).toEqual({ round: ECONOMY.win, kills: 2 * ECONOMY.kill, objective: ECONOMY.objective, total: me.funds - before, objectiveFor: "plant" });
    expect(s.roundEnd!.mvp).toMatchObject({ name: "Rakib", ally: true, kills: 1, damage: 180 });
    expect(s.report).not.toBeNull(); // the recap shows at round end too
    m.phase = "buy";
    s = push();
    expect(s.roundEnd).toBeNull();
  });

  it("planting and defusing rings: only while acting, with the half-way save marked", async () => {
    const { m, pl, push } = await game();
    const me = pl("me");
    m.phase = "planted";
    me.defuse = TIMINGS.defuseHalf + 0.1;
    me.acting = false;
    expect(push().progress).toBeNull(); // let go: the save stays on the Charge, no ring
    me.acting = true;
    const s = push();
    expect(s.progress).toMatchObject({ label: "Defusing", saved: true });
    expect(s.progress!.tick).toBeCloseTo(TIMINGS.defuseHalf / TIMINGS.defuse, 9);
  });

  it("practice: no recap when you die, the practice rows and hint", async () => {
    const { m, pl, push } = await game({ mode: "practice" });
    m.phase = "combat";
    let s = push();
    expect(s.practice).not.toBeNull();
    expect(s.hint).toMatch(/resets targets/);
    kill(m, "me", pl("b3")?.id ?? "b3");
    s = push();
    expect(s.report).toBeNull();
    expect(s.spectating).toBeNull();
  });

  it("deathmatch: your kills against the best of the rest, only your own dot on the map", async () => {
    const { m, pl, push } = await game({ mode: "deathmatch" });
    pl("me").kills = 4; pl("b3").kills = 6; pl("b1").kills = 2;
    const s = push();
    expect([s.us, s.them]).toEqual([4, 6]);
    expect(s.dots).toHaveLength(1);
    expect(s.dots[0]!.me).toBe(true);
    void m;
  });

  it("an unbound Charge-drop key shows as unbound, not as an empty key cap", async () => {
    const { push } = await game({ settings: { keys: { ...DEFAULTS.settings.keys, abilityX: "Digit4", dropCharge: "" } } });
    expect(push().keys.dropCharge).not.toBe("");
  });

  it("the defenders never get the carried Charge's position on the minimap", async () => {
    const { m, push } = await game();
    m.round = MODES.standard.swapAfter + 1; // past the swap: you defend
    m.phase = "combat";
    m.charge.state = "carried"; m.charge.carrier = "b3";
    const s = push();
    expect(s.side).toBe("def");
    expect(s.charge.state).toBe("hidden");
    // the coordinates ride along even when hidden: they must not be the carrier's live position
    const b3 = m.players.find((x) => x.id === "b3")!;
    expect([s.charge.x, s.charge.z]).not.toEqual([b3.pos.x, b3.pos.z]);
  });
});

describe("Charge cam", () => {
  it("on once you and every teammate are down with the Charge planted, through the round end; off otherwise", async () => {
    const { m, push } = await game();
    m.phase = "planted"; m.charge.state = "planted"; m.charge.site = "A";
    kill(m, "me", "b3");
    expect(push().chargeCam).toBe(false); // a teammate is still up: spectate them
    kill(m, "b1", "b3"); kill(m, "b2", "b3");
    let s = push();
    expect([s.chargeCam, s.spectating]).toEqual([true, null]);
    m.phase = "end"; m.charge.state = "exploded";
    expect(push().chargeCam).toBe(true);
    m.charge.site = null; // not planted this round
    expect(push().chargeCam).toBe(false);
    s = (await game({ mode: "deathmatch" })).push();
    expect(s.chargeCam).toBe(false);
  });
});

// ---------- deep dive: does the HUD tell the truth? ----------
const DT = 1 / 60;
/** Run the rules (no inputs: bots idle) until `done`, handing every step's events to the HUD like frame() does. */
function run(p: Priv, done: () => boolean, max = 5000) {
  for (let i = 0; i < max && !done(); i++) { step(p.m, DT, {}); p.handle(p.m.events); p.m.events = []; }
}
/** Combat starts (the HUD snapshots your funds), your team is wiped: a real round loss through step(). */
function loseRound(p: Priv) {
  const m = p.m;
  m.phase = "combat"; m.phaseT = TIMINGS.combat;
  p.handle([{ t: "phase", phase: "combat", round: m.round }]);
  const team = m.players.find((x) => x.id === "me")!.team;
  for (const q of m.players) if (q.team === team) { q.alive = false; q.hp = 0; }
  run(p, () => m.phase === "end");
}

describe("round-end money line", () => {
  it("'If you lose next round' is what the rules then pay for a loss, across a losing streak", async () => {
    const { p, m, pl, push } = await game();
    const me = pl("me");
    let promised: number | null = null;
    for (let r = 1; r < MODES.standard.swapAfter; r++) {
      const before = me.funds;
      loseRound(p);
      const s = push();
      expect(s.roundEnd!.won).toBe(false);
      if (promised !== null) expect(me.funds - before, `round ${r}`).toBe(promised);
      promised = s.roundEnd!.nextLoss;
      expect(s.lossBonus).toBe(promised); // the buy menu's figure says the same
      run(p, () => m.phase === "buy");
      me.funds = 0; // stay clear of the cap
    }
    expect(promised).toBe(ECONOMY.loss[2]); // three straight losses: the top step
  });

  it("at the credit cap the parts stay non-negative and still add up to what you got", async () => {
    const { p, m, pl, push } = await game();
    const me = pl("me");
    m.phase = "combat";
    me.funds = ECONOMY.cap - 100;
    p.handle([{ t: "phase", phase: "combat", round: 1 }]);
    me.kills += 2;
    me.funds = Math.min(ECONOMY.cap, me.funds + 2 * ECONOMY.kill); // what the rules do: capped
    p.handle([{ t: "plant", id: "me", site: "A" } as GameEvent]);
    me.funds = Math.min(ECONOMY.cap, me.funds + ECONOMY.objective);
    me.funds = Math.min(ECONOMY.cap, me.funds + ECONOMY.win);
    p.handle([{ t: "round", winner: 0, reason: "elim", round: 1 }]);
    m.phase = "end";
    const e = push().roundEnd!.earned;
    expect(e.total).toBe(100);
    for (const k of ["round", "kills", "objective"] as const) expect(e[k], k).toBeGreaterThanOrEqual(0);
    expect(e.round + e.kills + e.objective).toBe(e.total);
  });

  it("a teammate's plant pays you too, labelled as the team's; a lost round pays the loss bonus", async () => {
    const { p, m, pl, push } = await game();
    const me = pl("me");
    m.phase = "combat";
    p.handle([{ t: "phase", phase: "combat", round: 1 }]);
    const before = me.funds;
    p.handle([{ t: "plant", id: "b1", site: "B" } as GameEvent]);
    me.funds += ECONOMY.objective + ECONOMY.loss[0];
    p.handle([{ t: "round", winner: 1, reason: "defused", round: 1 }]);
    m.phase = "end";
    expect(push().roundEnd!.earned).toEqual({ round: ECONOMY.loss[0], kills: 0, objective: ECONOMY.objective, total: me.funds - before, objectiveFor: "plant (team)" });
  });
});

describe("kill feed", () => {
  const killEv = (killer: string, victim: string) => ({ t: "kill", killer, victim, weapon: "lancer", head: false }) as GameEvent;
  it("newest first, at most five, each line leaves after 6 s of match time", async () => {
    const { p, m, push } = await game();
    const victims = ["b3", "b4", "b5", "b1", "b2", "me"];
    victims.forEach((v, i) => { m.time = i; p.handle([killEv(["me", "b1", "b2"].includes(v) ? "b3" : "me", v)]); });
    let s = push();
    expect(s.feed.map((k) => k.victim)).toEqual(["Ada", "Shuvo", "Rakib", "Mitu", "Nila"]);
    expect(s.feed[0]!.died).toBe(true);
    expect(s.feed.find((k) => k.victim === "Nila")!.mine).toBe(true);
    m.time = 1 + 6; // Nila's line (at 1) is 6 s old
    s = push();
    expect(s.feed.map((k) => k.victim)).toEqual(["Ada", "Shuvo", "Rakib", "Mitu"]);
    m.time = 5 + 6;
    expect(push().feed).toEqual([]);
  });

  it("a line's fade delay is fixed when first shown and never negative", async () => {
    const { p, m, push } = await game();
    m.time = 10;
    p.handle([killEv("me", "b3")]);
    m.time = 15.9;
    const k = push().feed[0]!;
    expect(k.fade).toBeCloseTo(0, 9); // first shown 5.9 s late: fade starts now, not in the past
    m.time = 15.95;
    expect(push().feed[0]!.fade).toBe(k.fade);
  });
});

describe("spectating", () => {
  it("cycles through living teammates only, wraps, and never shows an enemy", async () => {
    const { p, m, push } = await game();
    m.phase = "combat";
    kill(m, "me", "b3");
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) { seen.push(push().spectating!.name); p.nextSpectate(); }
    expect(seen).toEqual(["Rakib", "Shuvo", "Rakib", "Shuvo", "Rakib"]);
    kill(m, "b1", "b3");
    for (let i = 0; i < 3; i++) { expect(push().spectating!.name).toBe("Shuvo"); p.nextSpectate(); }
  });

  it("a new round starts you on your own view again, and the first teammate next time you die", async () => {
    const { p, m, pl, push } = await game();
    m.phase = "combat";
    kill(m, "me", "b3");
    p.nextSpectate();
    expect(push().spectating!.name).toBe("Shuvo");
    pl("me").alive = true; pl("me").hp = 100;
    m.round = 2; m.phase = "buy";
    p.handle([{ t: "phase", phase: "buy", round: 2 }]);
    expect(push().spectating).toBeNull();
    m.phase = "combat";
    kill(m, "me", "b3");
    expect(push().spectating!.name).toBe("Rakib");
  });

  it("the buy phase is always your own view, even dead", async () => {
    const { m, push } = await game();
    kill(m, "me", "b3");
    expect(push().spectating).toBeNull();
  });
});

describe("ability bar", () => {
  it("E: the cooldown sweep is the share of the recharge left, with whole seconds; ready is 0", async () => {
    const { m, pl, push } = await game();
    const me = pl("me"), cd = HEROES.find((h) => h.id === me.hero)!.abilities.E.cooldown!;
    me.charges.E = 0; me.eReadyAt = m.time + cd / 4 + 0.01;
    let e = push().abilities.find((a) => a.key === "E")!;
    expect(e.cd).toBeCloseTo(0.25 + 0.01 / cd, 6);
    expect(e.count).toBe(`${Math.ceil(cd / 4 + 0.01)}s`);
    expect(e.ready).toBe(false);
    me.eReadyAt = m.time - 1; // past due but not yet handed back by the rules: never a negative sweep
    e = push().abilities.find((a) => a.key === "E")!;
    expect([e.cd, e.count]).toEqual([0, "0s"]);
    me.charges.E = 1;
    e = push().abilities.find((a) => a.key === "E")!;
    expect([e.cd, e.ready, e.count]).toEqual([0, true, "1"]);
  });

  it("X: ult points against the cost, ready exactly at the cost; C/Q: charges against the max", async () => {
    const { pl, push } = await game();
    const me = pl("me"), hero = HEROES.find((h) => h.id === me.hero)!, cost = hero.abilities.X.cost!;
    me.ult = cost - 1;
    let x = push().abilities.find((a) => a.key === "X")!;
    expect([x.count, x.ready, x.max]).toEqual([`${cost - 1}/${cost}`, false, cost]);
    me.ult = cost;
    x = push().abilities.find((a) => a.key === "X")!;
    expect(x.ready).toBe(true);
    expect(push().team.find((t) => t.name === "Ada")!.ult).toBe(cost);
    me.charges.C = 0; me.charges.Q = hero.abilities.Q.max ?? 1;
    const ab = push().abilities;
    expect(ab.find((a) => a.key === "C")).toMatchObject({ count: `0/${hero.abilities.C.max}`, ready: false });
    expect(ab.find((a) => a.key === "Q")).toMatchObject({ ready: true, price: hero.abilities.Q.price });
  });
});

describe("buying through the game", () => {
  it("funds, loadout and the bought list follow buy and sell; a sell refunds exactly", async () => {
    const { g, pl, push } = await game();
    const me = pl("me");
    me.funds = 4000;
    g.buy("lancer");
    let s = push();
    expect(s.me.funds).toBe(4000 - WEAPONS.lancer!.price);
    expect([s.owned.primary, s.me.slot, s.bought.lancer]).toEqual(["lancer", "primary", WEAPONS.lancer!.price]);
    g.buy("light"); g.buy("heavy");
    s = push();
    expect(s.me.funds).toBe(4000 - WEAPONS.lancer!.price - ARMOR.heavy.price);
    expect(s.owned.armor).toBe(ARMOR.heavy.value);
    g.sell("heavy");
    expect(push().owned.armor).toBe(ARMOR.light.value); // back to the light you paid for
    g.sell("light"); g.sell("lancer");
    s = push();
    expect([s.me.funds, s.owned.primary, s.owned.armor, s.me.slot]).toEqual([4000, null, 0, "sidearm"]);
    expect(s.bought).toEqual({});
  });

  it("outside the buy phase nothing is bought or sold, and the HUD's funds don't move", async () => {
    const { g, m, pl, push } = await game();
    const me = pl("me");
    me.funds = 4000;
    g.buy("hornet");
    m.phase = "combat";
    g.buy("lancer"); g.sell("hornet");
    const s = push();
    expect([s.me.funds, s.owned.primary]).toEqual([4000 - WEAPONS.hornet!.price, "hornet"]);
  });

  it("the Armory won't open dead, and closes by itself when the buy phase ends", async () => {
    const { g, p, m, pl, push } = await game();
    pl("me").alive = false;
    g.toggleBuy(true);
    expect(push().buyOpen).toBe(false);
    pl("me").alive = true;
    g.toggleBuy(true);
    expect(push().buyOpen).toBe(true);
    m.phaseT = 0.05;
    p.frame(1000); // 0.1 s of steps: the barriers drop
    expect(m.phase).toBe("combat");
    expect(push().buyOpen).toBe(false);
  });
});

describe("death banner", () => {
  const died = (p: Priv) => p.handle([{ t: "kill", killer: "b3", victim: "me", weapon: "lancer", head: false } as GameEvent]);
  it("offers to watch a teammate while one is alive", async () => {
    const { p, m, push } = await game();
    m.phase = "combat"; kill(m, "me", "b3"); died(p);
    expect(push().banner?.text).toBe("Killed by Tanvir · click to watch a teammate");
  });
  it("doesn't offer a teammate when you were the last one standing", async () => {
    const { p, m, push } = await game();
    m.phase = "combat"; kill(m, "b1", "b4"); kill(m, "b2", "b4"); kill(m, "me", "b3"); died(p);
    expect(push().banner?.text).toBe("Killed by Tanvir");
  });
  it("says when you're back in free modes", async () => {
    const { p, m, push } = await game({ mode: "deathmatch" });
    m.phase = "combat"; kill(m, "me", "b3"); died(p);
    expect(push().banner?.text).toBe("Killed by Tanvir · back in 2 s");
  });
});
