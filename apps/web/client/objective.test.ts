// objectiveOf (the HUD's Charge state, waypoints, prompts) and keyLabel, on real matches.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MODES, TIMINGS, createMatch, sideOf, step, type InputCommand, type Match, type Mode, type PlayerSetup } from "@tokkor/game";
import { keyLabel, objectiveOf } from "./objective";

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: i > 0 }));
const cam = new THREE.PerspectiveCamera();
/** A match in combat; "me" attacks (team 0, round 1) unless `defend`. */
function match(opts: { defend?: boolean; mode?: Mode; phase?: Match["phase"] } = {}) {
  const m = createMatch({ players: six(), seed: 7, mode: opts.mode ?? "standard" });
  if (opts.defend) m.round = MODES[m.mode].swapAfter + 1; // past the swap: team 0 defends
  m.phase = opts.phase ?? "combat"; m.phaseT = 40;
  for (const p of m.players) p.onGround = true;
  return m;
}
const me = (m: Match) => m.players.find((p) => p.id === "me")!;
const p = (m: Match, id: string) => m.players.find((q) => q.id === id)!;
/** Centre of the first cell with `ch` (a/b sites), in metres. */
function cell(m: Match, ch: string) {
  const r = m.map.rows.findIndex((row) => row.includes(ch)), c = m.map.rows[r]!.indexOf(ch);
  return { x: (c + 0.5) * 2, y: 0, z: (r + 0.5) * 2 };
}
const ofMe = (m: Match) => objectiveOf(m, "me", cam, "KeyF");

describe("keyLabel", () => {
  it("shortens the common codes", () => {
    expect(keyLabel("KeyF")).toBe("F");
    expect(keyLabel("Digit4")).toBe("4");
    expect(keyLabel("ControlLeft")).toBe("Ctrl");
    expect(keyLabel("ShiftRight")).toBe("Shift");
    expect(keyLabel("Space")).toBe("Space");
    expect(keyLabel("Tab")).toBe("Tab");
  });
  it("keeps the side of keys whose name is the side (arrows, brackets)", () => {
    // /(Left|Right)$/ is meant for the modifier pairs; it also eats the meaning of ArrowLeft / BracketRight
    expect(keyLabel("ArrowLeft")).not.toBe(keyLabel("ArrowRight"));
    expect(keyLabel("BracketLeft")).not.toBe(keyLabel("BracketRight"));
  });
});

describe("objectiveOf", () => {
  it("defenders never see where an unplanted Charge is, carried or dropped", () => {
    const m = match({ defend: true });
    expect(sideOf(m, 0)).toBe("def");
    m.charge.state = "carried"; m.charge.carrier = "b3";
    let o = ofMe(m);
    expect([o.state, o.carrier, o.waypoints]).toEqual(["hidden", null, []]);
    m.charge.state = "dropped"; m.charge.carrier = null;
    o = ofMe(m);
    expect([o.state, o.waypoints]).toEqual(["hidden", []]);
  });

  it("attackers: a teammate's carry is a carrier marker; a dropped Charge is a Charge marker", () => {
    const m = match();
    m.charge.state = "carried"; m.charge.carrier = "b1";
    let o = ofMe(m);
    expect(o.carrier).toBe("b1");
    expect(o.carrierMe).toBe(false);
    expect(o.waypoints.map((w) => w.id)).toEqual(["carrier"]);
    expect(o.waypoints[0]!.src).toBe(p(m, "b1")); // live object: the HUD loop tracks it between snapshots
    m.charge.state = "dropped"; m.charge.carrier = null;
    o = ofMe(m);
    expect(o.waypoints.map((w) => [w.id, w.tone])).toEqual([["dropped", "charge"]]);
    expect(o.waypoints[0]!.src).toBe(m.charge);
  });

  it("the carrier: no markers in the buy phase, both sites in combat; plant prompt only on a site and on the ground", () => {
    const m = match({ phase: "buy" });
    m.charge.state = "carried"; m.charge.carrier = "me";
    let o = ofMe(m);
    expect(o.carrierMe).toBe(true);
    expect(o.waypoints).toEqual([]);
    expect(o.holdHint).toBe("Plant after the barriers drop");
    m.phase = "combat";
    me(m).pos = cell(m, "a");
    o = ofMe(m);
    expect(o.waypoints.map((w) => w.id)).toEqual(["A", "B"]);
    expect(o.prompt).toEqual({ key: "F", text: "Plant the Charge", hold: true, button: "Plant" });
    expect(o.siteDist!.A).toBeLessThan(o.siteDist!.B);
    me(m).onGround = false;
    o = ofMe(m);
    expect(o.prompt).toBeNull();
    expect(o.holdHint).toBe("Land to plant");
    me(m).onGround = true;
    me(m).pos = cell(m, ".");
    o = ofMe(m);
    expect(o.prompt).toBeNull();
    expect(o.holdHint).toBe(`Not a plant zone · A ${o.siteDist!.A} m · B ${o.siteDist!.B} m`);
  });

  it("planted: defenders get the defuse prompt within reach, a get-clear notice near the end, a too-late notice", () => {
    const m = match({ defend: true });
    m.phase = "planted"; m.phaseT = 30;
    m.charge.state = "planted"; m.charge.carrier = null; m.charge.site = "A"; m.charge.pos = cell(m, "a");
    me(m).pos = { ...m.charge.pos, x: m.charge.pos.x + 1 };
    let o = ofMe(m);
    expect(o.state).toBe("planted");
    expect(o.waypoints.map((w) => [w.id, w.label])).toEqual([["planted", "Defuse A"]]);
    expect(o.prompt).toEqual({ key: "F", text: "Defuse the Charge", hold: true, button: "Defuse" });
    m.phaseT = TIMINGS.defuse - 0.5; // not enough time left for a full defuse
    o = ofMe(m);
    expect(o.prompt).toBeNull();
    expect(o.notice).toMatch(/Too late|clear/);
    m.charge.saved = TIMINGS.defuseHalf; // with the half-way save it fits again
    m.phaseT = TIMINGS.defuse - TIMINGS.defuseHalf + 0.5;
    o = ofMe(m);
    expect(o.prompt?.text).toBe("Defuse the Charge");
  });

  it("planted: another defuser blocks the prompt and is named", () => {
    const m = match({ defend: true });
    m.phase = "planted"; m.phaseT = 30;
    m.charge.state = "planted"; m.charge.site = "B"; m.charge.pos = cell(m, "b"); m.charge.defuser = "b1";
    me(m).pos = { ...m.charge.pos };
    const o = ofMe(m);
    expect(o.prompt).toBeNull();
    expect(o.notice).toBe("b1 is defusing");
  });

  it("attackers guard a planted Charge and see the defuse progress", () => {
    const m = match();
    m.phase = "planted"; m.phaseT = 30;
    m.charge.state = "planted"; m.charge.site = "A"; m.charge.pos = cell(m, "a");
    const d = p(m, "b3");
    d.acting = true; d.defuse = TIMINGS.defuse / 2;
    const o = ofMe(m);
    expect(o.waypoints[0]!.label).toBe("Guard A");
    expect(o.defusing).toBeCloseTo(0.5, 6);
    expect(o.prompt).toBeNull();
  });

  it("the dead and the busy get markers but no prompt; round end and free modes get nothing", () => {
    const m = match();
    m.charge.state = "carried"; m.charge.carrier = "me";
    me(m).pos = cell(m, "a");
    me(m).alive = false;
    let o = ofMe(m);
    expect(o.prompt).toBeNull();
    expect(o.holdHint).toBeNull();
    me(m).alive = true;
    m.phase = "end";
    o = ofMe(m);
    expect([o.waypoints, o.prompt, o.holdHint]).toEqual([[], null, null]);
    for (const mode of ["practice", "deathmatch"] as const) {
      const f = match({ mode });
      o = ofMe(f);
      expect(o.free).toBe(true);
      expect(o.waypoints).toEqual([]);
    }
  });

  it("site is null until a plant", () => {
    expect(ofMe(match()).site).toBeNull();
  });
});

// The prompt is a promise: shown exactly when holding the key really plants / defuses (the rules' step() decides).
describe("prompts match what the rules do", () => {
  const DT = 1 / 60;
  const hold = (m: Match): InputCommand => ({ mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, crouch: false, walk: false, fire: false, reload: false, use: true, slot: me(m).slot, ability: null, ads: 0, ping: false, drop: false, reset: false, dropCharge: false });
  /** Planted at A, "me" (a defender) beside it, everyone else down so only the clock and the defuse decide. */
  function planted(phaseT: number, saved = 0) {
    const m = match({ defend: true });
    m.phase = "planted"; m.phaseT = m.phaseTotal = phaseT;
    m.charge.state = "planted"; m.charge.carrier = null; m.charge.site = "A"; m.charge.pos = cell(m, "a"); m.charge.saved = saved;
    me(m).pos = { ...m.charge.pos, x: m.charge.pos.x + 1 };
    for (const q of m.players) if (q.id !== "me") { q.alive = false; q.hp = 0; }
    return m;
  }
  const defuses = (m: Match) => {
    for (let i = 0; i < 1200 && m.phase === "planted"; i++) { step(m, DT, { me: hold(m) }); m.events = []; }
    return m.charge.state === "defused";
  };

  it("'Hold to defuse' shows exactly when a defuse held from now beats the clock (with and without the half-way save)", () => {
    for (const saved of [0, TIMINGS.defuseHalf]) {
      const need = TIMINGS.defuse - saved;
      for (const d of [-1, -0.25, -0.05, 0.05, 0.25, 1, 10]) {
        const m = planted(need + d, saved);
        const o = ofMe(m);
        const ok = defuses(m);
        expect(!!o.prompt, `saved ${saved}, ${d >= 0 ? "+" : ""}${d} s spare: prompt ${!!o.prompt}, defused ${ok}`).toBe(ok);
        if (!o.prompt) expect(o.notice).toMatch(/Too late|clear/);
      }
    }
  });

  it("standing on a box above the Charge (in 2D reach, not on its floor): no prompt, and the rules agree", () => {
    const m = planted(30);
    me(m).pos.y = m.charge.pos.y + 1.6;
    expect(ofMe(m).prompt).toBeNull();
    step(m, DT, { me: hold(m) });
    expect(m.charge.defuser).toBeNull();
    const n = planted(30);
    n.players.find((q) => q.id === "me")!.pos.y = n.charge.pos.y + 1.2; // a step up: still the same floor for the rules
    expect(ofMe(n).prompt?.text).toBe("Defuse the Charge");
    step(n, DT, { me: hold(n) });
    expect(n.charge.defuser).toBe("me");
  });

  it("disarmed (Lockdown): no defuse prompt but a reason, and holding the key does nothing", () => {
    const m = planted(30);
    me(m).buffs.detained = m.time + 3;
    const o = ofMe(m);
    expect(o.prompt).toBeNull();
    expect(o.notice).toMatch(/Disarmed/);
    step(m, DT, { me: hold(m) });
    expect(m.charge.defuser).toBeNull();
    me(m).buffs.detained = 0;
    expect(ofMe(m).prompt?.text).toBe("Defuse the Charge");
  });

  it("the carrier: the plant prompt shows exactly when holding the key starts a plant", () => {
    const cases: [string, (m: Match) => void][] = [
      ["on site", () => {}],
      ["off site", (m) => { me(m).pos = { ...m.map.spawns.atk[0]! }; }],
      ["airborne", (m) => { me(m).onGround = false; me(m).pos.y = 1; }],
      ["buy phase", (m) => { m.phase = "buy"; }],
      ["disarmed", (m) => { me(m).buffs.detained = m.time + 3; }],
    ];
    for (const [name, set] of cases) {
      const m = match();
      m.charge.state = "carried"; m.charge.carrier = "me";
      me(m).pos = cell(m, "a");
      set(m);
      const o = ofMe(m);
      step(m, DT, { me: hold(m) });
      expect(!!o.prompt, `${name}: prompt ${!!o.prompt}, planting ${me(m).plant > 0}`).toBe(me(m).plant > 0);
      if (!o.prompt) expect(o.holdHint, name).toBeTruthy(); // holding the key says why not
    }
  });

  it("an attacker beside the planted Charge gets no prompt (nothing to do with the key there)", () => {
    const m = match();
    m.phase = "planted"; m.phaseT = 30;
    m.charge.state = "planted"; m.charge.site = "A"; m.charge.pos = cell(m, "a");
    me(m).pos = { ...m.charge.pos };
    expect(ofMe(m).prompt).toBeNull();
  });
});
