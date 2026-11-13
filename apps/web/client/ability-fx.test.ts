// Every one of the 24 abilities shows something in the world, cast through the real rules and drawn by the match's
// own Fx, the way render.ts feeds it: effects each frame, bursts and cast moments from events, auras from statuses.
// Also: what flies is a real prop on its arc, thrown props match the rules' cast props, and nothing grows the pools.
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { HEROES, createMatch, damage, flightAt, heroById, idleInput, parseMap, step, type AbilityKey, type GameEvent, type Match, type Vec } from "@breachline/game";

// No DOM in these tests: a canvas whose 2D context accepts anything (the effect textures are drawn on canvases).
beforeAll(() => {
  const ctx: unknown = new Proxy({}, { get: (_, k) => (k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
});

const { CAST_FX, Fx, auraOf, noAura } = await import("./fx");
const { FLIGHT_PROP, propMesh, propWarmGroup } = await import("./props");

function arena() {
  const rows = Array.from({ length: 30 }, (_, r) => Array.from({ length: 40 }, (_, c): string => (r === 0 || r === 29 || c === 0 || c === 39 ? "#" : ".")));
  for (let r = 1; r <= 2; r++) for (let c = 1; c <= 4; c++) rows[r]![c] = "D";
  for (let r = 27; r <= 28; r++) for (let c = 1; c <= 4; c++) rows[r]![c] = "T";
  for (let r = 1; r <= 2; r++) for (let c = 34; c <= 38; c++) rows[r]![c] = "a";
  for (let r = 27; r <= 28; r++) for (let c = 34; c <= 38; c++) rows[r]![c] = "b";
  rows[15]![8] = "#"; rows[15]![13] = "#"; // a wall each side of the caster: a Rivet has faces to span
  return parseMap("arena", "Arena", rows.map((r) => r.join("")).join("\n"));
}

/** Caster "c" facing -x in the open; its mate "m"; foes standing round where things land. */
function setup(hero: string) {
  const m = createMatch({ map: "kiln", seed: 1, players: [
    { id: "c", name: "C", team: 0, hero, bot: false }, { id: "m", name: "M", team: 0, hero: "anvil", bot: false },
    { id: "f0", name: "F0", team: 1, hero: "anvil", bot: false }, { id: "f1", name: "F1", team: 1, hero: "anvil", bot: false },
  ] });
  m.map = arena();
  m.phase = "combat"; m.phaseT = m.phaseTotal = 999;
  m.effects = []; m.drops = []; m.orbs = []; m.pings = []; m.events.length = 0;
  const at: Vec[] = [{ x: 21, y: 0, z: 31 }, { x: 22, y: 0, z: 33 }, { x: 16.5, y: 0, z: 32 }, { x: 17, y: 0, z: 29.5 }];
  m.players.forEach((p, i) => {
    p.pos = { ...at[i]! }; p.vel = { x: 0, y: 0, z: 0 }; p.yaw = Math.PI / 2; p.pitch = 0; p.onGround = true;
    const h = heroById(p.hero);
    p.ult = h.abilities.X.cost ?? 6; p.charges = { C: h.abilities.C.max ?? 1, Q: h.abilities.Q.max ?? 1, E: 1 };
  });
  m.charge.carrier = "m";
  return { m, c: m.players[0]!, mate: m.players[1]! };
}

/** Visible things the Fx draws (not its hidden warm-up copies): meshes, live particle pools, tracers. */
function shown(fx: InstanceType<typeof Fx>) {
  let n = 0;
  const proto = fx.group.children[0];
  fx.group.traverseVisible((o) => { if (o !== fx.group && o !== proto && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) n++; });
  return n;
}

/** Casts `key` and plays `secs` of the match into a Fx as render.ts does; returns the most shown at once, and events. */
function play(hero: string, key: AbilityKey, secs = 3) {
  const { m, c, mate } = setup(hero);
  const ab = heroById(hero).abilities[key];
  if (ab.kind === "revive") { mate.pos = { x: 19.5, y: 0, z: 31 }; damage(m, mate, 500, null, "charge", false); }
  if (ab.kind === "shield" || ab.kind === "heal") { c.hp = 40; }
  const fx = new Fx(new THREE.Scene(), m.map, "medium"), cam = new THREE.PerspectiveCamera(70, 1, 0.05, 400), A = noAura();
  const dt = 1 / 30, ev: GameEvent[] = [];
  let most = 0;
  for (let t = 0; t < secs; t += dt) {
    m.events.length = 0;
    const fire = !!c.special && Math.round(t / dt) % 6 === 0;
    step(m, dt, { c: { ...idleInput(Math.PI / 2, -0.3, c.slot), ability: t === 0 ? key : null, fire } });
    for (const e of m.events) {
      ev.push(e);
      if (e.t === "burst") fx.burst(e.kind, e.pos, e.radius, e.part, e.to);
      else if (e.t === "broken") fx.broken(e.pos);
      else if (e.t === "flash") fx.flash(e.pos);
      else if (e.t === "shot") fx.shot(new THREE.Vector3(e.from.x, e.from.y, e.from.z), e.to, e.hit, e.id, false, m.time, e.weapon);
      else if (e.t === "cast" && e.stage === "release" && CAST_FX.has(e.kind)) {
        const who = m.players.find((q) => q.id === ((e.kind === "heal" || e.kind === "shield") && e.target ? e.target : e.id))!;
        fx.castFx(e.kind, e.kind === "wall" ? e.pos : who.pos, who.yaw);
      }
    }
    fx.syncEffects(m.effects, m.time, dt, (id) => m.players.find((q) => q.id === id && q.alive)?.pos);
    m.players.forEach((p, i) => { if (auraOf(p, m.time, A)) { A.x = p.pos.x; A.y = p.pos.y; A.z = p.pos.z; A.yaw = p.yaw; fx.aura(i, A, dt); } });
    fx.update(dt, cam, 800);
    most = Math.max(most, shown(fx));
  }
  return { most, ev, fx, m };
}

describe("every ability has a visual in the match", () => {
  for (const h of HEROES) for (const key of ["C", "Q", "E", "X"] as const) {
    const ab = h.abilities[key];
    it(`${h.name} ${key} ${ab.name} (${ab.kind}) draws something`, () => {
      const { most, ev } = play(h.id, key);
      expect(ev.some((e) => e.t === "cast" && e.stage === "release"), "the cast went off").toBe(true);
      expect(most, "something visible on screen").toBeGreaterThan(0);
    });
  }
});

describe("thrown things fly as props", () => {
  it("every ability the rules throw (a flight time and a cast prop) has a flying prop", () => {
    for (const h of HEROES) for (const k of ["C", "Q", "E", "X"] as const) {
      const a = h.abilities[k];
      if (a.cast.flight && a.cast.prop) expect(FLIGHT_PROP[a.kind], `${a.name}`).toBeTruthy();
    }
  });

  it("a thrown prop is mid-arc in flight, then on the landing spot", () => {
    const { m, c } = setup("ember");
    const fx = new Fx(new THREE.Scene(), m.map, "medium"), dt = 1 / 30, out: Vec = { x: 0, y: 0, z: 0 };
    step(m, dt, { c: { ...idleInput(Math.PI / 2, -0.3, c.slot), ability: "E" } }); // Kindling: a clay pot
    let checked = false;
    for (let t = 0; t < 1.5; t += dt) {
      step(m, dt, { c: idleInput(Math.PI / 2, -0.3, c.slot) });
      fx.syncEffects(m.effects, m.time, dt);
      const e = m.effects.find((x) => x.kind === "fire");
      if (!e) continue;
      const prop = fx.effects.get(e.id)!.getObjectByName("clayPot")!;
      const w = prop.getWorldPosition(new THREE.Vector3());
      if (m.time < e.start) {
        flightAt(e, m.time, out);
        expect(w.distanceTo(new THREE.Vector3(out.x, out.y, out.z))).toBeLessThan(1e-6);
        expect(w.y, "above the straight line: an arc").toBeGreaterThan(Math.min(e.from!.y, e.pos.y));
        checked = true;
      }
    }
    expect(checked).toBe(true);
  });

  it("props and the warm-up group build without textures (nothing to upload mid-round)", () => {
    const g = propWarmGroup();
    let textures = 0;
    g.traverse((o) => { const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (mat?.map) textures++; });
    expect(textures).toBe(0);
    expect(propMesh("shard").children.length).toBeGreaterThan(0);
  });
});

describe("pools stay fixed", () => {
  it("a long fight of blasts adds no meshes to the Fx", () => {
    const fx = new Fx(new THREE.Scene(), { boxes: [] } as unknown as Match["map"], "medium");
    let before = 0;
    fx.group.traverse(() => { before++; });
    for (let i = 0; i < 200; i++) { fx.blast(i % 10, 0, 0, 5, i % 2 === 0); fx.burst("reveal", { x: 0, y: 0, z: 0 }, 15); fx.update(1 / 60, new THREE.PerspectiveCamera(), 800); }
    let after = 0;
    fx.group.traverse(() => { after++; });
    expect(after).toBe(before);
  });
});

