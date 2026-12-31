import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

/** Sources started: the decoded file, or the synth's shared noise buffer / oscillators. */
async function setup(sfx: object, ok = true) {
  const played: unknown[] = [], file = { file: true };
  const p = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = (extra = {}) => ({ connect: (n: unknown) => n, disconnect() {}, start() {}, stop() {}, ...extra });
  vi.stubEnv("NEXT_PUBLIC_SFX", JSON.stringify(sfx));
  const fetched = vi.fn(async (url: string) => ({ ok: ok && url.startsWith("/sfx/"), status: 404, arrayBuffer: async () => new ArrayBuffer(1) }));
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("AudioContext", class {
    state = "running"; currentTime = 0; sampleRate = 100; destination = {};
    createBuffer = (_: number, n: number) => ({ getChannelData: () => new Float32Array(n) });
    createGain = () => node({ gain: p() });
    createStereoPanner = () => node({ pan: p() });
    createBiquadFilter = () => node({ frequency: p() });
    createOscillator = () => node({ frequency: p(), start: () => played.push("synth") });
    createBufferSource = () => { const s = { ...node({ playbackRate: p() }), buffer: null as unknown, start: () => played.push(s.buffer === file ? "file" : "synth") }; return s; };
    decodeAudioData = async () => file;
  });
  const { Sound } = await import("./audio"), s = new Sound(1, false);
  s.unlock();
  await new Promise((r) => setTimeout(r));
  return { s, played, sfx: () => fetched.mock.calls.map(([u]) => u).filter((u) => u.startsWith("/sfx/")).map((u) => u.split("?")[0]) };
}
const ear = { x: 0, y: 0, z: 0 };

it("plays the recorded take and nothing else", async () => {
  const { s, played, sfx } = await setup({ "gun/pip": 2, "step/concrete": 1, "ability/reveal": 1, "ui/click": 1 });
  expect(sfx()).toEqual(["/sfx/gun/pip-1.mp3", "/sfx/gun/pip-2.mp3", "/sfx/step/concrete-1.mp3", "/sfx/ability/reveal-1.mp3", "/sfx/ui/click-1.mp3"]);
  s.shot(ear, 0, null, "pip"); s.footstep(ear, 0, null); s.ability("reveal"); s.uiClick();
  expect(played).toEqual(["file", "file", "file", "file"]);
});

it("a weapon coming to hand has its own sound, and none without a recording", async () => {
  const { s, played } = await setup({ "draw/pip": 1 });
  s.draw("pip"); s.draw(null); s.draw("knife"); // the second cuts the first short; nothing recorded for the third: quiet
  expect(played).toEqual(["file"]);
});

it("synthesizes whatever has no recording, or one that failed to load", async () => {
  for (const { s, played } of [await setup({ "gun/pip": 1 }), (vi.resetModules(), await setup({ "gun/needle": 1, "ui/click": 1 }, false))]) {
    s.shot(ear, 0, null, "needle"); s.footstep(ear, 0, null); s.ability("reveal"); s.uiClick();
    expect(played.length).toBeGreaterThan(3);
    expect(played).not.toContain("file");
  }
});
