// The duel's cinema poster in the style of Dhaka's rickshaw painting: 1080 × 1350, drawn in the browser from the
// match. All shapes are drawn here (no photos, no real film or brand); the people are the game's own hero pictures.
import { DUEL_SECONDS, PLACE, filmTitle, type Duel, type DuelStats } from "../lib/duel";

export const POSTER = { w: 1080, h: 1350 };
export const FONT = 'Poster, "Bangla MN", "Bangla Sangam MN", "Nirmala UI", "Noto Sans Bengali", "Hind Siliguri", Vrinda, sans-serif';
const C = { red: "#d5112b", deep: "#5b0a2e", yellow: "#ffd21f", orange: "#ff8a00", pink: "#ff3f8e", teal: "#00a6a0", green: "#0b7a3b", blue: "#17307f", cream: "#fff4cf", ink: "#1b0716" };
export const bn = (n: number) => n.toLocaleString("bn-BD", { useGrouping: true });

export interface PosterData { duel: Duel; stats: DuelStats; name: string; hero: string; site: string }

/** The lettering (Baloo Da 2 ExtraBold, public/fonts), fetched once, for the poster only. If it can't be, the device's own Bangla font does. */
let lettering: Promise<unknown> | undefined;
export const posterFont = () => (lettering ??= Promise.all([["bengali", "U+0951-0952, U+0964-0965, U+0980-09FE, U+200C-200D, U+25CC"], ["latin", "U+0000-00FF, U+2000-200B, U+200E-206F, U+2212"]].map(async ([part, unicodeRange]) =>
  document.fonts.add(await new FontFace("Poster", `url(/fonts/baloo-da-2-${part}.woff2)`, { weight: "800 900", unicodeRange }).load())))
  .catch(() => { lettering = undefined; }));

const picture = (src: string) => new Promise<HTMLImageElement | null>((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });

/** Text at the biggest size that fits `max`, outlined; returns nothing. (x, y) is the middle. */
function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, max: number, fill: string, o: { stroke?: string; width?: number; drop?: string } = {}) {
  g.font = `900 ${size}px ${FONT}`;
  const w = g.measureText(s).width;
  if (w > max) { size *= max / w; g.font = `900 ${size}px ${FONT}`; }
  g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  if (o.drop) { g.fillStyle = g.strokeStyle = o.drop; g.lineWidth = o.width ?? 0; for (let i = 14; i > 0; i -= 2) { if (o.width) g.strokeText(s, x + i * 0.7, y + i); g.fillText(s, x + i * 0.7, y + i); } }
  if (o.stroke) { g.strokeStyle = o.stroke; g.lineWidth = o.width ?? 10; g.strokeText(s, x, y); }
  g.fillStyle = fill; g.fillText(s, x, y);
}

function flower(g: CanvasRenderingContext2D, x: number, y: number, r: number, petal: string, heart: string, n = 8) {
  for (const [k, col] of [[1, petal], [0.62, C.cream]] as const) {
    g.fillStyle = col;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.55 * k, y + Math.sin(a) * r * 0.55 * k, r * 0.5 * k, r * 0.24 * k, a, 0, 7); g.fill(); }
  }
  g.fillStyle = heart; g.beginPath(); g.arc(x, y, r * 0.24, 0, 7); g.fill();
}

/** Half a lotus, opening upwards. */
function lotus(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  for (const [k, col] of [[1, C.pink], [0.72, "#ff8fbd"], [0.44, C.cream]] as const) for (let i = -3; i <= 3; i++) {
    g.save(); g.translate(x, y); g.rotate(i * 0.38);
    g.fillStyle = col; g.strokeStyle = C.deep; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-r * 0.3 * k, -r * 0.6 * k, 0, -r * k); g.quadraticCurveTo(r * 0.3 * k, -r * 0.6 * k, 0, 0); g.fill(); g.stroke();
    g.restore();
  }
}

function skyline(g: CanvasRenderingContext2D, seed: number, base: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let x = 60; x < POSTER.w - 60;) {
    const w = 70 + rnd() * 70, h = 170 + rnd() * 260;
    g.fillStyle = [C.blue, C.teal, C.green, "#7a1f8f"][Math.floor(rnd() * 4)]!; g.fillRect(x, base - h, w, h);
    g.fillStyle = C.yellow;
    for (let wy = base - h + 18; wy < base - 20; wy += 36) for (let wx = x + 12; wx < x + w - 16; wx += 26) if (rnd() > 0.35) g.fillRect(wx, wy, 13, 19);
    x += w + 4;
  }
  // the metro on its viaduct
  g.fillStyle = C.cream; g.fillRect(40, base - 96, POSTER.w - 80, 20);
  for (let x = 130; x < POSTER.w; x += 205) g.fillRect(x, base - 80, 26, 80);
  g.fillStyle = C.red; g.beginPath(); g.roundRect(150, base - 156, 620, 60, [8, 44, 6, 6]); g.fill();
  g.fillStyle = "#bfeaff"; for (let x = 172; x < 720; x += 58) g.fillRect(x, base - 142, 40, 22);
}

/** A cut-out hero with a painted outline; `shade` = a black figure (nobody has taken the part yet). */
function actor(img: HTMLImageElement | null, h: number, flip: boolean, shade: boolean): HTMLCanvasElement | null {
  if (!img) return null;
  const w = Math.round((img.width / img.height) * h), pad = 14, make = () => { const c = document.createElement("canvas"); c.width = w + pad * 2; c.height = h + pad * 2; return [c, c.getContext("2d")!] as const; };
  const [flat, f] = make();
  if (flip) { f.translate(flat.width, 0); f.scale(-1, 1); }
  f.drawImage(img, pad, pad, w, h);
  const [line, l] = make();
  l.drawImage(flat, 0, 0); l.globalCompositeOperation = "source-in"; l.fillStyle = shade ? C.yellow : C.cream; l.fillRect(0, 0, line.width, line.height);
  const [out, o] = make();
  for (let i = 0; i < 24; i++) o.drawImage(line, Math.cos((i / 24) * 6.283) * 9, Math.sin((i / 24) * 6.283) * 9);
  if (shade) { f.setTransform(1, 0, 0, 1, 0, 0); f.globalCompositeOperation = "source-in"; f.fillStyle = C.ink; f.fillRect(0, 0, flat.width, flat.height); }
  o.filter = shade ? "none" : "saturate(1.5) contrast(1.1) brightness(1.25)"; // painted colours (ignored where unsupported)
  o.drawImage(flat, 0, 0);
  return out;
}

/** A name on a painted ribbon: the part, then who plays it. */
function ribbon(g: CanvasRenderingContext2D, x: number, y: number, w: number, part: string, who: string, score: string, col: string) {
  g.fillStyle = C.ink; g.beginPath(); g.moveTo(x - w / 2 - 22, y + 14); g.lineTo(x + w / 2 + 22, y + 14); g.lineTo(x + w / 2 + 2, y + 66); g.lineTo(x + w / 2 + 22, y + 118); g.lineTo(x - w / 2 - 22, y + 118); g.lineTo(x - w / 2 - 2, y + 66); g.fill();
  g.fillStyle = col; g.strokeStyle = C.yellow; g.lineWidth = 5; g.beginPath(); g.roundRect(x - w / 2, y, w, 122, 14); g.fill(); g.stroke();
  text(g, part, x, y + 25, 32, w - 40, C.yellow);
  text(g, who, x, y + 65, 44, w - 36, "#fff", { stroke: C.ink, width: 7 });
  text(g, score, x, y + 103, 27, w - 40, C.cream);
}

export async function drawPoster(canvas: HTMLCanvasElement, d: PosterData): Promise<void> {
  const { w, h } = POSTER, { duel, stats } = d, rival = duel.rival, won = !rival || stats.score > rival.score;
  const [me, foe] = await Promise.all([picture(`/portraits/${d.hero}-card.webp`), picture(`/portraits/${rival?.hero ?? (d.hero === "ember" ? "anvil" : "ember")}-card.webp`), posterFont()]);
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d")!;
  // sunburst
  g.fillStyle = C.yellow; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 32; i += 2) { g.fillStyle = i % 4 ? C.orange : "#ff5a3c"; g.beginPath(); g.moveTo(540, 640); g.arc(540, 640, 1100, (i / 32) * 6.2832, ((i + 1) / 32) * 6.2832); g.fill(); }
  const sun = g.createRadialGradient(540, 640, 60, 540, 640, 480); sun.addColorStop(0, "#fffbe0"); sun.addColorStop(1, "#fffbe000"); g.fillStyle = sun; g.fillRect(0, 0, w, h);
  skyline(g, duel.seed, 1010);
  g.fillStyle = C.green; g.fillRect(0, 1005, w, h);
  // the cast: you in front, large; the other part mirrored behind
  const b = actor(foe, 830, true, !rival), a = actor(me, 930, false, false);
  if (b) g.drawImage(b, 760 - b.width / 2, 400);
  if (!rival) text(g, "?", 752, 640, 170, 200, C.yellow, { stroke: C.red, width: 14 });
  if (a) g.drawImage(a, 330 - a.width / 2, 330);
  // floor of flowers, hiding the feet
  g.fillStyle = C.deep; g.beginPath(); g.moveTo(0, 1040); g.quadraticCurveTo(540, 975, w, 1040); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  for (const [x, r] of [[540, 130], [70, 120], [1010, 120]] as const) lotus(g, x, 1066, r);
  // title
  text(g, "ব্রিচলাইন নিবেদিত", 540, 88, 34, 600, C.cream, { stroke: C.deep, width: 9 });
  g.save(); g.translate(540, 240); g.rotate(-0.045);
  text(g, filmTitle(duel.map, stats, rival), 0, 0, 160, 860, C.yellow, { stroke: C.red, width: 20, drop: C.ink });
  g.restore();
  // the parts: whoever scored more is the hero
  const pts = (n: number) => `${bn(n)} পয়েন্ট`;
  ribbon(g, 305, 1058, 400, won ? "নায়ক" : "ভিলেন", d.name, pts(stats.score), won ? C.red : C.blue);
  ribbon(g, 775, 1058, 400, won ? "ভিলেন" : "নায়ক", rival?.name ?? "আপনি?", rival ? pts(rival.score) : "পারলে হারান!", won ? C.blue : C.red);
  text(g, `${PLACE[duel.map][0]} · ${bn(DUEL_SECONDS)} সেকেন্ড · ${bn(stats.kills)} কিল · ${bn(stats.headshots)} হেডশট`, 540, 1218, 32, 880, C.yellow);
  text(g, d.site, 540, 1262, 26, 880, C.cream);
  // painted frame
  const m = 26;
  g.strokeStyle = C.teal; g.lineWidth = 52; g.strokeRect(m, m, w - m * 2, h - m * 2);
  g.strokeStyle = C.yellow; g.lineWidth = 5; g.strokeRect(54, 54, w - 108, h - 108); g.strokeStyle = C.red; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
  const cols = 15, rows = 19;
  for (let i = 0; i <= cols; i++) for (const y of [m, h - m]) flower(g, m + ((w - m * 2) / cols) * i, y, 25, i % 2 ? C.pink : C.yellow, C.red);
  for (let i = 1; i < rows; i++) for (const x of [m, w - m]) flower(g, x, m + ((h - m * 2) / rows) * i, 25, i % 2 ? C.pink : C.yellow, C.red);
}
