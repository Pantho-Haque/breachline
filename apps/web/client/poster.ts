// The duel's posters: 1080 × 1350, drawn in the browser from the match. Five looks people here already share: a match
// result, breaking news, a lost-person notice, an exam marksheet and a player card. Everything is drawn or rendered from
// the game (no photos, no real channel, board or brand); jokes are on how you played, never on who you are.
import { pub } from "../lib/pub";
import { DUEL_SECONDS, PLACE, type Duel, type DuelStats } from "../lib/duel";

export const POSTER = { w: 1080, h: 1350 };
export const FONT = 'Poster, "Bangla MN", "Bangla Sangam MN", "Nirmala UI", "Noto Sans Bengali", "Hind Siliguri", Vrinda, sans-serif';
export const bn = (n: number) => n.toLocaleString("bn-BD", { useGrouping: true });
export const POSTERS = [{ id: "news", name: "Breaking news" }, { id: "result", name: "Match result" }, { id: "lost", name: "Lost notice" }, { id: "marks", name: "Marksheet" }, { id: "card", name: "Player card" }] as const;
export type PosterId = (typeof POSTERS)[number]["id"];

export interface PosterData { duel: Duel; stats: DuelStats; name: string; hero: string; site: string }

/** The lettering (Baloo Da 2 ExtraBold, public/fonts), fetched once. If it can't be, the device's own Bangla font does. */
let lettering: Promise<unknown> | undefined;
export const posterFont = () => (lettering ??= Promise.all([["bengali", "U+0951-0952, U+0964-0965, U+0980-09FE, U+200C-200D, U+25CC"], ["latin", "U+0000-00FF, U+2000-200B, U+200E-206F, U+2212"]].map(async ([part, unicodeRange]) =>
  document.fonts.add(await new FontFace("Poster", `url(/fonts/baloo-da-2-${part}.woff2)`, { weight: "800 900", unicodeRange }).load())))
  .catch(() => { lettering = undefined; }));

const pictures = new Map<string, Promise<HTMLImageElement | null>>();
export const picture = (src: string) => {
  if (!pictures.has(src)) pictures.set(src, new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => { pictures.delete(src); r(null); }; i.src = src; }));
  return pictures.get(src)!;
};

// ---- what they say ----
/** The exam: each subject's mark and grade, the average out of 5, the stamp and the teacher's remark. */
export function marksheet(s: DuelStats) {
  const grade = (v: number, steps: number[]) => { const i = steps.findIndex((x) => v >= x); return i < 0 ? 4 : i; }, letters = ["এ+", "এ", "বি", "সি", "এফ"], points = [5, 4, 3, 2, 0];
  const rows = ([["পয়েন্ট", s.score, [800, 500, 300, 100]], ["কিল", s.kills, [8, 5, 3, 1]], ["হেডশট", s.headshots, [4, 3, 2, 1]], ["নিশানা (%)", s.accuracy, [40, 30, 20, 10]]] as [string, number, number[]][])
    .map(([subject, mark, steps]) => ({ subject, mark, g: grade(mark, steps) }));
  const gpa = rows.reduce((a, r) => a + points[r.g]!, 0) / rows.length;
  return {
    rows: [...rows.map((r) => ({ subject: r.subject, mark: r.mark, grade: letters[r.g]!, fail: r.g === 4 })), { subject: "দয়ামায়া", mark: s.kills ? 0 : 100, grade: s.kills ? "এফ" : "এ+", fail: s.kills > 0 }], // mercy: not in the average
    gpa,
    stamp: gpa === 5 ? "গোল্ডেন" : gpa >= 3 ? "পাশ" : gpa >= 1.5 ? "টেনেটুনে পাশ" : "ফেল",
    remark: gpa >= 4 ? "খেলা ভালো, এবার পড়ালেখায় মন দিতে হবে।" : gpa >= 2.5 ? "চেষ্টা আছে, নিশানা মাঝে মাঝে ছুটিতে যায়।" : "আগামীকাল অভিভাবক সাথে নিয়ে আসতে হবে।",
  };
}
export const rating = (s: DuelStats) => Math.max(40, Math.min(99, Math.round(50 + s.score / 20)));
/** Excuses on the notice's tear-off strips. */
const EXCUSES = ["নেট স্লো ছিল", "চার্জ ছিল না", "আম্মু ডাকছিল", "ল্যাগ মারছিল", "হাত ঘামছিল", "কারেন্ট গেছিল", "ওয়ার্ম আপ ছিল", "ইচ্ছা করে হারছি"];

// ---- drawing ----
type G = CanvasRenderingContext2D;
type Align = "left" | "center" | "right";
/** Text at `size`, or the biggest that fits `max`. (x, y) is the middle of its height. */
function text(g: G, s: string, x: number, y: number, size: number, max: number, fill: string, align: Align = "center") {
  g.font = `800 ${size}px ${FONT}`;
  const w = g.measureText(s).width;
  if (w > max) g.font = `800 ${(size * max) / w}px ${FONT}`;
  g.textAlign = align; g.textBaseline = "middle"; g.fillStyle = fill; g.fillText(s, x, y);
}
/** Text over several lines, from the top line's middle down; returns the next line's y. */
function para(g: G, s: string, x: number, y: number, size: number, max: number, line: number, fill: string) {
  g.font = `800 ${size}px ${FONT}`; g.textAlign = "left"; g.textBaseline = "middle"; g.fillStyle = fill;
  let row = "";
  for (const word of s.split(" ")) {
    const next = row ? `${row} ${word}` : word;
    if (row && g.measureText(next).width > max) { g.fillText(row, x, y, max); y += line; row = word; } else row = next;
  }
  g.fillText(row, x, y, max);
  return y + line;
}
const box = (g: G, fill: string | CanvasGradient, x: number, y: number, w: number, h: number) => { g.fillStyle = fill; g.fillRect(x, y, w, h); };
const poly = (g: G, fill: string | CanvasGradient, ...p: number[]) => { g.fillStyle = fill; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i]!, p[i + 1]!); g.fill(); };
/** `img` filling a box; `at` 0..1 picks which side is kept when it is cropped. */
function cover(g: G, img: HTMLImageElement | null, x: number, y: number, w: number, h: number, at = 0.5) {
  if (!img) return;
  const k = Math.max(w / img.width, h / img.height), sw = w / k, sh = h / k;
  g.drawImage(img, (img.width - sw) * at, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
/** A hero cut-out, `h` tall, standing on x (middle), y (top). Made lighter; grey; or a black shape (nobody has come yet). */
function stand(g: G, img: HTMLImageElement | null, x: number, y: number, h: number, o: { flip?: boolean; light?: number; grey?: boolean; shade?: string; shadow?: string } = {}) {
  if (!img) return;
  const w = Math.round((img.width / img.height) * h), c = document.createElement("canvas"); c.width = w; c.height = h;
  const f = c.getContext("2d")!, put = () => f.drawImage(img, 0, 0, w, h);
  // (canvas filters don't exist in Safari: blending does the same)
  put();
  if (o.shade) { f.globalCompositeOperation = "source-in"; f.fillStyle = o.shade; f.fillRect(0, 0, w, h); } else {
    f.globalCompositeOperation = "lighter"; f.globalAlpha = o.light ?? 0.3; put(); f.globalAlpha = 1;
    if (o.grey) { f.globalCompositeOperation = "saturation"; f.fillStyle = "#808080"; f.fillRect(0, 0, w, h); }
    f.globalCompositeOperation = "destination-in"; put();
  }
  g.save(); g.translate(x, y); if (o.flip) g.scale(-1, 1);
  if (o.shadow) { g.shadowColor = o.shadow; g.shadowOffsetX = 18; g.shadowOffsetY = 10; }
  g.drawImage(c, -w / 2, 0); g.restore();
}

interface Scene extends PosterData { g: G; me: HTMLImageElement | null; foe: HTMLImageElement | null; place: HTMLImageElement | null; w: number; h: number; pts: number; theirs: number; tie: boolean; won: boolean }

const DRAW: Record<PosterId, (s: Scene) => void> = {
  result({ g, w, h, me, foe, place, duel, stats, name, site, pts, theirs, tie, won }) {
    const rival = duel.rival;
    cover(g, place, 0, 0, w, h);
    g.globalAlpha = 0.86; box(g, "#1d2fc4", 0, 0, w, h); poly(g, "#ff5a1f", 0, 0, 670, 0, 410, h, 0, h); g.globalAlpha = 1;
    for (let x = -300; x < w; x += 92) poly(g, "rgba(0,0,0,.08)", x + 260, 0, x + 306, 0, x + 46, h, x, h);
    poly(g, "#fff", 659, 0, 681, 0, 421, h, 399, h);
    stand(g, foe, 830, 190, 1230, { flip: true, shade: rival ? undefined : "#0a1030" });
    stand(g, me, 262, 130, 1360, { shadow: "rgba(0,0,0,.28)" });
    if (!rival) text(g, "?", 840, 420, 300, 300, "#ffd60a");
    const dark = g.createLinearGradient(0, h - 520, 0, h - 280); dark.addColorStop(0, "rgba(5,8,30,0)"); dark.addColorStop(1, "rgba(5,8,30,.95)"); box(g, dark, 0, h - 520, w, 520);
    text(g, "পাড়ার লড়াই", 56, 76, 46, 420, "#fff", "left"); text(g, PLACE[duel.map][0], w - 56, 76, 46, 420, "#fff", "right");
    text(g, name, 56, 976, 68, 460, "#fff", "left"); text(g, rival?.name ?? "আপনি?", w - 56, 976, 68, 460, "#fff", "right");
    poly(g, "#fff", 85, 1022, 1024, 1022, 995, 1182, 56, 1182); poly(g, "#ffd60a", 85, 1022, 540, 1022, 540, 1182, 56, 1182);
    text(g, bn(pts), 306, 1112, 150, 420, "#0a1030"); text(g, rival ? bn(theirs) : "?", 776, 1112, 150, 420, "#1d2fc4");
    text(g, !rival ? "এই স্কোর ভাঙবে কে?" : tie ? "সমান সমান! আবার হবে" : `${won ? name : rival.name} ${bn(Math.abs(pts - theirs))} পয়েন্টে জয়ী`, w / 2, 1232, 60, 960, "#ffd60a");
    text(g, `${bn(stats.kills)} কিল, ${bn(stats.headshots)} হেডশট। পারলে হারাও: ${site}`, w / 2, 1298, 33, 960, "#dfe5ff");
  },

  news({ g, w, h, me, foe, place, duel, stats, name, site, pts, theirs, tie, won }) {
    const rival = duel.rival, where = PLACE[duel.map];
    cover(g, place, 0, 0, w, 960, 0.4);
    const dark = g.createLinearGradient(0, 700, 0, 960); dark.addColorStop(0, "rgba(0,0,0,0)"); dark.addColorStop(1, "rgba(0,0,0,.75)"); box(g, dark, 0, 700, w, 260);
    stand(g, me, 372, 70, 1320, { light: 0.4, shadow: "rgba(0,0,0,.35)" });
    // the other side of the story, picture in picture
    box(g, "#fff", 640, 292, 410, 446);
    g.save(); g.beginPath(); g.rect(650, 302, 390, 426); g.clip();
    box(g, "#ff9d2e", 650, 302, 390, 426); cover(g, place, 650, 302, 390, 426, 0.9);
    stand(g, foe, 850, 330, 860, { flip: true, light: 0.35, shade: rival ? undefined : "#0a1030" });
    box(g, "#0b2a8f", 650, 616, 390, 112); g.restore();
    const sorry = EXCUSES[duel.seed % 5]!;
    text(g, rival ? `${rival.name}:` : "এলাকাবাসী:", 668, 646, 34, 350, "#ffd60a", "left");
    text(g, !rival ? "“কে এই খেলোয়াড়?”" : won && !tie ? `“${sorry}”` : tie ? "“আবার হবে!”" : "“আবার আসিস!”", 668, 694, 38, 356, "#fff", "left");
    box(g, "#e00914", 40, 40, 200, 68); g.fillStyle = "#fff"; g.beginPath(); g.arc(76, 74, 11, 0, 7); g.fill(); text(g, "লাইভ", 100, 78, 44, 130, "#fff", "left");
    box(g, "#0b2a8f", w - 330, 40, 290, 68); text(g, "চ্যানেল পাড়া", w - 185, 78, 44, 260, "#fff");
    box(g, "#ffd60a", w - 330, 108, 290, 50); text(g, "গেমের খবর", w - 185, 136, 34, 260, "#111"); // real place names: nobody may take it for real news
    poly(g, "#e00914", 0, 838, 424, 838, 398, 930, 0, 930); text(g, "ব্রেকিং নিউজ", 40, 890, 64, 340, "#fff", "left");
    box(g, "#fff", 0, 930, w, 246);
    text(g, !stats.kills ? `${where[2]} এসে কাউকে মারেনি ${name}!` : won ? `${where[2]} তাণ্ডব চালাল ${name}!` : `${where[2]} ধরা খেল ${name}!`, 40, 1010, 104, 1000, "#0a0a0a", "left");
    text(g, !stats.kills ? "এলাকাবাসী অবাক, বটেরা খুশি" : `${bn(DUEL_SECONDS)} সেকেন্ডে ${bn(stats.kills)} কিল, ${bn(stats.headshots)} হেডশট`, 40, 1118, 54, 1000, "#b8000b", "left");
    box(g, "#ffd60a", 0, 1176, w, 78);
    text(g, rival ? `${name} ${bn(pts)}, ${rival.name} ${bn(theirs)}। ${tie ? "কেউ ছাড়ে না কাউকে" : `ব্যবধান ${bn(Math.abs(pts - theirs))}`}` : `${name} ${bn(pts)} পয়েন্ট। প্রতিদ্বন্দ্বী খুঁজছে পুরো পাড়া`, 40, 1218, 44, 1000, "#111", "left");
    box(g, "#0b2a8f", 0, 1254, w, 96); text(g, `পারলে হারাও: ${site}`, 40, 1304, 42, 1000, "#fff", "left");
  },

  lost({ g, w, h, me, foe, place, duel, stats, name, site, pts, theirs, tie, won }) {
    const rival = duel.rival, gone = rival ? (won ? { name: rival.name, img: foe, pts: theirs } : { name, img: me, pts }) : null, by = rival && !won ? { name: rival.name, pts: theirs } : { name, pts };
    cover(g, place, 0, 0, w, h); box(g, "rgba(20,16,12,.45)", 0, 0, w, h);
    g.save(); g.translate(w / 2, h / 2); g.rotate(-0.026); g.translate(-450, -610);
    g.shadowColor = "rgba(0,0,0,.55)"; g.shadowBlur = 40; g.shadowOffsetY = 18; box(g, "#fbf8ef", 0, 0, 900, 1220 - 210); g.shadowColor = "transparent";
    // the strips along the bottom, one already taken
    const taken = duel.seed % 8;
    for (let i = 0; i < 8; i++) if (i !== taken) {
      const x = i * 112.5; box(g, "#fbf8ef", x, 1008, 112.5, 222); g.strokeStyle = "#8b867a"; g.lineWidth = 3; g.setLineDash([12, 9]); g.strokeRect(x, 1010, 112.5, 222); g.setLineDash([]);
      g.save(); g.translate(x + 58, 1120); g.rotate(-Math.PI / 2); text(g, EXCUSES[i]!, 0, 0, 40, 204, "#14120f"); g.restore();
    }
    g.fillStyle = "rgba(236,214,140,.88)"; for (const s of [-1, 1]) { g.save(); g.translate(450 + s * 430, 14); g.rotate(s * 0.56); g.fillRect(-95, -29, 190, 58); g.restore(); }
    text(g, "হারানো বিজ্ঞপ্তি", 450, 112, 118, 800, "#c40d12");
    box(g, "#14120f", 56, 200, 380, 460); g.save(); g.beginPath(); g.rect(61, 205, 370, 450); g.clip(); box(g, "#c9c6bd", 61, 205, 370, 450);
    stand(g, gone ? gone.img : foe, 246, 196, 1100, { light: 0.6, grey: true, shade: gone ? undefined : "#14120f" }); g.restore();
    if (!gone) text(g, "?", 246, 380, 200, 200, "#ffd60a");
    text(g, "নাম:", 470, 232, 44, 100, "#14120f", "left"); text(g, gone?.name ?? "জানা নেই", 560, 230, 62, 300, "#14120f", "left");
    const y = para(g, gone ? `সর্বশেষ দেখা গেছে ${PLACE[duel.map][2]}, ${by.name}-এর হাতে ধরা খাওয়ার সময়।` : `${name}-এর স্কোর দেখে ${PLACE[duel.map][0]} থেকে পালিয়েছে।`, 470, 318, 42, 390, 56, "#14120f");
    para(g, gone ? `সাথে ছিল মাত্র ${bn(gone.pts)} পয়েন্ট।` : "সাহস থাকলে ফিরে আসুন।", 470, y + 4, 42, 390, 56, "#14120f");
    box(g, "#14120f", 56, 690, 788, 196);
    text(g, `সন্ধান পেলে জানান: ${by.name}`, 450, 738, 60, 740, "#fff");
    text(g, by.name === name ? `${bn(pts)} পয়েন্ট, ${bn(stats.kills)} কিল, ${bn(stats.headshots)} হেডশট` : `${bn(by.pts)} পয়েন্ট${tie ? "" : " নিয়ে এগিয়ে"}`, 450, 798, 44, 740, "#ffd60a");
    text(g, site, 450, 850, 36, 740, "#fff");
    text(g, "অজুহাত লাগবে? একটা ছিঁড়ে নিন", 450, 950, 56, 800, "#c40d12");
    g.restore();
  },

  marks({ g, w, h, me, duel, stats, name, site, theirs, tie, won }) {
    const rival = duel.rival, m = marksheet(stats), ink = "#12301f", green = "#0f5a34";
    box(g, "#dfe9d8", 0, 0, w, h);
    g.strokeStyle = "rgba(18,90,50,.08)"; g.lineWidth = 2; for (let r = 12; r < 900; r += 11) { g.beginPath(); g.arc(w / 2, h / 2, r, 0, 7); g.stroke(); }
    g.strokeStyle = "#1c6b40"; g.lineWidth = 3; g.strokeRect(32, 32, w - 64, h - 64); g.strokeRect(40, 40, w - 80, h - 80);
    text(g, "পাড়া শিক্ষা বোর্ড", w / 2, 112, 80, 900, green); text(g, `নম্বরপত্র: ${bn(DUEL_SECONDS)} সেকেন্ডের পরীক্ষা`, w / 2, 184, 43, 900, ink);
    box(g, ink, 746, 236, 250, 300); g.save(); g.beginPath(); g.rect(751, 241, 240, 290); g.clip(); box(g, "#7fb6d9", 751, 241, 240, 290); stand(g, me, 871, 212, 760); g.restore();
    text(g, "পরীক্ষার্থী:", 84, 278, 46, 220, ink, "left"); text(g, name, 306, 274, 66, 420, ink, "left");
    text(g, `কেন্দ্র: ${PLACE[duel.map][0]}`, 84, 350, 46, 640, ink, "left");
    text(g, `আচরণ: ${stats.kills >= 5 ? "ভয়ংকর" : stats.kills ? "সন্দেহজনক" : "খুবই ভদ্র"}`, 84, 420, 46, 640, ink, "left");
    text(g, `প্রতিদ্বন্দ্বী: ${rival ? `${rival.name}, ${bn(theirs)} (${tie ? "সমান" : won ? "ফেল" : "পাশ"})` : "কেউ সাহস করেনি"}`, 84, 490, 46, 640, ink, "left");
    const x = [84, 556, 796, 996], top = 570, row = 76;
    box(g, "rgba(255,255,255,.6)", 84, top, 912, row * 6); box(g, green, 84, top, 912, row);
    [{ subject: "বিষয়", mark: "নম্বর", grade: "গ্রেড", fail: false }, ...m.rows].forEach((r, i) => {
      const y = top + row * (i + 0.54), col = i ? ink : "#fff", bad = r.fail ? "#d0141c" : col;
      text(g, r.subject, 112, y, 48, 420, col, "left"); text(g, typeof r.mark === "number" ? bn(r.mark) : r.mark, (x[1]! + x[2]!) / 2, y, 48, 220, bad); text(g, r.grade, (x[2]! + x[3]!) / 2, y, 48, 180, bad);
    });
    g.strokeStyle = ink; g.lineWidth = 2; for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(84, top + row * i); g.lineTo(996, top + row * i); g.stroke(); }
    for (const c of [x[1]!, x[2]!]) { g.beginPath(); g.moveTo(c, top); g.lineTo(c, top + row * 6); g.stroke(); }
    g.lineWidth = 4; g.strokeRect(84, top, 912, row * 6);
    text(g, `জিপিএ ${m.gpa.toLocaleString("bn-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 84, 1106, 118, 560, green, "left");
    g.save(); g.translate(836, 1094); g.rotate(-0.15); g.strokeStyle = "#d0141c"; g.lineWidth = 9; g.beginPath(); g.roundRect(-160, -56, 320, 112, 20); g.stroke(); text(g, m.stamp, 0, 6, 74, 284, "#d0141c"); g.restore();
    text(g, `মন্তব্য: ${m.remark}`, 84, 1208, 42, 912, ink, "left");
    text(g, `পারলে বেশি নম্বর তোলো: ${site}`, 84, 1268, 36, 912, green, "left");
  },

  card({ g, w, h, me, place, duel, stats, name, site, pts }) {
    const r = rating(stats), [hi, mid, lo, back, deep] = r >= 85 ? ["#fff0b0", "#ffc93c", "#f39a12", "#c22a0c", "#2a0713"] : r >= 65 ? ["#ffffff", "#cfdae6", "#93a6bb", "#2f5f9e", "#0a1430"] : ["#ffd9b8", "#e09a5f", "#a85d2a", "#2f7a5a", "#06201a"]; // gold, silver, bronze
    const glow = g.createRadialGradient(w / 2, 560, 60, w / 2, 560, 950); glow.addColorStop(0, mid!); glow.addColorStop(0.5, back!); glow.addColorStop(1, deep!); box(g, glow, 0, 0, w, h);
    for (let i = 0; i < 30; i++) { const a = (i / 30) * 6.2832; g.fillStyle = "rgba(255,255,255,.09)"; g.beginPath(); g.moveTo(w / 2, 590); g.arc(w / 2, 590, 1200, a, a + 0.105); g.fill(); }
    const shape = (x: number, y: number, W: number, H: number) => { g.beginPath(); for (const [a, b] of [[0.5, 0], [0.6, 0.03], [1, 0.03], [1, 0.88], [0.5, 1], [0, 0.88], [0, 0.03], [0.4, 0.03]] as const) g.lineTo(x + a * W, y + b * H); g.closePath(); };
    g.fillStyle = hi!; shape(130, 40, 820, 1130); g.fill();
    g.save(); shape(146, 58, 788, 1094); g.clip();
    const metal = g.createLinearGradient(146, 58, 934, 1000); metal.addColorStop(0, mid!); metal.addColorStop(0.3, hi!); metal.addColorStop(0.55, lo!); metal.addColorStop(0.75, hi!); metal.addColorStop(1, lo!); box(g, metal, 146, 58, 788, 1094);
    g.globalAlpha = 0.28; g.globalCompositeOperation = "luminosity"; cover(g, place, 146, 58, 788, 700); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    stand(g, me, 610, 84, 1150, { light: 0.35, shadow: "rgba(40,10,0,.35)" });
    box(g, deep!, 146, 744, 788, 420); g.restore();
    text(g, bn(r), 306, 244, 190, 240, deep!); text(g, "রেটিং", 306, 352, 48, 220, deep!); text(g, PLACE[duel.map][0], 306, 408, 42, 220, deep!);
    text(g, name, w / 2, 818, 112, 700, "#fff");
    ([[pts, "পয়েন্ট"], [stats.kills, "কিল"], [stats.headshots, "হেডশট"]] as const).forEach(([v, t], i) => { text(g, bn(v), 278 + i * 262, 928, 86, 230, mid!); text(g, t, 278 + i * 262, 996, 40, 230, hi!); });
    text(g, "এই কার্ড হারাতে পারবে?", w / 2, 1234, 64, 960, "#fff"); text(g, site, w / 2, 1300, 38, 960, hi!);
  },
};

export async function drawPoster(canvas: HTMLCanvasElement, id: PosterId, d: PosterData): Promise<void> {
  const rival = d.duel.rival, pts = d.stats.score, theirs = rival?.score ?? 0;
  const [me, foe, place] = await Promise.all([picture(pub(`/portraits/${d.hero}-card.webp`)), picture(pub(`/portraits/${rival?.hero ?? (d.hero === "news" ? "guard" : "news")}-card.webp`)), picture(pub(`/ui/scenes/${d.duel.map}-day.webp`)), posterFont()]);
  canvas.width = POSTER.w; canvas.height = POSTER.h;
  DRAW[id]({ ...d, g: canvas.getContext("2d")!, me, foe, place, ...POSTER, pts, theirs, tie: !!rival && pts === theirs, won: !rival || pts >= theirs });
}
