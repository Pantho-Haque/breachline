#!/usr/bin/env node
// Online, end to end in real browsers, peer to peer: Alpha creates a party (and hosts the match in its tab), Bravo
// joins by code over WebRTC, they start a match and play it while the netcode is measured on Bravo, the guest. The
// host's ?netsim=75,15 delays every message 75 ± 15 ms each way (a 150 ms ping). Needs the internet (the public
// relays that introduce the two browsers). Any dev server works:
//
//   NEXT_DIST_DIR=.next-online npx next dev -p 3101
//   ONLINE_URL=http://localhost:3101 node apps/web/e2e/online.mjs
//
// Checks: the lobby flow; both players in the same match; ping close to the simulated one; your own movement shows
// on the next frame after a key press (prediction); corrections stay small; other players move smoothly; and the
// bandwidth down. Prints the numbers as JSON. Uses the real GPU (Metal) unless ONLINE_SW=1.
import assert from "node:assert/strict";
import { mkdirSync, rmdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = await import(process.env.E2E_PLAYWRIGHT ?? "playwright-core");
const BASE = (process.env.ONLINE_URL ?? "http://localhost:3101").replace(/\/$/, "");
const LOCK = process.env.E2E_LOCK ?? join(tmpdir(), "tokkor-browser.lock");
for (;;) { try { mkdirSync(LOCK); break; } catch { try { if (Date.now() - statSync(LOCK).mtimeMs > 600_000) { rmdirSync(LOCK); continue; } } catch { continue; } } await new Promise((r) => setTimeout(r, 3000)); }
process.on("exit", () => { try { rmdirSync(LOCK); } catch {} });

const INIT = () => { // pointer lock granted at once, like a desktop browser after a click
  let locked = null;
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get() { return locked; } });
  const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
};

const browser = await chromium.launch({ ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}), args: process.env.ONLINE_SW ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--allow-loopback-in-peer-connection"] });
const errors = [];
async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 }, permissions: ["microphone"] }); // lets WebRTC use every interface: a VPN stays out of the ping
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  // a public relay being down is normal (several are used at once): only the browser logs it
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource|WebSocket connection to .wss:/.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 200)}`); });
  await page.goto(`${BASE}/how-to-play`);
  await page.evaluate((n) => { localStorage.clear(); localStorage.setItem("tokkor:v1:lang", "en"); localStorage.setItem("tokkor:v1:profile", JSON.stringify({ name: n, hero: "rider", difficulty: "normal", mode: "standard" })); }, name);
  return { page, name };
}

const out = {};
try {
  const a = await player("Alpha"), b = await player("Bravo");
  // ---- lobby ----
  await a.page.goto(`${BASE}/online?netsim=${process.env.ONLINE_SIM ?? "75,15"}`);
  await a.page.getByRole("button", { name: "Create a party" }).click();
  const code = (await a.page.locator(".online-code b").textContent({ timeout: 20_000 })).trim();
  assert.match(code, /^[A-Z0-9]{6}$/);
  await b.page.goto(`${BASE}/online?code=${code}`);
  const t0 = Date.now();
  await b.page.getByRole("button", { name: "Join" }).click();
  await b.page.locator(".online-member.me").waitFor({ timeout: 40_000 });
  out.joinMs = Date.now() - t0; // relays + WebRTC handshake
  await b.page.getByRole("button", { name: "Switch here" }).click(); // to Team B
  await a.page.waitForFunction(() => document.querySelectorAll(".online-team")[1]?.textContent?.includes("Bravo"), null, { timeout: 10_000 });
  for (const p of [a, b]) await p.page.getByRole("button", { name: "Ready", exact: true }).click();
  await a.page.getByRole("button", { name: "Start hero select" }).click({ timeout: 10_000 });
  // hero select: both see it, Bravo locks fast, Alpha switches hero first; the match loads once both are locked
  for (const p of [a, b]) await p.page.locator(".sel-lock").waitFor({ timeout: 10_000 });
  await b.page.locator(".sel-lock").click();
  await a.page.locator(".sel-tile").nth(3).click();
  await a.page.locator(".sel-lock").click();
  const t1 = Date.now();
  for (const p of [a, b]) await p.page.waitForURL(/\/play\?online=/, { timeout: 20_000 });
  out.selectToMatchMs = Date.now() - t1; // the 2 s team reveal, then the match
  out.lobby = "ok";

  // ---- the match ----
  for (const p of [a, b]) await p.page.waitForFunction(() => window.__bl?.m && window.__bl.opts?.online, null, { timeout: 300_000 });
  for (const p of [a, b]) { await p.page.getByText("Click to play").waitFor({ timeout: 60_000 }); await p.page.mouse.click(550, 350); }
  const ids = await Promise.all([a, b].map((p) => p.page.evaluate(() => ({ me: window.__bl.local, team: window.__bl.me.team, mid: new URLSearchParams(location.search).get("online") }))));
  const [g] = [b]; // measured: the guest (the host plays at 0 ping on its own machine)
  // the announcer speaks online too (it once looked for a player called "me" and stayed silent)
  await g.page.evaluate(() => { window.__cues = []; window.__bl.sound.onCue = (c) => window.__cues.push(c); });
  assert.equal(ids[0].mid, ids[1].mid, "both in the same match");
  assert.notEqual(ids[0].team, ids[1].team, "on opposite teams");
  out.match = ids;

  // ping settles
  await g.page.waitForTimeout(3000);
  out.ping = await g.page.evaluate(() => Math.round(window.__bl.opts.online.core.rtt * 1000));

  // prediction: your movement shows on the next frames after the key goes down (no round trip)
  out.responsiveness = await g.page.evaluate(async () => {
    const g = window.__bl, me = g.me, x0 = me.pos.x, z0 = me.pos.z;
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", bubbles: true }));
    const t0 = performance.now();
    for (;;) {
      await new Promise((r) => requestAnimationFrame(r));
      const moved = Math.hypot(me.pos.x - x0, me.pos.z - z0);
      if (moved > 0.01 || performance.now() - t0 > 1000) { const ms = performance.now() - t0; document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW", bubbles: true })); return { msToMove: Math.round(ms), moved: +moved.toFixed(3) }; }
    }
  });

  // the buy phase ends: bots (remote players for both of us) start running
  await g.page.waitForFunction(() => window.__bl.m.phase === "combat", null, { timeout: 120_000 });
  await g.page.waitForTimeout(500);
  out.cues = await g.page.evaluate(() => window.__cues);
  // bytes down: count what reaches the match pipe from here on
  await g.page.evaluate(() => { const pipe = window.__bl.opts.online.pipe, on = pipe.onmessage; window.__net = { bytes: 0, frames: 0, from: performance.now() }; pipe.onmessage = (d) => { window.__net.bytes += d.length; window.__net.frames++; on(d); }; });
  // run around (W + strafes) recording corrections, and watch everyone else (bots, the other player) for smoothness
  out.play = await g.page.evaluate(async () => {
    const g = window.__bl, core = g.opts.online.core, key = (t, code) => document.dispatchEvent(new KeyboardEvent(t, { code, bubbles: true }));
    const errs = [], others = new Map(), steps = [], frames = [];
    const t0 = performance.now();
    let last = t0;
    key("keydown", "KeyW");
    while (performance.now() - t0 < 12_000) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now(), el = (now - t0) / 1000;
      frames.push(now - last); last = now;
      if (Math.floor(el / 1.5) % 2) { key("keydown", "KeyD"); key("keyup", "KeyA"); } else { key("keydown", "KeyA"); key("keyup", "KeyD"); }
      errs.push(core.lastError);
      for (const p of g.m.players) {
        if (p.id === g.local || !p.alive) continue;
        const o = others.get(p.id);
        if (o) { const d = Math.hypot(p.pos.x - o.x, p.pos.z - o.z), dt = (now - o.t) / 1000; if (d < 2) steps.push(d / Math.max(dt, 1e-3)); }
        others.set(p.id, { x: p.pos.x, z: p.pos.z, t: now });
      }
    }
    for (const c of ["KeyW", "KeyA", "KeyD"]) key("keyup", c);
    errs.sort((x, y) => x - y); steps.sort((x, y) => x - y); frames.sort((x, y) => x - y);
    const pct = (arr, q) => arr[Math.floor(arr.length * q)] ?? 0;
    return {
      correctionP95cm: +(pct(errs, 0.95) * 100).toFixed(1), correctionMaxCm: +(errs.at(-1) * 100).toFixed(1),
      remoteSpeedP99: +pct(steps, 0.99).toFixed(2), remoteSpeedMax: +(steps.at(-1) ?? 0).toFixed(2),
      viewDelayMs: Math.round(core.clock.delay * 1000), phase: g.m.phase, fps: Math.round(1000 / pct(frames, 0.5)),
    };
  });
  if (process.env.ONLINE_SHOT) { await g.page.waitForTimeout(400); await g.page.screenshot({ path: process.env.ONLINE_SHOT }); }
  out.bandwidth = await g.page.evaluate(() => { const n = window.__net, secs = (performance.now() - n.from) / 1000; return { kbPerSecDown: +(n.bytes / 1024 / secs).toFixed(1), msgsPerSec: +(n.frames / secs).toFixed(1), bytesPerMsg: Math.round(n.bytes / Math.max(1, n.frames)) }; });
  out.hostFps = await a.page.evaluate(async () => { let n = 0; const t = performance.now(); while (performance.now() - t < 2000) { await new Promise((r) => requestAnimationFrame(r)); n++; } return Math.round(n / 2); });
  out.errors = errors;

  console.log(JSON.stringify(out, null, 1));
  assert.ok(out.ping > 100 && out.ping < 400, `ping ${out.ping} ms (simulated 150)`);
  assert.ok(out.responsiveness.msToMove < 120, `your movement showed ${out.responsiveness.msToMove} ms after the key (prediction: a frame or two)`);
  assert.ok(out.play.correctionP95cm < 10, `corrections p95 ${out.play.correctionP95cm} cm`);
  assert.ok(out.play.remoteSpeedP99 > 1, `others were seen moving (${out.play.remoteSpeedP99} m/s)`);
  assert.ok(out.play.remoteSpeedP99 < 12, `others drawn moving at up to ${out.play.remoteSpeedP99} m/s (p99): no jumps`);
  assert.ok(out.bandwidth.kbPerSecDown < 40, `${out.bandwidth.kbPerSecDown} KB/s down`);
  assert.ok(out.cues.includes("attack") || out.cues.includes("defend"), `the announcer called the round (${out.cues.join(", ") || "silent"})`);
  assert.deepEqual(errors, []);
  console.log("online e2e passed");
} finally {
  await browser.close();
}
