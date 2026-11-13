// Fuzz the room's input gate: whatever a client sends, parseInput hands the rules a well-formed, finite command,
// and a match driven by those commands never ends up with a non-finite or out-of-map player.
import { describe, expect, it } from "vitest";
import { BotController, MAPS, createMatch, step, type InputCommand } from "@breachline/game";
import { parseInput } from "../src/match-room";

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const JUNK: unknown[] = [{ x: 30, z: 40 }, { x: "1", z: NaN }, NaN, Infinity, -Infinity, 1e308, -1e308, -0, 0.5, 2.5, 7, -1, 1, 3, 99, 1.5, "1", "", "primary", "knife", "X", "C", null, undefined, true, false, [], [1], {}, { valueOf: () => 1 }];
const FIELDS = ["mx", "mz", "yaw", "pitch", "jump", "crouch", "walk", "fire", "reload", "use", "slot", "ability", "ads", "ping", "drop", "dropCharge", "call", "mark", "turn", "reset", "__proto__", "constructor"];

function garbage(r: () => number): unknown {
  const roll = r();
  if (roll < 0.05) return JUNK[Math.floor(r() * JUNK.length)];
  const o: Record<string, unknown> = {};
  for (const f of FIELDS) if (r() < 0.7) o[f] = JUNK[Math.floor(r() * JUNK.length)];
  // what arrives over the wire is JSON: NaN and Infinity become null, own "__proto__" keys survive
  return roll < 0.5 ? JSON.parse(JSON.stringify(o)) : o;
}

function wellFormed(c: InputCommand): string[] {
  const bad: string[] = [];
  const fin = (k: keyof InputCommand, lo: number, hi: number) => { const v = c[k] as number; if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) bad.push(`${k}=${String(v)}`); };
  fin("mx", -1, 1); fin("mz", -1, 1); fin("yaw", -1e4, 1e4); fin("pitch", -1.45, 1.45); fin("ads", 0, 2);
  if (!Number.isInteger(c.ads)) bad.push(`ads=${c.ads}`);
  for (const k of ["jump", "crouch", "walk", "fire", "reload", "use", "ping", "drop", "dropCharge"] as const) if (typeof c[k] !== "boolean") bad.push(`${k}=${String(c[k])}`);
  if (!["primary", "sidearm", "knife"].includes(c.slot)) bad.push(`slot=${String(c.slot)}`);
  if (c.ability !== null && !["C", "Q", "E", "X"].includes(c.ability)) bad.push(`ability=${String(c.ability)}`);
  if (c.call !== undefined && !Number.isInteger(c.call)) bad.push(`call=${String(c.call)}`);
  if (c.turn !== undefined && !(Number.isInteger(c.turn) && c.turn >= 0 && c.turn <= 3)) bad.push(`turn=${String(c.turn)}`);
  if (c.mark !== undefined && !(Number.isFinite(c.mark.x) && Number.isFinite(c.mark.z))) bad.push(`mark=${JSON.stringify(c.mark)}`);
  return bad;
}

describe("parseInput fuzz", () => {
  it("keeps a Forge Wall's quarter turns (0..3), drops anything else", () => {
    expect(parseInput({ ability: "E", turn: 1 })?.turn).toBe(1);
    expect(parseInput({ ability: "E", turn: 7 })?.turn).toBe(3);
    expect(parseInput({ ability: "E", turn: "1" })?.turn).toBeUndefined();
  });

  it("turns any message into a well-formed, finite command (or null)", () => {
    const r = rng(7);
    for (let i = 0; i < 5000; i++) {
      const x = garbage(r);
      const c = parseInput(x);
      if (c === null) { expect(x === null || typeof x !== "object").toBe(true); continue; }
      expect(wellFormed(c), JSON.stringify(x)).toEqual([]);
    }
  });

  it("a match fed only parsed garbage keeps every player finite and on the map", () => {
    const r = rng(11);
    for (const map of Object.keys(MAPS) as (keyof typeof MAPS)[]) {
      const m = createMatch({ map, seed: 3, players: [0, 1, 2, 3, 4, 5].map((i) => ({ id: `p${i}`, name: `P${i}`, team: (i < 3 ? 0 : 1) as 0 | 1, hero: ["kestrel", "anvil", "murk", "ember", "lumen", "mend"][i]!, bot: i > 1 })) });
      const bots = new BotController("hard", 3);
      for (let t = 0; t < 60; t += 1 / 30) {
        const inputs = bots.think(m, 1 / 30);
        for (const id of ["p0", "p1"]) { const c = parseInput(garbage(r)); if (c) inputs[id] = c; }
        step(m, 1 / 30, inputs);
        m.events.length = 0;
        for (const p of m.players) {
          expect(Number.isFinite(p.pos.x + p.pos.y + p.pos.z + p.yaw + p.pitch + p.vel.x + p.vel.y + p.vel.z), `${map} ${p.id}`).toBe(true);
          expect(p.pos.x >= 0 && p.pos.z >= 0 && p.pos.x <= m.map.size.x && p.pos.z <= m.map.size.z && p.pos.y >= 0, `${map} ${p.id} on the map`).toBe(true);
        }
      }
    }
  }, 60_000);
});
