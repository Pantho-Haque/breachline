import { existsSync, statSync } from "node:fs";
import { expect, it } from "vitest";
import { CAST, caption, filmAt, plan } from "./khocha";

it("every character has a voice file, four lines, and a video short enough to share", () => {
  for (const s of CAST) {
    const f = `public/taunts/${s.id}.mp3`, p = plan(s);
    expect(existsSync(f) && statSync(f).size, f).toBeGreaterThan(20_000);
    expect(s.cuts.length).toBe(4);
    s.cuts.slice(1).forEach(([at], i) => expect(at).toBeGreaterThan(s.cuts[i]![0] + s.cuts[i]![1])); // no line runs into the next
    expect(p.kill < p.replay && p.replay < p.kill2 && p.kill2 < p.card && p.card < p.total).toBe(true);
    expect(p.total, s.id).toBeLessThan(14.5);
    p.say.forEach((at, i) => expect(at + s.cuts[i]![1], `${s.id} line ${i} is finished before the next picture`).toBeLessThan([p.kill, p.replay, p.card, p.total][i]!));
  }
});
it("the film shows the kill at the kill, twice, and never asks for more than was filmed", () => {
  for (const s of CAST) for (const lead of [0.4, 3.2]) {
    const p = plan(s);
    expect(filmAt(p, p.kill, lead)).toBeCloseTo(0); expect(filmAt(p, p.kill2, lead)).toBeCloseTo(0);
    for (let t = 0; t < p.card; t += 0.05) { expect(filmAt(p, t, lead)).toBeGreaterThanOrEqual(-Math.max(lead, 1) - 1e-9); expect(filmAt(p, t, lead)).toBeLessThanOrEqual(0.501); }
  }
});
it("captions follow the voice through every phrase in order", () => {
  for (const s of CAST) {
    const p = plan(s), seen: string[] = [];
    for (let t = 0.1; t < p.total; t += 0.02) { const c = caption(s, p, t).text; if (seen.at(-1) !== c) seen.push(c); }
    expect(seen.join("|")).toBe(s.lines.join("|"));
  }
});
