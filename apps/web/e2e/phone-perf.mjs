#!/usr/bin/env node
// Low-end phone performance: page load on mobile networks, duel frame times with a slowed CPU, GPU time, memory, soak.
// Needs a production build with NEXT_PUBLIC_PERF=1 (docs/perf-plan.md says how) and a real GPU.
//
//   E2E_URL=http://localhost:3310 PP_OUT=/tmp/phone.json node e2e/phone-perf.mjs [load,fps,gpu,soak]
//
// What it can't do: slow the GPU down. CPU slowdown is Chrome's own (main thread only), so fps here is an upper bound
// for a phone whose GPU is the slow part. The gpu part reports this computer's GPU time, to compare builds and maps.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const BASE = (process.env.E2E_URL ?? "http://localhost:3310").replace(/\/$/, "");
const PARTS = (process.argv[2] ?? "load,fps,gpu,soak").split(",");
const CPU = (process.env.PP_CPU ?? "6,15").split(",").map(Number); // vs an M2: ~6 = Helio G80 / Unisoc T606, ~15 = Helio G25 / A53-only phones
const MAPS = (process.env.PP_MAPS ?? "mirpur,gulshan2,uttara").split(",");
const NETS = { "4G (9 Mbps, 170 ms)": [9, 170], "slow 4G (1.6 Mbps, 150 ms)": [1.6, 150] };
const PHONE = { viewport: { width: 800, height: 360 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, // 720×1600, held sideways
  userAgent: "Mozilla/5.0 (Linux; Android 11; M2004J19C) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" };

// one browser at a time on this computer, shared with the other e2e scripts
const LOCK = process.env.E2E_LOCK ?? join(tmpdir(), "tokkor-browser.lock");
for (;;) {
  try { mkdirSync(LOCK); break; } catch { try { if (Date.now() - statSync(LOCK).mtimeMs > 10 * 60_000) { rmdirSync(LOCK); continue; } } catch { continue; } }
  await new Promise((r) => setTimeout(r, 5000));
}
const beat = setInterval(() => { try { utimesSync(LOCK, new Date(), new Date()); } catch { /* gone */ } }, 60_000);

const INIT = () => {
  try { sessionStorage.blIntro = 1; localStorage.setItem("tokkor:v1:lang", "en"); } catch { /* blank page */ } // the test reads the English text
  addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.intro = "off"; });
  let locked = null;
  const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
  window.__long = []; window.__lcp = 0; window.__cls = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
};

/** In the page: a bot plays you, and each subsystem's time is added up. */
const INSTRUMENT = () => {
  const g = window.__bl, r = g.renderer, T = (window.__t = {});
  const wrap = (o, k, label) => {
    const f = o?.[k];
    if (typeof f !== "function") { (window.__unwrapped ??= []).push(k); return; }
    o[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { T[label] = (T[label] ?? 0) + performance.now() - t; } };
  };
  wrap(g, "frame", "frame"); wrap(g, "pushHud", "hud"); wrap(g, "handle", "events+audio"); wrap(g.bots, "think", "bots");
  wrap(r, "render", "render"); wrap(r.renderer, "render", "gl.render"); wrap(r.fx, "update", "fx"); wrap(r.fx, "syncEffects", "fx"); wrap(r.traffic, "update", "traffic+crowd");
  const me = g.me;
  me.bot = true;
  g.controls.sample = () => { const c = g.botInputs[me.id] ?? { mx: 0, mz: 0, yaw: me.yaw, pitch: me.pitch }; g.controls.yaw = c.yaw ?? me.yaw; g.controls.pitch = c.pitch ?? me.pitch; return c; };
};

const WINDOW = async (sec) => {
  const g = window.__bl, r = g.renderer, info = r.renderer.info, T = window.__t;
  for (const k in T) T[k] = 0;
  const slow = {}, was = {}; let slowN = 0; // where the time went in frames over 50 ms
  g.m.clock = 74; // the match clock never runs out while measuring
  const frames = [], calls = [], tris = [], heap = [], long0 = window.__long.length, mem0 = { ...info.memory, programs: info.programs.length }, k0 = g.me.kills, d0 = g.me.deaths;
  info.autoReset = false; info.reset();
  const t0 = performance.now();
  let last = 0;
  await new Promise((done) => { const tick = (t) => {
    if (last) { frames.push(t - last); calls.push(info.render.calls); tris.push(info.render.triangles); }
    for (const k in T) { if (last && t - last > 51) slow[k] = (slow[k] ?? 0) + T[k] - (was[k] ?? 0); was[k] = T[k]; }
    if (last && t - last > 51) slowN++;
    last = t; info.reset();
    if (frames.length % 15 === 0) heap.push(performance.memory.usedJSHeapSize);
    if (performance.now() - t0 < sec * 1000) requestAnimationFrame(tick); else done();
  }; requestAnimationFrame(tick); });
  info.autoReset = true;
  const n = frames.length, sum = frames.reduce((a, b) => a + b, 0), s = [...frames].sort((a, b) => a - b), q = (p) => +s[Math.min(n - 1, Math.floor(p * n))].toFixed(1), avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
  const worst = s.slice(-Math.max(1, Math.round(n / 100))); // the slowest 1 %
  return { fps: +((n * 1000) / sum).toFixed(1), low1: +(1000 / avg(worst)).toFixed(1), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1),
    over33pct: +((frames.filter((f) => f > 34).length / n) * 100).toFixed(1), over50pct: +((frames.filter((f) => f > 51).length / n) * 100).toFixed(1), over100: frames.filter((f) => f > 100).length, frames: n,
    js: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, +(v / n).toFixed(2)])),
    slowJs: Object.fromEntries(Object.entries(slow).map(([k, v]) => [k, +(v / slowN).toFixed(1)])),
    draws: Math.round(avg(calls)), drawsMax: Math.max(...calls), tris: Math.round(avg(tris)), trisMax: Math.max(...tris),
    heapMB: [Math.min(...heap), Math.max(...heap)].map((b) => Math.round(b / 1e6)), longTasks: window.__long.length - long0,
    memory: { start: mem0, end: { ...info.memory, programs: info.programs.length } }, pixelRatio: +r.renderer.getPixelRatio().toFixed(2), canvas: [r.renderer.domElement.width, r.renderer.domElement.height],
    kills: g.me.kills - k0, deaths: g.me.deaths - d0, phase: g.m.phase };
};

/** Milliseconds for a fixed sum on this computer: clearly above its usual value means something else was using the processor, so don't trust that window. */
const host = () => { const t = performance.now(); let x = 0; for (let i = 0; i < 2e8; i++) x += i % 7; return x && Math.round(performance.now() - t); };
/** Milliseconds for a tenth of that sum in the page, averaged over at least 0.6 s: how slow the slowed-down processor really is (Chrome's setting drifts when the computer is busy). */
const PACE = () => { const t = performance.now(); let n = 0, x = 0; while (performance.now() - t < 600) { for (let i = 0; i < 2e7; i++) x += i % 7; n++; } return x && +((performance.now() - t) / n).toFixed(1); };
const vsync = (on) => (on ? [] : ["--disable-gpu-vsync", "--disable-frame-rate-limit"]);
const open = (on = true) => chromium.launch({ executablePath: process.env.E2E_CHROME || undefined, args: [...vsync(on), "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-precise-memory-info", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--mute-audio"] });

async function phone(browser, cpu, net, context) {
  const ctx = context ?? await browser.newContext(PHONE);
  if (!context) await ctx.addInitScript(INIT);
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  await cdp.send("Network.enable");
  if (net) await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: net[1], downloadThroughput: (net[0] * 1e6) / 8, uploadThroughput: (net[0] * 1e6) / 24 });
  if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  const seen = new Map(), bytes = {};
  cdp.on("Network.responseReceived", (e) => seen.set(e.requestId, e.response.url));
  cdp.on("Network.loadingFinished", (e) => { const u = seen.get(e.requestId) ?? ""; const k = /\/_next\/.*\.js|\.js(\?|$)/.test(u) ? "code" : /assets-glb/.test(u) ? "models" : /\/maps\//.test(u) ? "map" : /\/textures\//.test(u) ? "textures" : /\.(mp3|ogg|m4a|wav)/.test(u) ? "sound" : "other"; bytes[k] = (bytes[k] ?? 0) + e.encodedDataLength; });
  return { ctx, page, cdp, errors, bytes };
}
const url = (map) => `${BASE}/play?duel=1&hero=mama&m=${map}&s=5&d=normal`;
const ready = (page) => page.getByText(/(Click|Tap) to play/).first().waitFor({ timeout: 600_000 });
async function match(p, map) {
  await p.page.goto(url(map)); await ready(p.page);
  await p.page.touchscreen.tap(400, 180);
  await p.page.waitForFunction(() => window.__bl.m.clock < 74.9, null, { timeout: 60_000 });
  await p.page.evaluate(INSTRUMENT); await p.page.waitForTimeout(3000);
}
const mb = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / 1e6).toFixed(2)]));
const long = (page) => page.evaluate(() => ({ count: window.__long.length, blockingMs: Math.round(window.__long.reduce((a, [, d]) => a + Math.max(0, d - 50), 0)), longestMs: Math.round(Math.max(0, ...window.__long.map((x) => x[1]))) }));
/** Real memory of the browser's page and GPU processes (MB). */
async function rss(browser) {
  const s = await browser.newBrowserCDPSession(), { processInfo } = await s.send("SystemInfo.getProcessInfo");
  const out = {};
  for (const p of processInfo) if (/renderer|GPU/i.test(p.type)) out[p.type] = Math.max(out[p.type] ?? 0, Math.round(Number(execFileSync("ps", ["-o", "rss=", "-p", String(p.id)]).toString()) / 1024));
  return out;
}
/** Texture memory of everything in the scene, with mipmaps, uncompressed as the GPU holds it (MB). */
const TEXTURES = () => {
  const seen = new Map();
  window.__bl.renderer.scene.traverse((o) => { for (const m of [o.material].flat()) if (m) for (const k in m) { const t = m[k]; if (t?.isTexture && t.image?.width) seen.set(t.source.uuid, t.image.width * t.image.height * 4 * (t.generateMipmaps ? 1.33 : 1)); } });
  return { count: seen.size, mb: Math.round([...seen.values()].reduce((a, b) => a + b, 0) / 1e6) };
};

const out = { when: new Date().toISOString(), phone: PHONE, load: [], pages: [], fps: [], gpu: [], soak: [] };
const save = () => process.env.PP_OUT && writeFileSync(process.env.PP_OUT, JSON.stringify(out, null, 2));
const say = (...a) => console.error(new Date().toLocaleTimeString(), ...a);
let browser;
try {
  if (PARTS.includes("load")) {
    browser = await open();
    for (const [name, net] of Object.entries(NETS)) for (const cpu of net[0] < 2 ? CPU.slice(0, 1) : CPU) {
      const p = await phone(browser, cpu, net);
      for (const path of ["/", "/duel"]) { // each in its own fresh browser profile
        const h = await phone(browser, cpu, net);
        await h.page.goto(BASE + path, { waitUntil: "load", timeout: 300_000 }); await h.page.waitForTimeout(4000);
        out.pages.push({ net: name, cpu, path, ...(await h.page.evaluate(() => ({ fcp: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0), lcp: Math.round(window.__lcp), cls: +window.__cls.toFixed(3) }))), long: await long(h.page) });
        await h.ctx.close(); say("page", JSON.stringify(out.pages.at(-1)));
      }
      const go = async (visit, q) => {
        const t0 = Date.now(); await q.page.goto(url("mirpur"), { timeout: 300_000 });
        await q.page.waitForFunction(() => window.__bl, null, { timeout: 900_000, polling: 100 }); const files = Date.now() - t0;
        await ready(q.page); const total = Date.now() - t0;
        out.load.push({ visit, net: name, cpu, filesMs: files, totalMs: total, mb: mb(q.bytes), long: await long(q.page), errors: q.errors }); save(); say("load", JSON.stringify(out.load.at(-1)));
      };
      await go("first", p); await p.page.close();
      await go("again", await phone(browser, cpu, net, p.ctx));
      await p.ctx.close();
    }
    await browser.close();
  }
  if (PARTS.includes("fps")) for (const cpu of [1, ...CPU]) for (const map of MAPS) {
    browser = await open();
    const p = await phone(browser, cpu); await match(p, map);
    const windows = [];
    for (let i = 0; i < (cpu === 1 ? 1 : 4); i++) { { const a = host(), before = await p.page.evaluate(PACE), w = await p.page.evaluate(WINDOW, 10); windows.push({ ...w, paceMs: [before, await p.page.evaluate(PACE)], hostMs: [a, host()], load1: +loadavg()[0].toFixed(1) }); } say("fps", `x${cpu}`, map, JSON.stringify(windows.at(-1))); }
    out.fps.push({ cpu, map, windows, rssMB: await rss(browser), textures: await p.page.evaluate(TEXTURES), unwrapped: await p.page.evaluate(() => window.__unwrapped ?? []), errors: p.errors }); save();
    await browser.close();
  }
  if (PARTS.includes("gpu")) for (const map of MAPS) { // GPU time per frame on this computer, at the phone's own resolution
    browser = await open();
    const p = await phone(browser, 1); await match(p, map);
    const g = await p.page.evaluate(async () => {
      const r = window.__bl.renderer, gl = r.renderer.getContext(), ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
      if (!ext) return null;
      window.__bl.m.clock = 74; r.adaptive = false;
      const f = r.render, wait = [], ms = [];
      r.render = function (...a) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); try { return f.apply(this, a); } finally { gl.endQuery(ext.TIME_ELAPSED_EXT); wait.push(q); } };
      const t0 = performance.now();
      while (performance.now() - t0 < 8_000) { await new Promise(requestAnimationFrame); while (wait.length && gl.getQueryParameter(wait[0], gl.QUERY_RESULT_AVAILABLE)) { const q = wait.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) ms.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); } }
      const s = ms.sort((a, b) => a - b), q = (x) => +s[Math.floor(x * (s.length - 1))].toFixed(2);
      return { samples: s.length, p50: q(0.5), p95: q(0.95), canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight], gpu: gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
    });
    out.gpu.push({ map, ...g }); save(); say("gpu", JSON.stringify(out.gpu.at(-1)));
    await browser.close();
  }
  if (PARTS.includes("soak")) { // four minutes of duel: does it slow down or fill up?
    browser = await open();
    const p = await phone(browser, CPU[0]); await match(p, MAPS[0]);
    for (let i = 0; i < 8; i++) { const w = await p.page.evaluate(WINDOW, 30); await p.cdp.send("HeapProfiler.collectGarbage"); const live = await p.page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1e6)); out.soak.push({ ...w, liveHeapMB: live, rssMB: await rss(browser) }); save(); say("soak", i, w.fps, w.p95, live, JSON.stringify(out.soak.at(-1).rssMB)); }
    await browser.close();
  }
  if (!process.env.PP_OUT) console.log(JSON.stringify(out, null, 2));
} finally {
  clearInterval(beat);
  await browser?.close().catch(() => {});
  try { rmdirSync(LOCK); } catch { /* gone */ }
}
