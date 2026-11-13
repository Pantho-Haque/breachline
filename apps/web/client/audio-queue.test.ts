// The announcer queue beyond the happy path: browser-speech fallback, mute, voice off, dispose, a rebuilt context.
// A fake AudioContext logs when each oscillator / buffer source starts (audio-clock seconds); a fake speechSynthesis
// logs each utterance with the (fake-timer) wall clock.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sound, setMuted } from "./audio";

let osc: number[] = [], lines: { t: number; gain: number }[] = [], spoken: { text: string; at: number }[] = [], cancels = 0;
let lastGain = 1;
const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = <T extends object>(extra: T) => ({ connect: (n: unknown) => n, disconnect() {}, start() {}, stop() {}, ...extra });
class FakeContext {
  state = "running"; currentTime = 0; sampleRate = 8000; destination = {};
  resume() { return Promise.resolve(); }
  createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  createGain() {
    const g = node({ gain: { ...param(), set value(v: number) { lastGain = v; }, get value() { return lastGain; } } });
    return g;
  }
  createStereoPanner() { return node({ pan: param() }); }
  createOscillator() { return node({ frequency: param(), type: "sine", start: (t: number) => osc.push(t) }); }
  createBufferSource() {
    const src = node({ buffer: null as unknown, loop: false, playbackRate: param(), start: (t = 0) => { if (src.buffer && (src.buffer as { line?: boolean }).line) lines.push({ t, gain: lastGain }); } });
    return src;
  }
  createBiquadFilter() { return node({ frequency: param(), type: "" }); }
  decodeAudioData() { return Promise.reject(new Error("no audio files in tests")); }
}
const g = globalThis as unknown as Record<string, unknown>;
g.AudioContext = FakeContext;
g.fetch = () => Promise.reject(new Error("offline"));

type Priv = { ctx: FakeContext; lines: Map<string, { duration: number; line: true }> };
const priv = (s: Sound) => s as unknown as Priv;
const line = (duration: number) => ({ duration, line: true as const });
function sound(voice = true) {
  const s = new Sound(1, voice);
  s.unlock();
  priv(s).ctx.currentTime = 100;
  return s;
}

beforeEach(() => {
  osc = []; lines = []; spoken = []; cancels = 0;
  vi.useFakeTimers();
  g.speechSynthesis = { speak: (u: { text: string }) => spoken.push({ text: u.text, at: Date.now() }), cancel: () => cancels++, getVoices: () => [] };
  g.SpeechSynthesisUtterance = class { voice = null; rate = 1; pitch = 1; volume = 1; constructor(public text: string) {} };
});
afterEach(() => { vi.useRealTimers(); setMuted(false); delete g.speechSynthesis; delete g.SpeechSynthesisUtterance; });

describe("announcer queue", () => {
  it("recorded lines that land together never overlap, each a gap after the last", () => {
    const s = sound();
    for (const c of ["roundWon", "matchPoint", "swapped"]) priv(s).lines.set(c, line(1.2));
    s.cue("roundWon"); s.cue("matchPoint"); s.cue("swapped");
    expect(lines.map((l) => l.t)).toHaveLength(3);
    for (let i = 1; i < 3; i++) expect(lines[i]!.t - lines[i - 1]!.t).toBeGreaterThanOrEqual(1.2 + 0.2 - 1e-9);
  });

  it("a stinger never plays under the previous call's spoken line", () => {
    const s = sound();
    priv(s).lines.set("roundWon", line(1.5)); // longer than its sting
    s.cue("roundWon");
    const n = osc.length;
    s.cue("matchPoint");
    const next = Math.min(...osc.slice(n));
    expect(next).toBeGreaterThanOrEqual(100.05 + 1.5);
  });

  it("browser speech (a line not loaded yet) waits its turn behind a recorded line instead of talking over it", () => {
    const s = sound();
    priv(s).lines.set("roundWon", line(1.2)); // recorded; matchPoint still loading → speech fallback
    s.cue("roundWon");
    s.cue("matchPoint");
    expect(lines).toHaveLength(1);
    // the recorded "Round won" plays 100.05..101.25: "Match point" may be spoken from ~101.45 on, not now
    expect(spoken.map((x) => x.text)).not.toContain("Match point");
    vi.advanceTimersByTime(1600);
    expect(spoken.map((x) => x.text)).toContain("Match point");
  });

  it("two spoken (fallback) calls in a row: the second's sting doesn't start under the first's words", () => {
    const s = sound(); // nothing recorded: both speak
    s.cue("roundWon");
    const n = osc.length;
    s.cue("swapped");
    expect(spoken.map((x) => x.text)).toEqual(["Round won"]); // the second is not handed to the browser yet
    // "Round won" spoken at ~2.5 words/s is ~0.8 s: the next sting must not start before it is likely done
    expect(Math.min(...osc.slice(n))).toBeGreaterThanOrEqual(100.05 + 0.8);
  });

  it("objective sounds never wait in the queue", () => {
    const s = sound();
    priv(s).lines.set("roundWon", line(2));
    s.cue("roundWon");
    const n = osc.length;
    s.cue("plantTick1");
    expect(osc.slice(n)[0]).toBe(100);
  });

  it("voice off: stings still queue one after another, nothing is spoken", () => {
    const s = sound(false);
    priv(s).lines.set("roundWon", line(2));
    s.cue("roundWon");
    const n = osc.length;
    s.cue("defused");
    expect(lines).toHaveLength(0);
    expect(spoken).toHaveLength(0);
    expect(Math.min(...osc.slice(n))).toBeGreaterThan(100.05 + 0.5);
  });

  it("muted: no line, no speech, and the queue isn't left blocked when sound comes back", () => {
    const s = sound();
    priv(s).lines.set("roundWon", line(2.5));
    priv(s).lines.set("planted", line(1));
    setMuted(true);
    s.cue("roundWon");
    expect(lines).toHaveLength(0);
    expect(spoken).toHaveLength(0);
    setMuted(false);
    priv(s).ctx.currentTime = 101;
    s.cue("planted");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.t).toBeLessThan(101 + 1); // not held behind a 2.5 s line that never played
  });

  it("disposed: everything stops for good, including browser speech", () => {
    const s = sound();
    s.cue("roundWon");
    s.dispose();
    expect(cancels).toBe(1);
    const o = osc.length;
    s.cue("planted"); s.cue("plantTick1"); s.cue("defuseOn");
    vi.advanceTimersByTime(5000);
    expect(osc.length).toBe(o);
    expect(spoken.map((x) => x.text)).toEqual(["Round won"]);
  });

  it("a stale backlog is dropped, and a dropped call doesn't push the queue further out", () => {
    const s = sound();
    for (const c of ["roundWon", "matchPoint", "swapped", "attack"]) priv(s).lines.set(c, line(1.2));
    s.cue("roundWon"); s.cue("matchPoint"); s.cue("swapped"); // 100.05, 101.45, 102.85; free at 104.25
    s.cue("attack"); // would start at 104.25: > 3 s away, dropped
    expect(lines).toHaveLength(3);
    priv(s).ctx.currentTime = 101.7; // "attack" again: waits ≤ 3 s now
    s.cue("attack");
    expect(lines).toHaveLength(4);
    expect(lines[3]!.t).toBeCloseTo(lines[2]!.t + 1.2 + 0.2, 6);
  });

  it("a closed and rebuilt AudioContext (Safari after sleep) still announces", () => {
    const s = sound();
    for (const c of ["roundWon", "matchPoint", "swapped"]) priv(s).lines.set(c, line(1.3));
    s.cue("roundWon"); s.cue("matchPoint"); s.cue("swapped"); // the old context's queue runs to ~104.5
    priv(s).ctx.state = "closed";
    const n = osc.length;
    s.cue("planted"); // the new context's clock starts at 0
    expect(priv(s).ctx.currentTime).toBe(0);
    expect(osc.length).toBeGreaterThan(n);
  });
});
