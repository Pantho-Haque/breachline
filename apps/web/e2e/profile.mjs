#!/usr/bin/env node
// Frame profiler: a hard-bot match on a real GPU (ANGLE/Metal) with you played by a bot too, so the first-person
// view sees gunfights, abilities and reloads. Prints frame-time stats, JS ms per frame by subsystem, renderer.info,
// heap trend, HUD pushes and React commits per second, and the top CPU / allocation sites (CDP profilers).
//
//   E2E_URL=http://localhost:3000 node apps/web/e2e/profile.mjs
// Env: PROF_PRESET (low|medium|high, default medium), PROF_SECONDS (per window, default 12), PROF_WINDOWS (default 3),
// PROF_SIZE (WxH, default 1600x900), PROF_DPR (device pixel ratio, default 1), PROF_THROTTLE (CPU slowdown, e.g. 4),
// PROF_VSYNC=1 (cap at the display rate; default uncapped so fps shows headroom), PROF_SW=1 (software GL like the e2e suite), PROF_OUT (write JSON), PROF_MAP (default kiln), E2E_CHROME (a chrome binary).
// Shares the e2e suite's one-browser lock.
import { mkdirSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = await import(process.env.E2E_PLAYWRIGHT ?? "playwright-core");
const BASE = (process.env.E2E_URL ?? "http://localhost:3200").replace(/\/$/, "");
const PRESET = process.env.PROF_PRESET ?? "medium";
const SECONDS = Number(process.env.PROF_SECONDS ?? 12), WINDOWS = Number(process.env.PROF_WINDOWS ?? 3);
const [W, H] = (process.env.PROF_SIZE ?? "1600x900").split("x").map(Number);
const LOCK = process.env.E2E_LOCK ?? join(tmpdir(), "tokkor-browser.lock");

function takeLock() {
  for (;;) {
    try { mkdirSync(LOCK); return; } catch {
      try { if (Date.now() - statSync(LOCK).mtimeMs > 10 * 60_000) { rmdirSync(LOCK); continue; } } catch { continue; }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  }
}

// before any page script: pointer lock granted at once, and a stand-in devtools hook that counts React commits
const INIT = () => {
  let locked = null;
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get() { return locked; } });
  const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
  window.__commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { isDisabled: false, supportsFiber: true, renderers: new Map(), inject() { return 1; },
    onCommitFiberRoot() { window.__commits++; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, checkDCE() {} };
};

// in the page: wrap subsystems with performance.now(), sample one window
const INSTRUMENT = () => {
  const g = window.__bl, r = g.renderer, T = (window.__t = {});
  const wrap = (obj, key, label) => {
    const f = obj?.[key];
    if (typeof f !== "function" || f.__wrapped) return;
    const w = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { T[label] = (T[label] ?? 0) + performance.now() - t; } };
    w.__wrapped = true;
    obj[key] = w;
  };
  wrap(g, "frame", "frame"); wrap(g, "pushHud", "hud"); wrap(g, "handle", "events+audio"); wrap(g.bots, "think", "bots");
  wrap(r, "render", "render"); wrap(r, "onEvents", "renderEvents");
  wrap(r.renderer, "render", "gl.render");
  wrap(r.fx, "update", "fx.update"); wrap(r.fx, "syncEffects", "fx.sync"); wrap(r, "auras", "auras"); wrap(r.blast, "update", "blast");
  wrap(r, "declutterTags", "tags"); wrap(r, "syncPickups", "pickups"); wrap(r.charge, "update", "charge");
  for (const k of ["castPose", "poseFp", "reloadHands", "workHands", "castHand", "setViewmodel", "playFp"]) wrap(r, k, "viewmodel");
  for (const k of ["pickClip", "play", "overlay", "workPose", "castHands"]) wrap(r, k, "avatars(part)");
  // you are a bot too: its command drives your body and view
  const me = g.me;
  me.bot = true;
  g.controls.sample = () => { const c = g.botInputs[me.id] ?? { mx: 0, mz: 0, yaw: me.yaw, pitch: me.pitch }; g.controls.yaw = c.yaw ?? me.yaw; g.controls.pitch = c.pitch ?? me.pitch; return c; };
};

const WINDOW = async (sec) => {
  const g = window.__bl, r = g.renderer, info = r.renderer.info, T = window.__t;
  for (const k in T) T[k] = 0;
  const frames = [], calls = [], tris = [], heap = [];
  let pushes = 0;
  const push = g.onHud;
  g.onHud = (s) => { pushes++; push(s); };
  info.autoReset = false; // both passes (world + gun) count; reset once per frame below
  info.reset();
  const c0 = window.__commits, mem0 = { ...info.memory, programs: info.programs.length };
  let last = performance.now();
  const t0 = last;
  await new Promise((done) => {
    const tick = (t) => {
      frames.push(t - last); last = t;
      calls.push(info.render.calls); tris.push(info.render.triangles); info.reset();
      if (frames.length % 30 === 0) heap.push(performance.memory.usedJSHeapSize);
      if (t - t0 < sec * 1000) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
  g.onHud = push;
  info.autoReset = true;
  const n = frames.length, wall = (performance.now() - t0) / 1000;
  const per = {};
  for (const k in T) per[k] = +(T[k] / n).toFixed(3);
  const sorted = [...frames].sort((a, b) => a - b), q = (p) => +sorted[Math.min(n - 1, Math.floor(p * n))].toFixed(2);
  const avg = (xs) => +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1);
  // heap: least-squares slope in MB/s (GC sawtooth averages out over the window)
  const hx = heap.map((_, i) => (i * 30) / (n / wall)), mx = avg(hx), my = heap.reduce((a, b) => a + b, 0) / heap.length;
  const slope = hx.reduce((s, x, i) => s + (x - mx) * (heap[i] - my), 0) / Math.max(1e-9, hx.reduce((s, x) => s + (x - mx) ** 2, 0));
  return {
    fps: +(n / wall).toFixed(1), frameAvg: +(frames.reduce((a, b) => a + b, 0) / n).toFixed(2), p50: q(0.5), p95: q(0.95), p99: q(0.99),
    long33: frames.filter((f) => f > 33.4).length, long50: frames.filter((f) => f > 50).length, frames: n,
    jsMs: per, drawCalls: { avg: avg(calls), max: Math.max(...calls) }, triangles: { avg: Math.round(avg(tris)), max: Math.max(...tris) },
    memory: { start: mem0, end: { ...info.memory, programs: info.programs.length } },
    heapMB: { min: +(Math.min(...heap) / 1e6).toFixed(1), max: +(Math.max(...heap) / 1e6).toFixed(1), slopeMBs: +(slope / 1e6).toFixed(3) },
    hudPushesPerSec: +(pushes / wall).toFixed(1), reactCommitsPerSec: +((window.__commits - c0) / wall).toFixed(1),
    pixelRatio: r.renderer.getPixelRatio(), phase: g.m.phase, round: g.m.round, effects: g.m.effects.length,
  };
};

const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function summarise(ws) {
  const keys = new Set(ws.flatMap((w) => Object.keys(w.jsMs)));
  const jsMs = {};
  for (const k of keys) jsMs[k] = med(ws.map((w) => w.jsMs[k] ?? 0));
  return {
    fps: med(ws.map((w) => w.fps)), frameAvg: med(ws.map((w) => w.frameAvg)), p95: med(ws.map((w) => w.p95)), p99: med(ws.map((w) => w.p99)),
    long33: med(ws.map((w) => w.long33)), drawCallsAvg: med(ws.map((w) => w.drawCalls.avg)), drawCallsMax: Math.max(...ws.map((w) => w.drawCalls.max)),
    trianglesAvg: med(ws.map((w) => w.triangles.avg)), heapSlopeMBs: med(ws.map((w) => w.heapMB.slopeMBs)),
    hudPushesPerSec: med(ws.map((w) => w.hudPushesPerSec)), reactCommitsPerSec: med(ws.map((w) => w.reactCommitsPerSec)), jsMs,
  };
}

// CPU profile → self time by bucket and by function (top N)
function cpuBuckets(profile, ms) {
  const self = new Map(), byFn = new Map();
  const dt = new Map();
  for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
  for (const node of profile.nodes) {
    const t = dt.get(node.id) ?? 0;
    if (!t) continue;
    const { url, functionName, lineNumber } = node.callFrame;
    const b = /three/.test(url) ? "three.js" : /react-dom|scheduler|next/.test(url) ? "react/next" : /packages_game|packages\/game|@tokkor/.test(url) ? "rules+bots"
      : /client/.test(url) ? "client" : /components/.test(url) ? "components" : functionName === "(garbage collector)" ? "GC" : functionName === "(program)" || functionName === "(idle)" ? functionName : "other";
    self.set(b, (self.get(b) ?? 0) + t);
    const key = `${functionName || "(anon)"} ${url.split("/").pop()?.split("?")[0]}:${lineNumber + 1}`;
    byFn.set(key, (byFn.get(key) ?? 0) + t);
  }
  const pct = (t) => `${t.toFixed(0)} ms (${((t / ms) * 100).toFixed(1)}%)`;
  return {
    buckets: Object.fromEntries([...self].sort((a, b) => b[1] - a[1]).map(([k, t]) => [k, pct(t)])),
    top: [...byFn].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, t]) => `${pct(t)}  ${k}`),
  };
}
function allocTop(prof) {
  const out = new Map();
  const walk = (n) => {
    const { url, functionName, lineNumber } = n.callFrame;
    const self = n.selfSize ?? 0;
    if (self) { const k = `${functionName || "(anon)"} ${url.split("/").pop()?.split("?")[0]}:${lineNumber + 1}`; out.set(k, (out.get(k) ?? 0) + self); }
    for (const c of n.children ?? []) walk(c);
  };
  walk(prof.head);
  const total = [...out.values()].reduce((a, b) => a + b, 0);
  return { totalKB: Math.round(total / 1024), top: [...out].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, b]) => `${(b / 1024).toFixed(0)} KB  ${k}`) };
}

takeLock();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.E2E_CHROME || undefined,
    headless: !process.env.E2E_HEADED,
    args: process.env.PROF_SW ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
      : [...(process.env.PROF_VSYNC ? [] : ["--disable-gpu-vsync", "--disable-frame-rate-limit"]), "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-precise-memory-info", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"],
  });
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: Number(process.env.PROF_DPR ?? 1) });
  await context.addInitScript(INIT);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("pageerror:", e.message.slice(0, 300)));
  await page.goto(`${BASE}/how-to-play`);
  await page.evaluate((preset) => {
    localStorage.clear(); localStorage.setItem("tokkor:v1:lang", "en");
    const s = JSON.parse(localStorage.getItem("tokkor:v1:settings") ?? "{}");
    localStorage.setItem("tokkor:v1:settings", JSON.stringify({ ...s, preset }));
    localStorage.setItem("tokkor:v1:profile", JSON.stringify({ name: "Tester", hero: "rider", difficulty: "hard", mode: "standard" }));
  }, PRESET);
  await page.goto(`${BASE}/play?map=${process.env.PROF_MAP ?? "kiln"}&hero=rider&allies=mama,helper&enemies=news,guard,ammu&difficulty=hard&mode=standard`);
  await page.waitForFunction(() => window.__bl?.m && window.__bl.m.time > 0, null, { timeout: 300_000 });
  const gpu = await page.evaluate(() => { const gl = window.__bl.renderer.renderer.getContext(), e = gl.getExtension("WEBGL_debug_renderer_info"); return gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER); });
  await page.getByText("Click to play").waitFor({ timeout: 60_000 });
  await page.mouse.click(W / 2, H / 2);
  await page.evaluate(INSTRUMENT);
  await page.evaluate(() => { const m = window.__bl.m; if (m.phase === "buy") m.phaseT = 0.02; }); // straight to the fight
  await page.waitForFunction(() => window.__bl.m.phase === "combat", null, { timeout: 30_000 });
  await page.waitForTimeout(2000);

  const cdp = await context.newCDPSession(page);
  if (process.env.PROF_THROTTLE) await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.PROF_THROTTLE) }); // a slower laptop
  const windows = [];
  let cpu = null, alloc = null;
  const restart = () => page.evaluate(() => { const m = window.__bl.m; if (m.phase === "buy") m.phaseT = 0.02; }); // every window is a fight
  for (let i = 0; i < WINDOWS; i++) {
    await restart();
    const w = await page.evaluate(WINDOW, SECONDS);
    windows.push(w);
    console.error(`window ${i + 1}: ${w.fps} fps, p95 ${w.p95} ms, ${w.drawCalls.avg} draws, js frame ${w.jsMs.frame} ms, hud ${w.jsMs.hud} ms, ${w.phase} r${w.round}`);
  }
  // profiled windows come after, so the profilers' overhead stays out of the frame stats
  await restart();
  await cdp.send("HeapProfiler.enable");
  await cdp.send("HeapProfiler.startSampling", { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const aw = await page.evaluate(WINDOW, SECONDS);
  alloc = allocTop((await cdp.send("HeapProfiler.stopSampling")).profile);
  alloc.perFrameKB = +(alloc.totalKB / aw.frames).toFixed(2);
  await restart();
  await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 }); await cdp.send("Profiler.start");
  await page.evaluate(WINDOW, SECONDS);
  cpu = cpuBuckets((await cdp.send("Profiler.stop")).profile, SECONDS * 1000);
  const out = { gpu, preset: PRESET, size: `${W}x${H}`, dpr: Number(process.env.PROF_DPR ?? 1), throttle: Number(process.env.PROF_THROTTLE ?? 1), vsync: !!process.env.PROF_VSYNC, summary: summarise(windows), windows, cpu, alloc };
  console.log(JSON.stringify(out, null, 2));
  if (process.env.PROF_OUT) writeFileSync(process.env.PROF_OUT, JSON.stringify(out, null, 2));
} finally {
  await browser?.close().catch(() => {});
  try { rmdirSync(LOCK); } catch { /* gone */ }
}
