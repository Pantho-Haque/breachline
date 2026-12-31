// Recorded takes from public/sfx where there is one (tools/sfx), else small synthesized sounds: shots, hits, the Charge, abilities. Panned and faded by distance.
// Also the menu UI blips and the round announcer (tones + optional browser speech, in our own words).
import { pub } from "../lib/pub";
import { HEROES, MODES, TIMINGS, freeMode, hasCharge, sideOf, type AbilityKind, type GameEvent, type Match, type Team, type Vec } from "@tokkor/game";
import { load } from "../lib/storage";

/** The one master mute (the menu's Sound on/off switch, saved as settings.menuSound): menu blips and every match sound. */
let muted = typeof window !== "undefined" && !load("settings").menuSound;
export function setMuted(m: boolean) { muted = m; }

let shared: AudioContext | null = null;
/** One AudioContext for the whole tab (menu music, UI, the match). Null where Web Audio is missing. */
export function audioContext() {
  // A tab restored from the back/forward cache, or woken after sleep, can come back "interrupted" (Safari) or
  // "closed": resume anything that isn't running, and start over if the browser closed it.
  if (shared?.state === "closed") shared = null;
  if (!shared) { try { shared = new AudioContext(); } catch { return null; } }
  if (shared.state !== "running") shared.resume().catch(() => { /* needs a user gesture: the next click retries */ });
  return shared;
}
/** The tab's AudioContext if one was made already (creating one before a user gesture logs a warning). */
export const existingAudioContext = () => shared;

/** Takes per recorded sound, "gun/pip" → 3 (next.config.ts lists public/sfx). A sound without one is synthesized. */
const TAKES: Record<string, number> = JSON.parse(process.env.NEXT_PUBLIC_SFX || "{}");
/** How loud each group's files play: they all peak at -3 dB, so this is the knob that sits them in the mix. */
const SFX_GAIN = { gun: 0.9, step: 0.5, ability: 0.25, ui: 0.14, draw: 0.3 };
const takes = new Map<string, AudioBuffer[]>();
let takesAsked = false;
function loadTakes(ctx: AudioContext) {
  if (takesAsked) return;
  takesAsked = true;
  for (const [key, n] of Object.entries(TAKES)) for (let i = 1; i <= n; i++) {
    fetch(pub(`/sfx/${key}-${i}.mp3`))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => { takes.set(key, [...(takes.get(key) ?? []), buf]); }, () => { /* not there: synthesized */ });
  }
}

/**
 * Per-gun voice. freq/gain/decay: the main bang (lowpassed noise). crack: the supersonic snap (close only).
 * thump: [start Hz, end Hz, seconds, gain] of the low punch. tail: echo length. bolt: cycling clicks after the shot.
 */
interface Voice { freq: number; gain: number; decay: number; crack: number; thump: [number, number, number, number]; tail: number; bolt?: boolean }
const GUN_VOICES: Record<string, Voice> = {
  pip: { freq: 2600, gain: 0.45, decay: 0.09, crack: 0.15, thump: [220, 90, 0.05, 0.25], tail: 0.15 },
  needle: { freq: 1500, gain: 0.6, decay: 0.2, crack: 0.35, thump: [160, 50, 0.12, 0.5], tail: 0.4 },
  hornet: { freq: 3000, gain: 0.35, decay: 0.06, crack: 0.1, thump: [260, 120, 0.04, 0.2], tail: 0.1 },
  wasp: { freq: 1100, gain: 0.34, decay: 0.06, crack: 0.04, thump: [200, 90, 0.04, 0.2], tail: 0.06 }, // suppressed: a muffled cough
  brute: { freq: 900, gain: 0.75, decay: 0.32, crack: 0.2, thump: [110, 40, 0.18, 0.7], tail: 0.6 },
  ranger: { freq: 1900, gain: 0.5, decay: 0.11, crack: 0.3, thump: [180, 70, 0.07, 0.35], tail: 0.25 },
  lancer: { freq: 1700, gain: 0.52, decay: 0.12, crack: 0.32, thump: [170, 60, 0.08, 0.4], tail: 0.3 },
  halberd: { freq: 1000, gain: 0.44, decay: 0.08, crack: 0.12, thump: [170, 65, 0.06, 0.32], tail: 0.12 }, // suppressed: the supersonic crack stays, quieter
  kite: { freq: 1400, gain: 0.6, decay: 0.2, crack: 0.5, thump: [150, 50, 0.12, 0.5], tail: 0.6, bolt: true },
  longbow: { freq: 1000, gain: 0.8, decay: 0.3, crack: 0.7, thump: [120, 35, 0.2, 0.75], tail: 1.0, bolt: true },
  gale: { freq: 1500, gain: 0.5, decay: 0.1, crack: 0.25, thump: [150, 60, 0.07, 0.4], tail: 0.25 },
  mauler: { freq: 1200, gain: 0.55, decay: 0.14, crack: 0.3, thump: [130, 45, 0.1, 0.5], tail: 0.3 },
};

export class Sound {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  /** Everything this Sound plays goes through here: dispose() unhooks it, which silences already-scheduled sounds too. */
  private bus: GainNode | null = null;
  private busLevel = 1;
  private disposed = false;
  /** Test hook: called with every announcer cue. */
  onCue?: (c: Cue | Sfx) => void;
  constructor(public volume: number, public voice = true) {}

  /**
   * Call from a click or key press. Browsers keep audio muted until a user gesture starts it, and the first
   * sound usually plays later (a bot's shot), outside any gesture, so it would stay muted.
   */
  unlock() { this.ready(); }

  /** Leaving the match: silence everything now (queued lines, the plant beep, the defuse hiss, browser speech) and for good. */
  dispose() {
    this.hiss(false);
    try { this.townSrc?.stop(); } catch { /* already stopped */ }
    this.disposed = true;
    this.bus?.disconnect();
    this.bus = null;
    this.cancelSpeech();
  }

  /** Spoken (fallback) lines waiting their turn in the queue: setTimeout ids, cleared on dispose or a rebuilt context. */
  private speechTimers: ReturnType<typeof setTimeout>[] = [];
  private cancelSpeech() {
    for (const id of this.speechTimers) clearTimeout(id);
    this.speechTimers.length = 0;
    globalThis.speechSynthesis?.cancel();
  }

  private ready() {
    if (this.disposed) return null;
    if (this.ctx?.state === "closed") { // rebuilt below on the new context, whose clock starts over at 0
      this.ctx = null; this.bus = null; this.hissSrc = null; this.town = null; this.lines.clear();
      this.voiceFreeAt = this.heroUntil = 0; this.lastKillLine = -99;
      this.cancelSpeech();
    }
    if (!this.ctx) {
      try {
        this.ctx = audioContext();
        if (!this.ctx) return null;
        const len = this.ctx.sampleRate * 2; // long enough for the longest tail at a slowed playback rate
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        // Each wave type's table is built the first time an oscillator takes it (~1-2 ms each): do it here, during
        // loading, not in the first announcer cue (that cost a 5-10 ms rule step). Never started, so silent.
        for (const type of ["sine", "square", "sawtooth", "triangle"] as const) this.ctx.createOscillator().type = type;
        this.loadLines(this.ctx);
        loadTakes(this.ctx);
      } catch { return null; }
    }
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => { /* needs a user gesture: the next click retries */ });
    if (!this.bus) { this.bus = this.ctx.createGain(); this.bus.connect(this.ctx.destination); this.busLevel = 1; }
    if (this.busLevel !== (muted ? 0 : 1)) this.bus.gain.value = this.busLevel = muted ? 0 : 1;
    return this.ctx;
  }

  private out(ctx: AudioContext, gain: number, pan: number) {
    const g = ctx.createGain();
    g.gain.value = gain * this.volume;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.bus ?? ctx.destination);
    return g;
  }

  /** Gain + pan for a sound at `at` heard from `ear` looking along yaw. */
  private place(ear: Vec, yaw: number, at: Vec | null, range = 70) {
    if (!at) return { gain: 1, pan: 0 };
    const dx = at.x - ear.x, dz = at.z - ear.z, dist = Math.hypot(dx, dz);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    return { gain: Math.max(0, 1 - dist / range) ** 1.5, pan: dist > 0.5 ? (dx * rx + dz * rz) / dist : 0 };
  }

  /** One filtered noise burst into `bus`: the building block of every gun voice. */
  private burst(ctx: AudioContext, bus: AudioNode, t: number, type: BiquadFilterType, freq: number, gain: number, decay: number, rate: number, sweepTo?: number) {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    src.connect(f).connect(g).connect(bus);
    src.start(t, Math.random() * 0.4);
    src.stop(t + decay + 0.02);
  }

  /** Plays a random recorded take into `bus`; null when there is none (yet), and the caller synthesizes it. */
  private take(ctx: AudioContext, bus: AudioNode, key: `${keyof typeof SFX_GAIN}/${string}`, t: number, rate = 1) {
    const list = takes.get(key);
    if (!list) return null;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = list[Math.floor(Math.random() * list.length)]!;
    src.playbackRate.value = rate;
    g.gain.value = SFX_GAIN[key.split("/")[0] as keyof typeof SFX_GAIN];
    src.connect(g).connect(bus);
    src.start(t);
    return { src, gain: g.gain };
  }

  private drawn: { src: AudioBufferSourceNode; gain: AudioParam } | null = null;
  /** The weapon comes to your hand, with its own sound; null, or another one: the last is cut short, softly. */
  draw(weapon: string | null) {
    const ctx = this.ready();
    if (!ctx) return;
    if (this.drawn) { this.drawn.gain.setTargetAtTime(0, ctx.currentTime, 0.02); this.drawn.src.stop(ctx.currentTime + 0.12); }
    this.drawn = weapon ? this.take(ctx, this.out(ctx, 1, 0), `draw/${weapon}`, ctx.currentTime) : null;
  }

  /** A gunshot voiced for that weapon; far shots arrive late (speed of sound) and duller. */
  shot(ear: Vec, yaw: number, at: Vec | null, weapon: string) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const { gain, pan } = this.place(ear, yaw, at);
    if (gain < 0.02) return;
    const dist = at ? Math.hypot(at.x - ear.x, at.z - ear.z) : 0, far = Math.min(1, dist / 70);
    const t = ctx.currentTime + dist / 343;
    const v = GUN_VOICES[weapon] ?? GUN_VOICES.pip!;
    const rate = 0.94 + Math.random() * 0.12; // no two shots identical
    const bus = this.out(ctx, gain, pan);
    if (takes.has(`gun/${weapon}`)) {
      const air = ctx.createBiquadFilter(); // distance dulls it
      air.type = "lowpass"; air.frequency.value = 20000 * (1 - far) ** 2 + 900;
      air.connect(bus);
      this.take(ctx, air, `gun/${weapon}`, t, rate);
      return;
    }
    if (weapon === "knife") return this.burst(ctx, bus, t, "bandpass", 700, 0.35, 0.16, rate, 2600);
    if (weapon === "talons") { // a thrown blade: a whip of air and a steel shing, no gunshot
      this.burst(ctx, bus, t, "bandpass", 1400, 0.4, 0.14, rate, 4200);
      this.sweep(ctx, bus, t + 0.01, "triangle", 3800 * rate, 2900 * rate, 0.22, 0.09, 0.22, false);
      this.sweep(ctx, bus, t + 0.01, "sine", 5200 * rate, 5000 * rate, 0.16, 0.05, 0.16, false);
      return;
    }
    if (far < 0.5) this.burst(ctx, bus, t, "highpass", 3500, v.crack * (1 - far * 2), 0.03, rate);
    this.burst(ctx, bus, t, "lowpass", v.freq * (1 - far * 0.7) * rate, v.gain, v.decay, rate);
    this.burst(ctx, bus, t + 0.02, "lowpass", 500, v.gain * 0.3 * (0.6 + far), v.tail, rate * 0.7);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.setValueAtTime(v.thump[0] * rate, t);
    o.frequency.exponentialRampToValueAtTime(v.thump[1], t + v.thump[2]);
    og.gain.setValueAtTime(v.thump[3] * (1 - far * 0.5), t);
    og.gain.exponentialRampToValueAtTime(0.001, t + v.thump[2]);
    o.connect(og).connect(bus);
    o.start(t);
    o.stop(t + v.thump[2] + 0.02);
    if (v.bolt && !at) { this.burst(ctx, bus, t + 0.45, "bandpass", 2400, 0.12, 0.05, 1); this.burst(ctx, bus, t + 0.62, "bandpass", 1800, 0.12, 0.05, 1); }
  }

  tone(freq: number, dur: number, gain = 0.25, type: OscillatorType = "sine") {
    const ctx = this.ready();
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = this.out(ctx, gain, 0);
    const t = ctx.currentTime;
    g.gain.setValueAtTime(gain * this.volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    o.start(t);
    o.stop(t + dur);
  }

  /** A boot on concrete: a soft low thud plus grit. Audible to about 30 m; your own are quieter. */
  footstep(ear: Vec, yaw: number, at: Vec | null) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const { gain, pan } = this.place(ear, yaw, at, 30);
    if (gain < 0.02) return;
    const t = ctx.currentTime, rate = 0.85 + Math.random() * 0.3;
    if (at && this.town) { // somebody walks: the town goes silent at once, and comes back slowly
      const g = this.town.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(0, t, 0.015);
      g.setTargetAtTime(this.volume, t + 2.5, 0.8);
    }
    const bus = this.out(ctx, (at ? 0.9 : 0.35) * gain, pan);
    if (this.take(ctx, bus, "step/concrete", t, 0.95 + Math.random() * 0.1)) return;
    this.burst(ctx, bus, t, "lowpass", 260 * rate, 0.9, 0.07, rate);
    this.burst(ctx, bus, t + 0.01, "bandpass", 1800 * rate, 0.25, 0.04, rate);
  }

  /** The street outside a Dhaka map: a far hum, now and then a horn or a rickshaw's bell. Far below a footstep even
   *  at the end of its reach, and off while anybody else can be heard walking. Called every frame. */
  private town: GainNode | null = null;
  private townSrc: AudioBufferSourceNode | null = null;
  private hornAt = 0;
  street(ear: Vec, yaw: number) {
    const ctx = this.volume > 0 ? this.ready() : null;
    if (!ctx || !this.noise || ctx.state !== "running") return;
    const t = ctx.currentTime;
    if (!this.town) {
      this.town = ctx.createGain();
      this.town.gain.value = this.volume;
      this.town.connect(this.bus ?? ctx.destination);
      const src = (this.townSrc = ctx.createBufferSource()), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.5;
      f.type = "lowpass"; f.frequency.value = 160; g.gain.value = 0.012;
      src.connect(f).connect(g).connect(this.town);
      src.start();
      this.hornAt = t + 4;
    }
    if (t < this.hornAt) return;
    this.hornAt = t + 5 + Math.random() * 9;
    const at = { x: 30 + Math.random() * 100, y: 0, z: Math.random() < 0.5 ? -9 : 126 }, { gain, pan } = this.place(ear, yaw, at, 140);
    const p = ctx.createStereoPanner(), g = ctx.createGain(), bell = Math.random() < 0.45;
    p.pan.value = Math.max(-1, Math.min(1, pan)); g.gain.value = gain * 0.02;
    g.connect(p).connect(this.town);
    if (bell) for (let i = 0; i < 3; i++) this.sweep(ctx, g, t + i * 0.13, "sine", 2300, 2280, 0.1, 0.6, 0.18);
    else for (const f of [392, 494]) this.sweep(ctx, g, t, "triangle", f, f * 0.98, 0.2, 0.6, 0.28);
  }

  /** Reload handling (reload.ts cues): a magazine unlatched ("out"), seated ("in"), a shell or round pressed in,
   * the action racked. Metal clicks over a short thunk; audible to about 25 m. */
  reload(ear: Vec, yaw: number, at: Vec | null, cue: "out" | "in" | "rack" | "shell") {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const { gain, pan } = this.place(ear, yaw, at, 25);
    if (gain < 0.02) return;
    const t = ctx.currentTime, rate = 0.92 + Math.random() * 0.16, bus = this.out(ctx, (at ? 0.8 : 0.45) * gain, pan);
    if (cue === "out") { this.burst(ctx, bus, t, "bandpass", 2600 * rate, 0.35, 0.03, rate); this.burst(ctx, bus, t + 0.03, "lowpass", 700, 0.3, 0.08, rate); }
    else if (cue === "in") { this.burst(ctx, bus, t, "lowpass", 380 * rate, 0.8, 0.07, rate); this.burst(ctx, bus, t + 0.005, "bandpass", 3200 * rate, 0.45, 0.025, rate); }
    else if (cue === "shell") { this.burst(ctx, bus, t, "bandpass", 1500 * rate, 0.4, 0.05, rate); this.burst(ctx, bus, t + 0.04, "bandpass", 3000 * rate, 0.2, 0.02, rate); }
    else { this.burst(ctx, bus, t, "bandpass", 2200 * rate, 0.45, 0.04, rate); this.burst(ctx, bus, t + 0.07, "bandpass", 1600 * rate, 0.5, 0.05, rate, 900); }
  }

  /** A gun hits the floor: a dull knock and the rattle of its bounce. */
  gunFalls(ear: Vec, yaw: number, at: Vec) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const { gain, pan } = this.place(ear, yaw, at, 25);
    if (gain < 0.02) return;
    const t = ctx.currentTime, rate = 0.9 + Math.random() * 0.2, bus = this.out(ctx, 0.8 * gain, pan);
    for (const [d, g] of [[0, 1], [0.24, 0.45]] as const) { this.burst(ctx, bus, t + d, "lowpass", 320 * rate, 0.8 * g, 0.08, rate); this.burst(ctx, bus, t + d + 0.004, "bandpass", 2400 * rate, 0.4 * g, 0.05, rate, 1400); }
  }

  /** Team ping: two rising notes; an enemy callout is lower and sharper. */
  ping(enemy: boolean) {
    const base = enemy ? 520 : 880;
    this.tone(base, 0.09, 0.16, enemy ? "square" : "sine");
    setTimeout(() => this.tone(base * 1.5, 0.12, 0.16, enemy ? "square" : "sine"), 90);
  }
  pickup() { this.tone(300, 0.05, 0.18, "square"); setTimeout(() => this.tone(220, 0.06, 0.15, "square"), 50); }

  hit(head: boolean) { this.tone(head ? 1800 : 1100, 0.06, 0.18, "square"); }
  /** Kill confirm: each kill in a streak rises a step; a headshot adds a bright top note. */
  kill(n = 1, head = false) {
    const k = 2 ** ((Math.min(Math.max(1, n), 5) - 1) / 4); // a minor third per kill: 2^(3/12) ≈ 1.19, capped at the 5th
    this.tone(660 * k, 0.08, 0.2); setTimeout(() => this.tone(990 * k, 0.12, 0.2), 70);
    if (head) setTimeout(() => this.tone(1980 * k, 0.1, 0.12), 120);
  }
  /** Your ultimate just filled: a short rising triad. */
  ultReady() { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.14, 0.16, "triangle"), i * 90)); }
  /** The planted Charge's beep; a two-tone alarm in its last 10 s; in its last FUSE_WHINE s one rising whine instead (the tell to stop defusing). */
  beep(phaseT?: number) {
    if (phaseT !== undefined && phaseT <= FUSE_WHINE) { if (!this.whined) { this.whined = true; this.whine(phaseT); } return; }
    this.whined = false;
    if (phaseT !== undefined && phaseT < 10) this.notes(ALARM); else this.tone(1400, 0.07, 0.15, "square");
  }
  private whined = false;
  private whineOut: GainNode | null = null;
  /** The charge-up: a beating saw + sine pair climbing to a shriek over the `dur` s left on the fuse. */
  private whine(dur: number) {
    const ctx = this.ready();
    if (!ctx || this.volume <= 0) return;
    const t = ctx.currentTime, g = (this.whineOut = this.out(ctx, 1, 0));
    g.gain.setValueAtTime(0.03 * this.volume, t);
    g.gain.exponentialRampToValueAtTime(0.2 * this.volume, t + dur);
    this.sweep(ctx, g, t, "sawtooth", 330, 2400, dur, 0.5, dur);
    this.sweep(ctx, g, t, "sine", 667, 4900, dur, 0.6, dur);
  }

  /** One oscillator gliding f0 → f1 over `glide` s, gain `gain` decaying over `dur` s (held flat when glide = dur: the whine). */
  private sweep(ctx: AudioContext, bus: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, glide: number, gain: number, dur: number, hold = glide === dur) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + glide);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    if (!hold) g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  /** The Charge locking down: a heavy clunk, two latch clicks (the legs), a short power-up chirp. Heard to ~40 m. */
  armed(ear: Vec, yaw: number, at: Vec | null) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const { gain, pan } = this.place(ear, yaw, at, 40);
    const t = ctx.currentTime, bus = this.out(ctx, Math.max(0.3, gain), pan);
    this.burst(ctx, bus, t, "lowpass", 380, 0.9, 0.14, 0.8);
    this.sweep(ctx, bus, t, "sine", 150, 45, 0.16, 0.75, 0.2);
    this.burst(ctx, bus, t + 0.004, "bandpass", 2600, 0.4, 0.03, 1);
    this.burst(ctx, bus, t + 0.1, "bandpass", 3300, 0.3, 0.025, 1.2);
    this.sweep(ctx, bus, t + 0.16, "triangle", 260, 1050, 0.22, 0.09, 0.3);
  }
  /**
   * An ability's moment out in the world, heard from where it happens (far ones late, quieter, duller): a thrown
   * thing landing, an effect going off (a blast, a ping, a beam, a wire snapping, a whirlpool taking hold), a device
   * shot out. `part` > 0: Cinder Cluster's small bomblets.
   */
  abilityAt(stage: "land" | "burst" | "broken", kind: AbilityKind, ear: Vec, yaw: number, at: Vec | null, part = 0) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const big = stage === "burst" && (kind === "cluster" || kind === "lance" || kind === "detain");
    const { gain, pan } = this.place(ear, yaw, at, big ? 90 : 45);
    if (gain < 0.02) return;
    const dist = at ? Math.hypot(at.x - ear.x, at.z - ear.z) : 0, t = ctx.currentTime + dist / 343, r = 0.94 + Math.random() * 0.12;
    const bus = this.out(ctx, gain, pan), B = (type: BiquadFilterType, f: number, g: number, d: number, at2 = 0, to?: number) => this.burst(ctx, bus, t + at2, type, f * r, g, d, r, to);
    const S = (type: OscillatorType, f0: number, f1: number, g: number, d: number, at2 = 0) => this.sweep(ctx, bus, t + at2, type, f0 * r, f1 * r, d, g, d, false);
    if (stage === "broken") { B("bandpass", 3200, 0.5, 0.06); B("highpass", 4500, 0.3, 0.15, 0.02); B("lowpass", 600, 0.35, 0.12); return; }
    if (stage === "land") {
      B("lowpass", 320, 0.5, 0.08); // the thud of anything landing
      switch (kind) {
        case "fire": B("bandpass", 2800, 0.55, 0.05); B("bandpass", 3600, 0.4, 0.04, 0.03); B("lowpass", 900, 0.5, 0.6, 0.04, 2400); break; // pot smashes, oil catches
        case "slow": B("highpass", 1800, 0.45, 0.35, 0, 600); S("sine", 900, 300, 0.08, 0.25); break; // a splash of rain
        case "thorns": B("bandpass", 1400, 0.35, 0.25, 0.02, 3000); B("bandpass", 900, 0.3, 0.3, 0.08); break; // vines crunching up
        case "detain": S("sine", 110, 40, 0.6, 0.45); B("bandpass", 1900, 0.35, 0.5, 0.01); break; // a heavy anvil clang
        case "turret": case "cluster": case "reveal": B("bandpass", 3600, 0.35, 0.04); B("bandpass", 2400, 0.25, 0.05, 0.05); break; // metal clank
        case "pull": S("sine", 300, 120, 0.15, 0.2); break; // a bloop
        default: break;
      }
      return;
    }
    switch (kind) {
      case "cluster": // a crump; the bomblets pop smaller
        if (part) { B("highpass", 3000, 0.35, 0.03); B("lowpass", 500, 0.7, 0.25); S("sine", 140, 50, 0.3, 0.2); }
        else { B("highpass", 2800, 0.6, 0.05); B("lowpass", 260, 1, 0.9); B("lowpass", 900, 0.5, 0.35, 0.02); S("sine", 120, 35, 0.7, 0.6); }
        break;
      case "pull": S("sine", 70, 48, 0.5, 1.2); B("bandpass", 400, 0.35, 1.1, 0, 1800); break; // a deep thrum and the water turning
      case "concuss": B("lowpass", 380, 0.9, 0.5); S("sine", 1400, 500, 0.12, 0.6, 0.02); B("highpass", 3200, 0.3, 0.06); break; // a whump and a ringing
      case "reveal": S("sine", 1250, 1250, 0.13, 0.45); S("sine", 1250, 1250, 0.05, 0.4, 0.32); break; // sonar ping and its echo
      case "lance": B("highpass", 2500, 0.8, 0.06); B("lowpass", 300, 1, 0.7); S("sawtooth", 260, 70, 0.18, 0.5); break; // a cannon crack
      case "moth": S("triangle", 1320, 1320, 0.1, 0.25); S("triangle", 1760, 1760, 0.08, 0.35, 0.08); break; // a chime: Exposed
      case "turret": // armed: a ka-chunk and a rising whirr; a lock-on: two quick beeps
        if (part === 1) { B("bandpass", 900, 0.6, 0.08); B("bandpass", 2400, 0.4, 0.05, 0.09); S("sawtooth", 180, 520, 0.05, 0.35, 0.12); }
        else { S("square", 1900, 1900, 0.05, 0.05); S("square", 1900, 1900, 0.05, 0.05, 0.09); }
        break;
      case "trap": B("bandpass", 2100, 0.6, 0.12); B("lowpass", 300, 0.5, 0.15, 0.01); S("square", 900, 600, 0.05, 0.12, 0.02); break; // the wire snaps tight
      case "detain": S("square", 880, 880, 0.08, 0.18); S("square", 660, 660, 0.08, 0.18, 0.2); B("lowpass", 220, 0.9, 0.8); break; // alarm, then the slam
      case "shift": B("lowpass", 300, 0.6, 0.7, 0, 1400); B("highpass", 2000, 0.3, 0.4, 0.1); break; // surfacing from water
      case "revive": for (const [i, f] of [523, 659, 784].entries()) this.sweep(ctx, bus, t + i * 0.06, "sine", f, f, 0.9, 0.08, 0.9, false); break; // a soft chord
      default: B("lowpass", 500, 0.5, 0.2);
    }
  }

  /** Each ability kind has its own voice; no kind keeps the old generic tone. */
  ability(kind?: AbilityKind) {
    if (!kind) return this.tone(420, 0.18, 0.15, "triangle");
    if (this.flat(`ability/${kind}`)) return;
    const v = ABILITY_SOUNDS[kind];
    if (v.notes) this.notes(v.notes);
    const ctx = v.noise && this.volume > 0 ? this.ready() : null;
    if (!ctx || !this.noise) return;
    const bus = this.out(ctx, 1, 0), t = ctx.currentTime;
    for (const [type, freq, gain, decay, rate, at = 0, to] of v.noise!) this.burst(ctx, bus, t + at, type, freq, gain, decay, rate, to);
  }
  /**
   * The detonation: a sharp crack, a falling body, a sub-bass drop with a long tail, a rumble and a debris rattle.
   * Far away it arrives late, quieter and duller (low-passed). Through its own compressor, so the layers never clip.
   */
  boom(ear?: Vec, yaw = 0, at?: Vec) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const dist = ear && at ? Math.hypot(at.x - ear.x, at.z - ear.z) : 0, h = blastHearing(dist), near = 1 - h.far;
    const pan = ear && at ? this.place(ear, yaw, at).pan * 0.6 : 0, t = ctx.currentTime + h.delay + 0.01;
    const lp = ctx.createBiquadFilter(), lim = ctx.createDynamicsCompressor();
    lp.type = "lowpass"; lp.frequency.value = h.cutoff;
    lim.threshold.value = -14; lim.knee.value = 8; lim.ratio.value = 10; lim.attack.value = 0.002; lim.release.value = 0.35;
    lp.connect(lim).connect(this.out(ctx, h.gain, pan));
    this.burst(ctx, lp, t, "highpass", 1800, 0.9 * near, 0.12, 1); // crack
    this.burst(ctx, lp, t, "bandpass", 3200, 0.5 * near, 0.05, 1.3);
    this.burst(ctx, lp, t, "lowpass", 2600, 1, 0.9, 0.8, 110); // body, darkening
    this.sweep(ctx, lp, t, "sine", 95, 28, 1.6, 1.1, 2.8); // sub drop
    this.sweep(ctx, lp, t, "triangle", 58, 24, 1.2, 0.35, 1.8);
    this.burst(ctx, lp, t + 0.05, "lowpass", 380, 0.7, 3.2, 0.5, 70); // rumble tail
    this.burst(ctx, lp, t + 0.15, "bandpass", 1700, 0.16, 1.6, 0.9, 600); // gravel hiss
    for (let i = 0; i < 16; i++) { // debris rattle, thinning out
      const at2 = 0.2 + Math.random() ** 1.6 * 2;
      this.burst(ctx, lp, t + at2, "bandpass", 1200 + Math.random() * 3000, 0.28 * (1 - at2 / 2.4), 0.02 + Math.random() * 0.04, 0.8 + Math.random() * 0.6);
    }
  }

  /** Scheduled notes on the audio clock: [Hz, start s, length s, gain, wave, glide-to Hz]. */
  /** Plays a sting; `delay` seconds from now (announcer lines wait their turn, see cue()). */
  private notes(seq: readonly Note[], delay = 0) {
    const ctx = this.ready();
    if (!ctx || this.volume <= 0) return;
    const now = ctx.currentTime + delay;
    for (const [f, at, dur, gain, type = "sine", to] of seq) {
      const t = now + at, o = ctx.createOscillator(), g = this.out(ctx, 1, 0);
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * this.volume, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
  }

  /** A recorded take with no place in the world. */
  private flat(key: `ability/${string}` | `ui/${string}`) {
    const ctx = takes.has(key) ? this.ready() : null;
    return !!ctx && this.take(ctx, this.out(ctx, 1, 0), key, ctx.currentTime);
  }

  // Menu UI.
  private ui(name: keyof typeof UI) { if (!this.flat(`ui/${name}`)) this.notes(UI[name]); }
  uiHover() { this.ui("hover"); }
  uiClick() { this.ui("click"); }
  uiSelect() { this.ui("select"); }
  uiLockIn() { this.ui("lockIn"); }
  uiTick(last: boolean) { this.ui(last ? "tickLast" : "tick"); }
  uiBuy() { this.ui("buy"); }
  uiDeny() { this.ui("deny"); }

  /** The defuse hiss: looped noise while someone defuses (the 4 Hz tick on top is the "defuseTick" cue). */
  private hissSrc: AudioBufferSourceNode | null = null;
  private hiss(on: boolean) {
    try { this.hissSrc?.stop(); } catch { /* already stopped */ }
    this.hissSrc = null;
    const ctx = on && this.volume > 0 ? this.ready() : null;
    if (!ctx || !this.noise) return;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    src.buffer = this.noise; src.loop = true;
    f.type = "highpass"; f.frequency.value = 3500;
    src.connect(f).connect(this.out(ctx, 0.05, 0));
    src.start();
    src.stop(ctx.currentTime + TIMINGS.defuse + 2); // never outlives a missed stop
    this.hissSrc = src;
  }

  private speaker: SpeechSynthesisVoice | null = null;

  /** Recorded announcer lines (public/voice/<voice>/<cue>.mp3), decoded once the AudioContext exists. */
  private lines = new Map<Cue, AudioBuffer>();
  /** Hero lines (public/voice/heroes/<who>/<line>.mp3), fetched once each: "mama/kill". Undefined while loading or missing. */
  private heroLines = new Map<string, Promise<AudioBuffer | undefined>>();
  private loadLines(ctx: AudioContext) {
    for (const c of Object.keys(CUES) as Cue[]) {
      fetch(pub(`/voice/${ANNOUNCER}/${c}.mp3`))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => { this.lines.set(c, buf); }, () => { /* missing file: browser speech below */ });
    }
  }

  private heroLine(ctx: AudioContext, hero: string, line: HeroLine) {
    const key = `${hero}/${line}`;
    let got = this.heroLines.get(key);
    if (!got) {
      got = fetch(pub(`/voice/heroes/${key}.mp3`))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b)).catch(() => undefined); // missing file: the hero stays quiet
      this.heroLines.set(key, got);
    }
    return got;
  }
  /** Fetch what these heroes can say, so no line is late. */
  cast(heroes: string[]) {
    const ctx = this.ready();
    if (ctx) for (const h of new Set(heroes)) if (VOICED.has(h)) for (const l of HERO_LINES) void this.heroLine(ctx, h, l);
  }
  private lastKillLine = -99;
  private heroUntil = 0; // when the last hero line ends: round calls wait for it, but are never dropped because of it
  /**
   * A hero says one of their lines, from where they stand (`at`; null: you, or a menu). It shares the announcer's
   * turn, so nobody talks over anybody: a line that would wait more than `wait` seconds isn't said. Kill lines keep
   * KILL_LINE_GAP apart, or a good round would never be quiet. Returns when it starts and how long it takes, or undefined.
   */
  async say(hero: string, line: HeroLine, wait = 0.3, ear?: Vec, yaw = 0, at: Vec | null = null) {
    const ctx = this.voice && this.volume > 0 && !muted && VOICED.has(hero) ? this.ready() : null;
    if (!ctx) return undefined;
    const { gain, pan } = ear ? this.place(ear, yaw, at, 45) : { gain: 1, pan: 0 };
    const kill = line === "kill" || line === "multi";
    if (gain < 0.05 || (kill && ctx.currentTime - this.lastKillLine < KILL_LINE_GAP)) return undefined;
    const asked = ctx.currentTime, buf = await this.heroLine(ctx, hero, line);
    const now = ctx.currentTime, start = Math.max(now + 0.05, this.voiceFreeAt);
    if (!buf || this.disposed || muted || start - asked > wait + 0.05) return undefined; // no such file, or too late to matter
    if (kill) this.lastKillLine = now;
    this.voiceFreeAt = this.heroUntil = start + buf.duration + VOICE_GAP;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.out(ctx, 1.1 * gain, pan));
    src.start(start);
    return { wait: start - now, secs: buf.duration };
  }

  /** AudioContext time when the announcer is free again: calls queue one after another instead of talking over each other. */
  private voiceFreeAt = 0;

  /**
   * A round announcer cue: a short sting, plus a spoken line when the voice is on. Calls that land together (round
   * won + match point + sides swapped) play in turn with a short gap; one that would wait more than VOICE_MAX_WAIT
   * is dropped, as it would be stale by then. Objective sounds never speak and never wait.
   */
  cue(c: Cue | Sfx) {
    this.onCue?.(c);
    if (c === "defuseOn" || c === "defuseOff") return this.hiss(c === "defuseOn");
    if (c === "defused") { this.whineOut?.disconnect(); this.whineOut = null; } // saved in the last second: the charge-up dies
    if (isSfx(c)) return this.notes(SFX[c]);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime, start = Math.max(now + 0.05, this.voiceFreeAt);
    if (start - now > VOICE_MAX_WAIT + Math.max(0, this.heroUntil - now)) return;
    this.notes(CUES[c].notes, start - now);
    const sting = Math.max(...CUES[c].notes.map((n) => n[1] + n[2]));
    const speaking = this.voice && this.volume > 0 && !muted;
    const line = speaking ? this.lines.get(c) : undefined;
    const speech = speaking && !line && !this.disposed ? globalThis.speechSynthesis : undefined;
    // A browser-spoken line (no recording yet) has no known length: reserve an estimate so the next call waits for it.
    const said = line?.duration ?? (speech ? CUES[c].line.length * SPEECH_PER_CHAR + SPEECH_LEAD : 0);
    this.voiceFreeAt = start + Math.max(sting, said) + VOICE_GAP;
    if (line) {
      const src = ctx.createBufferSource();
      src.buffer = line;
      src.connect(this.out(ctx, 1.1, 0));
      src.start(start);
      return;
    }
    // Fallback until the recordings have loaded: the most natural voice the browser has, spoken when its turn comes.
    if (!speech) return;
    const say = () => {
      if (this.disposed || muted || !this.voice || this.volume <= 0) return;
      try {
        const u = new SpeechSynthesisUtterance(CUES[c].line);
        this.speaker ??= bestVoice(speech);
        if (this.speaker) u.voice = this.speaker;
        u.rate = 1; u.pitch = 1; u.volume = Math.min(1, this.volume * 1.3); // a shifted pitch is what sounds robotic
        speech.speak(u);
      } catch { /* no voices: the sting is enough */ }
    };
    if (start - now <= 0.06) return say(); // nothing ahead of it: the speech engine's own start-up lag covers the 0.05 s
    const id = setTimeout(() => { this.speechTimers.splice(this.speechTimers.indexOf(id), 1); say(); }, (start - now) * 1000);
    this.speechTimers.push(id);
  }
}

/** The round announcer, in Bangla (tools/cast/cast.json has every line's words). */
const ANNOUNCER = "heroes/announcer";
/** Who has recorded lines (public/voice/heroes/<id>/). */
const VOICED = new Set(HEROES.map((h) => h.id));
const HERO_LINES = ["pick", "start", "kill", "multi", "ult", "low", "win", "loss"] as const;
export type HeroLine = (typeof HERO_LINES)[number];
/** Least time between two kill lines, seconds. */
const KILL_LINE_GAP = 8;
/** Pause between queued announcer calls, and the longest a call may wait its turn (seconds). */
const VOICE_GAP = 0.2, VOICE_MAX_WAIT = 3;
/** Browser speech length estimate: seconds per character of the line, plus the engine's start-up lag. */
const SPEECH_PER_CHAR = 0.07, SPEECH_LEAD = 0.3;

/**
 * The most natural English voice the browser offers: neural/"Natural" voices (Edge), Chrome's online Google voices,
 * then macOS Premium/Enhanced downloads, then the better built-in ones. Null until the browser has listed its voices.
 */
function bestVoice(speech: SpeechSynthesis): SpeechSynthesisVoice | null {
  const rank = (v: SpeechSynthesisVoice) =>
    /natural|neural/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : /premium|enhanced/i.test(v.name) ? 2 : /samantha|daniel|karen|moira|serena|ava|zoe/i.test(v.name) ? 3 : 9;
  return speech.getVoices().filter((v) => v.lang.startsWith("en")).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

type Note = readonly [hz: number, at: number, dur: number, gain: number, type?: OscillatorType, to?: number];
const UI = {
  hover: [[2200, 0, 0.03, 0.05, "sine"]],
  click: [[700, 0, 0.05, 0.1, "square", 500], [1400, 0.02, 0.07, 0.07, "sine"]],
  select: [[520, 0, 0.08, 0.1, "triangle"], [780, 0.06, 0.12, 0.1, "triangle"]],
  lockIn: [[140, 0, 0.35, 0.45, "sine", 45], [660, 0, 0.3, 0.12, "sawtooth", 1320], [880, 0.08, 0.5, 0.12, "triangle"], [1320, 0.08, 0.5, 0.08, "triangle"]],
  tick: [[1200, 0, 0.04, 0.09, "square"]],
  tickLast: [[1600, 0, 0.08, 0.11, "square"]],
  buy: [[880, 0, 0.04, 0.09, "square"], [1320, 0.05, 0.05, 0.09, "square"]],
  deny: [[120, 0, 0.1, 0.16, "square"]],
} satisfies Record<string, readonly Note[]>;

/** The last seconds of the fuse that whine instead of beeping. */
export const FUSE_WHINE = 1;
/** How the detonation reaches an ear `dist` m away: gain, low-pass cutoff (Hz), arrival delay (s, speed of sound), 0..1 farness. Never silent: it ends the round. */
export function blastHearing(dist: number) {
  const far = Math.min(1, dist / 120);
  return { gain: 0.25 + 0.6 * (1 - far) ** 2, cutoff: 700 + 15000 * (1 - far) ** 2.5, delay: dist / 343, far };
}

const ALARM: readonly Note[] = [[1400, 0, 0.06, 0.15, "square"], [1050, 0.08, 0.06, 0.15, "square"]];

/** Filtered noise: [filter, Hz, gain, seconds, playback rate, start s, filter sweep-to Hz]. */
type Noise = readonly [type: BiquadFilterType, freq: number, gain: number, decay: number, rate: number, at?: number, to?: number];
const CRACKLE: Noise[] = [["bandpass", 2600, 0.35, 0.03, 1, 0], ["bandpass", 3400, 0.28, 0.025, 1.2, 0.07], ["bandpass", 2100, 0.32, 0.03, 0.9, 0.13], ["bandpass", 3000, 0.22, 0.02, 1, 0.2], ["lowpass", 900, 0.2, 0.4, 0.8, 0]];
const RISE: Note[] = [[440, 0, 0.45, 0.1, "triangle", 880], [660, 0.1, 0.4, 0.06, "sine", 1320]];
const SWISH: Noise[] = [["bandpass", 700, 0.45, 0.28, 1, 0, 3200]];
const ABILITY_SOUNDS: Record<AbilityKind, { notes?: readonly Note[]; noise?: readonly Noise[] }> = {
  smoke: { noise: [["lowpass", 520, 0.6, 0.8, 0.5, 0, 120]] }, // low whoosh
  flash: { notes: [[1800, 0, 0.14, 0.12, "sine", 6400]] }, // high zip
  fire: { noise: CRACKLE },
  furnace: { noise: CRACKLE, notes: [[110, 0, 0.5, 0.12, "sawtooth", 70]] },
  wall: { notes: [[95, 0, 0.3, 0.45, "sine", 38]], noise: [["lowpass", 240, 0.5, 0.16, 0.7]] }, // thud
  reveal: { notes: [[1250, 0, 0.45, 0.12, "sine"], [1250, 0.32, 0.4, 0.045, "sine"]] }, // sonar ping + echo
  heal: { notes: RISE },
  revive: { notes: RISE.slice(1) }, // stub: rules contract, firstPerson replaces
  launch: { noise: SWISH, notes: [[95, 0, 0.3, 0.4, "sine", 38]] }, // stub: rules contract, firstPerson replaces
  talons: { notes: [[2600, 0, 0.05, 0.1, "square"]], noise: SWISH }, // stub: rules contract, firstPerson replaces
  cluster: { notes: [[95, 0, 0.3, 0.45, "sine", 38]], noise: CRACKLE }, // stub: rules contract, firstPerson replaces
  pull: { notes: [[160, 0, 0.45, 0.11, "triangle", 720]] }, // stub: rules contract, firstPerson replaces
  shift: { noise: [["lowpass", 300, 0.8, 0.5, 0.5, 0, 900]] }, // stub: rules contract, firstPerson replaces
  moth: { notes: [[900, 0, 0.3, 0.06, "triangle", 1100]] }, // stub: rules contract, firstPerson replaces
  concuss: { notes: [[300, 0, 0.4, 0.1, "sawtooth", 1200]] }, // stub: rules contract, firstPerson replaces
  lance: { notes: [[220, 0, 0.6, 0.1, "sawtooth", 440]] }, // stub: rules contract, firstPerson replaces
  turret: { notes: [[2000, 0, 0.03, 0.12, "square"], [1500, 0.08, 0.03, 0.12, "square"]] }, // stub: rules contract, firstPerson replaces
  thorns: { noise: [["highpass", 2400, 0.4, 0.12, 1]] }, // stub: rules contract, firstPerson replaces
  shield: { notes: RISE },
  slow: { notes: [[720, 0, 0.45, 0.11, "triangle", 160]] }, // falling
  trap: { notes: [[2600, 0, 0.025, 0.12, "square"]], noise: [["highpass", 4200, 0.25, 0.02, 1]] }, // click
  dash: { noise: SWISH },
  haste: { noise: SWISH },
  detain: { notes: [[110, 0, 0.35, 0.08, "sawtooth"], [117, 0, 0.35, 0.08, "square"]] }, // buzz
};

/** Objective sounds (no voice line, whatever the voice setting): plant ticks, the defuse loop and its tick, the checkpoint, the Charge in hand. */
export type Sfx = "plantTick1" | "plantTick2" | "plantTick3" | "defuseOn" | "defuseOff" | "defuseTick" | "checkpoint" | "carrier";
const SFX: Record<Exclude<Sfx, "defuseOn" | "defuseOff">, readonly Note[]> = {
  plantTick1: [[660, 0, 0.05, 0.1, "square"]],
  plantTick2: [[880, 0, 0.05, 0.1, "square"]],
  plantTick3: [[1175, 0, 0.07, 0.1, "square"]],
  defuseTick: [[2200, 0, 0.02, 0.05, "square"]],
  checkpoint: [[784, 0, 0.18, 0.12, "triangle"], [1175, 0.12, 0.32, 0.12, "triangle"]],
  carrier: [[1319, 0, 0.25, 0.1, "sine"], [1976, 0.06, 0.4, 0.08, "sine"], [2637, 0.12, 0.5, 0.05, "sine"]],
};
const isSfx = (c: Cue | Sfx): c is Exclude<Sfx, "defuseOn" | "defuseOff"> => Object.hasOwn(SFX, c);
const PLANT_TICKS = ["plantTick1", "plantTick2", "plantTick3"] as const;

export type Cue = "attack" | "defend" | "planted" | "defused" | "thirty" | "swapped" | "matchPoint" | "lastStanding" | "roundWon" | "roundLost";
const CUES: Record<Cue, { line: string; notes: readonly Note[] }> = {
  attack: { line: "Attack!", notes: [[220, 0, 0.18, 0.16, "sawtooth"], [330, 0.14, 0.32, 0.16, "sawtooth", 440]] },
  defend: { line: "Defend!", notes: [[330, 0, 0.18, 0.16, "sawtooth"], [247, 0.14, 0.32, 0.16, "sawtooth", 220]] },
  planted: { line: "Charge planted", notes: [[988, 0, 0.09, 0.12, "square"], [740, 0.12, 0.09, 0.12, "square"], [494, 0.24, 0.22, 0.12, "square"]] },
  defused: { line: "Charge defused", notes: [[523, 0, 0.12, 0.13, "triangle"], [659, 0.1, 0.12, 0.13, "triangle"], [1047, 0.2, 0.35, 0.13, "triangle"]] },
  thirty: { line: "Thirty seconds", notes: [[1000, 0, 0.07, 0.12, "square"], [1000, 0.14, 0.07, 0.12, "square"]] },
  swapped: { line: "Sides swapped", notes: [[300, 0, 0.4, 0.12, "triangle", 900], [900, 0.35, 0.4, 0.12, "triangle", 300]] },
  matchPoint: { line: "Match point", notes: [[196, 0, 0.16, 0.2, "sawtooth"], [196, 0.2, 0.16, 0.2, "sawtooth"], [294, 0.4, 0.45, 0.2, "sawtooth"]] },
  lastStanding: { line: "Last one standing", notes: [[466, 0, 0.6, 0.1, "sawtooth"], [494, 0, 0.6, 0.1, "sawtooth"]] },
  roundWon: { line: "Round won", notes: [[523, 0, 0.14, 0.14, "triangle"], [659, 0.1, 0.14, 0.14, "triangle"], [784, 0.2, 0.14, 0.14, "triangle"], [1047, 0.3, 0.5, 0.14, "triangle"]] },
  roundLost: { line: "Round lost", notes: [[440, 0, 0.25, 0.14, "sawtooth"], [370, 0.2, 0.25, 0.14, "sawtooth"], [294, 0.4, 0.6, 0.14, "sawtooth"]] },
};

/**
 * Decides when the announcer speaks, from the rule events of one step. Each cue at most once per moment:
 * "30 seconds" and "last one standing" once per round. Silent in practice and deathmatch.
 */
export class Announcer {
  private thirty = -1;
  private alone = -1;
  private plantStep = -1; // last plant tick played (0-2), -1 while not planting
  private carrying = false;
  private defuser: string | null = null; // an open "defusing" on/off pair
  private tickAt = 0;
  private half = -1; // round the checkpoint chime played in
  constructor(private me: string, private say: (c: Cue | Sfx) => void) {}

  step(m: Match, events: GameEvent[]) {
    if (freeMode(m)) return;
    let me: Match["players"][number] | undefined; // a loop, not find(): this runs every rule step, so no closure per call
    for (const p of m.players) if (p.id === this.me) me = p;
    if (!me) return;
    const team: Team = me.team, mode = MODES[m.mode];
    for (const e of events) {
      if (e.t === "phase" && e.phase === "buy" && !m.over) {
        if (e.round === mode.swapAfter + 1) this.say("swapped");
        if (Math.max(m.score[0], m.score[1]) === mode.winRounds - 1) this.say("matchPoint");
      } else if (e.t === "phase" && e.phase === "combat") { if (hasCharge(m.mode)) this.say(sideOf(m, team) === "atk" ? "attack" : "defend"); }
      else if (e.t === "plant") this.say("planted");
      else if (e.t === "defuse") this.say("defused");
      else if (e.t === "round") this.say(e.winner === team ? "roundWon" : "roundLost");
      else if (e.t === "defusing") { // heard by both sides
        if (e.on) { if (!this.defuser) { this.say("defuseOn"); this.tickAt = m.time; } this.defuser = e.id; }
        else if (e.id === this.defuser) { this.defuser = null; this.say("defuseOff"); }
      }
      else if (e.t === "kill" && me.alive && this.alone !== m.round && (m.phase === "combat" || m.phase === "planted")) {
        let mates = 0, foes = 0;
        for (const p of m.players) if (p.alive) { if (p.team === team) mates++; else foes++; }
        if (mates === 1 && foes > 0) { this.alone = m.round; this.say("lastStanding"); }
      }
    }
    if (m.phase === "combat" && m.phaseT <= 30 && this.thirty !== m.round) { this.thirty = m.round; this.say("thirty"); }

    // Objective sounds. Plain loops and fields: this runs every rule step.
    const c = m.charge, carrying = c.state === "carried" && c.carrier === me.id && me.alive;
    if (carrying && !this.carrying) this.say("carrier");
    this.carrying = carrying;
    if (carrying && m.phase === "combat" && me.plant > 0) { // 3 rising ticks across the plant
      const k = Math.min(2, Math.floor((me.plant * 3) / TIMINGS.plant));
      while (this.plantStep < k) this.say(PLANT_TICKS[++this.plantStep]!);
    } else this.plantStep = -1;
    if (this.defuser && m.phase !== "planted") { this.defuser = null; this.say("defuseOff"); } // blew up mid-defuse
    if (this.defuser) {
      if (m.time >= this.tickAt) { this.tickAt = m.time + 0.25; this.say("defuseTick"); }
      for (const p of m.players) {
        if (p.id === this.defuser && p.defuse >= TIMINGS.defuseHalf && this.half !== m.round) { this.half = m.round; this.say("checkpoint"); }
      }
    }
  }
}
