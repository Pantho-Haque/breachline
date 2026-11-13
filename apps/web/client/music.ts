// Menu and hero-select music: an original loop synthesized live (no samples). A minor, 124 BPM, 16 bars:
// groove (0-3), + clap (4-7), build with a snare roll and a noise riser (8-11), full drop with the hook (12-15).
// Runs only outside a match; fades out when the match loads, so it costs nothing in game.
import { Sound, audioContext, existingAudioContext } from "./audio";

const BPM = 124, STEP = 60 / BPM / 4; // one 16th note
const LOOP = 16 * 16; // 16 bars of 16 steps
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G (MIDI), one per bar
const ARP = [0, 1, 2, 3, 2, 1, 0, 1, 0, 1, 2, 3, 2, 1, 2, 3]; // chord-tone index per 16th; 3 = root an octave up
const HOOK: Record<number, number> = { 0: 3, 3: 2, 6: 1, 10: 2, 12: 3, 14: 4 }; // drop lead: step → tone (4 = third, 2 oct up)
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

class Music {
  private ctx: AudioContext | null = null;
  private master!: GainNode; // volume × on × fade
  private duckGain!: GainNode;
  private pump!: GainNode; // bass + synths, pushed down on every kick
  private echo!: GainNode; // send into a dotted-8th delay
  private analyser!: AnalyserNode;
  private noise!: AudioBuffer;
  private timer: ReturnType<typeof setInterval> | 0 = 0;
  private unhook: ReturnType<typeof setTimeout> | undefined; // a pending fade-out's bus disconnect
  private stepN = 0;
  private next = 0;
  private volume = 0.5;
  private on = true;
  private waiting = false;
  private level = new Float32Array(1024);

  /** Play as soon as the browser allows: now if audio is already unlocked, else on the first click or key. Call again on a settings change. */
  want(volume: number, on: boolean) {
    this.volume = volume; this.on = on;
    this.duck(false); // leaving hero select mid-countdown (← Menu) must not keep the menu ducked
    if (!on || volume <= 0) return this.fadeOut(0.15); // silent: don't keep synthesizing ~30 nodes a second
    // after any click or key on the page, audio may start; before one, creating a context only logs a warning
    if (existingAudioContext()?.state === "running" || navigator.userActivation?.hasBeenActive) return this.start();
    if (this.waiting) return;
    this.waiting = true;
    addEventListener("pointerdown", this.gesture, true);
    addEventListener("keydown", this.gesture, true);
  }
  private gesture = () => { this.unwait(); this.start(); };
  private unwait() {
    this.waiting = false;
    removeEventListener("pointerdown", this.gesture, true);
    removeEventListener("keydown", this.gesture, true);
  }

  private target() { return this.on ? this.volume * 0.55 : 0; }

  /** Lower the music under a countdown (true) or bring it back (false). */
  duck(down: boolean) {
    if (this.ctx) this.duckGain.gain.setTargetAtTime(down ? 0.3 : 1, this.ctx.currentTime, 0.15);
  }

  /** Fade out over `seconds`, then stop scheduling. */
  fadeOut(seconds = 1.2) {
    this.unwait();
    if (!this.ctx || !this.timer) return;
    clearTimeout(this.unhook); // an earlier fade's unhook must not cut this one short
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(0, t + seconds);
    clearInterval(this.timer); this.timer = 0;
    // the notes already queued (≤ 0.3 s) finish under the fade; nothing new is scheduled. Then unhook the bus so the
    // compressor and echo loop stop running on silence during the match (start() hooks it back up).
    this.unhook = setTimeout(() => { if (!this.timer) this.master.disconnect(); }, seconds * 1000 + 400);
  }

  /** RMS of the music output right now (0 = silent): the browser check reads it. */
  rms() {
    if (!this.ctx) return 0;
    this.analyser.getFloatTimeDomainData(this.level);
    let s = 0;
    for (const v of this.level) s += v * v;
    return Math.sqrt(s / this.level.length);
  }
  get playing() { return !!this.timer; }
  get state() { return this.ctx?.state ?? "none"; }

  private build(ctx: AudioContext) {
    this.ctx = ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.duckGain = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.duckGain.connect(comp).connect(this.master).connect(this.analyser).connect(ctx.destination);
    this.pump = ctx.createGain();
    this.pump.connect(this.duckGain);
    const delay = ctx.createDelay(1), fb = ctx.createGain(), wet = ctx.createGain();
    delay.delayTime.value = STEP * 3; fb.gain.value = 0.32; wet.gain.value = 0.35;
    this.echo = ctx.createGain();
    this.echo.connect(delay).connect(fb).connect(delay);
    delay.connect(wet).connect(this.pump);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  private start() {
    const ctx = audioContext();
    if (!ctx) return;
    if (!this.ctx) this.build(ctx);
    clearTimeout(this.unhook);
    this.master.connect(this.analyser); // no-op when already connected
    const t = ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(this.target(), t + (this.timer ? 0.15 : 1.5)); // volume change: quick; first start: fade in
    if (this.timer) return;
    this.duckGain.gain.setValueAtTime(1, t);
    this.stepN = 0; this.next = t + 0.08;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  /** Lookahead scheduler: queue every 16th that starts within the next 0.3 s on the audio clock (rides out menu hitches). */
  private schedule() {
    const ctx = this.ctx!;
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.02; // tab was asleep: skip, don't burst
    while (this.next < ctx.currentTime + 0.3) {
      this.play(this.stepN, this.next);
      this.next += STEP;
      this.stepN = (this.stepN + 1) % LOOP;
    }
  }

  private play(n: number, t: number) {
    const bar = n >> 4, s = n & 15, chord = CHORDS[bar & 3]!;
    const drop = bar >= 12, build = bar >= 8 && bar < 12, beat = s % 4 === 0;
    // drums
    if (beat && bar !== 11) { this.kick(t); this.duckPump(t); }
    if ((s === 4 || s === 12) && bar >= 4 && !build) this.hit(t, 1500, 0.45, 0.16); // clap
    if (build) { // snare roll: quarters → 8ths → 16ths, rising
      const every = bar === 8 ? 4 : bar === 9 ? 2 : 1;
      if (s % every === 0) this.hit(t, 1800 + (n - 128) * 12, 0.12 + (n - 128) / 64 * 0.25, 0.07);
      if (bar === 8 && s === 0) this.riser(t, STEP * 64);
    }
    if (s % 4 === 2) this.hat(t, drop ? 0.16 : 0.1, drop ? 0.12 : 0.04); // off-beat hat (open in the drop)
    else if (drop && s % 2 === 1) this.hat(t, 0.06, 0.03);
    // sub bass: pumping 8ths off the kick
    if (s % 4 === 2 || (drop && s % 4 === 3)) this.bass(t, chord[0]! - 24, STEP * 1.6);
    // arpeggio, filter opening through the build
    const k = ARP[s]!, note = k === 3 ? chord[0]! + 12 : chord[k]!;
    const cutoff = drop ? 4200 : build ? 900 + (n - 128) * 50 : bar >= 4 ? 1600 : 800;
    this.synth(t, hz(note + 12), "sawtooth", 0.07, STEP * 0.9, cutoff);
    // the hook, drop only
    const h = HOOK[s];
    if (drop && h !== undefined) this.synth(t, hz((h === 4 ? chord[1]! + 12 : h === 3 ? chord[0]! + 12 : chord[h]!) + 12), "square", 0.06, STEP * 2.2, 3000);
  }

  private env(t: number, peak: number, dur: number, dest: AudioNode) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(dest);
    return g;
  }
  private kick(t: number) {
    const o = this.ctx!.createOscillator();
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    o.connect(this.env(t, 0.9, 0.4, this.duckGain));
    o.start(t); o.stop(t + 0.42);
  }
  private duckPump(t: number) {
    const g = this.pump.gain;
    g.setValueAtTime(0.35, t);
    g.linearRampToValueAtTime(1, t + STEP * 3);
  }
  private noiseBurst(t: number, type: BiquadFilterType, freq: number, gain: number, dur: number) {
    const ctx = this.ctx!, src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    src.buffer = this.noise;
    f.type = type; f.frequency.value = freq;
    src.connect(f).connect(this.env(t, gain, dur, this.duckGain));
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }
  private hit(t: number, freq: number, gain: number, dur: number) {
    this.noiseBurst(t, "bandpass", freq, gain, dur);
    this.noiseBurst(t + 0.012, "bandpass", freq * 1.3, gain * 0.6, dur * 0.8);
  }
  private hat(t: number, gain: number, dur: number) { this.noiseBurst(t, "highpass", 7500, gain, dur); }
  private riser(t: number, dur: number) {
    const ctx = this.ctx!, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise; src.loop = true;
    f.type = "bandpass"; f.Q.value = 2;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(9000, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.05);
    src.connect(f).connect(g).connect(this.duckGain);
    src.start(t); src.stop(t + dur + 0.06);
  }
  private bass(t: number, midi: number, dur: number) {
    const o = this.ctx!.createOscillator();
    o.frequency.value = hz(midi);
    o.connect(this.env(t, 0.5, dur, this.pump));
    o.start(t); o.stop(t + dur + 0.02);
  }
  private synth(t: number, freq: number, type: OscillatorType, gain: number, dur: number, cutoff: number) {
    const ctx = this.ctx!, o = ctx.createOscillator(), f = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = freq;
    f.type = "lowpass"; f.frequency.value = cutoff; f.Q.value = 5;
    const g = this.env(t, gain, dur, this.pump);
    g.connect(this.echo);
    o.connect(f).connect(g);
    o.start(t); o.stop(t + dur + 0.02);
  }
}

/** The one music player for the tab (it survives page changes between the menu and hero select). */
export const music = new Music();
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") (window as unknown as { __music: Music }).__music = music;

/** Menu UI blips (hover, click, pick, lock-in, countdown); set its volume to 0 to mute. */
export const uiSound = new Sound(0.6, false);

/** Spread on a page root: a soft blip entering any button or link, a click on press. */
export const uiHandlers = {
  onPointerOver(e: { target: EventTarget; relatedTarget: EventTarget | null }) {
    const b = (e.target as Element).closest?.("button:not(:disabled), a");
    if (b && !b.contains(e.relatedTarget as Node | null) && existingAudioContext()?.state === "running") uiSound.uiHover();
  },
  onClickCapture(e: { target: EventTarget }) {
    if ((e.target as Element).closest?.("button, a")) uiSound.uiClick();
  },
};
