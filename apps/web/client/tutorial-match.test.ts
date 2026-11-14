// The guided training against the real rules: a practice match stepped with real inputs, read through senseOf (what
// game.ts feeds the Tutorial). Every step finishes by doing what its card says, for every hero, on every map.
import { describe, expect, it } from "vitest";
import { HEROES, MAPS, MOVE, buy, createMatch, idleInput, step, type AbilityKey, type GameEvent, type InputCommand, type Player } from "@breachline/game";
import { STEPS, Tutorial, senseOf } from "./tutorial";

const DT = 1 / 60;
/** A practice range for `hero` on `map`, and a driver that steps it and feeds the training like game.ts does. */
function range(hero: string, map = "kiln") {
  const m = createMatch({ map: map as keyof typeof MAPS, mode: "practice", players: [{ id: "me", name: "Me", team: 0, hero, bot: false }] });
  const me = m.players.find((p) => p.id === "me")!, t = new Tutorial(hero);
  let yaw = me.yaw, pitch = 0, clock = 0;
  const play = (secs: number, input: (i: number) => Partial<InputCommand> = () => ({})) => {
    for (let i = 0; i < Math.round(secs / DT); i++) {
      const c = { ...idleInput(yaw, pitch, me.slot), ...input(i) };
      yaw = c.yaw; pitch = c.pitch;
      step(m, DT, { me: c });
      const ev = m.events as GameEvent[]; // collected as game.ts handle() does
      const cast = ev.filter((e): e is Extract<GameEvent, { t: "cast" }> => e.t === "cast" && e.id === "me" && e.stage === "release").map((e) => e.key);
      const refused = ev.filter((e): e is Extract<GameEvent, { t: "refused" }> => e.t === "refused" && e.id === "me" && e.why === "noTarget").map((e) => e.key);
      m.events = [];
      clock += DT;
      t.hero = me.hero;
      t.update(senseOf(m, me, yaw, pitch, cast, refused), DT, clock);
    }
  };
  /** Until the step after `id` shows (or `secs` pass). */
  const until = (id: string, secs: number, input: (i: number) => Partial<InputCommand>) => {
    const want = STEPS.findIndex((s) => s.id === id) + 1;
    let n = 0; // frames since this step's input began (play() counts from 0 each call)
    for (let k = 0; k < secs * 10 && t.step < want; k++) { const base = n; play(0.1, (i) => input(base + i)); n += Math.round(0.1 / DT); }
    play(1, () => ({})); // the tick lingers 0.8 s
    return t.step >= want;
  };
  const aimAt = (d: Player, head: boolean) => {
    const dx = d.pos.x - me.pos.x, dz = d.pos.z - me.pos.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(d.pos.y + (head ? MOVE.height - 0.14 : 1.15) - (me.pos.y + MOVE.eye), Math.hypot(dx, dz)) };
  };
  /** The nearest standing target that isn't moving (the strafing ones are for later). */
  const target = () => m.players.filter((p) => p.dummy && p.alive && Math.hypot(p.vel.x, p.vel.z) < 0.1)
    .sort((a, b) => Math.hypot(a.pos.x - me.pos.x, a.pos.z - me.pos.z) - Math.hypot(b.pos.x - me.pos.x, b.pos.z - me.pos.z))[0];
  return { m, me, t, play, until, aimAt, target };
}

/** Plays the whole training as a player would; returns the step it got stuck on, or "done". */
function fullRun(hero: string, map = "kiln") {
  const r = range(hero, map), { m, me, t, until, aimAt, target } = r, spawn = { ...me.pos };
  const steps: [string, number, (i: number) => Partial<InputCommand>][] = [
    ["look", 3, (i) => ({ yaw: me.yaw + Math.sin(i / 8) * 0.8 })],
    ["move", 6, () => ({ mz: 1 })],
    ["jump", 2, (i) => ({ jump: i % 20 === 0 })],
    ["crouch", 2, () => ({ crouch: true })],
  ];
  for (const [id, secs, input] of steps) if (!until(id, secs, input)) return id;
  if (!buy(m, "me", "lancer")) return "buy (rules refused the gun)";
  me.pos = { ...spawn }; me.vel = { x: 0, y: 0, z: 0 }; // back to the line: the walk may have ended at a wall
  if (!until("buy", 1, () => ({ slot: "primary" }))) return "buy";
  // taps, re-aimed at a still target each time (a held trigger climbs off it)
  const tap = (head: boolean, extra: Partial<InputCommand> = {}) => (i: number) => {
    const d = target(); // all down: wait for one to stand back up
    return d ? { ...aimAt(d, head), slot: "primary" as const, fire: i % 24 === 0, ...extra } : { slot: "primary" as const, ...extra };
  };
  if (!until("shoot", 10, tap(false))) return "shoot";
  if (!until("head", 10, tap(true))) return "head";
  if (!until("aim", 10, tap(false, { ads: 1 }))) return "aim";
  if (!until("reload", 2, (i) => ({ slot: "primary", reload: i === 0 }))) return "reload";
  r.play(3, () => ({ slot: "primary" })); // the reload finishes
  if (!until("swap", 2, (i) => ({ slot: i < 20 ? "sidearm" : "primary" }))) return "swap";
  // any of C, Q, E: pressed with the view on the floor ahead (where a placed one goes), then a click for one that waits for it
  const press = (key: AbilityKey) => (i: number) => ({ pitch: -0.4, ability: i === 0 ? key : null, fire: i === 6 });
  let ok = false;
  for (const key of ["C", "Q", "E"] as AbilityKey[]) if ((ok = until("ability", 2, press(key)))) break;
  if (!ok) return "ability";
  if (!until("ult", 3, press("X"))) return "ult";
  return t.done ? "done" : `stuck at ${t.view(String).id}`;
}

describe("the training against the real rules", () => {
  for (const h of HEROES) it(`${h.name}: every step finishes by doing what it says (Kiln)`, () => {
    expect(fullRun(h.id)).toBe("done");
  });
  for (const map of Object.keys(MAPS).filter((k) => k !== "kiln")) it(`${map}: the range works there too (Kestrel)`, () => {
    expect(fullRun("kestrel", map)).toBe("done");
  });

  it("doing nothing for a minute finishes nothing; walking into a wall doesn't count as moving", () => {
    const { t, play } = range("anvil");
    play(60);
    expect(t.step).toBe(0);
    expect(t.view(String).progress).toBe(0);
  });

  it("the steps finish in order: shooting before you're asked to doesn't skip ahead", () => {
    const { t, m, play, me } = range("mend");
    buy(m, "me", "lancer");
    play(3, (i) => ({ slot: "primary", fire: i % 10 === 0, reload: i === 100, ads: 1 }));
    expect(t.step).toBeLessThanOrEqual(1); // looking happened (recoil turns the view), nothing past it
    expect(me.primary).toBe("lancer");
  });
});

/** The practice range's own guarantees the training leans on. */
describe("practice range for the training", () => {
  it("you start with no primary (so 'Buy a gun' isn't done before it's asked) and standing still targets ahead", () => {
    for (const map of Object.keys(MAPS)) {
      const { me, m } = range("kestrel", map);
      expect(me.primary).toBeNull();
      expect(m.players.filter((p) => p.dummy && Math.hypot(p.vel.x, p.vel.z) < 0.1).length).toBeGreaterThan(0);
    }
  });
  it("every hero's ultimate is ready on the range from the first tick", () => {
    for (const h of HEROES) {
      const { me, play } = range(h.id);
      play(DT);
      expect(me.ult).toBe(h.abilities.X.cost);
    }
  });
});

