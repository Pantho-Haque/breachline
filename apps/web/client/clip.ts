// The "খোঁচা" (poke): a duel's best kill as a short upright video with a Bangla taunt, to send to the friend you beat.
// Film runs during play: it keeps the last few seconds as compressed video and sets aside the best kill. makeVideo()
// runs after the match: it plays that kill, replays it slowly under the taunt, and asks for revenge.
import { audioContext } from "./audio";
import { FONT, bn, posterFont } from "./poster";

const SIDE = 480, FPS = 20, KEY = FPS; // a square picture; a frame that stands on its own once a second
const PRE = 2.6, POST = 1.1; // seconds kept before and after the kill
export const VIDEO = { w: 720, h: 1280 };

interface Shot { at: number; victim: string; rank: number }
export interface Clip extends Shot { chunks: EncodedVideoChunk[]; config: VideoDecoderConfig }

/** What to drop from the front: whole stretches, so what is left always starts on a frame that stands on its own. */
export function stale(chunks: readonly { type: string; timestamp: number }[], before: number): number {
  let cut = 0;
  for (let i = 0; i < chunks.length && chunks[i]!.timestamp <= before; i++) if (chunks[i]!.type === "key") cut = i;
  return cut;
}

export class Film {
  /** Off: play without filming (test mode switches this to compare the frame rate). */
  on = true;
  /** Frames and seconds of play with filming on and off: test mode only. */
  stats = { on: { frames: 0, secs: 0 }, off: { frames: 0, secs: 0 } };
  private enc: VideoEncoder | null = null;
  private config: VideoDecoderConfig | null = null;
  private chunks: EncodedVideoChunk[] = [];
  private canvas = document.createElement("canvas");
  private pen: CanvasRenderingContext2D;
  private clock = 0; // seconds filmed: pauses leave no hole
  private last = 0;
  private n = 0;
  private next: Shot | null = null;
  private best: Clip | null = null;
  private done: Promise<Clip | null> | null = null;

  constructor(private src: HTMLCanvasElement) {
    this.canvas.width = this.canvas.height = SIDE;
    this.pen = this.canvas.getContext("2d", { alpha: false })!;
    void this.open().catch(() => { /* no filming here: the poster is still there */ });
  }

  private async open() {
    if (!("VideoEncoder" in globalThis) || !("VideoDecoder" in globalThis)) return;
    for (const codec of ["avc1.42E01F", "vp8"]) {
      const c: VideoEncoderConfig = { codec, width: SIDE, height: SIDE, bitrate: 2_500_000, framerate: FPS, latencyMode: "realtime" };
      if (!(await VideoEncoder.isConfigSupported(c)).supported) continue;
      if (this.done) return; // the match ended first
      const enc = new VideoEncoder({ output: (chunk, meta) => { this.chunks.push(chunk); if (meta?.decoderConfig) this.config = meta.decoderConfig; }, error: () => { this.enc = null; } });
      enc.configure(c);
      this.enc = enc;
      return;
    }
  }

  /** Call right after the game drew a frame (its picture is gone by the next one). `t` in ms. */
  frame(t: number) {
    const gap = (t - this.last) / 1000;
    if (!this.on || !this.enc || this.done || gap < 1 / FPS - 0.004) return;
    this.last = t;
    if (this.enc.encodeQueueSize > 2) return; // the phone can't keep up: skip a picture, never slow the game
    this.clock += Math.min(gap, 0.15);
    const { width: w, height: h } = this.src, s = Math.min(w, h);
    this.pen.drawImage(this.src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, SIDE, SIDE);
    const f = new VideoFrame(this.canvas, { timestamp: Math.round(this.clock * 1e6) });
    this.enc.encode(f, { keyFrame: this.n++ % KEY === 0 });
    f.close();
    if (this.next && this.clock > this.next.at + POST + 0.2) this.keep();
    this.chunks.splice(0, stale(this.chunks, (this.clock - PRE - POST - 0.4) * 1e6));
  }

  /** You killed someone. The higher rank wins, the later one on a tie. */
  kill(victim: string, rank: number) {
    if (this.on && this.enc && rank >= ((this.next ?? this.best)?.rank ?? -1)) this.next = { at: this.clock, victim, rank };
  }

  private keep() {
    const s = this.next!;
    this.next = null;
    const chunks = this.chunks.slice(stale(this.chunks, (s.at - PRE) * 1e6));
    if (this.config && chunks[0]?.type === "key") this.best = { ...s, chunks, config: this.config };
  }

  /** The match is over: the best kill, or null when there was none (or this browser can't film). */
  finish(): Promise<Clip | null> {
    return this.done ??= (async () => {
      const enc = this.enc;
      try { await enc?.flush(); } catch { /* keep what came out */ }
      if (this.next) this.keep();
      this.close();
      return this.best;
    })();
  }
  close() { if (this.enc && this.enc.state !== "closed") this.enc.close(); this.enc = null; this.chunks = []; }
}

/** Short, about the game, never about who someone is. Two lines each: the break is where the voice would pause. */
export const TAUNTS = [
  "মামা,\nনেট স্লো ছিল?", // was your net slow?
  "ঘুমাইতেছিলা\nনাকি?", // were you asleep?
  "ভাই, এইটা\nট্রেনিং ছিল!", // that was only training
  "চা খাইয়া\nআবার আসো", // have some tea and come back
  "স্ক্রিনটা\nমুইছা নিও", // wipe your screen
  "আম্মু ডাকতেছে?\nযাও যাও!", // is your mum calling? off you go
];

const TYPES = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"];
/** MP4 where the browser can write it: TikTok and Messenger don't take WebM everywhere. */
export const videoType = () => "MediaRecorder" in globalThis ? TYPES.find((t) => MediaRecorder.isTypeSupported(t)) : undefined;

// ponytail: every picture of the clip is unpacked at once (about 80 × 0.9 MB); unpack as it plays if small phones run out of memory
async function unpack(c: Clip) {
  const out: Promise<{ t: number; img: ImageBitmap }>[] = [];
  const dec = new VideoDecoder({ output: (f) => out.push(createImageBitmap(f).then((img) => { const t = f.timestamp / 1e6; f.close(); return { t, img }; })), error: () => {} });
  dec.configure(c.config);
  for (const k of c.chunks) dec.decode(k);
  await dec.flush();
  dec.close();
  return Promise.all(out);
}

/** A low thump, and a sad trombone for the taunt: made here, so nobody's recording is used. */
function sounds(ctx: AudioContext, to: AudioNode, t0: number, hits: number[], sad: number) {
  const note = (type: OscillatorType, from: number, end: number, at: number, len: number, gain: number) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t0 + at); o.frequency.exponentialRampToValueAtTime(end, t0 + at + len);
    g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(gain, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + at + len);
    o.connect(g).connect(to); o.start(t0 + at); o.stop(t0 + at + len + 0.05);
  };
  for (const h of hits) note("sine", 170, 38, h, 0.55, 0.9);
  [311, 294, 277].forEach((f, i) => note("sawtooth", f, f * 0.96, sad + i * 0.32, 0.3, 0.16));
  note("sawtooth", 262, 215, sad + 0.96, 0.95, 0.2);
}

export interface VideoText { name: string; score: number; taunt: string; site: string }

/** Films the finished video in real time (about 10 s). Null when `stopped()` or this browser can't. */
export async function makeVideo(clip: Clip, d: VideoText, progress: (part: number) => void, stopped: () => boolean): Promise<Blob | null> {
  const type = videoType();
  if (!type) return null;
  const [frames] = await Promise.all([unpack(clip), posterFont().catch(() => {})]);
  try {
    if (!frames.length || stopped()) return null;
    const cv = document.createElement("canvas"), { w, h } = VIDEO;
    cv.width = w; cv.height = h;
    const x = cv.getContext("2d", { alpha: false })!;
    const from = Math.max(frames[0]!.t, clip.at - PRE), hit = clip.at - from; // the kill, in video time
    const slow = hit + 0.5, slowLen = 4.5, rate = 0.42, hit2 = slow + 1 / rate, // the replay starts a second before the kill
      end = slow + slowLen, total = end + 2.4;
    const text = (s: string, y: number, size: number, color: string, pop = 1) => {
      x.font = `800 ${size}px ${FONT}`;
      const k = Math.min(1, (w - 56) / x.measureText(s).width) * pop;
      x.save(); x.translate(w / 2, y); x.scale(k, k); x.fillStyle = color; x.fillText(s, 0, 0); x.restore();
    };
    const taunt = d.taunt.split("\n");
    const draw = (t: number) => {
      x.textAlign = "center"; x.textBaseline = "middle";
      x.fillStyle = "#ffd21f"; x.fillRect(0, 0, w, h);
      if (t >= end) { // the end card
        const pop = Math.min(1, 0.6 + (t - end) * 3);
        text("শোধ নিবি?", 430, 170, "#d3122a", pop);
        text(d.name, 660, 72, "#111");
        text(bn(d.score), 790, 150, "#111");
        text(d.site, 960, 44, "#111");
        return;
      }
      const again = t >= slow, at = again ? clip.at - 1 + (t - slow) * rate : from + t;
      let f = frames[0]!;
      for (const g of frames) if (g.t <= at) f = g;
      const zoom = again ? 1.15 + 0.35 * (t - slow) / slowLen : 1, s = f.img.width / zoom, o = (f.img.width - s) / 2;
      x.drawImage(f.img, o, o, s, s, 0, 230, w, w);
      const flash = 1 - Math.min(Math.abs(t - hit), Math.abs(t - hit2)) / 0.12;
      if (flash > 0) { x.fillStyle = `rgba(255,255,255,${flash * 0.8})`; x.fillRect(0, 230, w, w); }
      text(t < hit ? `${clip.victim}, সাবধান!` : `${clip.victim} শেষ!`, 125, 92, t < hit ? "#111" : "#d3122a", t < hit ? 1 : 1 + 0.35 * Math.max(0, 1 - (t - hit) * 5));
      if (t >= hit2) taunt.forEach((l, i) => text(l, 1035 + i * 112, 96, "#111", Math.min(1, 0.5 + (t - hit2) * 4)));
      else text(d.name, 1050, 72, "#111");
    };
    for (;;) { // a page in the background stops drawing, which would leave a hole: wait for it, or start over
      while (document.hidden) { if (stopped()) return null; await new Promise((r) => setTimeout(r, 200)); }
      const blob = await take();
      if (blob !== "again") return blob;
    }
    async function take(): Promise<Blob | null | "again"> {
      draw(0);
      const stream = cv.captureStream(30), ctx = audioContext(), parts: Blob[] = [];
      const out = ctx?.state === "running" ? ctx.createMediaStreamDestination() : null; // a sleeping sound engine would hold the video up
      if (ctx && out) { stream.addTrack(out.stream.getAudioTracks()[0]!); sounds(ctx, out, ctx.currentTime + 0.05, [hit, hit2, end], hit2 + 0.1); }
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      const stop = new Promise<void>((r) => { rec.onstop = rec.onerror = () => r(); });
      rec.start();
      const ok = await new Promise<boolean | "again">((r) => {
        const t0 = performance.now();
        const step = () => {
          const t = (performance.now() - t0) / 1000;
          if (stopped()) return r(false);
          if (document.hidden) return r("again");
          draw(Math.min(t, total));
          progress(Math.min(1, t / total));
          if (t < total) requestAnimationFrame(step); else r(true);
        };
        document.addEventListener("visibilitychange", () => { if (document.hidden) r("again"); }, { once: true });
        step();
      });
      if (rec.state !== "inactive") rec.stop();
      await stop;
      for (const tr of stream.getTracks()) tr.stop();
      return ok === true ? (parts.length ? new Blob(parts, { type: type!.split(";")[0] }) : null) : ok ? "again" : null;
    }
  } finally { for (const f of frames) f.img.close(); }
}
