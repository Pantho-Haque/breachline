// Who does the talking in the taunt video (clip.ts): six characters, each with a voice of their own (public/taunts, made
// by tools/taunts.py), a look, and sounds. The voice sets the pace: the kill lands as the opening line ends.
import { pub } from "../lib/pub";
import { FONT } from "./poster";

export interface Speaker {
  id: string; emoji: string; name: string;
  /** The plate on top, the stamp at the kill, and the strip under the picture ({foe}, {me}, {score}). */
  title: string; stamp: string; strip: string;
  /** Background, plate, letters on the plate, accent. */
  look: [string, string, string, string];
  /** What they say: before the kill, at it, over the replay, at the end. "|" is where the caption changes. */
  lines: [string, string, string, string];
  /** Where each line sits in the MP3: start and length, seconds. */
  cuts: [number, number][];
}

/** Always about the game and never about who someone is. */
export const CAST: Speaker[] = [
  { id: "cricket", emoji: "🏏", name: "ধারাভাষ্যকার", title: "পাড়া প্রিমিয়ার লিগ · লাইভ", stamp: "আউট!", strip: "{foe}  ০ রান  ·  ০ বল", look: ["#0b6b3a", "#062e1b", "#ffffff", "#ffd21f"],
    lines: ["দর্শক, নিঃশ্বাস বন্ধ করে দেখুন!|বোলার দৌড় শুরু করেছেন…", "আউট! আউট!|একদম মিডল স্টাম্প উড়ে গেছে!", "সোজা প্যাভিলিয়নে ফেরত!|পরের বার হেলমেট পরে আসবেন, ভাই।", "রিভেঞ্জ ম্যাচ খেলবেন নাকি?"],
    cuts: [[0, 4.1], [4.4, 2.74], [7.44, 3.3], [11.04, 1.04]] },
  { id: "bus", emoji: "🚌", name: "বাসের হেল্পার", title: "আসেন আসেন · সিট খালি", stamp: "নামেন!", strip: "টিকেট: {foe}  ·  ভাড়া বাকি", look: ["#e8611a", "#7a1f0a", "#ffe9a8", "#ffd21f"],
    lines: ["ওস্তাদ, আস্তে!|সামনে একজন নামবো!", "নামায়া দিছি ওস্তাদ!|টান দেন!", "ও ভাই, নামলেন ঠিক আছে,|ভাড়াটা দিয়া যান!", "আবার উঠবেন?|সিট খালি আছে!"],
    cuts: [[0, 2.27], [2.57, 1.31], [4.18, 2.54], [7.02, 1.68]] },
  { id: "maa", emoji: "🥛", name: "আম্মু", title: "আম্মু · ভিডিও কল", stamp: "হায় হায়!", strip: "{foe}  ·  দুধ ডিম সব জলে", look: ["#8e1f6b", "#470c36", "#ffe3f3", "#ff9fd0"],
    lines: ["সারাদিন খালি গেম আর গেম!|দেখি তো কী করিস…", "হায় হায়!|এক গুলিতেই শেষ?", "এর জন্য তোরে এত|দুধ ডিম খাওয়াইলাম?|যা, হাত ধুয়ে ভাত খা!", "কীরে, আরেকবার পারবি?|নাকি কান্না করবি?"],
    cuts: [[0, 4], [4.3, 1.61], [6.21, 4.16], [10.67, 2.83]] },
  { id: "mama", emoji: "🍵", name: "চায়ের মামা", title: "মামার চায়ের দোকান", stamp: "কাপ শেষ!", strip: "বাকির খাতা  ·  {foe}  ·  চা ১", look: ["#0f6f73", "#073a3d", "#fff1c9", "#ffb24a"],
    lines: ["মামা, চা-টা ধরেন,|এইবার মজা দেখেন…", "আরে মামা!|কাপ তো পইড়া গেল!", "নেট স্লো ছিল, না?|সবাই এইটাই কয়।|নেন, আরেক কাপ চা খান।", "কী মামা, শোধ নিবেন না?"],
    cuts: [[0, 3.03], [3.33, 1.87], [5.5, 4.58], [10.38, 1.67]] },
  { id: "news", emoji: "📺", name: "সংবাদ পাঠক", title: "পাড়ার খবর · সরাসরি", stamp: "ব্রেকিং!", strip: "ব্রেকিং: {foe} শেষ, দায়ী {me}  ·  স্কোর {score}  ·  প্রতিশোধের গুঞ্জন  ·  ", look: ["#122a63", "#c0121f", "#ffffff", "#ffffff"],
    lines: ["এইমাত্র পাওয়া খবর।|মাঠে একজন খেলোয়াড়কে|খুব আত্মবিশ্বাসী দেখা গেছে।", "তিনি আর নেই।|মানে, খেলায় নেই।", "পরিবারের দাবি, দোষ মাউসের।|বিশেষজ্ঞরা বলছেন, দোষ হাতের।", "প্রতিশোধ নেবেন কি না,|জানতে চোখ রাখুন।"],
    cuts: [[0, 4.23], [4.53, 2.05], [6.88, 4.27], [11.46, 2.06]] },
  { id: "rider", emoji: "📦", name: "ডেলিভারি ভাই", title: "পার্সেল আছে, ভাই!", stamp: "ডেলিভার্ড!", strip: "{foe} পেয়েছেন  ·  ☆☆☆☆☆", look: ["#5b35c9", "#2a1470", "#ffffff", "#ffd21f"],
    lines: ["হ্যালো ভাই, আপনার একটা|পার্সেল আছে!|একটু সামনে আসেন…", "ডেলিভারি কমপ্লিট, ভাই!", "ভাই, রাগ না করে|পাঁচটা স্টার দিয়েন, প্লিজ।", "রিটার্ন পাঠাবেন?|লিংকে চাপ দেন!"],
    cuts: [[0, 3.48], [3.78, 1.04], [5.12, 2.65], [8.07, 2.04]] },
];

/** The video's timing, seconds: the kill, the slow replay and its kill, the end card, the end; `say`: when each line starts. */
export function plan({ cuts }: Speaker) {
  const [hook, hit, taunt, end] = cuts.map((c) => c[1]) as [number, number, number, number];
  const kill = 0.1 + hook + 0.05, replay = kill + 0.12 + hit + 0.15, card = replay + 0.1 + taunt + 0.35;
  return { kill, replay, kill2: replay + (card - replay) * (1 / 1.5), card, total: card + Math.max(1.9, 0.15 + end + 0.45), say: [0.1, kill + 0.12, replay + 0.1, card + 0.15] as const };
}
export type Plan = ReturnType<typeof plan>;

/** What moment of the film (seconds from the kill) shows at `t`: the run-up, a freeze just after the kill, the slow replay. `lead`: how much film there is before the kill. */
export function filmAt(p: Plan, t: number, lead: number) {
  if (t < p.kill) return (t - p.kill) * Math.min(1, lead / p.kill);
  if (t < p.replay) return Math.min(t - p.kill, 0.12);
  return -1 + ((t - p.replay) / (p.card - p.replay)) * 1.5;
}

/** Which of the four lines is being said at `t`, the part of it to show, and since when (seconds). */
export function caption(s: Speaker, p: Plan, t: number) {
  let i = 3;
  while (i > 0 && t < p.say[i]!) i--;
  const bits = s.lines[i]!.split("|"), all = s.lines[i]!.length, at = (t - p.say[i]!) / s.cuts[i]![1];
  let k = 0, from = 0;
  while (k < bits.length - 1 && at >= from + bits[k]!.length / all) from += bits[k++]!.length / all;
  return { line: i, text: bits[k]!, age: (at - from) * s.cuts[i]![1] };
}

// ---- sound ----

const voices = new Map<string, Promise<AudioBuffer>>();
export function voiceOf(id: string, ctx: AudioContext) {
  let v = voices.get(id);
  if (!v) {
    v = fetch(pub(`/taunts/${id}.mp3`)).then((r) => { if (!r.ok) throw new Error(`voice ${r.status}`); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b));
    voices.set(id, v);
    v.catch(() => voices.delete(id)); // the next video tries again
  }
  return v;
}

/** The whole soundtrack, mixed ahead of the filming: the voice, this character's own noises, and a drum hit at each kill. All made here but the voice. */
export async function soundtrack(s: Speaker, p: Plan, voice: AudioBuffer | null): Promise<AudioBuffer> {
  const rate = 44100, c = new OfflineAudioContext(1, Math.ceil(p.total * rate), rate), T = p.total;
  const master = c.createDynamicsCompressor();
  master.threshold.value = -12; master.ratio.value = 6; master.attack.value = 0.003; master.release.value = 0.15;
  master.connect(c.destination);
  const bed = c.createGain(); bed.connect(master);
  const rnd = c.createBuffer(1, rate * 2, rate), d = rnd.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const env = (at: number, len: number, gain: number, rise = 0.01, to: AudioNode = bed) => {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + rise); g.gain.exponentialRampToValueAtTime(0.0008, at + len);
    g.connect(to);
    return g;
  };
  const tone = (type: OscillatorType, f: number, at: number, len: number, gain: number, f2 = f, rise = 0.01, to: AudioNode = bed) => {
    const o = c.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f2, at + len);
    o.connect(env(at, len, gain, rise, to)); o.start(at); o.stop(at + len + 0.05);
  };
  const hiss = (kind: BiquadFilterType, f: number, at: number, len: number, gain: number, f2 = f, rise = 0.01, q = 0.8, to: AudioNode = bed) => {
    const n = c.createBufferSource(), b = c.createBiquadFilter();
    n.buffer = rnd; n.loop = true; b.type = kind; b.Q.value = q; b.frequency.setValueAtTime(f, at); b.frequency.exponentialRampToValueAtTime(f2, at + len);
    n.connect(b).connect(env(at, len, gain, rise, to)); n.start(at, at % 1); n.stop(at + len + 0.05);
  };
  const every = (step: number, from: number, to: number, f: (t: number, i: number) => void) => { for (let i = 0, t = from; t < to - 0.05; t = from + ++i * step) f(t, i); };
  const pluck = (f: number, at: number, gain = 0.12) => { tone("triangle", f, at, 0.32, gain); tone("sine", f * 2, at, 0.14, gain * 0.4); };
  const drum = (at: number, gain = 0.3) => { tone("sine", 150, at, 0.22, gain, 52); hiss("lowpass", 900, at, 0.05, gain * 0.5); };
  const clap = (at: number, gain = 0.12) => hiss("bandpass", 1700, at, 0.13, gain, 1300, 0.003);

  // everyone: the tension rises, the shot, the replay winds down, and "ba-dum-tss" after the punchline
  hiss("bandpass", 300, Math.max(0, p.kill - 1.3), 1.3, 0.16, 4200, 1.2, 1.4);
  for (const [at, k] of [[p.kill, 1], [p.kill2, 0.5]] as const) { tone("sine", 165, at, 0.6, 0.9 * k, 36, 0.004, master); hiss("lowpass", 6000, at, 0.28, 0.55 * k, 500, 0.002, 0.7, master); }
  tone("sawtooth", 520, p.replay - 0.12, 0.5, 0.05, 70);
  const joke = p.say[2] + s.cuts[2]![1];
  drum(joke - 0.02, 0.34); drum(joke + 0.13, 0.34); hiss("highpass", 5200, joke + 0.28, 0.6, 0.16, 7000, 0.003);

  if (s.id === "cricket") { // a stadium: the crowd holds its breath, then roars; a drum line under it
    hiss("bandpass", 650, 0, T, 0.05, 700, 0.6, 0.5); hiss("bandpass", 900, p.kill + 0.05, 2.9, 0.42, 1300, 0.25, 0.5);
    for (let i = 0; i < 5; i++) tone("sine", 1500 + i * 170, p.kill + 0.25 + i * 0.21, 0.4, 0.03, 2300 + i * 120, 0.15); // whistles
    every(0.6, 0, p.kill, (t) => { drum(t, 0.18); drum(t + 0.3, 0.09); clap(t + 0.3, 0.06); });
    every(0.3, p.replay, T, (t, i) => { drum(t, i % 2 ? 0.08 : 0.17); if (i % 4 > 1) clap(t, 0.08); });
  } else if (s.id === "bus") { // the engine, the horn and slaps on the side of the bus
    const hum = c.createGain(); hum.gain.value = 0.5; hum.connect(bed);
    every(0.085, 0, T, (t) => tone("sawtooth", t > p.kill && t < p.replay ? 74 : 56, t, 0.08, 0.075, 48, 0.01, hum));
    const horn = (t: number, len: number) => { for (const f of [392, 494]) tone("square", f, t, len, 0.055, f, 0.02); };
    horn(0.05, 0.12); horn(0.22, 0.12); horn(p.kill + 0.45, 0.14); horn(p.kill + 0.65, 0.14); horn(p.kill + 0.85, 0.5); horn(p.card, 0.13); horn(p.card + 0.18, 0.3);
    for (const t of [p.kill + 0.1, p.kill + 0.27]) drum(t, 0.4);
    every(0.5, p.replay, T, (t) => { drum(t, 0.17); clap(t + 0.25, 0.1); });
  } else if (s.id === "maa") { // tiptoe strings, a slap of the pan, and the sad trombone
    every(0.36, 0, p.kill - 0.1, (t, i) => pluck([220, 262, 247, 294][i % 4]!, t, 0.1));
    tone("square", 1240, p.kill + 0.1, 0.5, 0.05, 1180); tone("triangle", 2630, p.kill + 0.1, 0.7, 0.08, 2600); // the pan
    [311, 294, 277, 247].forEach((f, i) => tone("sawtooth", f, p.kill + 0.55 + i * 0.27, i === 3 ? 0.8 : 0.25, 0.07, i === 3 ? 205 : f * 0.97, 0.03));
    every(0.32, p.replay, T, (t, i) => pluck([196, 247, 220, 262, 196, 233, 220, 185][i % 8]!, t, 0.09));
  } else if (s.id === "mama") { // a one-string tune, a spoon in a glass, and the cup breaking
    const tune = [294, 330, 392, 440, 392, 330, 294, 247];
    every(0.3, 0, p.kill, (t, i) => pluck(tune[i % 8]!, t, 0.1)); every(0.3, p.replay, T, (t, i) => { pluck(tune[(i * 3) % 8]!, t, 0.1); if (i % 2 === 0) drum(t, 0.12); });
    every(0.17, 0.15, 1.1, (t) => tone("sine", 3100, t, 0.12, 0.05, 3050));
    for (let i = 0; i < 9; i++) tone("sine", 2400 + ((i * 977) % 2600), p.kill + 0.1 + i * 0.035, 0.35, 0.06);
    hiss("highpass", 4500, p.kill + 0.08, 0.4, 0.22, 6000, 0.002);
  } else if (s.id === "news") { // the headline sting and the ticking clock under it
    const sting = (t: number, g = 0.07) => [[392, 0], [392, 0.14], [587, 0.28], [784, 0.56]].forEach(([f, o]) => { for (const k of [1, 1.5]) tone("sawtooth", f! * k, t + o!, o === 0.56 ? 0.7 : 0.16, g, f! * k, 0.012); drum(t + o!, 0.26); });
    sting(0.02, 0.05); sting(p.kill + 0.1); sting(p.card, 0.05);
    every(0.25, 0.9, p.kill, (t, i) => tone("square", i % 4 ? 1050 : 1400, t, 0.04, 0.035)); every(0.25, p.replay, p.card, (t, i) => { tone("square", i % 4 ? 1050 : 1400, t, 0.04, 0.035); if (i % 2 === 0) tone("sawtooth", 98, t, 0.22, 0.09); });
  } else { // the scooter pulls up, the bell rings, the app is pleased
    every(0.055, 0, 1.3, (t) => tone("square", 95 - t * 22, t, 0.05, 0.055, 70)); hiss("bandpass", 2500, 1.15, 0.35, 0.09, 900, 0.05, 4);
    const bell = (t: number) => { tone("sine", 988, t, 0.6, 0.2); tone("sine", 784, t + 0.32, 0.9, 0.2); };
    bell(Math.max(1.4, p.kill - 1.2)); [784, 988, 1175, 1568].forEach((f, i) => tone("triangle", f, p.kill + 0.35 + i * 0.09, 0.35, 0.13));
    every(0.25, p.replay, T, (t, i) => { if (i % 2 === 0) drum(t, 0.17); else clap(t, 0.08); pluck([392, 494, 587, 494, 440, 523, 659, 523][i % 8]!, t, 0.07); });
    for (let i = 0; i < 5; i++) tone("sine", 1175 * 1.06 ** (i * 2), star(p, i), 0.25, 0.11); // the stars fill up
  }

  if (voice) p.say.forEach((at, i) => { // the bed steps back while someone talks
    const n = c.createBufferSource(), [from, len] = s.cuts[i]!;
    n.buffer = voice; n.connect(master); n.start(at, from, len + 0.12);
    bed.gain.setTargetAtTime(0.55, Math.max(0, at - 0.05), 0.04); bed.gain.setTargetAtTime(1, at + len, 0.08);
  });
  const out = await c.startRendering(), o = out.getChannelData(0);
  let peak = 0;
  for (const v of o) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < o.length; i++) o[i] = o[i]! * (0.9 / (peak || 1)); // as loud as the other videos in a feed
  return out;
}

/** How open the mouth is, 0-1, forty times a second. */
export function mouth(s: Speaker, p: Plan, voice: AudioBuffer | null): Float32Array {
  const out = new Float32Array(Math.ceil(p.total * 40) + 1);
  if (!voice) return out;
  const d = voice.getChannelData(0), hop = voice.sampleRate / 40;
  p.say.forEach((at, i) => {
    const [from, len] = s.cuts[i]!;
    for (let k = 0; k < len * 40; k++) {
      let sum = 0; const a = Math.floor((from + k / 40) * voice.sampleRate);
      for (let j = 0; j < hop; j += 4) sum += (d[a + j] ?? 0) ** 2;
      out[Math.round(at * 40) + k] = Math.min(1, Math.sqrt(sum / (hop / 4)) * 5);
    }
  });
  return out;
}
const star = (p: Plan, i: number) => p.say[2] + 1.1 + i * 0.27;

// ---- picture ----

export interface Scene { me: string; foe: string; score: string; site: string }
type Pen = CanvasRenderingContext2D;

const oval = (x: Pen, cx: number, cy: number, rx: number, ry: number, fill: string, a0 = 0, a1 = Math.PI * 2) => { x.fillStyle = fill; x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, a0, a1); x.fill(); };
const box = (x: Pen, a: number, b: number, w: number, h: number, r: number, fill: string) => { x.fillStyle = fill; x.beginPath(); x.roundRect(a, b, w, h, r); x.fill(); };
const line = (x: Pen, pts: number[], color: string, width: number) => { x.strokeStyle = color; x.lineWidth = width; x.lineCap = x.lineJoin = "round"; x.beginPath(); for (let i = 0; i < pts.length; i += 2) x.lineTo(pts[i]!, pts[i + 1]!); x.stroke(); };

/** The character, drawn: a head 200 units across around (0, 0), shoulders below. `open`: the mouth. `shock`: wide eyes. */
function person(x: Pen, id: string, t: number, open: number, shock: boolean) {
  const skin = { cricket: "#c98d5e", bus: "#9a6238", maa: "#d39a6a", mama: "#a86d40", news: "#d8a274", rider: "#b87a4b" }[id]!, hair = id === "mama" ? "#8d8d8d" : "#1d1412";
  const wave = Math.sin(t * 7) * (0.05 + open * 0.16);
  if (id === "maa") { oval(x, 0, 12, 128, 142, "#d81b72"); box(x, -128, 20, 256, 170, 40, "#d81b72"); }
  if (id === "news") { oval(x, 0, -10, 116, 122, hair); oval(x, 0, -128, 42, 34, hair); }
  // shoulders and clothes
  box(x, -138, 108, 276, 160, 62, { cricket: "#17307f", bus: "#e9b949", maa: "#b0125a", mama: "#f1efe6", news: "#0d5c63", rider: "#7c4dff" }[id]!);
  box(x, -34, 70, 68, 62, 20, skin);
  if (id === "cricket" || id === "news") { x.fillStyle = "#fff"; x.beginPath(); x.moveTo(-40, 110); x.lineTo(40, 110); x.lineTo(0, 190); x.fill(); if (id === "cricket") line(x, [0, 128, 0, 182], "#d5112b", 16); }
  if (id === "bus" || id === "mama") for (let i = 0; i < 5; i++) line(x, [-86 + i * 13, 112, -112 + i * 13, 240], i % 2 ? "#fff" : "#d5112b", 13); // the gamcha over a shoulder
  if (id === "rider") line(x, [-60, 118, -46, 240, 46, 240, 60, 118], "#2a1470", 13); // bag straps
  // head
  if (id !== "maa") { oval(x, -96, 6, 17, 24, skin); oval(x, 96, 6, 17, 24, skin); }
  oval(x, 0, 0, 96, 106, skin);
  if (id === "cricket" || id === "bus" || id === "mama") oval(x, 0, -34, 100, 78, hair, Math.PI * 1.02, Math.PI * 1.98);
  if (id === "maa" || id === "news") { oval(x, 0, -40, 99, 72, hair, Math.PI, Math.PI * 2); oval(x, 0, -32, 66, 36, skin); }
  // eyes, brows, nose, mouth
  const blink = t % 2.7 < 0.1 && !shock, up = shock ? 14 : open * 9;
  for (const e of [-38, 38]) {
    if (blink) line(x, [e - 15, -6, e + 15, -6], "#1d1412", 6);
    else { oval(x, e, -6, shock ? 23 : 18, shock ? 25 : 18, "#fff"); oval(x, e + 2, -5, shock ? 7 : 9.5, shock ? 7 : 9.5, "#1d1412"); }
    line(x, [e - 21, -34 - up + (e < 0 ? 0 : -3), e + 21, -34 - up + (e < 0 ? -3 : 0)], hair, 8);
  }
  line(x, [2, 6, 10, 26, -4, 28], "rgba(60,25,10,0.5)", 5);
  const m = 5 + open * 31;
  oval(x, 0, 58, 32 - open * 5, m, "#5a1220"); if (open > 0.3) { oval(x, 0, 58 + m * 0.5, 18, m * 0.4, "#e2606c"); box(x, -20, 58 - m + 3, 40, 8, 3, "#fff"); }
  if (id === "bus" || id === "mama") line(x, [-34, 42, -12, 36, 0, 40, 12, 36, 34, 42], hair, 13);
  if (id === "maa") oval(x, 17, 24, 4.5, 4.5, "#ffd21f");
  if (id === "news") { x.strokeStyle = "#111"; x.lineWidth = 6; for (const e of [-38, 38]) { x.beginPath(); x.roundRect(e - 29, -30, 58, 48, 14); x.stroke(); } line(x, [-9, -10, 9, -10], "#111", 6); }
  if (id === "cricket") { x.strokeStyle = "#111"; x.lineWidth = 14; x.beginPath(); x.arc(0, -8, 108, Math.PI * 1.08, Math.PI * 1.92); x.stroke(); box(x, -122, -24, 34, 62, 14, "#d5112b"); box(x, 88, -24, 34, 62, 14, "#d5112b"); line(x, [-104, 34, -84, 84, -44, 84], "#111", 8); oval(x, -40, 82, 13, 11, "#111"); }
  if (id === "rider") { oval(x, 0, -28, 114, 100, "#ffb300", Math.PI, Math.PI * 2); box(x, -116, -42, 232, 26, 12, "#e65100"); line(x, [-90, -10, -58, 104, 58, 104, 90, -10], "#2a1470", 8); }
  // what they hold, waved as they talk
  x.save(); x.translate(142, 150); x.rotate(wave);
  if (id === "cricket") { line(x, [0, 60, 0, -10], "#444", 14); oval(x, 0, -30, 24, 30, "#222"); }
  if (id === "bus") for (let i = 0; i < 4; i++) { x.save(); x.rotate(-0.45 + i * 0.28); box(x, -19, -104, 38, 88, 4, ["#3f9b5b", "#c98a3a", "#5a78b8", "#3f9b5b"][i]!); oval(x, 0, -60, 9, 13, "rgba(255,255,255,0.75)"); x.restore(); }
  if (id === "maa") { line(x, [0, 60, 0, -52], "#7a4a22", 13); box(x, -25, -124, 50, 78, 10, "#c9ced6"); for (const k of [-10, 0, 10]) line(x, [k, -108, k, -66], "#7d8590", 4); }
  if (id === "mama") { box(x, -28, -52, 56, 66, 9, "rgba(255,255,255,0.55)"); box(x, -24, -34, 48, 44, 7, "#b5651d"); for (const k of [-10, 10]) line(x, [k, -64, k + Math.sin(t * 4 + k) * 7, -82, k, -102], "rgba(255,255,255,0.65)", 6); }
  if (id === "news") { box(x, -40, -46, 80, 96, 5, "#fff"); for (let i = 0; i < 4; i++) line(x, [-26, -26 + i * 18, 26, -26 + i * 18], "#a5adba", 5); }
  if (id === "rider") { box(x, -50, -64, 100, 90, 8, "#c98a4b"); box(x, -10, -64, 20, 90, 0, "#e9d3a8"); }
  x.restore();
  if (id === "cricket" || id === "bus" || id === "mama") oval(x, 142, 152, 25, 23, skin); else oval(x, 142, id === "maa" ? 176 : 186, 25, 23, skin); // the hand
}

/** Draws the video at `t`. `film(sec, zoom)` paints the match, as seen `sec` seconds from the kill, into the 720 px square at (0, 170). */
export function paint(x: Pen, s: Speaker, p: Plan, t: number, d: Scene, lips: Float32Array, lead: number, film: (sec: number, zoom: number) => void) {
  const W = 720, H = 1280, TOP = 170, [bg, plate, ink, accent] = s.look, fill = (v: string) => v.replace("{foe}", d.foe).replace("{me}", d.me).replace("{score}", d.score);
  const text = (v: string, cx: number, y: number, size: number, color: string, room = W - 48, pop = 1, edge = "") => {
    x.font = `800 ${size}px ${FONT}`;
    const k = Math.min(1, room / x.measureText(v).width) * pop;
    x.save(); x.translate(cx, y); x.scale(k, k);
    if (edge) { x.strokeStyle = edge; x.lineWidth = size * 0.2; x.lineJoin = "round"; x.strokeText(v, 0, 0); }
    x.fillStyle = color; x.fillText(v, 0, 0); x.restore();
  };
  const rays = (cy: number) => { // the poster's sunburst, turning
    x.fillStyle = bg; x.fillRect(0, 0, W, H); x.fillStyle = "rgba(255,255,255,0.08)";
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + t * 0.25; x.beginPath(); x.moveTo(W / 2, cy); x.arc(W / 2, cy, 1100, a, a + 0.26); x.fill(); }
  };
  const open = lips[Math.min(lips.length - 1, Math.round(t * 40))]!, say = caption(s, p, t), pop = Math.min(1, 0.75 + say.age * 2.5);
  x.textAlign = "center"; x.textBaseline = "middle";

  if (t >= p.card) { // the dare
    const a = t - p.card, big = Math.min(1, 0.4 + a * 4);
    rays(520);
    text("শোধ নিবি?", W / 2, 170, 168, accent, W - 60, big, plate);
    x.save(); x.translate(W / 2 - 14, 520 - Math.abs(Math.sin(t * 8)) * 12); x.scale(1.45, 1.45); person(x, s.id, t, open, false); x.restore();
    box(x, 0, 880, W, 400, 0, plate); box(x, 0, 880, W, 8, 0, accent);
    text(say.text, W / 2, 950, 58, ink, W - 60, pop);
    text(d.me, W / 2 - 170, 1060, 50, ink, 300); text(d.score, W / 2 + 170, 1060, 96, accent, 300);
    text(d.site, W / 2, 1165, 40, ink);
    return;
  }

  rays(1100);
  const since = t - p.kill, since2 = t - p.kill2, again = t >= p.replay, dead = since >= 0;
  // the match, closing in on the kill; the picture jumps when it lands
  const jolt = Math.max(0, 1 - since / 0.4) * +dead + 0.5 * Math.max(0, 1 - since2 / 0.3) * +(since2 >= 0);
  const near = again ? 1.35 + 0.5 * ((t - p.replay) / (p.card - p.replay)) : dead ? 1.3 + 0.12 * Math.min(1, since) : 1 + 0.3 * Math.max(0, 1 + since / 1.2) ** 2;
  x.save();
  x.beginPath(); x.rect(0, TOP, W, W); x.clip();
  x.translate(Math.sin(t * 91) * 22 * jolt, Math.cos(t * 77) * 22 * jolt);
  film(filmAt(p, t, lead), near);
  x.restore();
  const flash = Math.max(1 - Math.abs(since) / 0.09, again ? 0.7 - Math.abs(since2) / 0.09 : 0);
  if (flash > 0) { x.fillStyle = `rgba(255,255,255,${flash * 0.85})`; x.fillRect(0, TOP, W, W); }
  if (again) {
    if (since2 > -0.7 && since2 < 0.35) { // point at them
      x.strokeStyle = accent; x.lineWidth = 9; x.beginPath(); x.arc(W / 2, TOP + W / 2, 118 + Math.sin(t * 9) * 8, 0, Math.PI * 2); x.stroke();
      text(d.foe, W / 2, TOP + 172, 50, "#fff", 420, 1, "#111");
    }
    box(x, 20, TOP + 20, 160, 52, 10, "rgba(0,0,0,0.6)"); text("রিপ্লে", 100, TOP + 48, 34, "#fff", 140);
  } else if (dead) {
    x.font = `92px ${FONT}`;
    for (let i = 0; i < 12; i++) { // their emoji, thrown out of the kill
      const a = i * 2.4, v = 260 + ((i * 137) % 240), k = Math.min(since, 2.2);
      x.save(); x.translate(W / 2 + Math.cos(a) * v * k, TOP + W / 2 + Math.sin(a) * v * k - 260 * k + 620 * k * k); x.rotate(a + since * 5); x.scale(0.8, 0.8); x.fillStyle = "#fff"; if (k < 2.2) x.fillText(s.emoji, 0, 0); x.restore();
    }
    x.save(); x.translate(W / 2, TOP + 270); x.rotate(-0.13); text(s.stamp, 0, 0, 170, accent, W - 90, 1 + 0.6 * Math.max(0, 1 - since / 0.16), "#111"); x.restore();
  }
  // the strip under the picture: a scoreboard, a ticket, a ticker
  box(x, 0, TOP + W - 74, W, 74, 0, plate); box(x, 0, TOP + W - 78, W, 5, 0, accent);
  if (s.id === "news") {
    const v = fill(s.strip); x.font = `800 40px ${FONT}`; const w = x.measureText(v).width;
    x.save(); x.textAlign = "left"; x.fillStyle = ink; for (let k = -((t * 170) % w); k < W; k += w) x.fillText(v, k, TOP + W - 35); x.restore();
  } else {
    let v = fill(s.strip);
    if (s.id === "rider") { let n = 0; while (n < 5 && t >= star(p, n)) n++; v = v.replace("☆☆☆☆☆", "★".repeat(n) + "☆".repeat(5 - n)); }
    text(v, W / 2, TOP + W - 35, 42, ink);
  }
  // the plate on top, and who this is about
  box(x, 0, 0, W, 62, 0, plate); if (t % 1 < 0.6) oval(x, 32, 32, 10, 10, "#ff2d3d");
  text(`${s.emoji} ${s.title}`, W / 2 + 14, 33, 34, ink, W - 110);
  text(dead ? `${d.foe} শেষ!` : `${d.foe}, সাবধান!`, W / 2, 118, 84, dead ? accent : "#fff", W - 48, dead ? 1 + 0.35 * Math.max(0, 1 - since * 5) : 1, plate);
  // the character and what they're saying
  x.save(); x.translate(140, 1068 - open * 10); x.scale(0.86, 0.86); x.rotate(Math.sin(t * 5) * 0.025); person(x, s.id, t, open, dead && !again); x.restore();
  box(x, 288, 922, 412, 234, 30, "#fff"); x.fillStyle = "#fff"; x.beginPath(); x.moveTo(296, 1000); x.lineTo(258, 1040); x.lineTo(296, 1056); x.fill();
  x.font = `800 58px ${FONT}`;
  const rows: string[] = [""];
  for (const w of say.text.split(" ")) { const v = `${rows.at(-1)} ${w}`.trim(); if (x.measureText(v).width < 372 || !rows.at(-1)) rows[rows.length - 1] = v; else rows.push(w); }
  const size = rows.length > 3 ? 46 : 58, step = size * 1.15;
  rows.forEach((v, i) => text(v, 494, 1044 + (i - (rows.length - 1) / 2) * step, size, "#141414", 384, pop));
  text(`${d.me} · ${d.site}`, 494, 1206, 32, "#fff", 400, 1, plate);
}
