// Menu music scheduling against a fake AudioContext and fake timers: gesture gating, start/stop, the lookahead
// scheduler after a sleep, fade out and back in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let started = 0, ctxs = 0, disconnects = 0;
const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
const node = <T extends object>(extra: T) => ({ connect: (n: unknown) => n, disconnect: () => { disconnects++; }, start: () => { started++; }, stop() {}, ...extra });
class FakeContext {
  state = "running"; currentTime = 0; sampleRate = 8000; destination = {};
  constructor() { ctxs++; }
  resume() { return Promise.resolve(); }
  createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  createGain() { return node({ gain: param() }); }
  createStereoPanner() { return node({ pan: param() }); }
  createOscillator() { return node({ frequency: param(), type: "sine" }); }
  createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param() }); }
  createBiquadFilter() { return node({ frequency: param(), Q: param(), type: "" }); }
  createAnalyser() { return node({ fftSize: 0, getFloatTimeDomainData() {} }); }
  createDynamicsCompressor() { return node({ threshold: param(), ratio: param() }); }
  createDelay() { return node({ delayTime: param() }); }
  decodeAudioData() { return Promise.reject(new Error("none")); }
}
const listeners = new Map<string, Set<() => void>>();
const g = globalThis as unknown as Record<string, unknown>;
let activated = false;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  started = 0; ctxs = 0; disconnects = 0; activated = false; listeners.clear();
  g.AudioContext = FakeContext;
  g.fetch = () => Promise.reject(new Error("offline"));
  g.addEventListener = (t: string, f: () => void) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t)!.add(f); };
  g.removeEventListener = (t: string, f: () => void) => { listeners.get(t)?.delete(f); };
  Object.defineProperty(globalThis, "navigator", { value: { get userActivation() { return { hasBeenActive: activated }; } }, configurable: true });
});
afterEach(() => { vi.useRealTimers(); delete g.addEventListener; delete g.removeEventListener; });

const gesture = (t = "pointerdown") => { activated = true; for (const f of [...(listeners.get(t) ?? [])]) f(); };
const load = async () => (await import("./music")).music as unknown as { want(v: number, on: boolean): void; fadeOut(s?: number): void; duck(d: boolean): void; playing: boolean; ctx: FakeContext | null };

describe("menu music", () => {
  it("waits for the first click or key without making an AudioContext, and only listens once", async () => {
    const music = await load();
    music.want(0.5, true); music.want(0.5, true); music.want(0.4, true);
    expect(ctxs).toBe(0);
    expect(listeners.get("pointerdown")?.size).toBe(1);
    expect(listeners.get("keydown")?.size).toBe(1);
    gesture();
    expect(music.playing).toBe(true);
    expect(ctxs).toBe(1);
    expect(listeners.get("pointerdown")?.size).toBe(0);
    expect(listeners.get("keydown")?.size).toBe(0);
  });

  it("turned off before any gesture: nothing starts on the next click", async () => {
    const music = await load();
    music.want(0.5, true);
    music.want(0.5, false);
    gesture("keydown");
    expect(music.playing).toBe(false);
    expect(ctxs).toBe(0);
  });

  it("schedules ~0.3 s ahead on a 25 ms tick, and a sleeping tab skips instead of bursting", async () => {
    activated = true;
    const music = await load();
    music.want(0.5, true);
    const ctx = music.ctx!;
    vi.advanceTimersByTime(25);
    const first = started;
    expect(first).toBeGreaterThan(0);
    // 10 s of tab sleep: the audio clock moved on, the interval didn't fire
    ctx.currentTime += 10;
    const before = started;
    vi.advanceTimersByTime(25);
    const steps = started - before;
    // at most the 16ths in 0.3 s (124 BPM: 0.121 s each → 3), times the voices one step can start (≤ ~8)
    expect(steps).toBeLessThanOrEqual(3 * 8);
  });

  it("fade out stops scheduling and unhooks the bus; coming back before the unhook keeps it hooked", async () => {
    activated = true;
    const music = await load();
    music.want(0.5, true);
    vi.advanceTimersByTime(100);
    music.fadeOut(1);
    expect(music.playing).toBe(false);
    const n = started;
    vi.advanceTimersByTime(200);
    expect(started).toBe(n); // nothing new scheduled
    music.want(0.5, true); // back to the menu inside the fade
    const d = disconnects;
    vi.advanceTimersByTime(2000);
    expect(music.playing).toBe(true);
    expect(disconnects).toBe(d); // the pending unhook saw the music running again
    music.fadeOut(0.2);
    vi.advanceTimersByTime(1000);
    expect(disconnects).toBe(d + 1);
  });

  it("fade out, then a fresh start, then another fade within the first fade's window: the first unhook doesn't cut the new music", async () => {
    activated = true;
    const music = await load();
    music.want(0.5, true);
    music.fadeOut(1); // unhook due at 1.4 s
    vi.advanceTimersByTime(300);
    music.want(0.5, true); // playing again
    vi.advanceTimersByTime(300);
    music.fadeOut(3); // a slow fade: its own unhook at 3.4 s
    const d = disconnects;
    vi.advanceTimersByTime(900); // t = 1.5 s: the first fade's timer fires while the second fade is still audible
    expect(disconnects, "music cut off mid-fade by an older fade's timer").toBe(d);
  });

  it("volume 0 with music on doesn't keep a scheduler running", async () => {
    activated = true;
    const music = await load();
    music.want(0, true);
    vi.advanceTimersByTime(500);
    expect(started).toBe(0);
  });
});
