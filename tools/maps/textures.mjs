// Step 5a: every generated texture of the Dhaka maps, drawn on canvas by headless Chromium (so Bangla conjuncts shape
// correctly). Nothing here is a photo, a real brand or a phone number: the patterns
// follow what the real streets look like (rain-stained plaster, grilled windows, roll-up shutters, painted buses).
//   facades  4 × 4 bays of 3.2 m (12.8 m), every bay different: res, old, shop, glass, office, net
//   surfaces cement, paver, station (terracotta tile with pale bands), leaf
//   atlases  signs (4 × 10 shop signs), banners (vertical signs, billboards, buses, rickshaw art; cells in banners.json)
// Writes apps/web/public/textures/<dir>/{color,arm,normal}.webp. Font: Noto Sans Bengali (OFL), fetched at build time.
// Usage: E2E_CHROME=<chrome-headless-shell> node tools/maps/textures.mjs [name ...]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const { chromium } = await import(join(root, "apps/web/node_modules/playwright-core/index.mjs"));
const only = process.argv.slice(2);

const LIB = () => {
  let seed = 1;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)], between = (a, b) => a + rnd() * (b - a);
  const layer = (w, h, fill) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); x.fillStyle = fill; x.fillRect(0, 0, w, h); return x; };
  /** Three layers drawn together: colour, height (grey, 128 = the wall face) and roughness (grey). Units: metres, y up. */
  class Tex {
    constructor(px, metres, color = "#fff", s = 1) { seed = s; this.n = px; this.k = px / metres; this.m = metres; this.c = layer(px, px, color); this.h = layer(px, px, "rgb(128,128,128)"); this.r = layer(px, px, "rgb(228,228,228)"); }
    rect(x, y, w, h, color, height, rough) {
      const k = this.k, a = [x * k, this.n - (y + h) * k, w * k, h * k];
      if (color) { this.c.fillStyle = color; this.c.fillRect(...a); }
      if (height !== undefined) { this.h.fillStyle = `rgb(${height},${height},${height})`; this.h.fillRect(...a); }
      if (rough !== undefined) { this.r.fillStyle = `rgb(${rough},${rough},${rough})`; this.r.fillRect(...a); }
    }
    grad(x, y, w, h, top, bottom) { const k = this.k, y0 = this.n - (y + h) * k, g = this.c.createLinearGradient(0, y0, 0, y0 + h * k); g.addColorStop(0, top); g.addColorStop(1, bottom); this.c.fillStyle = g; this.c.fillRect(x * k, y0, w * k, h * k); }
    /** Rain and mould: dark streaks hanging from a ledge at height y. */
    streaks(x, y, w, len, a, n) { for (let i = 0; i < n; i++) { const sx = x + rnd() * w, l = len * between(0.25, 1), t = between(0.02, 0.12); this.grad(sx, y - l, t, l, `rgba(28,26,20,${a * between(0.4, 1)})`, "rgba(28,26,20,0)"); } }
    blotch(x, y, r, color) { const k = this.k, g = this.c.createRadialGradient(x * k, this.n - y * k, 0, x * k, this.n - y * k, r * k); g.addColorStop(0, color); g.addColorStop(1, "rgba(0,0,0,0)"); this.c.fillStyle = g; this.c.fillRect((x - r) * k, this.n - (y + r) * k, 2 * r * k, 2 * r * k); }
    /** Fine grain over everything (tiles: per pixel, no gradient). */
    grain(amount, bump = 0) {
      for (const [ctx, a] of [[this.c, amount], [this.h, bump]]) { if (!a) continue; const d = ctx.getImageData(0, 0, this.n, this.n), p = d.data; for (let i = 0; i < p.length; i += 4) { const v = (rnd() - 0.5) * a; p[i] += v; p[i + 1] += v; p[i + 2] += v; } ctx.putImageData(d, 0, 0); }
    }
    out(bump = 2, detail = 1024) {
      const n = detail, small = (src, blur = 0) => { const x = layer(n, n, "#000"); if (blur) x.filter = `blur(${blur}px)`; x.drawImage(src.canvas, 0, 0, n, n); return x.getImageData(0, 0, n, n).data; };
      const h = small(this.h), hb = small(this.h, 10), r = small(this.r), nx = layer(n, n, "#000"), ax = layer(n, n, "#000"), N = nx.getImageData(0, 0, n, n), A = ax.getImageData(0, 0, n, n);
      const at = (x, y) => h[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const i = (y * n + x) * 4, gx = (at(x + 1, y) - at(x - 1, y)) * bump, gy = (at(x, y + 1) - at(x, y - 1)) * bump, l = Math.hypot(gx, gy, 1);
        N.data[i] = (-gx / l * 0.5 + 0.5) * 255; N.data[i + 1] = (gy / l * 0.5 + 0.5) * 255; N.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; N.data[i + 3] = 255;
        A.data[i] = Math.max(90, 255 - Math.max(0, hb[i] - h[i]) * 2.2); A.data[i + 1] = r[i]; A.data[i + 2] = 0; A.data[i + 3] = 255;
      }
      nx.putImageData(N, 0, 0); ax.putImageData(A, 0, 0);
      return { color: this.c.canvas.toDataURL("image/webp", 0.82), normal: nx.canvas.toDataURL("image/webp", 0.85), arm: ax.canvas.toDataURL("image/webp", 0.8) };
    }
  }
  const CLOTH = ["#b3262d", "#1f5fa8", "#d9a21b", "#2d7d46", "#8a3b8f", "#e07a2e", "#f0ede4", "#26a3a3", "#d8558a"];
  const GOODS = ["#d33a2c", "#f0b323", "#2a8f4f", "#2566b0", "#f3efe2", "#e8772e", "#8e44ad", "#17a2a2", "#c2185b"];
  const bn = (w, px) => `${w} ${px}px "Noto Sans Bengali", "Kohinoor Bangla", sans-serif`;

  // ---- windows and balconies ----
  function grill(t, x, y, w, h, step = 0.13) {
    for (let i = step; i < w; i += step) t.rect(x + i, y, 0.018, h, "#23211f", 190, 150);
    for (const f of [0.18, 0.5, 0.82]) t.rect(x, y + h * f, w, 0.02, "#23211f", 195, 150);
  }
  function pane(t, x, y, w, h, tone = 1) {
    t.rect(x - 0.06, y - 0.06, w + 0.12, h + 0.12, "#8d8a82", 150, 150);
    t.rect(x, y, w, h, "#1b2226", 70, 60);
    t.grad(x, y, w, h, `rgba(120,150,165,${0.45 * tone})`, "rgba(20,28,32,0.2)");
    if (rnd() < 0.6) { const c = pick(CLOTH); t.c.globalAlpha = 0.5; for (let i = 0; i < 5; i++) t.rect(x + (rnd() < 0.5 ? 0 : w * 0.62) + i * 0.07, y, 0.05, h, c); t.c.globalAlpha = 1; }
    t.rect(x + w / 2 - 0.025, y, 0.05, h, "#77746c", 120, 120);
  }
  function chajja(t, x, y, w) { t.rect(x - 0.15, y, w + 0.3, 0.1, "rgba(150,146,136,1)", 215); t.grad(x - 0.15, y - 0.35, w + 0.3, 0.35, "rgba(0,0,0,0.5)", "rgba(0,0,0,0)"); }
  function ac(t, x, y) {
    t.streaks(x, y, 0.8, 1.3, 0.55, 4); t.rect(x, y, 0.8, 0.52, "#d8d6cc", 235, 130); t.rect(x + 0.05, y + 0.05, 0.48, 0.42, "#6d6d68", 215);
    const k = t.k; t.c.strokeStyle = "#2b2b2a"; t.c.lineWidth = 0.02 * k; for (let r = 0.04; r < 0.2; r += 0.05) { t.c.beginPath(); t.c.arc((x + 0.29) * k, t.n - (y + 0.26) * k, r * k, 0, 7); t.c.stroke(); }
    t.rect(x + 0.05, y - 0.06, 0.06, 0.06, "#333"); t.rect(x + 0.69, y - 0.06, 0.06, 0.06, "#333");
  }
  function balcony(t, x, y) {
    t.rect(x + 0.3, y + 0.12, 2.6, 2.6, "#26231f", 40, 240); t.grad(x + 0.3, y + 0.12, 2.6, 2.6, "rgba(0,0,0,0.6)", "rgba(110,100,85,0.45)");
    t.rect(x + 0.6, y + 0.12, 0.85, 2.05, pick(["#5d4630", "#7a6248", "#3f5a54"]), 60); t.rect(x + 1.75, y + 0.9, 0.9, 1.1, "#3c4a50", 60, 60);
    const cl = Math.floor(between(2, 6)); t.rect(x + 0.35, y + 2.05, 2.5, 0.012, "#ddd");
    for (let i = 0, cx = x + 0.45; i < cl; i++) { const w = between(0.25, 0.5), h = between(0.45, 0.95); t.rect(cx, y + 2.05 - h, w, h, pick(CLOTH), 110); t.grad(cx, y + 2.05 - h, w, h, "rgba(255,255,255,0.12)", "rgba(0,0,0,0.25)"); cx += w + between(0.03, 0.2); if (cx > x + 2.6) break; }
    t.rect(x + 0.2, y, 2.8, 0.14, "#a5a196", 235); // slab
    for (let i = 0; i <= 2.7; i += 0.12) t.rect(x + 0.25 + i, y + 0.14, 0.022, 0.92, "#34302b", 210); t.rect(x + 0.2, y + 1.04, 2.8, 0.06, "#4a443c", 225);
    t.streaks(x + 0.2, y, 2.8, 0.9, 0.5, 9);
  }

  const T = {
    // Six-storey apartment blocks: light plaster (tinted per building), every bay lived in
    "facade-res"() {
      const t = new Tex(2048, 12.8, "#e9e6de", 11);
      for (let i = 0; i < 60; i++) t.blotch(rnd() * 12.8, rnd() * 12.8, between(0.4, 1.6), `rgba(90,82,66,${between(0.03, 0.1)})`);
      for (let f = 0; f < 4; f++) { t.rect(0, f * 3.2 + 3.02, 12.8, 0.18, "#c4c0b4", 170); t.streaks(0, f * 3.2 + 3.02, 12.8, 1.7, 0.34, 46); }
      const plan = ["wbaw", "awbs", "bwsa", "wsab"];
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const x = b * 3.2, y = f * 3.2, k = plan[f][b];
        if (k === "b") balcony(t, x, y + 0.02);
        else if (k === "s") { pane(t, x + 0.5, y + 0.95, 2.2, 1.45, 1.3); chajja(t, x + 0.5, y + 2.5, 2.2); t.streaks(x + 0.5, y + 0.9, 2.2, 0.8, 0.4, 7); }
        else { const w = 1.45, wx = x + (k === "a" ? 0.35 : 0.88); pane(t, wx, y + 0.9, w, 1.5); grill(t, wx, y + 0.9, w, 1.5); chajja(t, wx, y + 2.5, w); t.streaks(wx, y + 0.84, w, 0.8, 0.42, 6); if (k === "a") ac(t, x + 2.12, y + between(0.8, 1.5)); }
      }
      for (const x of [3.14, 9.58]) { t.rect(x, 0, 0.1, 12.8, "#6f6b62", 205, 150); for (let y = 0.6; y < 12.8; y += 1.6) t.rect(x - 0.03, y, 0.16, 0.07, "#57534b", 220); }
      t.grain(14, 16); return t.out(2.2);
    },
    // The old kitchen-market look: ochre wash gone black with mould, brick showing, wooden louvres, torn posters
    "facade-old"() {
      const t = new Tex(2048, 12.8, "#d2ad5c", 23);
      for (let i = 0; i < 90; i++) t.blotch(rnd() * 12.8, rnd() * 12.8, between(0.3, 1.8), pick(["rgba(236,208,130,0.25)", "rgba(80,66,40,0.2)", "rgba(200,190,160,0.22)"]));
      for (let i = 0; i < 7; i++) { // brick patches where the plaster fell
        const px = between(0, 11.5), py = between(0, 12), pw = between(0.6, 1.6), ph = between(0.3, 0.9);
        t.rect(px, py, pw, ph, "#6e5a48", 100); for (let y = 0; y < ph - 0.05; y += 0.085) for (let x = (Math.round(y / 0.085) % 2) * 0.12; x < pw - 0.2; x += 0.25) t.rect(px + x, py + y, 0.23, 0.07, pick(["#9c4f36", "#8a432f", "#ab5e42"]), 122);
      }
      for (let f = 0; f < 4; f++) { t.rect(0, f * 3.2 + 2.95, 12.8, 0.25, "#8f7f5c", 185); t.streaks(0, f * 3.2 + 2.95, 12.8, 2.6, 0.62, 70); }
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const x = b * 3.2, y = f * 3.2;
        if ((b + f * 3) % 5 === 1) { t.rect(x + 0.4, y + 0.4, 2.4, 1.9, "#efe9d6", 140); t.rect(x + 0.4, y + 2.0, 2.4, 0.3, pick(["#b3262d", "#1f5fa8", "#1d7a43"]), 140); for (let i = 0; i < 5; i++) t.rect(x + 0.6, y + 0.65 + i * 0.25, between(1.1, 2), 0.08, "#5a5348"); t.streaks(x + 0.4, y + 2.3, 2.4, 1.6, 0.4, 10); continue; } // a painted notice on the wall
        const w = 1.3, wx = x + 0.95; t.rect(wx - 0.08, y + 0.75, w + 0.16, 1.66, "#6a5b3f", 150); t.rect(wx, y + 0.83, w, 1.5, "#2a2019", 60);
        const wood = pick(["#4e6a55", "#6b4a30", "#3f5a68"]); for (const s of [0, 1]) if (rnd() < 0.8) { t.rect(wx + s * w / 2, y + 0.83, w / 2 - 0.02, 1.5, wood, 140); for (let i = 0; i < 1.4; i += 0.08) t.rect(wx + s * w / 2 + 0.06, y + 0.88 + i, w / 2 - 0.14, 0.03, "rgba(0,0,0,0.45)", 105); }
        chajja(t, wx, y + 2.45, w); t.streaks(wx - 0.1, y + 0.75, w + 0.2, 0.75, 0.6, 9);
      }
      t.grain(18, 26); return t.out(2.6);
    },
    // Ground floors: sixteen different shopfronts, open and shut
    "facade-shop"() {
      const t = new Tex(2048, 12.8, "#8f8a7e", 5);
      const shutter = (x, y, c, open = 0) => { t.rect(x + 0.14, y, 2.92, 2.75, "#191715", 40); if (open) goods(x, y, "grocery"); const y0 = y + open * 2.75, h = 2.75 * (1 - open); t.rect(x + 0.14, y0, 2.92, h, c, 128, 130); for (let i = 0; i < h; i += 0.085) { t.rect(x + 0.14, y0 + i, 2.92, 0.03, "rgba(0,0,0,0.32)", 95); t.rect(x + 0.14, y0 + i + 0.045, 2.92, 0.02, "rgba(255,255,255,0.16)"); } t.streaks(x + 0.2, y0 + h, 2.8, 1.4, 0.35, 12); t.rect(x + 0.14, y0, 2.92, 0.09, "#3a3733", 180); t.rect(x + 1.5, y0 + 0.12, 0.2, 0.14, "#b58a2e", 220); };
      const gate = (x, y) => { t.rect(x + 0.14, y, 2.92, 2.75, "#1d1a17", 30); goods(x, y, "cloth"); for (let i = 0; i < 2.9; i += 0.14) t.rect(x + 0.16 + i, y, 0.035, 2.7, "#c9c5b8", 190); const k = t.k; t.c.strokeStyle = "#a9a598"; t.c.lineWidth = 0.02 * k; for (let i = 0; i < 2.8; i += 0.28) for (let j = 0; j < 2.6; j += 0.55) { t.c.beginPath(); t.c.moveTo((x + 0.16 + i) * k, t.n - (y + j) * k); t.c.lineTo((x + 0.44 + i) * k, t.n - (y + j + 0.5) * k); t.c.moveTo((x + 0.44 + i) * k, t.n - (y + j) * k); t.c.lineTo((x + 0.16 + i) * k, t.n - (y + j + 0.5) * k); t.c.stroke(); } };
      function goods(x, y, kind) {
        t.rect(x + 0.14, y, 2.92, 2.75, "#3a2f22", 40, 220); t.grad(x + 0.14, y, 2.92, 2.75, "rgba(255,226,160,0.62)", "rgba(60,42,24,0.5)");
        if (kind === "cloth") { for (let r = 0; r < 2; r++) for (let cx = x + 0.2; cx < x + 2.8;) { const w = between(0.18, 0.42), h = between(0.7, 1.05), top = y + 2.6 - r * 1.15; t.rect(cx, top - h, w, h, pick(CLOTH), between(60, 110)); t.grad(cx, top - h, w, h, "rgba(255,255,255,0.18)", "rgba(0,0,0,0.35)"); cx += w + 0.02; } return; }
        for (let s = 0; s < 5; s++) { const sy = y + 0.55 + s * 0.42; t.rect(x + 0.2, sy - 0.04, 2.8, 0.04, "#cbb98f", 110); for (let cx = x + 0.22; cx < x + 2.9;) { const w = between(0.07, 0.2), h = between(0.14, 0.33); if (cx + w > x + 2.98) break; const c = kind === "medicine" ? pick(["#f7f7f2", "#dfeef7", "#f7f7f2", "#2a8f4f", "#d33a2c", "#2566b0"]) : pick(GOODS); t.rect(cx, sy, w, h, c, 95); t.rect(cx, sy + h * 0.35, w, h * 0.25, "rgba(255,255,255,0.5)"); cx += w + 0.012; } }
      }
      const counter = (x, y, c) => { t.rect(x + 0.2, y, 2.5, 0.92, c, 190, 120); t.rect(x + 0.2, y + 0.88, 2.5, 0.07, "#e6e0d0", 220, 80); t.rect(x + 0.35, y + 0.2, 2.2, 0.55, "rgba(190,215,220,0.35)", 170, 40); };
      const glassFront = (x, y, warm) => { goods(x, y, warm ? "cloth" : "medicine"); t.grad(x + 0.14, y, 2.92, 2.75, "rgba(150,190,205,0.45)", "rgba(40,60,70,0.25)"); for (const i of [0.14, 1.05, 1.98, 2.96]) t.rect(x + i, y, 0.07, 2.75, "#c9ccd0", 190, 60); t.rect(x + 0.14, y, 2.92, 0.3, "#3a3f45", 170); t.rect(x + 1.9, y + 1.0, 0.04, 0.5, "#eee", 220); t.r.fillStyle = "rgb(60,60,60)"; t.r.fillRect((x + 0.2) * t.k, t.n - (y + 2.7) * t.k, 2.8 * t.k, 2.4 * t.k); };
      const fronts = [
        (x, y) => shutter(x, y, "#3f6b52"), (x, y) => { goods(x, y, "grocery"); counter(x, y, "#a8662e"); }, (x, y) => gate(x, y), (x, y) => { goods(x, y, "medicine"); counter(x, y, "#e9eef0"); },
        (x, y) => { goods(x, y, "cloth"); }, (x, y) => shutter(x, y, "#7c3b2c"), (x, y) => glassFront(x, y, false), (x, y) => shutter(x, y, "#5b6e80", 0.45),
        (x, y) => { goods(x, y, "grocery"); for (let i = 0; i < 26; i++) t.blotch(x + between(0.3, 2.8), y + between(0.55, 1.05), 0.13, pick(["#e8a31c", "#d8412c", "#7fae35", "#f3cf3a"])); t.rect(x + 0.15, y, 2.9, 0.5, "#5a4026", 190); }, (x, y) => shutter(x, y, "#8a8578"), (x, y) => { goods(x, y, "cloth"); counter(x, y, "#6d2f3a"); }, (x, y) => gate(x, y),
        (x, y) => glassFront(x, y, true), (x, y) => { goods(x, y, "grocery"); counter(x, y, "#2f5d7a"); }, (x, y) => shutter(x, y, "#2f5876"), (x, y) => { t.rect(x + 0.14, y, 2.92, 2.75, "#17130f", 30); for (let i = 0; i < 9; i++) t.rect(x + 0.7, y + i * 0.2, 1.8, 0.17, `rgb(${70 + i * 9},${66 + i * 8},${58 + i * 7})`, 50 + i * 4); t.grad(x + 0.7, y + 1.7, 1.8, 1.05, "rgba(0,0,0,0.8)", "rgba(0,0,0,0.3)"); },
      ];
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const x = b * 3.2, y = f * 3.2; fronts[f * 4 + b](x, y);
        t.grad(x + 0.14, y + 2.25, 2.92, 0.5, "rgba(0,0,0,0.55)", "rgba(0,0,0,0)");
        t.rect(x, y, 0.14, 3.2, "#a39d8f", 200); t.rect(x + 3.06, y, 0.14, 3.2, "#a39d8f", 200); t.rect(x, y + 2.75, 3.2, 0.45, "#7d776a", 205); t.streaks(x, y + 3.2, 3.2, 0.9, 0.4, 10);
        t.grad(x, y, 3.2, 0.35, "rgba(60,48,34,0)", "rgba(60,48,34,0.55)"); // splashed dust along the foot
      }
      t.grain(12, 8); return t.out(2.2);
    },
    // Gulshan curtain wall: blue-green panes, no two reflecting quite the same sky
    "facade-glass"() {
      const t = new Tex(2048, 12.8, "#5f8794", 31);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 8; b++) {
        const x = b * 1.6, y = f * 3.2, h = between(188, 202), l = between(30, 46);
        t.rect(x, y, 1.6, 3.2, `hsl(${h} 30% ${l}%)`, 128, 34); t.grad(x, y + 0.75, 1.6, 2.45, `hsla(${h + 6},38%,${l + 26}%,0.8)`, `hsla(${h},34%,${l - 6}%,0.6)`);
        const k = t.k; if (rnd() < 0.5) { t.c.fillStyle = "rgba(255,255,255,0.12)"; t.c.beginPath(); t.c.moveTo((x + 0.2) * k, t.n - (y + 0.8) * k); t.c.lineTo((x + 0.8) * k, t.n - (y + 0.8) * k); t.c.lineTo((x + 1.5) * k, t.n - (y + 3.15) * k); t.c.lineTo((x + 0.9) * k, t.n - (y + 3.15) * k); t.c.fill(); }
        if (rnd() < 0.28) t.rect(x + 0.06, y + between(1.4, 2.4), 1.48, 0.8, "rgba(226,224,214,0.5)"); // a blind half down
        t.rect(x, y, 1.6, 0.75, "#3b4f58", 122, 90); t.grad(x, y, 1.6, 0.75, "rgba(255,255,255,0.1)", "rgba(0,0,0,0.2)");
        t.rect(x - 0.03, y, 0.06, 3.2, "#aab4b8", 200, 80); t.rect(x, y + 0.72, 1.6, 0.05, "#aab4b8", 195, 80); t.rect(x, y + 1.95, 1.6, 0.03, "#8d999e", 175, 80);
      }
      t.grain(5); return t.out(1.4);
    },
    // White aluminium panels with ribbon windows and a dark louvred bay (the avenue's newer towers)
    "facade-office"() {
      const t = new Tex(2048, 12.8, "#d9dbd8", 47);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const x = b * 3.2, y = f * 3.2;
        if (b === 3) { t.rect(x, y, 3.2, 3.2, "#23282b", 80, 90); for (let i = 0; i < 3.0; i += 0.17) { t.rect(x + 0.1, y + i, 3.0, 0.07, "#3d4448", 175, 110); } t.rect(x, y + 3.0, 3.2, 0.2, "#b9b7ab", 215); t.rect(x, y, 0.16, 3.2, "#b9b7ab", 215); t.rect(x + 3.04, y, 0.16, 3.2, "#b9b7ab", 215); continue; }
        for (let i = 0; i < 3.2; i += 0.8) for (let j = 0; j < 3.2; j += 1.6) { const v = Math.floor(between(208, 226)); t.rect(x + j + 0.015, y + i + 0.015, 1.57, 0.77, `rgb(${v},${v + 1},${v - 2})`, 140, 120); t.rect(x + j, y + i, 1.6, 0.02, "#8b8f8e", 90); t.rect(x + j, y + i, 0.02, 0.8, "#8b8f8e", 90); }
        if (b !== 0) { t.rect(x, y + 0.95, 3.2, 1.35, "#1f2c33", 80, 40); t.grad(x, y + 0.95, 3.2, 1.35, "rgba(140,175,190,0.75)", "rgba(40,60,70,0.4)"); for (let i = 0; i < 3.2; i += 0.8) { t.rect(x + i, y + 0.95, 0.05, 1.35, "#9aa3a6", 170); if (rnd() < 0.35) t.rect(x + i + 0.06, y + 1.6, 0.72, 0.7, "rgba(232,228,214,0.6)"); } t.rect(x, y + 2.3, 3.2, 0.08, "#eceeea", 210); t.grad(x, y + 1.95, 3.2, 0.35, "rgba(0,0,0,0.45)", "rgba(0,0,0,0)"); }
        t.streaks(x, y + 0.95, 3.2, 0.7, 0.16, 8);
      }
      t.grain(7, 4); return t.out(1.7);
    },
    // A tower going up: slabs, columns and bamboo behind green safety net
    "facade-net"() {
      const t = new Tex(1024, 12.8, "#4c5a4e", 61);
      for (let f = 0; f < 4; f++) { t.rect(0, f * 3.2, 12.8, 3.2, "#39433b", 80); for (let b = 0; b < 4; b++) { t.rect(b * 3.2, f * 3.2, 0.4, 3.2, "#8f8d83", 130); if (rnd() < 0.5) t.rect(b * 3.2 + 0.4, f * 3.2, 2.8, between(1, 2.9), "#8e5540", 115); } t.rect(0, f * 3.2 + 2.9, 12.8, 0.3, "#a3a096", 140); }
      t.c.fillStyle = "rgba(44,128,78,0.62)"; t.c.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 40; i++) t.grad(rnd() * 12.8, rnd() * 9, between(0.2, 0.9), between(1.5, 4), "rgba(120,200,150,0.22)", "rgba(10,50,30,0.2)");
      for (let x = 0; x < 12.8; x += 1.6) t.rect(x, 0, 0.09, 12.8, "#a88b55", 220); for (let y = 0.4; y < 12.8; y += 1.6) t.rect(0, y, 12.8, 0.08, "#97794a", 225);
      t.grain(16, 14); return t.out(2, 512);
    },
    // The metro station's terracotta tile with pale bands (4 m repeat)
    station() {
      const t = new Tex(1024, 4, "#a4543f", 71);
      for (let y = 0; y < 4; y += 0.1) for (let x = 0; x < 4; x += 0.4) { const v = between(-9, 9); t.rect(x + 0.006, y + 0.006, 0.388, 0.088, `rgb(${168 + v},${84 + v},${64 + v})`, 140, 170); }
      for (const y of [0.0, 1.3, 2.6]) t.rect(0, y, 4, 0.1, "#d9b79a", 150); t.streaks(0, 4, 4, 1.4, 0.1, 14); t.grain(8, 6); return t.out(1.6, 512);
    },
    // Cast concrete as on the viaduct: pale grey, panel joints, tie holes, light water stains (4.8 m repeat)
    cement() {
      const t = new Tex(1024, 4.8, "#b3b0a7", 83);
      for (let i = 0; i < 70; i++) t.blotch(between(0.6, 4.2), between(0.6, 4.2), between(0.15, 0.6), pick(["rgba(255,255,250,0.09)", "rgba(80,76,66,0.09)"]));
      for (const v of [0, 2.4]) { t.rect(0, v, 4.8, 0.025, "#8d8a81", 100); t.rect(v, 0, 0.025, 4.8, "#8d8a81", 100); }
      for (let x = 0.6; x < 4.8; x += 1.2) for (let y = 0.6; y < 4.8; y += 1.2) t.rect(x, y, 0.05, 0.05, "#77746c", 80);
      t.streaks(0, 4.8, 4.8, 1.8, 0.14, 26); t.streaks(0, 2.4, 4.8, 1.2, 0.1, 20); t.grain(13, 12); return t.out(1.6, 512);
    },
    // Dhaka footpath: interlocking blocks, dusty, red with yellow tactile strips (3.2 m repeat)
    paver() {
      const t = new Tex(1024, 3.2, "#6f625a", 97);
      for (let r = 0; r < 32; r++) for (let c = 0; c < 16; c++) { const v = between(-14, 14), red = (r + c * 2) % 7 < 4, b = red ? [148, 104, 90] : [140, 134, 124]; t.rect(c * 0.2 + (r % 2) * 0.1 + 0.006, r * 0.1 + 0.006, 0.188, 0.088, `rgb(${b.map((q) => Math.round(q + v))})`, 142); if (r % 2 && c === 15) t.rect(0, r * 0.1 + 0.006, 0.094, 0.088, `rgb(${b.map((q) => Math.round(q + v))})`, 142); }
      for (let i = 0; i < 24; i++) t.blotch(between(0.5, 2.7), between(0.5, 2.7), between(0.15, 0.5), pick(["rgba(196,180,150,0.2)", "rgba(40,34,28,0.16)"])); t.grain(16, 12); return t.out(1.8, 512);
    },
    leaf() {
      const t = new Tex(512, 2, "#2c4a22", 101);
      for (let i = 0; i < 2600; i++) { const x = rnd() * 512, y = rnd() * 512, a = rnd() * 7, l = between(5, 15), g = between(0.55, 1.25); for (const ox of [0, -512, 512]) for (const oy of [0, -512, 512]) { if (x + ox < -20 || x + ox > 532 || y + oy < -20 || y + oy > 532) continue; for (const [ctx, col] of [[t.c, `rgb(${70 * g},${112 * g},${46 * g})`], [t.h, `rgb(${Math.floor(60 + i / 16)},0,0)`]]) { ctx.fillStyle = col; ctx.save(); ctx.translate(x + ox, y + oy); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0, l, l * 0.42, 0, 0, 7); ctx.fill(); ctx.restore(); } } }
      return t.out(2, 512);
    },
  };

  // ---- shop signs: 4 × 10 cells of 512 × 204 ----
  const SIGNS = ["মায়ের দোয়া স্টোর", "বিসমিল্লাহ ফার্মেসী", "নিউ ঢাকা টেইলার্স", "ভাই ভাই টেলিকম", "আল-আমিন হোটেল", "সততা ইলেকট্রনিক্স", "জননী ভ্যারাইটিজ স্টোর", "নিউ মডার্ন সেলুন", "হক বস্ত্রালয়", "আদর্শ লাইব্রেরি", "রূপসী বিউটি পার্লার", "বাংলা হোটেল",
    "মা ফার্মেসী", "সোনালী কম্পিউটার", "করিম ডেকোরেটর", "নিউ স্টার টেইলার্স", "রহমান ট্রেডার্স", "মদিনা জেনারেল স্টোর", "চাঁদ মিয়ার চা স্টল", "সবুজ বাংলা ফল ভান্ডার", "নিউ আলো অপটিক্স", "পদ্মা হার্ডওয়্যার", "মেঘনা ইলেকট্রিক", "বন্ধু মোবাইল সেন্টার", "শাপলা কনফেকশনারী", "আনন্দ বেকারি", "তাজ ফ্যাশন", "নূর জুয়েলার্স", "সেবা ডায়াগনস্টিক সেন্টার", "প্রিয় ফটোকপি",
    "নীলা ক্লথ স্টোর", "মিতালী ভাতের হোটেল", "সোনার বাংলা মিষ্টান্ন ভান্ডার", "স্বপ্ন সুজ", "সাথী ফার্নিচার", "দোয়েল স্টেশনারি", "নিউ সিটি ল্যাব", "আপন কিচেন মার্ট", "আশা ট্রাভেলস", "রিয়া কসমেটিকস"];
  const SUBS = ["পাইকারি ও খুচরা বিক্রেতা", "এখানে সকল প্রকার মালামাল পাওয়া যায়", "প্রোঃ মোঃ আব্দুল করিম", "স্থাপিত ১৯৯৮", ""];
  const PAL = [["#0b6b3a", "#fff", "#ffd23a"], ["#c8161d", "#fff", "#ffe08a"], ["#ffd400", "#c8161d", "#0b3d91"], ["#f7f4ea", "#c8161d", "#0b6b3a"], ["#0b3d91", "#fff", "#ffd400"], ["#1d1d1f", "#ffd400", "#fff"], ["#e85d0c", "#fff", "#1d1d1f"], ["#6d1b7b", "#fff", "#ffd400"]];
  const fit = (x, s, w, size, weight = 800, min = 14) => { x.font = bn(weight, size); while (x.measureText(s).width > w && size > min) x.font = bn(weight, (size -= 2)); return size; };
  const worn = (x, X, Y, w, h, a = 0.3) => { const g = x.createLinearGradient(0, Y, 0, Y + h); g.addColorStop(0, "rgba(255,255,255,0.05)"); g.addColorStop(1, `rgba(50,38,24,${a})`); x.fillStyle = g; x.fillRect(X, Y, w, h); for (let i = 0; i < w / 14; i++) { x.fillStyle = `rgba(40,32,22,${rnd() * 0.16})`; x.fillRect(X + rnd() * w, Y, 1 + rnd() * 4, h * rnd()); } };
  function signs() {
    seed = 3; const x = layer(2048, 2048, "#444"), CW = 512, CH = 204.8; x.textAlign = "center"; x.textBaseline = "middle";
    SIGNS.forEach((name, i) => {
      const [bg, fg, ac] = PAL[(i * 5) % PAL.length], sub = SUBS[(i * 3) % SUBS.length], X = (i % 4) * CW, Y = Math.floor(i / 4) * CH, style = i % 3;
      x.save(); x.beginPath(); x.rect(X, Y, CW, CH); x.clip();
      const g = x.createLinearGradient(X, Y, X + CW, Y + CH); g.addColorStop(0, bg); g.addColorStop(1, bg + "d8"); x.fillStyle = bg; x.fillRect(X, Y, CW, CH); x.fillStyle = g; x.fillRect(X, Y, CW, CH);
      if (style === 1) { x.fillStyle = ac; x.beginPath(); x.moveTo(X, Y + CH); x.lineTo(X + 130, Y + CH); x.lineTo(X + 60, Y); x.lineTo(X, Y); x.fill(); x.fillStyle = bg; x.beginPath(); x.arc(X + 44, Y + CH / 2, 32, 0, 7); x.fill(); x.fillStyle = ac; x.font = bn(800, 40); x.fillText(name[0], X + 44, Y + CH / 2); }
      else { x.fillStyle = ac; x.fillRect(X, Y + CH - 16, CW, 9); x.fillRect(X, Y + 7, CW, 6); }
      const cx = X + (style === 1 ? 300 : CW / 2), w = style === 1 ? 370 : CW - 40; x.fillStyle = "rgba(0,0,0,0.35)"; fit(x, name, w, 88); x.fillText(name, cx + 3, Y + (sub ? CH * 0.42 : CH / 2) + 3); x.fillStyle = fg; x.fillText(name, cx, Y + (sub ? CH * 0.42 : CH / 2));
      if (sub) { fit(x, sub, w, 28, 500); x.fillStyle = style === 1 ? fg : ac; x.fillText(sub, cx, Y + CH * 0.78); }
      x.strokeStyle = "rgba(20,18,15,0.7)"; x.lineWidth = 8; x.strokeRect(X + 3, Y + 3, CW - 6, CH - 6); worn(x, X, Y, CW, CH); x.restore();
    });
    return x.canvas.toDataURL("image/webp", 0.86);
  }

  // ---- banners: everything else with paint or print on it; returns the cell of each piece in 0..1 (origin top left) ----
  function banners() {
    seed = 9; const S = 2048, x = layer(S, S, "#777"), cells = {}; let cx = 0, cy = 0, rowH = 0;
    const cell = (name, w, h, draw) => { if (cx + w > S) { cx = 0; cy += rowH; rowH = 0; } if (cy + h > S) throw new Error("banner atlas full at " + name); x.save(); x.translate(cx, cy); x.beginPath(); x.rect(0, 0, w, h); x.clip(); x.textAlign = "center"; x.textBaseline = "middle"; draw(w, h); x.restore(); const p = 1.5; cells[name] = [(cx + p) / S, (cy + p) / S, (cx + w - p) / S, (cy + h - p) / S]; cx += w; rowH = Math.max(rowH, h); };
    const T2 = (s, X, Y, w, size, color, weight = 800) => { fit(x, s, w, size, weight); x.fillStyle = color; x.fillText(s, X, Y); };
    // bus sides (10 × 2.1 m) and ends
    const BUS = [["#c23a2b", "#f2c230", "#1d5fa6", "মিরপুর পরিবহন"], ["#2b8f56", "#d9e24a", "#1a4f8a", "সবুজ বাংলা এক্সপ্রেস"], ["#2f6fb5", "#f0efe8", "#d2432f", "উত্তরা লিংক"], ["#7a4a9c", "#f2b630", "#e7e4da", "সোনার তরী পরিবহন"]];
    BUS.forEach(([a, b, c, n], i) => {
      cell(`bus${i}`, 1024, 216, (w, h) => {
        x.fillStyle = a; x.fillRect(0, 0, w, h); x.fillStyle = b; x.beginPath(); x.moveTo(0, h * 0.62); x.bezierCurveTo(w * 0.3, h * 0.42, w * 0.6, h * 0.98, w, h * 0.6); x.lineTo(w, h * 0.78); x.bezierCurveTo(w * 0.6, h * 1.1, w * 0.3, h * 0.62, 0, h * 0.84); x.fill();
        x.fillStyle = c; x.fillRect(0, h * 0.9, w, h * 0.1); x.fillStyle = "#e9e6da"; x.fillRect(0, 0, w, h * 0.07);
        for (let k = 0; k < 9; k++) { const X = 60 + k * 104; x.fillStyle = "#14191c"; x.fillRect(X, h * 0.13, 92, h * 0.36); const g = x.createLinearGradient(0, h * 0.13, 0, h * 0.49); g.addColorStop(0, "rgba(150,180,195,0.75)"); g.addColorStop(1, "rgba(30,40,46,0.2)"); x.fillStyle = g; x.fillRect(X, h * 0.13, 92, h * 0.36); x.fillStyle = "#c9c6bb"; x.fillRect(X + 44, h * 0.13, 5, h * 0.36); x.fillRect(X, h * 0.3, 92, 4); }
        x.fillStyle = "#2a2623"; x.fillRect(4, h * 0.12, 50, h * 0.78); x.fillStyle = "rgba(150,180,195,0.4)"; x.fillRect(10, h * 0.16, 38, h * 0.36);
        T2(n, w * 0.52, h * 0.7, 420, 46, "#fff"); for (let k = 0; k < 40; k++) { x.strokeStyle = `rgba(${rnd() < 0.5 ? "230,225,215" : "30,24,20"},0.35)`; x.lineWidth = 1 + rnd() * 2; const X = rnd() * w, Y = h * (0.5 + rnd() * 0.45); x.beginPath(); x.moveTo(X, Y); x.lineTo(X + 20 + rnd() * 90, Y + (rnd() - 0.5) * 12); x.stroke(); } worn(x, 0, 0, w, h, 0.4);
      });
      cell(`busend${i}`, 208, 216, (w, h) => { x.fillStyle = a; x.fillRect(0, 0, w, h); x.fillStyle = b; x.fillRect(0, h * 0.62, w, h * 0.12); x.fillStyle = "#12171a"; x.fillRect(14, h * 0.18, w - 28, h * 0.38); const g = x.createLinearGradient(0, h * 0.18, w, h * 0.56); g.addColorStop(0, "rgba(160,190,205,0.8)"); g.addColorStop(1, "rgba(30,40,46,0.2)"); x.fillStyle = g; x.fillRect(14, h * 0.18, w - 28, h * 0.38); x.fillStyle = "#111"; x.fillRect(20, 6, w - 40, h * 0.12); T2("মিরপুর ১০ – গুলিস্তান", w / 2, h * 0.09, w - 50, 22, "#ffb52e"); for (const X of [24, w - 52]) { x.fillStyle = "#f4efdc"; x.fillRect(X, h * 0.77, 28, 18); x.fillStyle = "#d8402c"; x.fillRect(X, h * 0.87, 28, 8); } x.fillStyle = "#2b2b2b"; x.fillRect(0, h * 0.93, w, h * 0.07); worn(x, 0, 0, w, h, 0.4); });
      cell(`rick${i}`, 208, 216, (w, h) => { // rickshaw art: a painted tin panel
        const [bg, f1, f2] = [["#0f4f9e", "#f04a8a", "#ffd23a"], ["#b3171f", "#ffd23a", "#2fb36b"], ["#0d7a4b", "#ff6a3a", "#fff06a"], ["#5b1a86", "#ffb52e", "#4fd0e0"]][i]; x.fillStyle = bg; x.fillRect(0, 0, w, h);
        const flower = (X, Y, r, c) => { x.fillStyle = c; for (let k = 0; k < 8; k++) { x.beginPath(); x.ellipse(X + Math.cos(k * 0.785) * r * 0.6, Y + Math.sin(k * 0.785) * r * 0.6, r * 0.5, r * 0.25, k * 0.785, 0, 7); x.fill(); } x.fillStyle = f2; x.beginPath(); x.arc(X, Y, r * 0.3, 0, 7); x.fill(); };
        for (const [X, Y] of [[34, 36], [w - 34, 36], [34, h - 36], [w - 34, h - 36]]) flower(X, Y, 30, f1); x.fillStyle = f2; x.beginPath(); x.ellipse(w / 2, h / 2, 62, 44, 0, 0, 7); x.fill(); x.fillStyle = bg; x.beginPath(); x.ellipse(w / 2, h / 2, 54, 37, 0, 0, 7); x.fill(); // a peacock in the medallion
        x.fillStyle = f1; x.beginPath(); x.ellipse(w / 2 + 14, h / 2 + 4, 30, 15, 0.4, 0, 7); x.fill(); x.fillStyle = "#4fd0e0"; x.beginPath(); x.ellipse(w / 2 - 14, h / 2, 14, 9, -0.6, 0, 7); x.fill(); x.fillRect(w / 2 - 27, h / 2 - 22, 5, 22); x.strokeStyle = f2; x.lineWidth = 6; x.strokeRect(5, 5, w - 10, h - 10); T2(["মা", "ঢাকা", "মায়ের দোয়া", "সোনার বাংলা"][i], w / 2, h - 20, 100, 26, "#fff"); worn(x, 0, 0, w, h, 0.25); });
      cell(`hood${i}`, 208, 216, (w, h) => { const [p, q] = [["#c41f3a", "#ffd23a"], ["#1d5fa6", "#f0efe8"], ["#1f8a4e", "#ffd23a"], ["#7a2a8e", "#ff8a3a"]][i]; x.fillStyle = p; x.fillRect(0, 0, w, h); for (let k = 0; k < 6; k++) { x.fillStyle = k % 2 ? q : "rgba(0,0,0,0.25)"; x.fillRect(0, k * 36, w, k % 2 ? 9 : 4); for (let j = 0; j < 7; j++) { x.fillStyle = q; x.beginPath(); x.arc(15 + j * 30, k * 36 + 22, 6, 0, 7); x.fill(); } } });
    });
    cx = 0; cy += rowH; rowH = 0;
    // vertical shop signs (1 × 2.4 m)
    ["কোচিং সেন্টার", "ডেন্টাল কেয়ার", "কম্পিউটার ট্রেনিং", "হোমিও হল", "আইন চেম্বার", "ফিজিওথেরাপি", "মোবাইল সার্ভিস", "টেইলার্স এন্ড ফেব্রিক্স", "চাইনিজ রেস্টুরেন্ট", "ট্রাভেল এজেন্সি", "চশমা ঘর", "ড্রাইভিং স্কুল"].forEach((s, i) => cell(`v${i}`, 168, 400, (w, h) => {
      const [bg, fg, ac] = PAL[(i * 3) % PAL.length]; x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = ac; x.fillRect(0, 0, w, 64); x.fillStyle = bg; x.font = bn(800, 40); x.fillText("★", w / 2, 34); const words = s.split(" "); words.forEach((q, j) => T2(q, w / 2, 110 + j * (230 / words.length) + 30, w - 22, 56, fg)); x.fillStyle = ac; x.fillRect(0, h - 70, w, 70); T2(["২য় তলা", "৩য় তলা", "৪র্থ তলা"][i % 3], w / 2, h - 34, w - 30, 34, bg); x.strokeStyle = "rgba(20,18,15,0.7)"; x.lineWidth = 7; x.strokeRect(3, 3, w - 6, h - 6); worn(x, 0, 0, w, h); }));
    // billboards (8 × 4 m), all for things that don't exist
    [["#0c7c59", "#fff", "পদ্মা চা", "প্রতি চুমুকে সতেজতা"], ["#b01e2e", "#ffe08a", "রসালো আম জুস", "খাঁটি ফলের স্বাদ"], ["#123c73", "#fff", "আকাশ টেলিকম", "কথা হোক প্রাণ খুলে"], ["#f2b01e", "#7a1420", "মেঘনা সিমেন্ট", "শক্ত ভিত, নিশ্চিন্ত ঘর"]].forEach(([bg, fg, a, b], i) => cell(`bill${i}`, 512, 256, (w, h) => {
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, bg); g.addColorStop(1, "#111a"); x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = "rgba(255,255,255,0.13)"; x.beginPath(); x.arc(w * 0.84, h * 0.5, 120, 0, 7); x.fill();
      x.fillStyle = fg; if (i === 0) { x.fillRect(w * 0.76, h * 0.42, 80, 62); x.lineWidth = 9; x.strokeStyle = fg; x.beginPath(); x.arc(w * 0.76 + 86, h * 0.42 + 28, 18, 0, 7); x.stroke(); } else if (i === 1) { x.fillStyle = "#f5a21d"; x.beginPath(); x.ellipse(w * 0.84, h * 0.52, 56, 72, 0.5, 0, 7); x.fill(); x.fillStyle = "#2a8f4f"; x.beginPath(); x.ellipse(w * 0.88, h * 0.23, 34, 13, -0.5, 0, 7); x.fill(); } else if (i === 2) { for (let r = 24; r < 90; r += 20) { x.lineWidth = 9; x.strokeStyle = fg; x.beginPath(); x.arc(w * 0.84, h * 0.66, r, 3.8, 5.6); x.stroke(); } } else { for (let k = 0; k < 6; k++) x.fillRect(w * 0.73 + (k % 3) * 40 + (k > 2 ? 18 : 0), h * 0.62 - (k > 2 ? 34 : 0), 36, 29); }
      T2(a, w * 0.36, h * 0.4, w * 0.6, 74, fg); T2(b, w * 0.36, h * 0.72, w * 0.6, 32, fg, 500); worn(x, 0, 0, w, h, 0.2); }));
    // place boards: the real place names, and the city's green direction signs
    cell("station", 1024, 150, (w, h) => { x.fillStyle = "#f4f4f0"; x.fillRect(0, 0, w, h); T2("মিরপুর ১০", w * 0.27, h * 0.52, 380, 84, "#23262a"); x.fillStyle = "#0a7a4a"; x.fillRect(w / 2 - 34, 30, 68, 90); x.fillStyle = "#fff"; x.fillRect(w / 2 - 22, 46, 44, 36); x.fillRect(w / 2 - 22, 92, 12, 14); x.fillRect(w / 2 + 10, 92, 12, 14); x.font = "700 78px Helvetica, Arial, sans-serif"; x.fillStyle = "#23262a"; x.fillText("Mirpur 10", w * 0.75, h * 0.54); worn(x, 0, 0, w, h, 0.1); });
    const green = (name, a, b, e) => cell(name, 512, 150, (w, h) => { x.fillStyle = "#0b6b45"; x.fillRect(0, 0, w, h); x.strokeStyle = "#f4f4ee"; x.lineWidth = 6; x.strokeRect(9, 9, w - 18, h - 18); T2(a, w * 0.4, h * 0.34, w * 0.62, 50, "#fff"); T2(b, w * 0.4, h * 0.7, w * 0.62, 34, "#fff", 500); x.font = "800 86px Helvetica, Arial, sans-serif"; x.fillText(e, w * 0.86, h * 0.54); });
    green("dir0", "গুলশান-২", "Gulshan-2", "↑"); green("dir1", "উত্তরা", "Uttara · Rajlakshmi", "↑"); green("dir2", "মিরপুর-১০", "Mirpur-10", "→");
    cell("market", 1024, 150, (w, h) => { x.fillStyle = "#1f3f7a"; x.fillRect(0, 0, w, h); T2("ডিএনসিসি কাঁচা বাজার", w * 0.5, h * 0.4, 900, 74, "#fff"); T2("গুলশান-২, ঢাকা", w * 0.5, h * 0.8, 500, 32, "#ffd400", 500); worn(x, 0, 0, w, h, 0.4); });
    cell("arcade", 1024, 150, (w, h) => { x.fillStyle = "#8a1d2b"; x.fillRect(0, 0, w, h); T2("রাজলক্ষ্মী মার্কেট", w * 0.5, h * 0.42, 900, 78, "#ffe08a"); T2("উত্তরা, ঢাকা", w * 0.5, h * 0.82, 500, 30, "#fff", 500); worn(x, 0, 0, w, h, 0.2); });
    // a strip of pasted posters (6.4 × 1.6 m) and the CNG's back
    cell("posters", 816, 204, (w, h) => { x.fillStyle = "#b9b1a0"; x.fillRect(0, 0, w, h); for (let i = 0; i < 34; i++) { const pw = 62 + rnd() * 34, ph = 86 + rnd() * 30, X = rnd() * w - 20, Y = rnd() * (h - 60) - 10; x.save(); x.translate(X, Y); x.rotate((rnd() - 0.5) * 0.1); const [bg, fg, ac] = pick(PAL); x.fillStyle = bg; x.fillRect(0, 0, pw, ph); x.fillStyle = ac; x.fillRect(0, 0, pw, 16); x.font = bn(800, 17); x.fillStyle = fg; x.fillText(pick(["ভর্তি চলছে", "টু-লেট", "মেলা", "কনসার্ট", "ছাড়! ছাড়!", "নাটক", "খেলা"]), pw / 2, ph * 0.4, pw - 8); for (let k = 0; k < 4; k++) x.fillRect(9, ph * 0.56 + k * 9, pw - 18 - rnd() * 20, 3); x.restore(); } worn(x, 0, 0, w, h, 0.4); });
    cell("cng", 208, 204, (w, h) => { x.fillStyle = "#1c7f45"; x.fillRect(0, 0, w, h); x.fillStyle = "#12171a"; x.fillRect(34, 26, w - 68, 62); x.fillStyle = "rgba(160,190,205,0.55)"; x.fillRect(34, 26, w - 68, 30); x.fillStyle = "#f2c230"; x.fillRect(40, h * 0.6, w - 80, 36); T2("ঢাকা মেট্রো-থ", w / 2, h * 0.69, w - 90, 22, "#1b1b1b"); for (const X of [12, w - 38]) { x.fillStyle = "#d8402c"; x.fillRect(X, h * 0.78, 26, 16); } worn(x, 0, 0, w, h, 0.3); });
    return { data: x.canvas.toDataURL("image/webp", 0.86), cells };
  }
  // ---- boards: what gives the two sites and the station their own face (Mirpur) ----
  function boards() {
    seed = 31; const W = 2048, H = 1584, x = layer(W, H, "#777"), cells = {};
    const cell = (name, X, Y, w, h, draw) => { x.save(); x.translate(X, Y); x.beginPath(); x.rect(0, 0, w, h); x.clip(); x.textAlign = "center"; x.textBaseline = "middle"; draw(w, h); x.restore(); cells[name] = [(X + 1.5) / W, (Y + 1.5) / H, (X + w - 1.5) / W, (Y + h - 1.5) / H]; };
    const text = (s, X, Y, w, size, color, weight = 800) => { fit(x, s, w, size, weight); x.fillStyle = color; x.fillText(s, X, Y); };
    const fill = (c, w, h) => { x.fillStyle = c; x.fillRect(0, 0, w, h); };
    cell("fire", 0, 0, 1500, 200, (w, h) => { fill("#a81f1c", w, h); x.fillStyle = "#f2efe6"; x.fillRect(0, 0, w, 12); x.fillRect(0, h - 12, w, 12); text("ফায়ার স্টেশন", w * 0.42, h * 0.5, 800, 124, "#fff"); text("মিরপুর-১০", w * 0.84, h * 0.5, 330, 66, "#ffd84a"); x.strokeStyle = "#ffd84a"; x.lineWidth = 10; x.beginPath(); x.arc(110, h / 2, 62, 0, 7); x.stroke(); x.fillStyle = "#ffd84a"; x.beginPath(); x.moveTo(110, 46); x.bezierCurveTo(165, 100, 150, 150, 110, 150); x.bezierCurveTo(66, 150, 66, 104, 96, 90); x.bezierCurveTo(100, 76, 104, 62, 110, 46); x.fill(); worn(x, 0, 0, w, h, 0.25); });
    cell("hospital", 0, 204, 1500, 200, (w, h) => { fill("#f1f2ec", w, h); x.fillStyle = "#137a4c"; x.fillRect(0, 0, 220, h); x.fillRect(0, h - 14, w, 14); x.fillStyle = "#fff"; x.fillRect(88, 34, 44, 132); x.fillRect(44, 78, 132, 44); text("শান্তিনীড় হাসপাতাল", 230 + 440, h * 0.47, 830, 112, "#137a4c"); x.fillStyle = "#b3201d"; x.fillRect(1130, 30, 340, 126); text("জরুরি বিভাগ", 1300, 74, 310, 50, "#fff"); text("২৪ ঘণ্টা", 1300, 126, 300, 34, "#fff", 500); worn(x, 0, 0, w, h, 0.22); });
    cell("exit", 0, 408, 760, 120, (w, h) => { fill("#17382b", w, h); x.fillStyle = "#f4c21f"; x.fillRect(14, 14, 92, 92); text("↑", 60, 60, 80, 78, "#17382b"); text("প্ল্যাটফর্ম ও টিকিট", 400, 46, 540, 52, "#fff"); text("Platforms · Tickets", 400, 92, 500, 28, "#cfe3d8", 500); });
    cell("route", 764, 408, 736, 120, (w, h) => { fill("#eef0ea", w, h); x.strokeStyle = "#0f7a4a"; x.lineWidth = 12; x.beginPath(); x.moveTo(40, 72); x.lineTo(w - 40, 72); x.stroke(); ["উত্তরা", "পল্লবী", "মিরপুর-১১", "মিরপুর-১০", "কাজীপাড়া", "আগারগাঁও", "ফার্মগেট"].forEach((n, i) => { const X = 50 + i * ((w - 100) / 6), on = i === 3; x.fillStyle = on ? "#c3271f" : "#fff"; x.strokeStyle = on ? "#c3271f" : "#0f7a4a"; x.lineWidth = 6; x.beginPath(); x.arc(X, 72, on ? 15 : 11, 0, 7); x.fill(); x.stroke(); text(n, X, 32, 98, on ? 25 : 20, on ? "#c3271f" : "#222", on ? 800 : 500); }); });
    for (let i = 0; i < 4; i++) cell(`bay${i}`, 1504 + (i % 2) * 264, (i >> 1) * 204, 260, 200, (w, h) => { fill("#a81f1c", w, h); x.fillStyle = "#f2efe6"; x.beginPath(); x.arc(w / 2, h / 2, 84, 0, 7); x.fill(); text("১২৩৪"[i], w / 2, h / 2 + 8, 150, 130, "#a81f1c"); });
    cell("nopark", 1504, 408, 260, 200, (w, h) => { fill("#f3f1e8", w, h); text("গাড়ি পার্কিং", w / 2, 62, 230, 48, "#b3201d"); text("নিষেধ", w / 2, 132, 230, 66, "#b3201d"); worn(x, 0, 0, w, h, 0.4); });
    cell("works", 1768, 408, 276, 200, (w, h) => { fill("#f0b41c", w, h); x.fillStyle = "#1a1a1a"; x.fillRect(0, 0, w, 16); x.fillRect(0, h - 16, w, 16); text("সাবধান", w / 2, 70, 240, 72, "#1a1a1a"); text("নির্মাণ কাজ চলছে", w / 2, 140, 250, 40, "#1a1a1a"); worn(x, 0, 0, w, h, 0.4); });
    // film, tuition and to-let posters, pasted one by one
    const P = [["#7d1f2b", "#ffd76a", "ঢাকার রাজা", "শুভ মুক্তি"], ["#1d4f7c", "#fff", "ভর্তি চলছে", "কোচিং সেন্টার"], ["#efe9d8", "#1b1b1b", "টু-লেট", "ফ্ল্যাট ভাড়া"], ["#2c6b43", "#ffe9a0", "বৈশাখী মেলা", "সবাইকে আমন্ত্রণ"], ["#c9861e", "#3a1208", "পিঠা উৎসব", "মাঠ প্রাঙ্গণ"], ["#3b2a5c", "#ffd1e0", "গানের আসর", "রাত ৮টা"], ["#e9e4d6", "#a31d1d", "রক্ত দিন", "জীবন বাঁচান"], ["#14585c", "#fff", "ক্রিকেট লীগ", "ফাইনাল খেলা"]];
    P.forEach(([bg, fg, a, b], i) => cell(`poster${i}`, i * 184, 532, 180, 232, (w, h) => { fill(bg, w, h); x.globalAlpha = 0.35; x.fillStyle = fg; x.beginPath(); x.arc(w * (0.35 + rnd() * 0.3), h * 0.42, 44 + rnd() * 14, 0, 7); x.fill(); x.globalAlpha = 1; text(a, w / 2, h * 0.2, w - 24, 44, fg); text(b, w / 2, h * 0.76, w - 24, 27, fg, 500); x.fillRect(20, h * 0.88, w - 40, 5); worn(x, 0, 0, w, h, 0.45); }));
    // Gulshan 2 and Uttara: a bank and a kitchen market, a mosque and a bus terminal (none of them real)
    cell("bank", 0, 768, 1500, 200, (w, h) => { fill("#12264f", w, h); x.fillStyle = "#c9a25a"; x.fillRect(0, h - 12, w, 12); x.fillRect(0, 0, w, 5); for (let i = 0; i < 7; i++) { x.save(); x.translate(125, 128); x.rotate((i - 3) * 0.42); x.beginPath(); x.ellipse(0, -46, 17, 48, 0, 0, 7); x.fillStyle = i % 2 ? "#f3ead2" : "#c9a25a"; x.fill(); x.restore(); } text("শাপলা ব্যাংক", 570, h * 0.47, 640, 128, "#fff"); text("গুলশান-২ শাখা", 1210, h * 0.36, 440, 60, "#e8c988"); text("Shapla Bank", 1210, h * 0.7, 440, 46, "#cfd8ea", 500); });
    cell("bazaar", 0, 972, 1500, 200, (w, h) => { fill("#c4581a", w, h); for (let i = 0; i < 50; i++) { x.fillStyle = i % 2 ? "#f4ead2" : "#1f6b41"; x.beginPath(); x.moveTo(i * 30, 0); x.lineTo(i * 30 + 30, 0); x.lineTo(i * 30 + 15, 22); x.fill(); } text("গুলশান কাঁচাবাজার", w * 0.36, h * 0.56, 960, 124, "#fff6df"); text("মাছ · মাংস · সবজি · ফল", w * 0.84, h * 0.43, 430, 50, "#ffe08a"); text("প্রতিদিন খোলা", w * 0.84, h * 0.74, 400, 44, "#fff6df", 500); worn(x, 0, 0, w, h, 0.25); });
    cell("mosque", 0, 1176, 1500, 200, (w, h) => { fill("#f4f1e4", w, h); x.strokeStyle = "#14633f"; x.lineWidth = 12; x.strokeRect(10, 10, w - 20, h - 20); x.fillStyle = "#14633f"; for (const X of [120, w - 120]) { x.beginPath(); x.arc(X, h / 2, 52, 0, 7); x.fill(); x.fillStyle = "#f4f1e4"; x.beginPath(); x.arc(X + 20, h / 2 - 10, 42, 0, 7); x.fill(); x.fillStyle = "#14633f"; } text("বায়তুন নূর জামে মসজিদ", w / 2, h * 0.53, 1120, 112, "#14633f"); });
    cell("terminal", 0, 1380, 1500, 200, (w, h) => { fill("#1b2330", w, h); x.fillStyle = "#f2b41d"; x.fillRect(0, 0, 210, h); x.fillRect(0, h - 12, w, 12); x.fillStyle = "#1b2330"; x.beginPath(); x.roundRect(42, 42, 126, 100, 14); x.fill(); x.fillRect(58, 140, 24, 20); x.fillRect(128, 140, 24, 20); x.fillStyle = "#f2b41d"; x.fillRect(56, 56, 98, 40); x.fillRect(56, 112, 20, 14); x.fillRect(134, 112, 20, 14); text("উত্তরা বাস টার্মিনাল", 730, h * 0.48, 960, 118, "#fff"); text("টিকিট কাউন্টার ১–৪", 1350, h * 0.48, 270, 44, "#f2b41d"); });
    cell("atm", 1504, 768, 260, 105, (w, h) => { fill("#1c4fa0", w, h); text("এটিএম ২৪", w / 2, h * 0.54, 230, 62, "#fff"); });
    cell("ticket", 1504, 880, 260, 110, (w, h) => { fill("#f2b41d", w, h); text("টিকিট", w / 2, h * 0.54, 220, 74, "#1b2330"); });
    cell("rates", 1768, 768, 276, 200, (w, h) => { fill("#20352b", w, h); x.strokeStyle = "#b08a4e"; x.lineWidth = 12; x.strokeRect(0, 0, w, h); text("আজকের দর", w / 2, 36, 220, 36, "#ffe08a"); ["আলু ৪০", "পেঁয়াজ ৭০", "টমেটো ৬০", "আম ১২০"].forEach((s, i) => text(s, w / 2, 78 + i * 31, 210, 29, "#f1efe4", 500)); });
    cell("prayer", 1768, 972, 276, 212, (w, h) => { fill("#14633f", w, h); text("নামাজের সময়সূচি", w / 2, 32, 244, 32, "#ffe9a0"); [["ফজর", "৫:৪৫"], ["জোহর", "১:১৫"], ["আসর", "৪:০০"], ["মাগরিব", "৫:৩০"], ["এশা", "৭:৩০"]].forEach(([a, b], i) => { text(a, 84, 70 + i * 30, 110, 27, "#fff", 500); text(b, 200, 70 + i * 30, 100, 27, "#fff", 500); }); });
    return { data: x.canvas.toDataURL("image/webp", 0.88), cells };
  }
  window.__tex = { T, signs, banners, boards };
};

const browser = await chromium.launch({ executablePath: process.env.E2E_CHROME || undefined });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("page:", e.message));
await page.setContent(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@500;800&display=block"><canvas></canvas>`, { waitUntil: "networkidle" });
await page.evaluate(async () => { await document.fonts.load('800 80px "Noto Sans Bengali"', "বাংলা"); await document.fonts.load('500 30px "Noto Sans Bengali"', "বাংলা"); });
await page.evaluate(LIB);
const save = (dir, file, url) => { const d = join(root, "apps/web/public/textures", dir), b = Buffer.from(url.split(",")[1], "base64"); mkdirSync(d, { recursive: true }); writeFileSync(join(d, `${file}.webp`), b); return b.length; };
const want = (n) => !only.length || only.includes(n);
for (const name of await page.evaluate(() => Object.keys(window.__tex.T))) {
  if (!want(name)) continue;
  const o = await page.evaluate((n) => window.__tex.T[n](), name);
  console.log(name, Object.entries(o).map(([k, u]) => `${k} ${Math.round(save(name, k, u) / 1024)} KB`).join(", "));
}
if (want("signs")) console.log("signs", Math.round(save("signs", "color", await page.evaluate(() => window.__tex.signs())) / 1024), "KB");
if (want("banners")) { const b = await page.evaluate(() => window.__tex.banners()); console.log("banners", Math.round(save("banners", "color", b.data) / 1024), "KB"); writeFileSync(join(root, "tools/maps/banners.json"), JSON.stringify(b.cells, null, 1) + "\n"); }
if (want("boards")) { const b = await page.evaluate(() => window.__tex.boards()); console.log("boards", Math.round(save("boards", "color", b.data) / 1024), "KB"); writeFileSync(join(root, "tools/maps/boards.json"), JSON.stringify(b.cells) + "\n"); }
await browser.close();
