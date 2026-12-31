#!/usr/bin/env node
// Tokkor browser end-to-end suite: plain Node + playwright-core against a running dev server.
//
//   pnpm dev                       # or any `next dev` (the game exposes window.__bl only in development)
//   E2E_URL=http://localhost:3000 pnpm test:e2e
//   E2E_ONLY=buy,pause pnpm test:e2e          # only scenarios whose name contains one of these
//
// Env: E2E_URL (default http://localhost:3200), E2E_CHROME (a chrome / chrome-headless-shell binary; default the one
// playwright-core 1.64 downloads, revision 1248), E2E_PLAYWRIGHT (path to another playwright-core index.mjs),
// E2E_LOCK (a directory used as a lock so only one headless browser runs on the machine; default
// $TMPDIR/tokkor-browser.lock, stale after 10 minutes), E2E_HEADED=1, E2E_GPU=1 (a Mac's real graphics: much faster), E2E_SLOWMO, E2E_OUT (write results JSON).
//
// Every scenario fails on any console error, page error or unhandled rejection, except the headless
// "pointer lock" one. Pointer lock itself is emulated (headless Chrome can't lock the mouse): requestPointerLock /
// exitPointerLock / pointerLockElement behave like a browser that grants the lock at once, so the real input path runs.
// Software rendering is slow (a few fps): every wait is in game time (window.__bl.m.time), never in frames or fps.
import assert from "node:assert/strict";
import { mkdirSync, rmdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = await import(process.env.E2E_PLAYWRIGHT ?? "playwright-core");
const BASE = (process.env.E2E_URL ?? "http://localhost:3200").replace(/\/$/, "");
const LOCK = process.env.E2E_LOCK ?? join(tmpdir(), "tokkor-browser.lock");
const ONLY = (process.env.E2E_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const VIEW = { width: 800, height: 500 };
const LOAD = 300_000; // a match load in software GL (assets, warm-up, the 4 s versus screen)
const ALLOWED = [/pointer ?lock/i];
const HEROES = ["rider", "mama", "helper", "news", "guard", "ammu"];
const DHAKA = ["gulshan2", "mirpur", "uttara"];
const MAPS = ["kiln", "driftyard", "saltworks", ...DHAKA];

// ---------- the one-browser-at-a-time lock ----------
function takeLock() {
  for (;;) {
    try { mkdirSync(LOCK); return; } catch {
      try { if (Date.now() - statSync(LOCK).mtimeMs > 10 * 60_000) { rmdirSync(LOCK); continue; } } catch { continue; }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  }
}
const freeLock = () => { try { rmdirSync(LOCK); } catch { /* already gone */ } };
// the suite runs longer than the 10-minute stale window: keep the lock fresh while it runs
const beat = setInterval(() => { try { const n = new Date(); utimesSync(LOCK, n, n); } catch { /* lost it */ } }, 60_000);

// ---------- page instrumentation (runs before any page script) ----------
const INIT = () => {
  try { sessionStorage.blIntro = 1; } catch { /* a blank page */ } // straight to the menu
  // pointer lock: granted at once, like a desktop browser after a click
  let locked = null;
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get() { return locked; } });
  const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
  // audio probes: decoded buffers are the announcer's recorded lines (or, from /sfx/, game sounds, only counted); every start of one is logged on the audio clock
  const probe = (window.__probe = { lineBufs: new WeakSet(), lines: [], speech: [], osc: 0, ctxs: [], sfxData: new WeakSet(), sfxBufs: new WeakSet(), sfx: 0 });
  const read = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = function () { return read.call(this).then((b) => { if (this.url.includes("/sfx/")) probe.sfxData.add(b); return b; }); };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (...a) {
    const bufs = probe.sfxData.has(a[0]) ? probe.sfxBufs : probe.lineBufs;
    return decode.apply(this, a).then((b) => { bufs.add(b); return b; });
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
    if (this.buffer && probe.sfxBufs.has(this.buffer)) probe.sfx++;
    if (this.buffer && probe.lineBufs.has(this.buffer)) probe.lines.push({ at: Math.max(when, this.context.currentTime), dur: this.buffer.duration, now: this.context.currentTime });
    return start.call(this, when, ...rest);
  };
  const ostart = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...a) { probe.osc++; return ostart.apply(this, a); };
  if (globalThis.speechSynthesis) {
    const speak = speechSynthesis.speak.bind(speechSynthesis);
    speechSynthesis.speak = (u) => { probe.speech.push({ text: u.text, at: performance.now() }); return speak(u); };
  }
  const AC = window.AudioContext;
  if (AC) window.AudioContext = class extends AC { constructor(...a) { super(...a); probe.ctxs.push(this); } };
};

// ---------- harness ----------
const results = [];
let browser, context;

async function scenario(name, fn, { allow = [] } = {}) {
  if (ONLY.length && !ONLY.some((o) => name.includes(o))) return;
  const page = await context.newPage();
  const errors = [], notes = [], ok = [...ALLOWED, ...allow];
  page.on("console", (m) => { if (m.type() === "error" && !ok.some((r) => r.test(`${m.text()} ${m.location()?.url ?? ""}`))) errors.push(`console: ${m.text().slice(0, 400)}${m.location()?.url ? ` @ ${m.location().url}` : ""}`); });
  page.on("pageerror", (e) => { if (!ok.some((r) => r.test(e.message))) errors.push(`pageerror: ${e.message.slice(0, 400)}`); });
  page.on("dialog", (d) => d.accept().catch(() => {})); // the match's "Leave site?" guard
  const t0 = Date.now();
  let failure = null;
  try {
    await fn(page, (s) => notes.push(s));
    await page.waitForTimeout(300); // late errors from the last action
  } catch (e) { failure = e instanceof Error ? e.message.split("\n").slice(0, 6).join("\n") : String(e); }
  if (!failure && errors.length) failure = `console/page errors:\n  ${[...new Set(errors)].slice(0, 6).join("\n  ")}`;
  else if (failure && errors.length) failure += `\n  (also: ${[...new Set(errors)].slice(0, 3).join(" | ")})`;
  const r = { name, ok: !failure, ms: Date.now() - t0, failure, notes };
  results.push(r);
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${name}  (${(r.ms / 1000).toFixed(1)} s)`);
  for (const n of notes) console.log(`      · ${n}`);
  if (failure) console.log(`      ✗ ${failure.replace(/\n/g, "\n        ")}`);
  await page.close().catch(() => {});
}

/** Fresh storage, then optional saved settings/profile, before the app reads them. */
async function fresh(page, { settings, profile } = {}) {
  await page.goto(`${BASE}/how-to-play`);
  await page.evaluate(([s, p]) => {
    localStorage.clear(); localStorage.setItem("tokkor:v1:lang", "en"); // the tests read the English lines
    if (s) localStorage.setItem("tokkor:v1:settings", JSON.stringify(s));
    if (p) localStorage.setItem("tokkor:v1:profile", JSON.stringify({ name: "Tester", hero: "rider", difficulty: "normal", mode: "standard", ...p }));
  }, [settings, profile]);
}

/** Opens /play and waits until the match runs (versus screen gone). */
async function match(page, q = {}, opts = {}) {
  await fresh(page, opts);
  const query = new URLSearchParams({ map: "kiln", hero: "rider", allies: "mama,helper", enemies: "news,guard,ammu", difficulty: "normal", mode: "standard", ...q });
  await page.goto(`${BASE}/play?${query}`);
  await page.locator(".versus").waitFor({ state: "visible", timeout: LOAD });
  await page.waitForFunction(() => window.__bl?.m, null, { timeout: LOAD });
  await page.locator(".versus").waitFor({ state: "detached", timeout: LOAD });
  await page.waitForFunction(() => window.__bl.m.time > 0, null, { timeout: 60_000 });
}

const bl = (page, fn, arg) => page.evaluate(fn, arg);
/** Waits until `sec` more seconds of game time have run. */
async function sim(page, sec, timeout = 240_000) {
  const until = (await bl(page, () => window.__bl.m.time)) + sec;
  await page.waitForFunction((u) => window.__bl.m.time >= u, until, { timeout, polling: 100 });
}
/** Waits for a game-state predicate, polling. */
const until = (page, fn, arg, timeout = 240_000) => page.waitForFunction(fn, arg, { timeout, polling: 100 });
async function clickToPlay(page) {
  await page.getByText("Click to play").waitFor({ timeout: 60_000 });
  await page.mouse.click(VIEW.width / 2, VIEW.height / 2);
  await until(page, () => window.__bl.controls.locked, null, 10_000);
}
/** All bots stand still (deterministic flows: nobody shoots, nobody plants). */
const freezeBots = (page) => bl(page, () => { window.__bl.bots.think = () => ({}); });
/** Ends the buy phase now. */
async function toCombat(page) {
  await bl(page, () => { const m = window.__bl.m; if (m.phase === "buy") m.phaseT = 0.02; });
  await until(page, () => window.__bl.m.phase === "combat");
}
/** Ends the current round's end phase now (next round starts, or the match ends). */
const skipEnd = (page) => bl(page, () => { const m = window.__bl.m; if (m.phase === "end") m.phaseT = 0.02; });
/** Fakes the local player's death the way the rules leave it (no shooter needed). */
const killMe = (page) => bl(page, () => {
  const g = window.__bl, m = g.m, me = g.me;
  me.hp = 0; me.alive = false; me.diedAt = m.time; me.deaths++;
  m.events.push({ t: "kill", killer: m.players.find((p) => p.team !== me.team).id, victim: me.id, weapon: "pip", head: false });
});
const hud = (page) => page.locator(".hud");

// ---------- scenarios ----------
async function main() {
  // Menu: loads, sound switch, settings and profile survive a reload, music starts only after a click.
  await scenario("menu: load, sound toggle, settings persist across reload", async (page, note) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await page.locator(".home-logo").waitFor();
    const sound = page.locator(".nx-sound");
    assert.equal(await sound.getAttribute("aria-checked"), "true", "sound starts on");
    await page.mouse.click(5, 5); // the first gesture starts the music
    await page.waitForTimeout(1500);
    const on = await bl(page, () => ({ osc: window.__probe.osc, ctx: window.__probe.ctxs.map((c) => c.state) }));
    assert.ok(on.ctx.includes("running"), `audio running after a click (contexts: ${on.ctx})`);
    assert.ok(on.osc > 0, "music/UI notes scheduled once sound is on");
    await sound.click();
    assert.equal(await sound.getAttribute("aria-checked"), "false");
    assert.equal(await sound.getAttribute("title"), "Sound off");
    await page.getByRole("button", { name: "3v3 against bots" }).click();
    await page.getByRole("radio", { name: "hard" }).click();
    await page.locator(".nx-me input").fill("Rook9");
    await page.locator(".home-tab", { hasText: "Settings" }).click();
    await page.getByRole("radio", { name: "Toggle" }).first().click();
    await page.reload();
    await page.locator(".home-logo").waitFor();
    assert.equal(await sound.getAttribute("aria-checked"), "false", "sound off survives reload");
    await page.getByRole("button", { name: "3v3 against bots" }).click();
    assert.equal(await page.getByRole("radio", { name: "hard" }).getAttribute("aria-checked"), "true", "difficulty survives reload");
    assert.equal(await page.locator(".nx-me input").inputValue(), "Rook9", "callsign survives reload");
    const saved = await bl(page, () => JSON.parse(localStorage.getItem("tokkor:v1:settings")));
    assert.equal(saved.aimToggle, true, "aim mode survives reload");
    // master mute: with sound off, a click starts nothing
    const before = await bl(page, () => window.__probe.osc);
    await page.mouse.click(5, 5);
    await page.locator(".home-tab", { hasText: "Career" }).hover();
    await page.waitForTimeout(1200);
    const after = await bl(page, () => window.__probe.osc);
    note(`oscillator starts after a muted click: ${after - before}`);
    assert.equal(after - before, 0, "sound off must silence music and UI blips");
  });

  // Agent select (practice: no clock) — every hero opens and each of the 24 ability demos runs.
  await scenario("agent select: every hero clickable, all 24 ability previews start", async (page, note) => {
    await fresh(page, { profile: { mode: "practice" } });
    await page.goto(`${BASE}/select`);
    await page.locator(".sel-roster .sel-tile").first().waitFor();
    // the 3D stage is a dynamic import: wait for it, then count the demo's writes (tags, HP readout, flash) on it
    await page.locator(".sel-canvas canvas").waitFor({ timeout: LOAD });
    await bl(page, () => {
      window.__demoWrites = 0;
      new MutationObserver(() => { window.__demoWrites++; }).observe(document.querySelector(".sel-canvas"), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["style"] });
    });
    const silent = [];
    for (let i = 0; i < HEROES.length; i++) {
      const tile = page.locator(".sel-roster .sel-tile").nth(i);
      await tile.click();
      assert.equal(await tile.getAttribute("aria-pressed"), "true", `hero ${HEROES[i]} selected`);
      const rows = page.locator(".sel-abilities .ap-row");
      assert.equal(await rows.count(), 4);
      for (let k = 0; k < 4; k++) {
        const row = rows.nth(k), name = (await row.locator("b").first().textContent()).trim();
        await row.click();
        assert.equal(await row.getAttribute("aria-pressed"), "true", `${HEROES[i]} ${name} pressed`);
        await page.locator(".ap-caption", { hasText: name }).waitFor({ timeout: 5000 });
        assert.ok(await page.locator(".sel-stage.ap-on").count(), "stage switches to the demo");
        await page.waitForTimeout(400);
        await bl(page, () => { window.__demoWrites = 0; });
        const ok = await page.waitForFunction(() => window.__demoWrites > 0, null, { timeout: 15_000, polling: 100 }).then(() => true, () => false);
        if (!ok) silent.push(`${HEROES[i]}/${"CQEX"[k]} ${name}`);
      }
    }
    note(`24 previews opened; demos with no stage output in 15 s: ${silent.length ? silent.join(", ") : "none"}`);
    assert.deepEqual(silent, [], "every ability demo shows something on the stage");
    await page.keyboard.press("q"); // keyboard toggle works too (Q on the last hero)
  });

  await scenario("agent select: lock-in path goes to the match with the pick", async (page) => {
    await fresh(page);
    await page.goto(`${BASE}/select`);
    await page.locator(".sel-roster .sel-tile").first().waitFor();
    await page.locator(".sel-timer b").waitFor();
    const free = page.locator(".sel-roster .sel-tile:not([data-taken])").nth(1);
    let pick;
    for (let i = 0; i < 3; i++) { // a bot teammate can lock the same hero first: pick another, as a player would
      await free.click();
      pick = /portraits\/(\w+)-/.exec(await page.locator('.sel-roster .sel-tile[aria-pressed="true"] img').getAttribute("src"))[1]; // the id, not the shown name
      if (await page.locator(".sel-lock").click({ timeout: 4000 }).then(() => true, () => false)) break;
    }
    await expectText(page.locator(".sel-timer b"), "LOCKED");
    assert.ok(await page.locator(".sel-roster .sel-tile").first().isDisabled(), "roster frozen after lock-in");
    await page.waitForURL(/\/play\?/, { timeout: 60_000 });
    const q = new URL(page.url()).searchParams;
    assert.equal(q.get("hero"), pick, "the locked hero goes to the match");
    const allies = q.get("allies").split(",");
    assert.equal(allies.length, 2, "both bot teammates locked");
    assert.ok(!allies.includes(pick), "no duplicate agent on the team");
    assert.equal(q.get("enemies").split(",").length, 3);
  });

  await scenario("agent select: timer runs out and locks the current pick", async (page) => {
    await fresh(page, { profile: { hero: "helper" } });
    await page.goto(`${BASE}/select`);
    await page.locator(".sel-timer b").waitFor();
    const first = Number(await page.locator(".sel-timer b").textContent());
    assert.ok(first > 20 && first <= 30, `timer starts near 30 (got ${first})`);
    await page.waitForURL(/\/play\?/, { timeout: 60_000 });
    assert.equal(new URL(page.url()).searchParams.get("hero"), "helper");
  });

  for (const map of MAPS) {
    await scenario(`versus → match on ${map}`, async (page) => {
      await fresh(page);
      await page.goto(`${BASE}/play?map=${map}&hero=guard&difficulty=easy&mode=standard`);
      await page.locator(".versus").waitFor({ timeout: LOAD });
      await page.locator(".vs-card.me").waitFor();
      await page.waitForFunction(() => window.__bl?.m, null, { timeout: LOAD });
      await page.locator(".versus").waitFor({ state: "detached", timeout: LOAD });
      const s = await bl(page, () => ({ map: window.__bl.m.map.id, hero: window.__bl.me.hero, n: window.__bl.m.players.length }));
      assert.deepEqual(s, { map, hero: "guard", n: 6 });
      await clickToPlay(page);
      const f0 = await bl(page, () => window.__bl.renderer.renderer.info.render.frame);
      await sim(page, 1);
      assert.ok((await bl(page, () => window.__bl.renderer.renderer.info.render.frame)) > f0, "frames render");
      assert.ok(await bl(page, () => window.__bl.renderer.renderer.info.render.calls > 0), "draw calls issued");
    });
  }

  // The Dhaka maps, played through: the model matches the grid, you run from spawn to each site on the real controls'
  // path, plant there, and the round resolves; the next one starts. E2E_SHOTS saves what the player saw.
  for (const map of DHAKA) for (const site of ["A", "B"]) {
    await scenario(`Dhaka ${map}: run to ${site}, plant, ${site === "A" ? "defuse" : "detonate"}, next round`, async (page, note) => {
      await match(page, { map });
      await clickToPlay(page);
      await freezeBots(page);
      const sun = await bl(page, () => {
        const R = window.__bl.renderer, sun = [];
        R.scene.traverse((o) => {
          if (o.isDirectionalLight && o.castShadow) sun.push(!!o.shadow.map);
        });
        return sun;
      });
      assert.deepEqual(sun, [true], "the sun's shadow map is baked");
      await toCombat(page);
      // run there: the site's own way-field (the same one the floor arrows use) drives the movement keys' command
      await bl(page, (site) => {
        const g = window.__bl, m = g.m, me = g.me, map = m.map, C = map.size.x / map.w, ch = site.toLowerCase();
        m.charge.state = "carried"; m.charge.carrier = me.id;
        const ok = (r, c) => ".abTD".includes(map.rows[r]?.[c] ?? "#"), free = (r, c) => [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => ok(r + a, c + b)));
        const s = map.sites[site], cr = (s.z0 + s.z1) / 2 / C, cc = (s.x0 + s.x1) / 2 / C, goals = [];
        map.rows.forEach((row, r) => [...row].forEach((x, c) => { if (x === ch && free(r, c)) goals.push([Math.hypot(r - cr, c - cc), r, c]); }));
        goals.sort((a, b) => a[0] - b[0]);
        const [, gr, gc] = goals[0], d = new Map([[gr * map.w + gc, 0]]), q = [[gr, gc]];
        for (let i = 0; i < q.length; i++) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r = q[i][0] + a, c = q[i][1] + b, k = r * map.w + c;
          if (ok(r, c) && !d.has(k)) { d.set(k, d.get(q[i][0] * map.w + q[i][1]) + 1); q.push([r, c]); }
        }
        const run = (window.__run = { start: m.time, arrived: 0, still: 0, worst: 0, last: { ...me.pos, t: m.time } });
        const sample = g.controls.sample.bind(g.controls);
        g.controls.sample = () => {
          const r = Math.floor(me.pos.z / C), c = Math.floor(me.pos.x / C), here = d.get(r * map.w + c);
          const inp = sample();
          if (m.time > run.last.t) {
            const moved = Math.hypot(me.pos.x - run.last.x, me.pos.z - run.last.z);
            run.still = moved < 0.3 * (m.time - run.last.t) ? run.still + m.time - run.last.t : 0;
            if (!run.arrived) run.worst = Math.max(run.worst, run.still);
            run.last = { ...me.pos, t: m.time };
          }
          if (run.arrived || here === 0) { run.arrived ||= m.time; return { ...inp, mx: 0, mz: 0, use: true }; }
          const next = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [r + a, c + b]).filter(([a, b]) => (d.get(a * map.w + b) ?? 1e9) < here)
            .sort(([a, b], [e, f]) => Math.hypot(a - gr, b - gc) - Math.hypot(e - gr, f - gc))[0];
          const yaw = Math.atan2(-((next[1] + 0.5) * C - me.pos.x), -((next[0] + 0.5) * C - me.pos.z));
          g.controls.yaw = yaw;
          return { ...inp, yaw, mx: 0, mz: 1 };
        };
      }, site);
      await sim(page, 5);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, `${map}-${site}-run.png`) });
      await until(page, () => window.__run.arrived > 0, null, LOAD);
      const run = await bl(page, () => ({ sec: window.__run.arrived - window.__run.start, worst: window.__run.worst }));
      note(`spawn to ${site} in ${run.sec.toFixed(1)} s, longest standstill ${run.worst.toFixed(2)} s`);
      assert.ok(run.sec < 32, "a site is a run of under 32 s away");
      assert.ok(run.worst < 1, "never stuck on the way");
      await until(page, () => window.__bl.m.phase === "planted", null, LOAD);
      assert.equal(await bl(page, () => window.__bl.m.charge.site), site);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, `${map}-${site}-planted.png`) });
      if (site === "A") await bl(page, () => {
        const g = window.__bl, m = g.m, c = m.charge.pos, d = m.players.find((p) => p.team !== g.me.team && p.alive);
        d.pos = { x: c.x + 0.5, y: c.y, z: c.z }; d.vel = { x: 0, y: 0, z: 0 };
        g.bots.think = () => ({ [d.id]: { mx: 0, mz: 0, yaw: d.yaw, pitch: 0, jump: false, crouch: false, walk: false, fire: false, reload: false, use: true, slot: d.slot, ability: null, ads: 0, ping: false, drop: false, reset: false, dropCharge: false } });
      });
      else await bl(page, () => { window.__bl.m.phaseT = 2; }); // the last seconds of the fuse
      await until(page, () => window.__bl.m.phase === "end", null, LOAD);
      assert.equal(await bl(page, () => window.__bl.m.charge.state), site === "A" ? "defused" : "exploded");
      await skipEnd(page);
      await until(page, () => window.__bl.m.round === 2 && window.__bl.m.phase === "buy", null, 60_000);
    });
  }

  await scenario("the street outside: Mirpur's traffic and people move, a shot makes them duck, and the fences stay walls", async (page) => {
    await match(page, { map: "mirpur" });
    await clickToPlay(page);
    await freezeBots(page);
    await toCombat(page);
    const r = await bl(page, async () => {
      const g = window.__bl, m = g.m, me = g.me, T = g.renderer.traffic, frame = () => new Promise(requestAnimationFrame);
      const cars = () => T.cars.map((c) => { const o = c.ids[0]; return o.b.getMatrixAt(o.id, o.b.matrixWorld.clone()).elements[12]; });
      me.pos.x = 80; me.pos.z = 10; // the defenders' spawn, facing the railings
      const a = cars(), solid = g.renderer.scene.children.some((o) => o.isBatchedMesh && o.userData.solid), sat = Math.max(...T.up);
      const t = m.time;
      while (m.time < t + 0.5) await frame();
      const b = cars(), walkers = T.crowd.all.filter((p) => p.way), at = walkers.map((p) => p.s);
      T.shot(me.pos);
      const ducked = T.crowd.all.filter((p) => p.shot > 0).length;
      const s = g.controls.sample.bind(g.controls);
      g.controls.sample = () => ({ ...s(), mz: 1, mx: 0, yaw: 0 });
      while (m.time < t + 3.5) await frame();
      return { n: a.length, moved: a.filter((x, i) => Math.abs(x - b[i]) > 0.5).length, solid, sat, up: Math.max(...T.up), z: me.pos.z, people: T.crowd.all.length, ducked, walked: walkers.filter((p, i) => Math.abs(p.s - at[i]) > 1).length, walkers: walkers.length, drawn: T.crowd.meshes.reduce((n, x) => n + x.count, 0) };
    });
    assert.equal(r.n, 52, "vehicles");
    assert.equal(r.moved, r.n, "all of them move");
    assert.equal(r.solid, false, "no vehicle stops a bullet");
    assert.ok(r.up > r.sat, "crows took off");
    assert.ok(r.people > 150 && r.walked > r.walkers * 0.9, `people walk (${r.walked}/${r.walkers} of ${r.people})`);
    assert.ok(r.ducked > 0 && r.ducked < r.people / 2, `only those near a shot react (${r.ducked})`);
    assert.ok(r.drawn < r.people, `only people in view are drawn (${r.drawn})`);
    assert.ok(r.z > 4 && r.z < 5, `the railings stop you like the wall did (z ${r.z})`);
  });

  for (const map of ["gulshan2", "uttara"]) await scenario(`the street outside: ${map} is alive too`, async (page) => {
    await match(page, { map });
    const r = await bl(page, async () => {
      const m = window.__bl.m, T = window.__bl.renderer.traffic, frame = () => new Promise(requestAnimationFrame);
      const cars = () => T.cars.map((c) => { const o = c.ids[0], e = o.b.getMatrixAt(o.id, o.b.matrixWorld.clone()).elements; return [e[12], e[13], e[14], e[0]]; });
      const a = cars(), t = m.time;
      while (m.time < t + 1) await frame();
      const b = cars();
      return { n: a.length, moved: a.filter((x, i) => x.some((v, k) => Math.abs(v - b[i][k]) > 0.01)).length, walkers: T.crowd.all.filter((p) => p.way).length, people: T.crowd.all.length };
    });
    assert.ok(r.n > 20 && r.moved > r.n * 0.8, `traffic moves (${r.moved}/${r.n})`);
    assert.ok(r.people > 60 && r.walkers > 10, `people are about (${r.walkers} walk, ${r.people} in all)`);
  });

  await scenario("heroes: six different heights, and both hands are on every gun", async (page) => {
    await match(page, { map: "mirpur" });
    await clickToPlay(page);
    await freezeBots(page);
    await toCombat(page);
    const r = await bl(page, async () => {
      const g = window.__bl, m = g.m, R = g.renderer, frame = () => new Promise(requestAnimationFrame), off = [], tall = {};
      const others = m.players.filter((p) => p !== g.me), V = g.me.pos, v = R.camera.position.clone(), w = v.clone();
      for (const gun of ["ranger", "lancer", "halberd", "mauler", "brute", "kite", "longbow", "hornet", "gale", "wasp", "pip", "needle"]) {
        for (const p of others) { if (gun === "pip" || gun === "needle") { p.sidearm = gun; p.slot = "sidearm"; } else { p.primary = gun; p.slot = "primary"; } p.ammo[gun] ??= { mag: 5, reserve: 5 }; }
        const t = m.time;
        // in front of me: a body behind the camera is not posed
        while (m.time < t + 0.4) { others.forEach((p, i) => { p.pos.x = g.me.pos.x - Math.sin(g.controls.yaw) * 5 + (i - 2); p.pos.z = g.me.pos.z - Math.cos(g.controls.yaw) * 5; }); await frame(); }
        for (const p of others) {
          const a = R.avatars.get(p.id), s = a.stance, mesh = a.gun.children[0];
          a.root.updateMatrixWorld(true);
          for (const [side, arm] of [["Right", s.right], ["Left", s.left]]) {
            const d = mesh.worldToLocal(arm[2].getWorldPosition(v)).distanceTo(w.copy(a.holds.hand(side, a.doing, R.fpHand).wrist));
            if (d > 0.025) off.push(`${p.hero} ${gun} ${side} ${(d * 100).toFixed(1)} cm`);
          }
          tall[p.hero] = Math.round(s.body[3].getWorldPosition(v).y * 100 - p.pos.y * 100);
        }
      }
      return { off, tall, guns: 12, at: V.x };
    });
    assert.deepEqual(r.off, [], "a hand is off its grip");
    assert.ok(r.tall.guard - r.tall.ammu > 8, `different heights (${JSON.stringify(r.tall)})`);
  });

  await scenario("buy menu: layout has no overlaps at 1280×720 and 1024×640", async (page, note) => {
    await match(page);
    await bl(page, () => window.__bl.toggleBuy(true));
    await page.locator('[data-buy="hornet"]').waitFor();
    const bad = [];
    for (const [width, height] of [[1280, 720], [1024, 640], [800, 500]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(800);
      // the detail pane never hides stats: they fit, or it scrolls (at 800×500 the whole Armory scrolls instead)
      const d = await bl(page, () => { const e = document.querySelector(".bx-detail"); return { sh: e.scrollHeight, ch: e.clientHeight, y: getComputedStyle(e).overflowY }; });
      if (d.sh > d.ch + 1 && d.y !== "auto" && d.y !== "scroll") bad.push(`${width}×${height}: detail pane cut off (${d.sh}/${d.ch}, overflow ${d.y})`);
      if (width === 1280 && d.sh > d.ch + 1) bad.push(`1280×720: detail pane needs a scrollbar (${d.sh}/${d.ch})`);
      // every gun card can be clicked: nothing is drawn over it
      const covered = await bl(page, () => [...document.querySelectorAll(".bx-gun[data-buy]")].filter((e) => {
        e.scrollIntoView({ block: "nearest" });
        const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return !e.contains(hit);
      }).map((e) => e.dataset.buy));
      if (covered.length) bad.push(`${width}×${height}: covered cards ${covered.join(", ")}`);
      if (width === 800) { // scrolling layout: overlaps only, cards below the fold are expected
        const r = await bl(page, () => {
          const box = (e) => e.getBoundingClientRect(), all = [...document.querySelectorAll(".bx-body .bx-card, .bx-bottom .bx-card")];
          let n = 0;
          for (const a of all) for (const b of all) if (a !== b && !a.contains(b) && !b.contains(a)) {
            const p = box(a), q = box(b), x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
            if (x > 2 && y > 2) n++;
          }
          return n;
        });
        if (r) bad.push(`800×500: ${r / 2} overlapping card pairs`);
        continue;
      }
      const r = await bl(page, () => {
        const box = (e) => e.getBoundingClientRect();
        const top = [...document.querySelectorAll(".bx-body .bx-card, .bx-body h4, .bx-detail")].map((e) => ({ e, r: box(e) }));
        const bottom = [...document.querySelectorAll(".bx-bottom .bx-card, .bx-bottom h4")].map((e) => ({ e, r: box(e) }));
        const name = (e) => (e.dataset.buy ?? e.textContent).trim().slice(0, 20);
        const hits = [];
        for (const a of top) for (const b of bottom) {
          const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (x > 2 && y > 2) hits.push(`${name(a.e)} × ${name(b.e)} (${Math.round(y)} px)`);
        }
        const off = [...document.querySelectorAll(".bx [data-buy]")].filter((e) => box(e).bottom > innerHeight + 1 || box(e).right > innerWidth + 1).map(name);
        return { hits, off };
      });
      if (r.hits.length || r.off.length) bad.push(`${width}×${height}: overlaps ${r.hits.slice(0, 4).join(", ") || "none"}; off screen ${r.off.join(", ") || "none"}`);
    }
    for (const b of bad) note(b);
    assert.deepEqual(bad, [], "armory sections overlap or cards fall off screen");
  });

  await scenario("buy menu: every class, sell by right-click, unaffordable blocked, armor, abilities", async (page, note) => {
    await page.setViewportSize({ width: 1280, height: 720 }); // the armory's desktop layout (smaller: see the layout scenario)
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    await bl(page, () => { window.__bl.me.funds = 9000; });
    await page.keyboard.press("b");
    const menu = page.locator('.bx[role="dialog"]');
    await menu.waitFor({ timeout: 10_000 });
    const me = () => bl(page, () => { const p = window.__bl.me; return { primary: p.primary, sidearm: p.sidearm, funds: p.funds, armor: p.armor, C: p.charges.C, Q: p.charges.Q, slot: p.slot }; });
    const card = (id) => page.locator(`[data-buy="${id}"]`);
    for (const [id, cls] of [["hornet", "SMG"], ["brute", "Shotgun"], ["ranger", "Rifle"], ["kite", "Sniper"], ["gale", "Heavy"], ["lancer", "Rifle"]]) {
      await card(id).click();
      const s = await me();
      assert.equal(s.primary, id, `bought ${cls} ${id}`);
      assert.equal(s.funds, 9000 - PRICES[id], `${id}: a primary over one bought this phase refunds it (funds ${s.funds})`);
    }
    await card("needle").click();
    assert.equal((await me()).sidearm, "needle", "bought a sidearm");
    await card("lancer").click({ button: "right" });
    let s = await me();
    assert.equal(s.primary, null, "right-click sells the primary");
    assert.equal(s.funds, 9000 - 600, "sale refunds in full");
    await card("light").click();
    assert.equal((await me()).armor, 25, "light armor");
    await card("heavy").click();
    s = await me();
    assert.equal(s.armor, 50, "heavy armor");
    assert.equal(s.funds, 9000 - 600 - 1000, "heavy over a fresh light costs the difference");
    await card("heavy").click({ button: "right" });
    assert.equal((await me()).armor, 25, "selling heavy goes back to the light");
    await card("C").click();
    s = await me();
    assert.equal(s.C, 1, "bought ability C");
    await card("C").click({ button: "right" });
    assert.equal((await me()).C, 0, "sold ability C");
    await card("Q").click();
    assert.equal((await me()).Q, 1, "bought ability Q");
    // unaffordable: nothing changes, card marked
    await bl(page, () => { window.__bl.me.funds = 100; });
    await page.waitForFunction(() => /\bno\b/.test(document.querySelector('[data-buy="longbow"]')?.className ?? ""), null, { timeout: 30_000 }); // next HUD tick
    const fundsBefore = (await me()).funds;
    await card("longbow").click();
    s = await me();
    assert.notEqual(s.primary, "longbow", "unaffordable buy blocked");
    assert.equal(s.funds, fundsBefore);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached", timeout: 5000 });
    assert.ok(await bl(page, () => window.__bl.controls.locked), "closing the armory re-locks the mouse");
    // the armory closes itself when the buy phase ends
    await page.keyboard.press("b");
    await menu.waitFor();
    await toCombat(page);
    await menu.waitFor({ state: "detached", timeout: 30_000 });
    note("armory closed at combat start");
  });

  await scenario("HUD: minimap, compass, objective, weapon stack, vitals, timer", async (page) => {
    await match(page);
    await clickToPlay(page);
    for (const sel of [".minimap", ".obj-line", ".stack", ".vitals", ".top .timer", ".abar", ".ammo"]) {
      assert.ok(await page.locator(sel).first().isVisible(), `${sel} visible`);
    }
    assert.ok((await page.locator(".map-loc").textContent()).trim().length > 0, "minimap names where you are");
  });

  await scenario("weapons: 1/2/3, mouse wheel, ADS hold", async (page) => {
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    await bl(page, () => { const g = window.__bl; g.me.funds = 5000; g.buy("lancer"); });
    const slot = () => bl(page, () => window.__bl.me.slot);
    await until(page, () => window.__bl.me.slot === "primary");
    for (const [key, want] of [["2", "sidearm"], ["3", "knife"], ["1", "primary"]]) {
      await page.keyboard.press(key);
      await until(page, (w) => window.__bl.me.slot === w, want, 30_000).catch(() => {});
      assert.equal(await slot(), want, `key ${key} → ${want}`);
    }
    await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
    for (const want of ["sidearm", "knife", "primary"]) {
      await page.mouse.wheel(0, 120);
      await until(page, (w) => window.__bl.me.slot === w, want, 30_000).catch(() => {});
      assert.equal(await slot(), want, `wheel down → ${want}`);
      await page.waitForTimeout(200); // one switch per notch (120 ms)
    }
    await page.mouse.wheel(0, -120);
    await until(page, () => window.__bl.me.slot === "knife", null, 30_000).catch(() => {});
    assert.equal(await slot(), "knife", "wheel up goes back");
    await page.keyboard.press("1");
    await until(page, () => window.__bl.me.slot === "primary", null, 30_000);
    await page.mouse.down({ button: "right" });
    await until(page, () => window.__bl.me.ads > 0, null, 30_000);
    await page.mouse.up({ button: "right" });
    await until(page, () => window.__bl.me.ads === 0 && window.__bl.controls.ads === 0, null, 30_000);
    // switching drops the aim
    await page.mouse.down({ button: "right" });
    await until(page, () => window.__bl.controls.ads > 0, null, 10_000);
    await page.keyboard.press("2");
    await until(page, () => window.__bl.controls.ads === 0 && window.__bl.me.slot === "sidearm", null, 30_000);
    await page.mouse.up({ button: "right" });
  });

  await scenario("pause: resume, settings, quit", async (page) => {
    await match(page);
    await clickToPlay(page);
    await bl(page, () => document.exitPointerLock()); // what Esc does in a real browser
    await page.locator(".pn-pause .pn-title", { hasText: "Paused" }).waitFor({ timeout: 10_000 });
    const t = await bl(page, () => window.__bl.m.time);
    await page.waitForTimeout(1500);
    assert.equal(await bl(page, () => window.__bl.m.time), t, "the match is frozen while paused");
    await page.getByRole("button", { name: "Resume" }).click();
    await until(page, () => window.__bl.controls.locked, null, 10_000);
    await page.locator(".pn-pause").waitFor({ state: "detached" });
    await sim(page, 0.3, 60_000);
    await bl(page, () => document.exitPointerLock());
    await page.getByRole("button", { name: /^Settings/ }).click();
    await page.locator(".pn-wide .pn-title", { hasText: "Settings" }).waitFor();
    await page.locator(".pn-back").click();
    await page.getByRole("link", { name: "Quit match" }).click(); // one press against bots
    await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
    await page.locator(".home-logo").waitFor();
    // the left match makes no more sound: no announcer line after leaving
    const lines = await bl(page, () => window.__probe.lines.length);
    await page.waitForTimeout(2000);
    assert.equal(await bl(page, () => window.__probe.lines.length), lines, "no announcer line after leaving");
  });

  // Keys over the menus: the Armory takes Esc / arrows when opened with B; over the pause menu B, Tab and M do nothing
  // (no frozen shop, no stacked scoreboard or map), Tab moves focus, Esc steps back then resumes; the browser's Back
  // and the mouse's back button don't drop the match.
  await scenario("menus: Armory keys, B/Tab/M over the pause menu, Esc, Back asks to leave", async (page) => {
    await match(page);
    await clickToPlay(page);
    await page.keyboard.press("KeyB");
    await page.locator(".bx").waitFor();
    assert.equal(await bl(page, () => document.activeElement?.className), "bx", "the Armory has focus when opened with B");
    await page.keyboard.press("ArrowRight");
    assert.ok(await bl(page, () => !!document.activeElement?.dataset.buy), "arrows move onto a card");
    await page.keyboard.press("Escape");
    await page.locator(".bx").waitFor({ state: "detached", timeout: 5000 });
    await until(page, () => window.__bl.controls.locked, null, 10_000);

    await bl(page, () => document.exitPointerLock());
    await page.locator(".pn-pause .pn-title", { hasText: "Paused" }).waitFor({ timeout: 10_000 });
    const t = await bl(page, () => window.__bl.m.phaseT);
    await page.keyboard.press("KeyB");
    await page.waitForTimeout(600);
    assert.equal(await page.locator(".bx").count(), 0, "B over the pause menu opens no Armory");
    assert.equal(await bl(page, () => window.__bl.m.phaseT), t, "still paused");
    await page.keyboard.down("Tab"); await page.keyboard.down("KeyM");
    await page.waitForTimeout(400);
    assert.equal(await page.locator(".stage table").count(), 0, "no scoreboard under the pause menu");
    assert.ok(await bl(page, () => [...document.querySelectorAll(".tacmap")].every((e) => getComputedStyle(e).display === "none")), "no tactical map under the pause menu");
    await page.keyboard.up("KeyM"); await page.keyboard.up("Tab");
    assert.notEqual(await bl(page, () => document.activeElement?.tagName), "BODY", "Tab moves keyboard focus in the pause menu");

    await page.getByRole("button", { name: /^Settings/ }).click();
    await page.locator(".pn-wide .pn-title", { hasText: "Settings" }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".pn-pause .pn-title", { hasText: "Paused" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await until(page, () => window.__bl.controls.locked, null, 10_000);
    await page.locator(".pn-pause").waitFor({ state: "detached" });

    const cdp = await page.context().newCDPSession(page);
    for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x: VIEW.width / 2, y: VIEW.height / 2, button: "back", buttons: 0, clickCount: 1 });
    await page.waitForTimeout(1500);
    assert.ok(page.url().includes("/play"), `the mouse back button stays in the match (url ${page.url()})`);

    await page.goBack();
    await page.locator(".pn-pause .pn-title", { hasText: "Paused" }).waitFor({ timeout: 10_000 });
    assert.ok(page.url().includes("/play"), "Back pauses first");
    assert.ok(await bl(page, () => !!window.__bl.m && window.__bl.m.time > 0), "the same match is still running");
  });

  // Hold M: the mouse moves a cursor over the tactical map; a click pings there (rules, minimap, compass, world), not a shot.
  await scenario("tactical map: hold M, click to ping (vs bots and on the range)", async (page, note) => {
    for (const mode of ["standard", "practice"]) {
      await match(page, { mode });
      await clickToPlay(page);
      await freezeBots(page);
      const before = await bl(page, () => { const me = window.__bl.me; return { x: me.pos.x, z: me.pos.z, shots: me.shots }; });
      await page.keyboard.down("KeyM");
      await page.locator(".tacmap").waitFor({ state: "visible", timeout: 10_000 });
      await expectText(page.locator(".tac-hint"), "Click: ping");
      await page.mouse.move(VIEW.width / 2 + 60, VIEW.height / 2, { steps: 3 });
      await page.mouse.down(); await page.mouse.up();
      await until(page, () => window.__bl.m.pings.some((g) => g.owner === window.__bl.me.id && g.kind === "mark"), null, 30_000);
      const ping = await bl(page, () => window.__bl.m.pings.find((g) => g.owner === window.__bl.me.id && g.kind === "mark").pos);
      note(`${mode}: you at (${before.x.toFixed(1)}, ${before.z.toFixed(1)}), ping at (${ping.x.toFixed(1)}, ${ping.z.toFixed(1)})`);
      assert.ok(ping.x > before.x + 1 && Math.abs(ping.z - before.z) < 1, `${mode}: the ping is right of you, where the cursor went`);
      assert.equal(await bl(page, () => window.__bl.me.shots), before.shots, `${mode}: the click didn't shoot`);
      await until(page, () => window.__bl.renderer.pingObjs.size > 0, null, 10_000);
      await page.keyboard.up("KeyM");
      await page.locator(".tacmap").waitFor({ state: "hidden", timeout: 10_000 });
    }
  });

  // Aimed placements: E (Forge Wall) shows a ghost instead of casting; a left click puts the wall exactly there, no shot.
  await scenario("abilities: Forge Wall aims with a ghost, a click places it (practice range, Darwan Chacha)", async (page, note) => {
    await match(page, { mode: "practice", hero: "guard" });
    await clickToPlay(page);
    await freezeBots(page);
    await bl(page, () => {
      const g = window.__bl, r = g.renderer, show = r.preview.bind(r);
      r.preview = (p) => { window.__ghost = p && JSON.parse(JSON.stringify(p)); show(p); }; // what the ghost draws
      g.controls.pitch = -0.3; // at the floor ~5 m ahead
    });
    const shots = await bl(page, () => window.__bl.me.shots);
    await page.keyboard.press("KeyE");
    await until(page, () => window.__bl.controls.aiming === "E" && window.__ghost?.kind === "wall", null, 30_000);
    await expectText(hud(page).locator(".aim-hint"), "Click to place");
    await sim(page, 0.3, 60_000);
    assert.equal(await bl(page, () => window.__bl.me.cast), null, "the key alone doesn't cast");
    const ghost = await bl(page, () => window.__ghost);
    assert.ok(ghost.ok && ghost.box, "a box ghost");
    await page.mouse.down(); await page.mouse.up();
    await until(page, () => window.__bl.m.effects.some((e) => e.kind === "wall" && e.owner === window.__bl.me.id), null, 60_000);
    const wall = await bl(page, () => window.__bl.m.effects.find((e) => e.kind === "wall" && e.owner === window.__bl.me.id).box);
    note(`ghost ${JSON.stringify(ghost.box.min.map((v) => +v.toFixed(2)))}…${JSON.stringify(ghost.box.max.map((v) => +v.toFixed(2)))}`);
    for (const k of ["min", "max"]) for (let i = 0; i < 3; i++) assert.ok(Math.abs(wall[k][i] - ghost.box[k][i]) < 1e-6, `the wall is the previewed box (${k}[${i}])`);
    assert.equal(await bl(page, () => window.__bl.me.shots), shots, "the click didn't shoot");
    assert.equal(await bl(page, () => window.__bl.controls.aiming), null, "aiming ends");
    assert.equal(await bl(page, () => window.__ghost), null, "the ghost is hidden");
    assert.equal(await hud(page).locator(".aim-hint").count(), 0, "the hint goes");
  });

  // The carrier's long objective line stays clear of the minimap on a small window.
  await scenario("HUD: carrier objective line clears the minimap at 1024×640", async (page) => {
    await page.setViewportSize({ width: 1024, height: 640 });
    await match(page);
    await bl(page, () => { const g = window.__bl; g.m.charge.state = "carried"; g.m.charge.carrier = g.me.id; });
    await clickToPlay(page).catch(() => {});
    await page.locator(".obj-line").waitFor();
    await page.waitForTimeout(400);
    const r = await bl(page, () => {
      const a = document.querySelector(".minimap").getBoundingClientRect();
      return [...document.querySelectorAll(".obj-row > *")].map((e) => e.getBoundingClientRect()).filter((b) => b.width && b.left < a.right && b.top < a.bottom).length;
    });
    assert.equal(r, 0, "objective row overlaps the minimap");
  });

  await scenario("death → spectate a teammate → next round", async (page) => {
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    await toCombat(page);
    await killMe(page);
    const spec = page.locator(".spec.panel");
    await spec.waitFor({ timeout: 30_000 });
    await expectText(spec, "Watching");
    await expectText(spec, "You are out until the next round");
    assert.match(await page.locator(".stage > canvas").evaluate((c) => getComputedStyle(c).filter), /saturate/, "the picture loses its colour");
    if (process.env.E2E_SHOTS) { await page.screenshot({ path: join(process.env.E2E_SHOTS, "out-1.png") }); await page.waitForTimeout(2600); await page.screenshot({ path: join(process.env.E2E_SHOTS, "out-2.png") }); }
    const first = (await spec.locator("b").first().textContent()).trim();
    assert.ok(first.length > 0, "spectated teammate named");
    await page.mouse.click(VIEW.width / 2, VIEW.height / 2); // next teammate
    await page.waitForFunction((f) => document.querySelector(".spec.panel b")?.textContent.trim() !== f, first, { timeout: 30_000 });
    assert.equal(await page.locator(".stack, .vitals, .abar, .ammo").count(), 0, "nothing that looks like your own while spectating");
    // round ends (time), next round: alive again, back in first person
    await bl(page, () => { window.__bl.m.phaseT = 0.02; });
    await until(page, () => window.__bl.m.phase === "end");
    await skipEnd(page);
    await until(page, () => window.__bl.m.round === 2 && window.__bl.me.alive);
    await spec.waitFor({ state: "detached", timeout: 30_000 });
    assert.equal(await bl(page, () => window.__bl.me.hp), 100);
    assert.equal(await page.locator(".stage > canvas").evaluate((c) => getComputedStyle(c).filter), "none", "colour is back");
  });

  await scenario("bomb cam: team dead after plant orbits the Charge", async (page, note) => {
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    await toCombat(page);
    // the Charge planted in the middle of site A, then my whole team down
    await bl(page, () => {
      const g = window.__bl, m = g.m, cell = m.map.size.x / m.map.w, at = (r, c) => m.map.rows[r]?.[c];
      let spot = null;
      m.map.rows.forEach((row, r) => [...row].forEach((ch, c) => {
        if (!spot && ch === "a" && [-1, 0, 1].every((dr) => [-1, 0, 1].every((dc) => at(r + dr, c + dc) === "a"))) spot = { x: (c + 0.5) * cell, y: 0, z: (r + 0.5) * cell };
      }));
      Object.assign(m.charge, { state: "planted", carrier: null, site: "A", pos: spot, plantedAt: m.time });
      m.phase = "planted"; m.phaseTotal = m.phaseT = 30;
      for (const p of m.players) if (p.team === g.me.team && p.id !== g.me.id) { p.alive = false; p.hp = 0; p.diedAt = m.time; }
    });
    await killMe(page);
    const label = page.locator(".charge-cam");
    await label.waitFor({ timeout: 30_000 });
    await expectText(label, "Watching the Charge");
    assert.ok(await page.locator(".timer.planted").count(), "the fuse timer stays up");
    assert.ok(!(await page.locator(".spec.panel").count()), "nobody to spectate");
    await sim(page, 1.5); // the blend from the death view is done
    const cam = () => bl(page, () => {
      const g = window.__bl, c = g.renderer.camera, p = c.position, ch = g.m.charge.pos, y = c.rotation.y, x = c.rotation.x;
      const f = { x: -Math.sin(y) * Math.cos(x), y: Math.sin(x), z: -Math.cos(y) * Math.cos(x) };
      const v = { x: ch.x - p.x, y: ch.y + 0.5 - p.y, z: ch.z - p.z }, t = v.x * f.x + v.y * f.y + v.z * f.z;
      return {
        miss: Math.hypot(v.x - f.x * t, v.y - f.y * t, v.z - f.z * t), // how far the view's center line passes from the Charge
        dist: Math.hypot(v.x, v.y, v.z), yaw: g.controls.yaw, camYaw: y, want: g.orbit.dist,
        inBox: g.m.map.boxes.some((b) => p.x > b.min[0] && p.x < b.max[0] && p.y > b.min[1] && p.y < b.max[1] && p.z > b.min[2] && p.z < b.max[2]),
        downDeg: -x * 180 / Math.PI,
      };
    });
    const a = await cam();
    note(`aim misses the Charge by ${a.miss.toFixed(3)} m, ${a.dist.toFixed(2)} m away, looking ${a.downDeg.toFixed(0)}° down`);
    assert.ok(a.miss < 0.05, `camera centered on the Charge (${a.miss})`);
    assert.ok(a.dist > 0.5 && a.dist <= 9.01, `orbit distance ${a.dist}`);
    assert.ok(a.downDeg >= 9.9 && a.downDeg <= 70.1, `pitch clamped (${a.downDeg})`);
    assert.ok(!a.inBox, "camera outside every box");
    if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, "bombcam-1.png") });
    // the mouse turns the orbit (pointer-locked deltas), the wheel zooms out
    const y0 = await bl(page, () => window.__bl.controls.yaw);
    await bl(page, () => { for (let i = 0; i < 6; i++) document.dispatchEvent(new MouseEvent("mousemove", { movementX: 60, movementY: 25 })); });
    const y1 = await bl(page, () => window.__bl.controls.yaw);
    assert.ok(Math.abs(y1 - y0) > 0.3, `mouse turns the orbit (${y0} → ${y1})`);
    await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 200);
    await sim(page, 1.2);
    const b = await cam();
    assert.ok(b.want > a.want + 1, `wheel zooms out (${a.want} → ${b.want})`);
    assert.ok(Math.abs(Math.atan2(Math.sin(b.camYaw - b.yaw), Math.cos(b.camYaw - b.yaw))) < 0.01, "the camera follows the turn");
    assert.ok(b.miss < 0.05 && !b.inBox, `still on the Charge, out of the boxes (${b.miss}, ${b.inBox})`);
    note(`after turn + zoom: ${b.dist.toFixed(2)} m away (asked ${b.want.toFixed(2)})`);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, "bombcam-2.png") });
    // it goes off, the round-end pause still watches it; next round you're back in first person
    await bl(page, () => { window.__bl.m.phaseT = 0.02; });
    await until(page, () => window.__bl.m.phase === "end");
    assert.ok(await label.count(), "still watching through the round end");
    if (process.env.E2E_SHOTS) { await sim(page, 0.6); await page.screenshot({ path: join(process.env.E2E_SHOTS, "bombcam-3.png") }); }
    await skipEnd(page);
    await until(page, () => window.__bl.m.round === 2 && window.__bl.me.alive);
    await label.waitFor({ state: "detached", timeout: 30_000 });
  });

  await scenario("plant → defuse flow (announcer: planted, defused)", async (page, note) => {
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    await bl(page, () => { const g = window.__bl; g.cues = []; const s = g.sound, cue = s.cue.bind(s); s.cue = (c) => { g.cues.push(c); return cue(c); }; });
    await toCombat(page);
    // the Charge to me, standing in the middle of site A
    await bl(page, () => {
      const g = window.__bl, m = g.m, me = g.me, cell = m.map.size.x / m.map.w;
      const at = (r, c) => m.map.rows[r]?.[c];
      let spot = null;
      m.map.rows.forEach((row, r) => [...row].forEach((ch, c) => {
        if (!spot && ch === "a" && [-1, 0, 1].every((dr) => [-1, 0, 1].every((dc) => at(r + dr, c + dc) === "a"))) spot = { x: (c + 0.5) * cell, z: (r + 0.5) * cell };
      }));
      me.pos = { x: spot.x, y: 0, z: spot.z }; me.vel = { x: 0, y: 0, z: 0 };
      m.charge.state = "carried"; m.charge.carrier = me.id;
      const sample = g.controls.sample.bind(g.controls);
      g.controls.sample = () => ({ ...sample(), use: true });
    });
    await page.locator(".ring").waitFor({ timeout: 60_000 });
    await until(page, () => window.__bl.m.phase === "planted", null, 300_000);
    assert.equal(await bl(page, () => window.__bl.m.charge.site), "A");
    // a defender walks up and holds the use key
    await bl(page, () => {
      const g = window.__bl, m = g.m, c = m.charge.pos;
      const d = m.players.find((p) => p.team !== g.me.team && p.alive);
      d.pos = { x: c.x + 0.5, y: c.y, z: c.z }; d.vel = { x: 0, y: 0, z: 0 };
      g.bots.think = () => ({ [d.id]: { mx: 0, mz: 0, yaw: d.yaw, pitch: 0, jump: false, crouch: false, walk: false, fire: false, reload: false, use: true, slot: d.slot, ability: null, ads: 0, ping: false, drop: false, reset: false, dropCharge: false } });
    });
    await until(page, () => window.__bl.m.phase === "end", null, 300_000);
    const r = await bl(page, () => ({ state: window.__bl.m.charge.state, reason: window.__bl.m.rounds.at(-1).reason, cues: window.__bl.cues }));
    note(`cues: ${r.cues.join(" ")}`);
    assert.equal(r.state, "defused");
    assert.equal(r.reason, "defused");
    for (const c of ["planted", "defuseOn", "defused", "roundLost"]) assert.ok(r.cues.includes(c), `cue ${c}`);
    await page.locator(".pn-rend-why, .hud").first().waitFor();
  });

  await scenario("shots, just beside the body miss, on it hit, and it reacts the way the shot was going", async (page) => {
    await match(page, { map: "mirpur" });
    await clickToPlay(page);
    await toCombat(page);
    await bl(page, () => {
      const g = window.__bl, m = g.m, me = g.me, foe = m.players.find((q) => q.team !== me.team), s = g.controls.sample.bind(g.controls);
      g.bots.think = () => ({}); m.phaseT = 1e6; m.clock = 1e6;
      for (const q of m.players) if (q !== me && q !== foe) { q.pos.x = 2; q.pos.z = 2; }
      foe.pos.x = me.pos.x; foe.pos.z = me.pos.z - 5; foe.pos.y = 0; foe.yaw = Math.PI; foe.vel.x = foe.vel.z = 0; foe.armor = 0; me.slot = "sidearm";
      g.controls.sample = () => ({ ...s(), slot: "sidearm", fire: window.__fire, yaw: g.controls.yaw, pitch: g.controls.pitch });
      window.__foe = foe; window.__ev = [];
      const on = g.renderer.onEvents.bind(g.renderer);
      g.renderer.onEvents = (mm, ev, v) => { window.__ev.push(...ev.filter((e) => ["shot", "hit"].includes(e.t)).map((e) => JSON.parse(JSON.stringify(e)))); on(mm, ev, v); };
    });
    await sim(page, 1.2); // standing still, gun up
    /** Aims `off` metres right of the body's right-hand edge as drawn, at height y, and fires once. */
    const shoot = async (off, y) => {
      await bl(page, ([off, y]) => {
        const g = window.__bl, e = g.view.eye, foe = window.__foe, ray = (x) => { const L = Math.hypot(x, y - e.y, 5); return { x: x / L, y: (y - e.y) / L, z: -5 / L }; };
        let edge = 1; while (edge > -1 && !g.m.seen.hit(foe, e, ray(edge), 50)) edge -= 0.005;
        const x = off === null ? foe.pos.x - e.x : edge + off;
        g.controls.yaw = Math.atan2(-x, 5); g.controls.pitch = Math.atan2(y - e.y, Math.hypot(x, 5));
        window.__ev.length = 0; window.__fire = true;
      }, [off, y]);
      await until(page, () => window.__ev.some((e) => e.t === "shot"));
      await bl(page, () => { window.__fire = false; });
      return bl(page, () => window.__ev);
    };
    for (const y of [1.55, 1.25, 0.4]) {
      assert.deepEqual((await shoot(0.06, y)).map((e) => [e.t, e.hit]), [["shot", false]], `6 cm beside the body at ${y} m misses`);
      await sim(page, 0.8);
    }
    assert.equal(await bl(page, () => window.__foe.hp), 100);
    const lean = () => bl(page, () => { const a = window.__bl.renderer.avatars.get(window.__foe.id), V = a.root.position.constructor; return a.hit.bones[2].getWorldPosition(new V()).z; });
    const before = await lean(), ev = await shoot(-0.06, 1.25), hit = ev.find((e) => e.t === "hit"), shot = ev.find((e) => e.t === "shot");
    assert.ok(shot.hit && hit?.wound, "6 cm inside the same edge hits");
    assert.deepEqual(hit.wound.at, shot.to, "the tracer ends in the wound");
    assert.ok(hit.wound.d.z < -0.9 && [1, 2].includes(hit.wound.part));
    await sim(page, 0.03);
    assert.ok(before - (await lean()) > 0.01, "the upper body is thrown back, away from the shooter");
    await sim(page, 0.9);
    await bl(page, () => { window.__foe.hp = 1; });
    await shoot(null, 1.2);
    await sim(page, 2.5);
    const fell = await bl(page, () => { const a = window.__bl.renderer.avatars.get(window.__foe.id), V = a.root.position.constructor, h = a.hit.bones[2].getWorldPosition(new V()); return { alive: window.__foe.alive, away: window.__foe.pos.z - h.z, y: h.y }; });
    assert.ok(!fell.alive && fell.away > 0.3 && fell.y < 0.5, `it falls away from the shooter ${JSON.stringify(fell)}`);
  });

  await scenario("throw animation: the arm swings over the head as the object leaves", async (page, note) => {
    await match(page, { map: "mirpur" });
    await clickToPlay(page);
    await toCombat(page);
    await freezeBots(page);
    await bl(page, () => {
      const g = window.__bl, m = g.m, q = m.players.find((p) => p.hero === "mama"), me = g.me; // Kindling: a thrown firepot
      m.phaseT = 1e6; m.clock = 1e6; window.__q = q; window.__hand = [];
      q.pos.x = me.pos.x; q.pos.z = me.pos.z - 4; q.pos.y = me.pos.y; q.yaw = Math.PI / 2; q.charges.E = 1;
      g.controls.yaw = 0; g.controls.pitch = 0;
      const still = { mx: 0, mz: 0, yaw: q.yaw, pitch: 0.2, jump: false, crouch: false, walk: false, fire: false, reload: false, use: false, slot: q.slot, ability: null, ads: 0, ping: false, drop: false, reset: false, dropCharge: false };
      g.bots.think = () => ({ [q.id]: { ...still, ability: window.__go && !q.cast ? "E" : null } });
      const a = g.renderer.avatars.get(q.id), V = a.root.position.constructor; let hand, hips; a.root.traverse((o) => { if (!hand && /RightHand$/.test(o.name)) hand = o; if (!hips && /Hips$/.test(o.name)) hips = o; });
      let rel = 0;
      const look = () => { if (q.cast) { rel = q.cast.release; window.__go = false; } if (rel) { const h = hand.getWorldPosition(new V()), b = hips.getWorldPosition(new V()); window.__hand.push([m.time - rel, -(h.x - b.x), h.y - b.y]); } requestAnimationFrame(look); };
      look();
    });
    await sim(page, 0.6);
    await bl(page, () => { window.__go = true; });
    await until(page, () => window.__hand.some((h) => h[0] > 0.3));
    const path = await bl(page, () => window.__hand), top = path.reduce((a, b) => (b[2] > a[2] ? b : a));
    note(`hand highest ${(top[0] * 1000).toFixed(0)} ms from the release, ${top[2].toFixed(2)} m over the hips (${path.length} frames)`);
    assert.ok(top[2] > 0.6, "the arm goes up over the shoulder");
    assert.ok(Math.abs(top[0]) < 0.12, "…when the object leaves");
    const after = path.find((h) => h[0] > 0.1);
    assert.ok(after[1] > top[1], "and comes down in front");
  });

  await scenario("drawing a weapon: every one plays its own move and sound to the end, and a shot cuts it short at once", async (page, note) => {
    await match(page, { map: "mirpur" }); await clickToPlay(page); await toCombat(page); await freezeBots(page);
    await bl(page, () => {
      const g = window.__bl, me = g.me, r = g.renderer, drew = r.drew; g.m.phaseT = g.m.clock = 1e6;
      me.primary = "lancer"; me.ammo.lancer = { mag: 25, reserve: 50 }; me.sidearm = "needle"; me.ammo.needle = { mag: 6, reserve: 12 };
      window.__drew = []; r.drew = (w) => { window.__drew.push(w); drew(w); };
    });
    const keys = { lancer: "Digit1", needle: "Digit2", knife: "Digit3" };
    for (const id of ["knife", "needle", "lancer"]) {
      await bl(page, () => { window.__drew = []; });
      await page.keyboard.press(keys[id]); await until(page, (id) => window.__bl.renderer.vmId === id && window.__bl.renderer.drawing, id); await until(page, () => !window.__bl.renderer.drawing);
      assert.deepEqual(await bl(page, () => window.__drew), [id], "one draw, not cut short");
    }
    // the shot: as soon as the rules allow, not when the movement is over
    await page.keyboard.press(keys.needle); await until(page, () => window.__bl.renderer.vmId === "needle" && window.__bl.renderer.drawing); await until(page, () => !window.__bl.renderer.drawing);
    await bl(page, () => { const g = window.__bl; window.__drew = []; g.controls.slot = "primary"; g.controls.fire(true); });
    await until(page, () => window.__bl.me.ammo.lancer.mag < 25);
    const cut = await bl(page, () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { const r = window.__bl.renderer; window.__bl.controls.fire(false); done({ drew: window.__drew, drawing: r.drawing }); }))));
    note(`shot while drawing: ${JSON.stringify(cut)}`);
    assert.deepEqual(cut, { drew: ["lancer", null], drawing: false });
  });

  await scenario("guns on the floor: a dead player's gun falls, floats with its name, and F swaps it; Y looks a gun over", async (page, note) => {
    await match(page, { map: "mirpur" });
    await clickToPlay(page);
    await toCombat(page);
    await freezeBots(page);
    await bl(page, () => {
      const g = window.__bl, m = g.m, me = g.me, q = m.players.find((p) => p.team !== me.team);
      m.phaseT = 1e6; m.clock = 1e6; window.__q = q;
      me.primary = "hornet"; me.slot = "primary"; g.controls.slot = "primary"; me.ammo.hornet = { mag: 22, reserve: 66 };
      q.primary = "lancer"; q.slot = "primary"; q.ammo.lancer = { mag: 7, reserve: 50 }; q.hp = 1; q.armor = 0;
      q.pos.x = me.pos.x; q.pos.y = me.pos.y; q.pos.z = me.pos.z - 2.6; q.yaw = Math.PI; g.controls.yaw = 0; g.controls.pitch = -0.12;
    });
    await sim(page, 2.5);
    // look the gun over: it leaves its place, and comes back to it by itself
    // (measured on every frame: a slow computer would sample too late)
    await bl(page, () => { const r = window.__bl.renderer, held = r.vmGun.quaternion.clone(); window.__look = { most: 0, now: 0 }; const f = () => { const L = window.__look; L.now = held.angleTo(r.vmGun.quaternion) * 57.3; L.most = Math.max(L.most, L.now); if (!L.end) requestAnimationFrame(f); }; f(); });
    await page.keyboard.press("KeyY");
    await sim(page, 4.6);
    const look = await bl(page, () => { window.__look.end = true; return window.__look; });
    note(`looked over: the gun turns up to ${look.most.toFixed(0)}°, ${look.now.toFixed(1)}° off afterwards`);
    assert.ok(look.most > 25, "the gun is turned to look at"); assert.ok(look.now < 5, "and goes back");
    // kill: the gun falls from the hands, lies there, then floats
    await bl(page, () => { const g = window.__bl, q = window.__q, me = g.me; q.pos.x = me.pos.x; q.pos.z = me.pos.z - 2.6; g.controls.yaw = 0; g.controls.pitch = -0.12; g.controls.fire(true); window.__fall = []; const f = () => { const o = [...g.renderer.drops.items.values()].find((x) => x.weapon === "lancer"); if (o) window.__fall.push([g.m.time, o.gun.position.y - o.at.y, o.label.visible]); requestAnimationFrame(f); }; f(); });
    await until(page, () => !window.__q.alive, null, 30_000); await bl(page, () => window.__bl.controls.fire(false));
    await sim(page, 0.25); await sim(page, 2.7);
    const fall = await bl(page, () => window.__fall), low = Math.min(...fall.map((f) => f[1])), end = fall.at(-1);
    note(`falls from ${fall[0][1].toFixed(2)} m to ${low.toFixed(2)} m, then floats at ${end[1].toFixed(2)} m`);
    assert.ok(fall[0][1] > 0.7 && low < 0.1 && end[1] > 0.8 && end[2], "falls, lies, floats with its name");
    assert.equal(await page.locator(".act").count(), 0, "no prompt from 2.6 m");
    await bl(page, () => { const g = window.__bl; g.me.pos.z -= 1.3; });
    await page.locator(".act").waitFor();
    const text = await page.locator(".act").innerText();
    assert.match(text, /Press F\s+Lancer\s*Swap for your Hornet/);
    // F: mine goes to the floor where the other lay, the other comes to my hand
    await bl(page, () => { window.__seen = []; const g = window.__bl, f = () => { const r = g.renderer; window.__seen.push([r.grabT, r.vmId, r.vmGun?.visible, r.grabE]); requestAnimationFrame(f); }; f(); });
    await page.keyboard.down("KeyF"); await until(page, () => window.__bl.me.primary === "lancer"); await page.keyboard.up("KeyF");
    await sim(page, 2.5);
    const r = await bl(page, () => { const g = window.__bl; return { seen: window.__seen, mag: g.me.ammo.lancer.mag, drops: g.m.drops.map((d) => [d.weapon, Math.hypot(d.pos.x - window.__q.pos.x, d.pos.z - window.__q.pos.z)]), shown: [...g.renderer.drops.items.values()].map((o) => o.weapon) }; });
    assert.equal(r.mag, 7, "with the rounds it had");
    assert.ok(r.drops.some(([w, d]) => w === "hornet" && d < 0.5), "the old gun lies where the new one was"); assert.deepEqual(r.shown.sort(), r.drops.map((d) => d[0]).sort());
    const out = r.seen.filter((s) => s[0] < 0.58);
    assert.ok(out.some((s) => s[0] < 0.2 && !s[2]) && out.some((s) => s[0] > 0.2 && s[2] && s[3] > 0.2), "an empty hand reaches out, then brings the gun back");
    note(`arms out to ${Math.max(...out.map((s) => s[3])).toFixed(2)} of the reach`);
  });

  await scenario("plant/defuse animation: kneels with both hands on the Charge, first person holds it", async (page, note) => {
    await match(page);
    const programs = await bl(page, () => window.__bl.renderer.renderer.info.programs.length);
    await clickToPlay(page);
    await freezeBots(page);
    await toCombat(page);
    // first person: I plant in the middle of site A
    await bl(page, () => {
      const g = window.__bl, m = g.m, me = g.me, cell = m.map.size.x / m.map.w, at = (r, c) => m.map.rows[r]?.[c];
      let spot = null;
      m.map.rows.forEach((row, r) => [...row].forEach((ch, c) => {
        if (!spot && ch === "a" && [-1, 0, 1].every((dr) => [-1, 0, 1].every((dc) => at(r + dr, c + dc) === "a"))) spot = { x: (c + 0.5) * cell, z: (r + 0.5) * cell };
      }));
      window.__spot = spot;
      me.pos = { x: spot.x, y: 0, z: spot.z }; me.vel = { x: 0, y: 0, z: 0 };
      m.charge.state = "carried"; m.charge.carrier = me.id;
      const sample = g.controls.sample.bind(g.controls);
      window.__use = true;
      g.controls.sample = () => ({ ...sample(), mx: 0, mz: 0, use: window.__use });
    });
    await until(page, () => window.__bl.me.plant > 1.2);
    const fp = await bl(page, () => {
      const g = window.__bl, R = g.renderer, V = R.camera.position.constructor, held = R.charge.held, b = R.vmBody;
      const ndc = held.localToWorld(new V(0, 0.2, 0)).project(R.vmCamera);
      const off = (side, hand, size) => { const w = new V(); R.charge.hand(side, size, w, hand.quaternion.clone(), true); return hand.getWorldPosition(new V()).distanceTo(w); };
      return { held: held.visible, ndc: [ndc.x, ndc.y], gun: R.vmGun.visible, eye: R.camera.position.y - g.me.pos.y, hands: [off("Right", b.right[2], b.work[0].size), off("Left", b.left[2], b.work[1].size)] };
    });
    note(`first person: Charge on screen at (${fp.ndc.map((v) => v.toFixed(2))}), eye ${fp.eye.toFixed(2)} m, hands ${fp.hands.map((v) => (v * 100).toFixed(1))} cm off where the clip has them`);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, "plant-1p.png") });
    assert.ok(fp.held, "the Charge is in the planter's hands");
    assert.ok(Math.abs(fp.ndc[0]) < 0.5 && fp.ndc[1] > -1 && fp.ndc[1] < 0, "…low in the middle of the view");
    assert.equal(fp.gun, false, "the gun is lowered out of view");
    assert.ok(fp.eye < 1.2, `the camera dips to kneeling height (${fp.eye.toFixed(2)} m)`);
    for (const h of fp.hands) assert.ok(h < 0.015, "both hands exactly on it");
    // letting go cancels: the gun comes back, the Charge goes back on my back, the eye rises
    await bl(page, () => { window.__use = false; });
    await sim(page, 0.8);
    const back = await bl(page, () => { const g = window.__bl, R = g.renderer; return { held: R.charge.held.visible, gun: R.vmGun.visible, eye: R.camera.position.y - g.me.pos.y, plant: g.me.plant }; });
    assert.deepEqual([back.held, back.gun, back.plant], [false, true, 0], "cancelled cleanly");
    assert.ok(back.eye > 1.5, "standing eye height again");

    // third person: a teammate plants; I stand beside them, looking at them
    await bl(page, () => {
      const g = window.__bl, m = g.m, me = g.me, spot = window.__spot;
      const mate = m.players.find((p) => p.team === me.team && p.id !== me.id);
      window.__mate = mate.id;
      mate.pos = { x: spot.x, y: 0, z: spot.z }; mate.vel = { x: 0, y: 0, z: 0 }; mate.yaw = 0.6;
      m.charge.carrier = mate.id;
      g.bots.think = () => ({ [mate.id]: { mx: 0, mz: 0, yaw: 0.6, pitch: 0, jump: false, crouch: false, walk: false, fire: false, reload: false, use: true, slot: mate.slot, ability: null, ads: 0, ping: false, drop: false, reset: false, dropCharge: false } });
      me.pos = { x: spot.x - Math.sin(0.6 + 0.8) * 1.8, y: 0, z: spot.z - Math.cos(0.6 + 0.8) * 1.8 };
      const dx = spot.x - me.pos.x, dz = spot.z - me.pos.z, yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(0.55 - 1.62, Math.hypot(dx, dz));
      g.controls.yaw = yaw; g.controls.pitch = pitch;
      const sample = g.controls.sample;
      g.controls.sample = () => ({ ...sample(), yaw, pitch });
    });
    await until(page, () => { const m = window.__bl.m; return m.players.find((p) => p.id === window.__mate).plant > 2.2; });
    const tp = await bl(page, () => {
      const g = window.__bl, m = g.m, R = g.renderer, V = R.camera.position.constructor, p = m.players.find((q) => q.id === window.__mate), a = R.avatars.get(p.id);
      const bone = (re) => { let b; a.root.traverse((o) => { if (!b && re.test(o.name)) b = o; }); return b.getWorldPosition(new V()); };
      const c = R.charge.group.position;
      const r = a.root.position, fwd = (c.x - r.x) * -Math.sin(p.yaw) + (c.z - r.z) * -Math.cos(p.yaw); // ahead of the kneeling body
      window.__held = { x: c.x, z: c.z };
      return { clip: a.current, legs: { knee: bone(/RightLeg$/).y - p.pos.y, ankle: bone(/LeftFoot$/).y - p.pos.y, toe: bone(/LeftToeBase$/).y - p.pos.y }, hips: bone(/Hips$/).y - p.pos.y, hands: a.workAt.map((h, i) => bone(i ? /LeftHand$/ : /RightHand$/).distanceTo(h.wrist)), gun: a.gun.visible, charge: { y: c.y - p.pos.y, fwd, visible: R.charge.group.visible }, w: a.workW };
    });
    note(`third person: ${tp.clip}, hips ${tp.hips.toFixed(2)} m, hands ${tp.hands.map((v) => v.toFixed(2))} m off the clip, Charge ${tp.charge.fwd.toFixed(2)} m ahead`);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, "plant-3p.png") });
    assert.equal(tp.clip, "plant");
    note(`legs above the floor: knee ${tp.legs.knee.toFixed(3)}, front ankle ${tp.legs.ankle.toFixed(3)}, front toe ${tp.legs.toe.toFixed(3)} m`);
    assert.ok(tp.legs.knee > 0.03 && tp.legs.knee < 0.16, "the knee rests on the floor, not in it");
    assert.ok(tp.legs.ankle > 0.05 && tp.legs.ankle < 0.15 && tp.legs.toe > 0.005 && tp.legs.toe < 0.07, "the front foot stands on the floor, not in it");
    assert.equal(tp.w, 1);
    assert.ok(tp.hips < 0.75, `kneeling: hips ${tp.hips.toFixed(2)} m up`);
    for (const h of tp.hands) assert.ok(h < 0.015, `both hands exactly on the Charge (${h.toFixed(3)} m)`);
    assert.equal(tp.gun, false, "gun slung");
    assert.ok(tp.charge.visible && tp.charge.fwd > 0.15 && tp.charge.y < 0.05, "the Charge on the floor in front of them");
    // planted: it stays where the hands put it (where the rules have it)
    await until(page, () => window.__bl.m.phase === "planted");
    await sim(page, 0.3);
    const after = await bl(page, () => { const g = window.__bl, R = g.renderer, h = window.__held, c = R.charge.group.position, q = g.m.charge.pos; return { off: Math.hypot(c.x - h.x, c.z - h.z), rules: Math.hypot(c.x - q.x, c.z - q.z), w: R.avatars.get(window.__mate).workW }; });
    assert.ok(after.off < 0.01 && after.rules < 0.01, `planted Charge kept its spot (moved ${after.off.toFixed(2)} m)`);
    assert.equal(after.w, 0, "the planter stood up");
    // a defender kneels at it, turned to it, hands on it
    await bl(page, () => {
      const g = window.__bl, m = g.m, c = m.charge.pos;
      const d = m.players.find((p) => p.team !== g.me.team && p.alive);
      window.__def = d.id;
      d.pos = { x: c.x + 0.7, y: c.y, z: c.z + 0.3 }; d.vel = { x: 0, y: 0, z: 0 };
      const mate = m.players.find((p) => p.id === window.__mate); // the planter steps off the Charge, out of the shot
      mate.pos = { x: c.x - 2.5, y: c.y, z: c.z - 2.5 };
      g.bots.think = () => ({ [d.id]: { mx: 0, mz: 0, yaw: d.yaw, pitch: 0, jump: false, crouch: false, walk: false, fire: false, reload: false, use: true, slot: d.slot, ability: null, ads: 0, ping: false, drop: false, reset: false, dropCharge: false } });
    });
    await until(page, () => window.__bl.m.players.find((p) => p.id === window.__def).defuse > 1);
    const def = await bl(page, () => {
      const g = window.__bl, R = g.renderer, V = R.camera.position.constructor, p = g.m.players.find((q) => q.id === window.__def), a = R.avatars.get(p.id);
      const bone = (re) => { let b; a.root.traverse((o) => { if (!b && re.test(o.name)) b = o; }); return b.getWorldPosition(new V()); };
      const c = R.charge.group.position, ry = a.root.rotation.y;
      const dx = c.x - a.root.position.x, dz = c.z - a.root.position.z, l = Math.hypot(dx, dz);
      return { clip: a.current, facing: (Math.sin(ry) * dx + Math.cos(ry) * dz) / l, hands: a.workAt.map((h, i) => bone(i ? /LeftHand$/ : /RightHand$/).distanceTo(h.wrist)), gun: a.gun.visible };
    });
    note(`defusing: facing ${def.facing.toFixed(2)}, hands ${def.hands.map((v) => v.toFixed(2))} m off the clip`);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, "defuse-3p.png") });
    assert.equal(def.clip, "defuse");
    assert.ok(def.facing > 0.95, "turned to the Charge");
    for (const h of def.hands) assert.ok(h < 0.02, `both hands exactly on the Charge (${h.toFixed(3)} m)`);
    assert.equal(def.gun, false, "gun slung");
    assert.equal(await bl(page, () => window.__bl.renderer.renderer.info.programs.length), programs, "no shader compiled for any of it (warm() has the held Charge)");
  });

  await scenario("rounds: transition, side swap after round 4", async (page) => {
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    await expectText(page.locator(".obj-side"), "Attack");
    await bl(page, () => { const m = window.__bl.m; m.round = 4; m.score = [2, 1]; m.rounds.push({ winner: 0, reason: "eliminated" }, { winner: 1, reason: "time" }, { winner: 0, reason: "detonated" }); });
    await toCombat(page);
    await bl(page, () => { window.__bl.m.phaseT = 0.02; }); // defenders win on time
    await until(page, () => window.__bl.m.phase === "end");
    await skipEnd(page);
    await until(page, () => window.__bl.m.round === 5 && window.__bl.m.phase === "buy");
    const s = await bl(page, () => {
      const g = window.__bl, m = g.m, me = g.me;
      return { score: m.score, funds: me.funds, primary: me.primary, attackers: m.players.filter((p) => (m.round <= 4) === (p.team === 0)).map((p) => p.team), carrier: m.players.find((p) => p.id === m.charge.carrier)?.team };
    });
    assert.deepEqual(s.attackers, [1, 1, 1], "team 1 attacks after the swap");
    assert.equal(s.carrier, 1, "the Charge goes to the new attackers");
    assert.equal(s.funds, 800, "pistol round after the swap resets funds");
    await expectText(page.locator(".obj-banner"), /swap|defend/i, 5_000); // the rules turn first, the screen a moment later
    assert.ok(await page.locator(".chips .chip").count() >= 4, "round history chips");
    await expectText(page.locator(".obj-side"), "Defend", 30_000);
  });

  await scenario("match end summary → Play again → Menu", async (page) => {
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    const end = async () => {
      await toCombat(page);
      await bl(page, () => { const m = window.__bl.m; m.score = [4, 2]; m.players.filter((p) => p.team === 1).forEach((p) => { p.alive = false; p.hp = 0; }); });
      await until(page, () => window.__bl.m.phase === "end");
      await skipEnd(page);
      await page.locator(".lu-next").waitFor({ timeout: 120_000 });
    };
    await end();
    // first the heroes in a row: your team only, the best in the middle, the score, and they talk
    await until(page, () => window.__bl.renderer.linedUp && window.__bl.renderer.lineup.ones.every((o) => o.stood && o.root.position.z >= -0.01)); // everyone has walked in
    const cards = await page.locator(".lu-card").evaluateAll((all) => all.map((c) => ({ mvp: !!c.querySelector(".lu-mvp"), x: c.getBoundingClientRect().x + c.offsetWidth / 2, name: c.querySelector(".lu-name").textContent })));
    const mates = await bl(page, () => window.__bl.m.players.filter((p) => p.team === window.__bl.me.team).map((p) => p.name));
    assert.deepEqual(cards.map((c) => c.name).sort(), [...mates].sort(), "the row is your own team");
    const heads = await bl(page, () => { const l = window.__bl.renderer.lineup, w = document.querySelector(".stage canvas").clientWidth; return l.ones.map((o) => { const v = o.root.position.clone(); v.y = 1.2; return ((v.project(l.camera).x + 1) / 2) * w; }).sort((a, b) => a - b); });
    heads.forEach((x, i) => assert.ok(Math.abs(x - cards[i].x) < 40, `hero ${i} stands over their card (${Math.round(x)} vs ${Math.round(cards[i].x)})`));
    await expectText(page.locator(".lu-score.us"), /5/); await expectText(page.locator(".lu-score.them"), /2/);
    await page.locator(".lu-next").click();
    // then everyone in one table, both teams together, best first
    const rows = await page.locator(".pn-all tbody tr").evaluateAll((all) => all.map((r) => ({ side: r.querySelector(".pn-side").textContent, score: Number(r.querySelectorAll("td")[3].textContent.replace(",", "")) })));
    assert.equal(rows.length, 6, "all six players");
    assert.equal(rows.filter((r) => r.side === "Your team").length, 3);
    assert.deepEqual(rows.map((r) => r.score), rows.map((r) => r.score).sort((a, b) => b - a), "best first");
    await expectText(page.locator(".pn-ms"), /5\s*:?\s*2|win|victory/i);
    const hist = await bl(page, () => JSON.parse(localStorage.getItem("tokkor:v1:history") ?? "[]"));
    assert.equal(hist.length, 1, "match saved to history");
    assert.equal(hist[0].result, "win");
    const g0 = await bl(page, () => (window.__bl.__id = 1));
    assert.equal(g0, 1);
    await page.getByRole("button", { name: "Play again" }).click();
    await page.locator(".versus").waitFor({ timeout: 30_000 });
    await page.locator(".versus").waitFor({ state: "detached", timeout: LOAD });
    const s = await bl(page, () => ({ fresh: !window.__bl.__id, round: window.__bl.m.round, score: window.__bl.m.score, over: window.__bl.m.over }));
    assert.deepEqual(s, { fresh: true, round: 1, score: [0, 0], over: false }, "Play again starts a fresh match");
    await clickToPlay(page);
    await freezeBots(page);
    await end();
    await page.locator(".lu-next").click();
    await page.getByRole("link", { name: "Menu" }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
    await page.locator(".home-tab", { hasText: "Career" }).click();
    await expectText(page.locator(".home-stats"), /2\s*matches/);
  });

  await scenario("practice: choose agent, switch with P, refill", async (page) => {
    await fresh(page, { profile: { mode: "practice" } });
    await page.goto(`${BASE}/select`);
    await page.locator(".sel-roster .sel-tile").nth(4).click(); // Darwan Chacha
    await expectText(page.locator(".sel-lock"), "Enter range");
    await page.locator(".sel-lock").click();
    await page.waitForURL(/mode=practice/, { timeout: 30_000 });
    await page.waitForFunction(() => window.__bl?.m, null, { timeout: LOAD });
    await page.locator(".versus").waitFor({ state: "detached", timeout: LOAD });
    assert.equal(await bl(page, () => window.__bl.me.hero), "guard");
    await clickToPlay(page);
    assert.ok(await bl(page, () => window.__bl.m.players.some((p) => p.dummy)), "target dummies in the range");
    await page.keyboard.press("p");
    const sheet = page.getByRole("dialog", { name: "Practice range" });
    await sheet.waitFor({ timeout: 10_000 });
    await sheet.getByRole("radio", { name: /News Reader/ }).click();
    await until(page, () => window.__bl.me.hero === "news", null, 10_000);
    await sheet.locator(".pr-ab").first().click(); // ability demo in the range sheet
    await page.locator(".pr-sheet .ap-caption").waitFor({ timeout: 15_000 });
    const refill = sheet.getByRole("checkbox").first();
    if (!(await refill.isChecked())) await refill.click();
    assert.equal(await bl(page, () => window.__bl.m.practice.refill), true);
    await page.keyboard.press("p");
    await sheet.waitFor({ state: "detached", timeout: 10_000 });
    await until(page, () => window.__bl.controls.locked, null, 10_000);
    await bl(page, () => { window.__bl.me.charges.C = 0; });
    await sim(page, 0.2, 60_000);
    assert.ok(await bl(page, () => window.__bl.me.charges.C > 0), "instant refill gives the charge back");
    await page.locator(".pr-change").click();
    await sheet.waitFor({ timeout: 10_000 });
  });

  // The "beat me" duel (lib/duel.ts): one player sets a score and copies the link, a friend opens it with another hero.
  await scenario("duel: 75 seconds, a poster, and a link that gives a friend the same match", async (page, note) => {
    await fresh(page, { profile: { name: "Rafi", hero: "mama", difficulty: "easy" } });
    await page.goto(`${BASE}/duel?m=kiln&s=1`); // not a duel link: a fresh duel is offered
    await page.getByRole("button", { name: "Play", exact: true }).waitFor();
    const play = async (button) => {
      await page.getByRole("button", { name: button, exact: true }).click();
      await page.getByText("Click to play").waitFor({ timeout: LOAD });
      const at = () => bl(page, () => { const m = window.__bl.m; return { map: m.map.id, clock: m.clock, rng: m.rng, spots: m.players.map((p) => [p.pos.x, p.pos.z]) }; });
      const start = await at();
      await page.waitForTimeout(800);
      assert.deepEqual(await at(), start, "nothing moves before the first click");
      assert.equal(start.clock, 75);
      await clickToPlay(page);
      await until(page, () => window.__bl.m.clock < 75, null, 30_000);
      return start;
    };
    const finish = async (stats) => {
      await bl(page, (s) => { Object.assign(window.__bl.me, s); window.__bl.m.clock = 0.05; }, stats);
      await page.locator(".rs-poster.on").waitFor({ timeout: 60_000 });
    };
    const first = await play("Play");
    assert.equal(await bl(page, () => window.__bl.me.primary), "lancer", "a rifle from the first second");
    await finish({ kills: 6, headshots: 3, deaths: 2 });
    await expectText(page.locator(".rs li.me strong"), "625");
    const inked = await bl(page, () => { const c = document.querySelector(".rs-poster"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (let i = 0; i < d.length; i += 4004) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); return seen.size; });
    assert.ok(inked > 50, `the poster is painted (${inked} colours)`);
    const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Saved?$/ }).click()]);
    assert.equal(saved.suggestedFilename(), "tokkor-with-Rafi.jpg");
    await bl(page, () => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }); });
    await page.getByRole("button", { name: /Just the game link/ }).click();
    await expectText(page.locator(".rs-link"), "Copied");
    const link = (await bl(page, () => window.__copied)).match(/https?:\S+/)[0];
    assert.equal(await bl(page, () => JSON.parse(localStorage.getItem("tokkor:v1:history") ?? "[]").length), 0, "a duel isn't a match record");

    // the friend
    await fresh(page, { profile: { name: "Nadia", hero: "ammu", difficulty: "hard" } });
    await page.goto(link);
    await expectText(page.locator(".nx-dare"), /Rafi scored in [\w ]+\s*625/);
    assert.match(await page.locator('meta[property="og:title"]').getAttribute("content"), /Rafi.*625/, "the link's preview says whose score it is");
    const second = await play("Play");
    assert.deepEqual(second, first, "same map, same spots, same dice, another hero");
    await expectText(page.locator(".duel-chip"), "beat Rafi: 625");
    await finish({ kills: 7, headshots: 0, deaths: 0 });
    await expectText(page.locator(".rs h1"), "You won!");
    note(link);
  });

  await scenario("deathmatch: you and bots respawn", async (page) => {
    await match(page, { mode: "deathmatch" });
    await clickToPlay(page);
    assert.equal(await bl(page, () => window.__bl.m.mode), "deathmatch");
    await killMe(page);
    await until(page, () => !window.__bl.me.alive, null, 10_000).catch(() => {});
    await until(page, () => window.__bl.me.alive && window.__bl.me.hp === 100, null, 120_000);
    const bot = await bl(page, () => { const b = window.__bl.m.players.find((p) => p.bot); b.alive = false; b.hp = 0; b.diedAt = window.__bl.m.time; return b.id; });
    await until(page, (id) => window.__bl.m.players.find((p) => p.id === id).alive, bot, 120_000);
    assert.ok(!(await page.locator(".spec.panel").count()), "no spectating in deathmatch");
  });

  await scenario("How to Play page and back", async (page) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await page.locator(".home-nav .home-tab", { hasText: "How to Play" }).click();
    await page.waitForURL(/how-to-play/);
    await page.locator(".htp h1", { hasText: "How to Play" }).waitFor();
    assert.ok(await page.locator(".htp-card").count() >= 3, "rule cards");
    await page.getByRole("link", { name: "Back to menu" }).click();
    await page.waitForURL(`${BASE}/`);
    await page.locator(".home-logo").waitFor();
  });

  await scenario("audio: unlocks on click, announcer lines never overlap", async (page, note) => {
    await match(page);
    await page.waitForFunction(() => window.__bl.sound.lines.size >= 10, null, { timeout: 60_000 });
    await clickToPlay(page);
    assert.equal(await bl(page, () => window.__bl.sound.ctx?.state), "running", "audio context running after the click");
    await freezeBots(page);
    // recorded sounds (public/sfx) play instead of the synth
    await page.waitForFunction(() => { const p = window.__probe, n = p.sfx; window.__bl.sound.ability("reveal"); window.__bl.sound.uiClick(); return p.sfx === n + 2; }, null, { timeout: 20_000, polling: 500 });
    // a burst that lands on one step: round won + sides swapped + match point + attack
    await bl(page, () => { window.__probe.lines.length = 0; for (const c of ["roundWon", "swapped", "matchPoint", "attack"]) window.__bl.sound.cue(c); });
    await page.waitForTimeout(500);
    const burst = await bl(page, () => window.__probe.lines.map((l) => ({ ...l })));
    note(`burst: ${burst.map((l) => `${l.at.toFixed(2)}+${l.dur.toFixed(2)}`).join(", ")}`);
    assertNoOverlap(burst, "burst");
    assert.ok(burst.length >= 3, `queued lines all play (got ${burst.length} of 4)`);
    // the real flow: combat start, round end, next round
    await page.waitForTimeout(6000);
    await bl(page, () => { window.__probe.lines.length = 0; });
    await toCombat(page);
    await bl(page, () => { const m = window.__bl.m; m.score = [4, 0]; m.phaseT = 0.02; }); // round lost on time → match point next round
    await until(page, () => window.__bl.m.phase === "end");
    await skipEnd(page);
    await until(page, () => window.__bl.m.round === 2 && window.__bl.m.phase === "buy");
    await toCombat(page);
    await sim(page, 0.5, 60_000);
    const flow = await bl(page, () => window.__probe.lines.map((l) => ({ ...l })));
    note(`flow: ${flow.map((l) => `${l.at.toFixed(2)}+${l.dur.toFixed(2)}`).join(", ")}`);
    assert.ok(flow.length >= 3, `attack, round lost, match point, attack spoken (got ${flow.length})`);
    assertNoOverlap(flow, "flow");
    const speech = await bl(page, () => window.__probe.speech.length);
    assert.equal(speech, 0, "recorded lines loaded: no browser speech on top");
  });

  await scenario("audio: browser-speech fallback is queued too (recordings missing)", async (page, note) => {
    await page.route("**/voice/**", (r) => r.abort());
    await match(page);
    await clickToPlay(page);
    await bl(page, () => {
      window.__probe.speech.length = 0;
      window.__spoken = [];
      const s = globalThis.speechSynthesis;
      if (!s) return;
      // record when each utterance would start relative to the sting it belongs to
      const ctx = window.__bl.sound.ctx;
      s.speak = (u) => { window.__spoken.push({ text: u.text, ctxNow: ctx.currentTime, freeAt: window.__bl.sound.voiceFreeAt }); };
    });
    // the slot each call is queued into: call i may start once call i-1's sting and spoken line are done
    const slots = await bl(page, () => ["roundWon", "swapped", "matchPoint"].map((c) => { const at = window.__bl.sound.voiceFreeAt; window.__bl.sound.cue(c); return at; }));
    await page.waitForTimeout(4000); // every queued line is due within VOICE_MAX_WAIT (3 s)
    const spoken = await bl(page, () => window.__spoken);
    note(`speech calls: ${JSON.stringify(spoken)} slots ${JSON.stringify(slots)}`);
    assert.deepEqual(spoken.map((s) => s.text), ["Round won", "Sides swapped", "Match point"], "every queued spoken line is said, in order");
    // each spoken line must not be issued before its own slot: a line issued "now" while its sting is queued
    // 1-2 s later talks over the previous call (timers may fire a frame late, never early)
    const issuedEarly = spoken.filter((s, i) => i > 0 && slots[i] - s.ctxNow > 0.1);
    assert.equal(issuedEarly.length, 0, `speech fallback ignores the queue: ${issuedEarly.length} of ${spoken.length} lines spoken before their slot`);
    for (let i = 1; i < spoken.length; i++) assert.ok(spoken[i].ctxNow - spoken[i - 1].ctxNow >= 0.8, `spoken lines ${i - 1} and ${i} overlap`);
  }, { allow: [/\/voice\/.*\.mp3/] }); // the recordings are blocked on purpose

  await scenario("avatars: feet on the floor in every clip, corpses stay put, no binding warnings", async (page, note) => {
    const warnings = [];
    page.on("console", (m) => { if (m.type() === "warning" && /PropertyBinding/.test(m.text())) warnings.push(m.text()); });
    await match(page, { hero: "ammu", allies: "rider,mama", enemies: "helper,news,guard" });
    const r = await bl(page, () => {
      const g = window.__bl, m = g.m, R = g.renderer, V = R.camera.position.constructor;
      // fixed steps, no drawing (software GL): only the poses matter
      cancelAnimationFrame(g.raf); g.raf = 0;
      let t = g.last || performance.now();
      const run = (n) => { for (let i = 0; i < n; i++) g.frame((t += 1000 / 60)); };
      R.renderer.render = () => {}; g.bots.think = () => ({}); R.overlay = () => null;
      let pick = "rifle-aim-idle"; R.pickClip = () => pick;
      const bad = [], me = m.players.find((p) => p.id === g.me.id);
      for (const p of m.players) if (p.team !== me.team) R.avatars.get(p.id).root.traverse((o) => {
        for (const x of o.isSkinnedMesh ? [o.material].flat().filter((x) => !x.isMeshBasicMaterial) : []) /* the flat ones are the outline */ if (x.emissiveIntensity > 0) /* no tint: the line marks an enemy */ bad.push(`enemy ${p.hero} ${o.name}: emissiveMap ${!!x.emissiveMap}, intensity ${x.emissiveIntensity}`);
      });
      for (const p of m.players) { let line = 0; R.avatars.get(p.id).root.traverse((o) => { if (o.isSkinnedMesh && o.material.isMeshBasicMaterial) line++; }); if ((p.team !== me.team) !== line > 0) bad.push(`${p.hero}: ${line} outlines`); } // enemies only
      // lowest point and horizontal reach of the body and of a cloak, relative to the player's position
      const measure = (a) => {
        const r = a.root.position, v = new V(), o = { body: [9, 0], cloak: [9, 0] };
        a.root.updateMatrixWorld(true);
        a.root.traverse((mesh) => {
          if (!mesh.isSkinnedMesh || !mesh.visible) return;
          const k = /Cloak/.test(mesh.name) ? "cloak" : "body";
          for (let i = 0, n = mesh.geometry.getAttribute("position").count; i < n; i++) {
            mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
            o[k][0] = Math.min(o[k][0], v.y - r.y); o[k][1] = Math.max(o[k][1], Math.hypot(v.x - r.x, v.z - r.z));
          }
        });
        return o;
      };
      const GROUNDED = ["rifle-idle", "rifle-aim-idle", "pistol-idle", "walk-forward", "walk-back", "strafe-left", "strafe-right", "run-forward", "crouch-idle", "crouch-walk", "crouch-walk-back", "fire-walk", "crouch-fire", "hit", "throw", "kneel-idle", "knife"];
      for (const c of GROUNDED) {
        pick = c; run(12); // past the crossfade
        for (let s = 0; s < 6; s++) {
          run(8);
          for (const p of m.players) {
            const { body, cloak } = measure(R.avatars.get(p.id));
            if (body[0] < -0.04) bad.push(`${p.hero} ${c}: body ${(-body[0] * 100).toFixed(1)} cm under the floor`);
            if (cloak[0] < -0.02) bad.push(`${p.hero} ${c}: cloak ${(-cloak[0] * 100).toFixed(1)} cm under the floor`);
            if (cloak[1] > ((c === "crouch-idle" || c === "kneel-idle") ? 0.9 : 1)) bad.push(`${p.hero} ${c}: cloak sticks out ${cloak[1].toFixed(2)} m`);
          }
        }
      }
      for (const c of ["death-front", "death-back", "death-right", "death-backward"]) {
        pick = c; run(200);
        for (const p of m.players) {
          const a = R.avatars.get(p.id), { body } = measure(a);
          let hips; a.root.traverse((o) => { if (!hips && /Hips$/.test(o.name)) hips = o; });
          const h = hips.getWorldPosition(new V()), slide = Math.hypot(h.x - a.root.position.x, h.z - a.root.position.z);
          if (slide > 0.1) bad.push(`${p.hero} ${c}: corpse slid ${slide.toFixed(2)} m`);
          if (body[0] < -0.03 || body[0] > 0.03) bad.push(`${p.hero} ${c}: corpse lies ${(body[0] * 100).toFixed(1)} cm off the floor`);
        }
      }
      return bad;
    });
    note(`${r.length} problems, ${warnings.length} binding warnings${r.map((x) => `\n        ${x}`).join("")}`);
    assert.deepEqual(r, []);
    assert.deepEqual(warnings, [], "PropertyBinding warnings while the match loads");
  });

  await scenario("first-person: every hero's right hand reaches and wraps its grip, hip and aimed", async (page) => {
    await match(page, { mode: "practice" });
    const bad = await bl(page, () => {
      const g = window.__bl, m = g.m, p = g.me, R = g.renderer, c = g.controls, V = R.camera.position.constructor;
      cancelAnimationFrame(g.raf); g.raf = 0;
      let t = g.last || performance.now();
      const run = (n) => { for (let i = 0; i < n; i++) g.frame((t += 1000 / 60)); };
      R.renderer.render = () => {};
      for (const q of m.players) if (q.id !== p.id) q.alive = false;
      const out = [];
      for (const hero of ["rider", "mama", "helper", "news", "guard", "ammu"]) {
        g.practiceHero(hero); run(5);
        for (const w of ["lancer", "hornet", "pip", "needle"]) for (const ads of [0, 1]) {
          if (w === "pip" || w === "needle") { p.sidearm = w; p.slot = "sidearm"; } else { p.primary = w; p.slot = "primary"; }
          p.ammo[w] = { mag: 5, reserve: 20 }; c.slot = p.slot; p.reloadUntil = 0; p.vel = { x: 0, y: 0, z: 0 };
          c.sample = () => ({ mx: 0, mz: 0, yaw: c.yaw, pitch: 0, jump: false, crouch: false, walk: false, fire: false, ads, slot: p.slot, reload: false, ability: null, use: false, drop: false });
          run(100); // past the longest draw (1.42 s): until then a hand may be on the bolt
          const b = R.vmBody, gun = R.vmGun, tag = `${hero} ${w} ${ads ? "aimed" : "hip"}`;
          b.root.updateMatrixWorld(true); // drawing does this, and it's off here: the fingers were read before they closed
          const err = gun.localToWorld(b.guns.get(w).h.hand("Right", R.fpDoing, R.fpHand).wrist.clone()).distanceTo(b.arms[0].bones[2].getWorldPosition(new V()));
          if (err > 0.005) out.push(`${tag}: right hand ${(err * 100).toFixed(1)} cm short of the grip`);
          // the right hand's skin, gun space: a hand that wraps the grip has skin well out on both sides of it (one that sits behind shows only a finger)
          let l = 0, r = 0; const v = new V();
          b.root.traverse((o) => {
            if (!o.isSkinnedMesh || !o.visible) return;
            const si = o.geometry.getAttribute("skinIndex"), sw = o.geometry.getAttribute("skinWeight"), used = new Set(o.geometry.index.array);
            for (const i of used) {
              let wt = 0;
              for (let k = 0; k < 4; k++) if (/RightHand/.test(o.skeleton.bones[si.getComponent(i, k)].name)) wt += sw.getComponent(i, k);
              if (wt < 0.5) continue;
              const x = gun.worldToLocal(o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld)).x; l = Math.min(l, x); r = Math.max(r, x);
            }
          });
          const tip = b.root.getObjectByName("mixamorigRightHandThumb3") ?? b.arms[0].bones[2].children.map((o) => o.getObjectByName?.("mixamorigRightHandThumb3")).find(Boolean); // a hand holds a grip between thumb and fingers: the thumb comes round the back to the left side
          const tx = tip ? gun.worldToLocal(tip.getWorldPosition(new V())).x : 1; if (tx > -0.005) out.push(`${tag}: the right thumb is not round the grip (${(tx * 100).toFixed(1)} cm)`);
          if (l > -0.02 || r < 0.02) out.push(`${tag}: right hand reaches ${(-l * 100).toFixed(1)} cm left and ${(r * 100).toFixed(1)} cm right of the grip's middle`);
        }
      }
      return out;
    });
    assert.deepEqual(bad, []);
  });

  // A teammate in your spawn row sits on the camera's plane: project() divided by zero and the marker landed at 0,0.
  await scenario("objective markers stay on screen in the buy phase", async (page) => {
    await match(page);
    await clickToPlay(page);
    await sim(page, 0.5);
    const bad = await bl(page, () => [...document.querySelectorAll(".obj-wp")].filter((n) => !n.classList.contains("near")).map((n) => {
      const r = n.querySelector("b").getBoundingClientRect();
      return { t: n.style.transform, l: Math.round(r.left), r: Math.round(r.right), w: innerWidth };
    }).filter((x) => !/translate3d\(\d/.test(x.t) || x.l < 0 || x.r > x.w));
    assert.deepEqual(bad, [], "every marker has a real position and its label is inside the screen");
  });

  await scenario("lost graphics context: pause, explain, recover", async (page) => {
    await match(page);
    await clickToPlay(page);
    await bl(page, () => { window.__lc = document.querySelector(".stage canvas").getContext("webgl2").getExtension("WEBGL_lose_context"); window.__lc.loseContext(); });
    await page.locator(".gpu-lost").waitFor({ timeout: 10_000 });
    await until(page, () => window.__bl.paused && !window.__bl.controls.locked, null, 10_000);
    assert.equal(await page.locator(".pn-pause").count(), 0, "the pause menu waits behind the notice");
    const t0 = await bl(page, () => window.__bl.m.time);
    await page.waitForTimeout(1000);
    assert.equal(await bl(page, () => window.__bl.m.time), t0, "the match is paused while the picture is gone");
    await bl(page, () => window.__lc.restoreContext());
    await page.locator(".gpu-lost").waitFor({ state: "detached", timeout: 30_000 });
    // back to the pause menu it hid; Resume (focused, so Enter works) picks the match up again
    await page.locator(".pn-pause").waitFor({ timeout: 10_000 });
    await page.keyboard.press("Enter");
    await until(page, () => window.__bl.controls.locked && !window.__bl.paused, null, 10_000);
    await sim(page, 1);
  });

  await scenario("callsign: blank and bot-name callsigns", async (page) => {
    await match(page, {}, { profile: { name: "  rook\u200b " } });
    const names = await bl(page, () => window.__bl.m.players.map((p) => p.name));
    assert.equal(names[0], "rook", "trimmed, invisible characters gone");
    assert.ok(!names.slice(1).some((n) => n.toLowerCase() === "rook"), `no bot shares the callsign: ${names}`);
    assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 6, "six distinct names");
  });

  await scenario("404 page and icon", async (page) => {
    const res = await page.goto(`${BASE}/no-such-page`);
    assert.equal(res.status(), 404);
    await expectText(page.locator("main"), /Off the map/i);
    await page.getByRole("link", { name: "Main menu" }).click();
    await page.locator(".home-logo").waitFor();
    assert.match(await page.locator('link[rel="icon"]').first().getAttribute("href"), /icon/);
  }, { allow: [/404|Not Found/i] });

  // The first-person body is only the arms' skin (fparms.ts): its cut must be closed (no open edge with any length on
  // screen; where the sleeve met a pauldron, cloak or the torso it showed torn) and a rifle's support grip must not
  // pinch the forearm (twist bones spread the turn and a half-way wrist bone the bend: no joint takes over 40°, the
  // forearm and wrist keep 90% of their thickness; with the rig off they fall to 57%),
  // for every hero, gun and aim.
  await scenario("first-person arms: closed cut (no open edge on screen), forearm keeps its thickness, every hero and gun", async (page, note) => {
    await match(page, { mode: "practice" });
    const res = await bl(page, () => {
      const g = window.__bl, m = g.m, p = g.me, R = g.renderer, c = g.controls, V = R.camera.position.constructor, M4 = R.camera.matrix.constructor;
      cancelAnimationFrame(g.raf); g.raf = 0;
      let t = g.last || performance.now();
      const run = (n) => { for (let i = 0; i < n; i++) g.frame((t += 1000 / 60)); };
      R.renderer.render = () => {};
      for (const q of m.players) if (q.id !== p.id) q.alive = false;
      const out = [], worst = { step: 0, thin: 1, open: 0 };
      for (const hero of ["rider", "mama", "helper", "news", "guard", "ammu"]) {
        g.practiceHero(hero); run(5);
        const src = new Map();
        R.assets.heroes.get(hero).model.traverse((o) => { if (o.isSkinnedMesh) src.set(o.name, o.geometry.index); });
        for (const w of ["lancer", "hornet", "mauler", "longbow", "pip"]) for (const ads of [0, 1]) {
          if (w === "pip") { p.sidearm = w; p.slot = "sidearm"; } else { p.primary = w; p.slot = "primary"; }
          p.ammo[w] = { mag: 5, reserve: 20 }; c.slot = p.slot; p.reloadUntil = 0; p.vel = { x: 0, y: 0, z: 0 };
          c.sample = () => ({ mx: 0, mz: 0, yaw: c.yaw, pitch: 0, jump: false, crouch: false, walk: false, fire: false, ads, slot: p.slot, reload: false, ability: null, use: false, drop: false });
          run(40);
          if (w === "longbow" && ads) continue; // scoped: the arms are hidden
          const b = R.vmBody, tag = `${hero} ${w} ${ads ? "aimed" : "hip"}`;
          // the twist's step: each twist bone turns one more step about the forearm
          for (const ch of b.twist) {
            if (!ch) continue;
            const deg = 2 * Math.acos(Math.min(1, Math.abs(ch.twists[0].quaternion.w))) * 180 / Math.PI;
            worst.step = Math.max(worst.step, deg);
            if (deg > 40) out.push(`${tag}: ${ch.side} arm twists ${deg.toFixed(0)}° a joint`);
          }
          let capArea = 0; // share of the screen the sleeve's closing caps cover (matte, dark: a sleeve's inside)
          const v = new V(), u = new V(), shown = (i, o) => { o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).project(R.vmCamera); return v.z < 1 && v.z > -1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98; };
          b.root.traverse((o) => {
            if (!o.isSkinnedMesh || !o.visible) return;
            // open edges (the kept skin has once, the model twice) that have length and are on screen
            const full = src.get(o.name);
            if (full) {
              const count = (idx) => { const e = new Map(); for (let i = 0; i < idx.count; i += 3) for (let k = 0; k < 3; k++) { const x = idx.getX(i + k), y = idx.getX(i + (k + 1) % 3), key = x < y ? `${x},${y}` : `${y},${x}`; e.set(key, (e.get(key) ?? 0) + 1); } return e; };
              const kept = count(o.geometry.index), orig = count(full);
              let open = 0;
              for (const [key, n] of kept) if (n === 1 && orig.get(key) === 2) {
                const [x, y] = key.split(",").map(Number);
                const len = o.getVertexPosition(x, v).applyMatrix4(o.matrixWorld).distanceTo(o.getVertexPosition(y, u).applyMatrix4(o.matrixWorld));
                if (len > 0.002 && shown(x, o) && shown(y, o)) open++;
              }
              worst.open = Math.max(worst.open, open);
              if (open) out.push(`${tag}: ${open} open skin edges on screen (${o.name})`);
            }
            // the caps: triangles with a corner collapsed into a cap bone
            {
              const caps = new Set(o.skeleton.bones.map((x, i) => (/^fpCap/.test(x.name) ? i : -1)).filter((i) => i >= 0));
              const si = o.geometry.getAttribute("skinIndex"), sw = o.geometry.getAttribute("skinWeight"), idx = o.geometry.index;
              const isCap = (i) => sw.getComponent(i, 0) === 1 && caps.has(si.getComponent(i, 0));
              const P = (i) => { const q = o.getVertexPosition(i, new V()).applyMatrix4(o.matrixWorld).project(R.vmCamera); return q.z > 1 || q.z < -1 ? null : [Math.max(-1, Math.min(1, q.x)), Math.max(-1, Math.min(1, q.y))]; };
              for (let i = 0; i < idx.count; i += 3) {
                const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)], n = t.filter(isCap).length;
                if (n === 0 || n === 3) continue;
                const [A, B, C] = t.map(P);
                if (A && B && C) capArea += Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) / 8;
              }
            }
            // forearm thickness: each forearm vertex's distance from the elbow→wrist line, posed vs bind, per forearm length
            const sk = o.skeleton, si = o.geometry.getAttribute("skinIndex"), sw = o.geometry.getAttribute("skinWeight"), pos = o.geometry.getAttribute("position");
            for (const ch of b.twist) {
              if (!ch) continue;
              const fi = sk.bones.indexOf(ch.fore), hi = sk.bones.indexOf(ch.hand);
              if (fi < 0 || hi < 0) continue;
              const chain = new Set([fi, hi, sk.bones.indexOf(ch.wrist), ...ch.twists.map((tb) => sk.bones.indexOf(tb))]);
              const f0 = new V().setFromMatrixPosition(new M4().copy(sk.boneInverses[fi]).invert()), f1 = new V().setFromMatrixPosition(new M4().copy(sk.boneInverses[hi]).invert());
              const p0 = ch.fore.getWorldPosition(new V()), p1 = ch.hand.getWorldPosition(new V());
              const dist = (q, a, z) => { const d = z.clone().sub(a), k = q.clone().sub(a).dot(d) / d.lengthSq(); return { k, r: q.clone().sub(a).addScaledVector(d, -k).length() / d.length() }; };
              // a pinch thins a whole ring of skin: average each tenth of the forearm's length (one odd vertex, a strap's,
              // doesn't count)
              const rings = Array.from({ length: 11 }, () => ({ bind: 0, posed: 0, n: 0 })); // to just past the wrist, where it pinches
              for (let i = 0; i < pos.count; i++) {
                let wc = 0; for (let k = 0; k < 4; k++) if (chain.has(si.getComponent(i, k))) wc += sw.getComponent(i, k);
                if (wc < 0.95) continue;
                const bind = dist(v.fromBufferAttribute(pos, i).applyMatrix4(o.bindMatrix), f0, f1);
                if (bind.k < 0.15 || bind.k >= 1.1 || bind.r < 0.04) continue;
                const ring = rings[Math.floor(bind.k * 10)], at = o.getVertexPosition(i, u).applyMatrix4(o.matrixWorld);
                // along the forearm: distance from its line; at the wrist (from 90%): from the joint, which a bent hand
                // swings skin round without changing (only a collapse shortens it)
                if (bind.k < 0.9) { ring.bind += bind.r; ring.posed += dist(at, p0, p1).r; }
                else { ring.bind += v.distanceTo(f1) / f1.distanceTo(f0); ring.posed += at.distanceTo(p1) / p1.distanceTo(p0); }
                ring.n++;
              }
              for (const [k, ring] of rings.entries()) {
                if (ring.n < 4) continue;
                const ratio = ring.posed / ring.bind;
                if (ratio < worst.thin) worst.thin = ratio;
                if (ratio < 0.9) out.push(`${tag}: ${ch.side} forearm pinched to ${(ratio * 100).toFixed(0)}% at ${k * 10}-${k * 10 + 10}% of its length (${o.name})`);
              }
            }
          });
          worst.cap = Math.max(worst.cap ?? 0, capArea);
          if (capArea > 0.06) out.push(`${tag}: the sleeve's closing cap covers ${(capArea * 100).toFixed(1)}% of the screen`);
        }
      }
      return { out: out.slice(0, 80), worst };
    });
    note(`largest twist step ${res.worst.step.toFixed(0)}°, thinnest forearm ${(res.worst.thin * 100).toFixed(0)}%, most open edges on screen ${res.worst.open}, largest cap ${((res.worst.cap ?? 0) * 100).toFixed(1)}% of the screen`);
    for (const line of res.out) note(line);
    assert.equal(res.out.length, 0, `${res.out.length} problems (listed above)`);
  });

  // The guided training from the menu: every step done by doing it, the end card, and the menu remembers it.
  await scenario("training: from the menu, all 12 steps by doing them, Enter → a bot match; the menu then offers a replay", async (page, note) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await page.getByRole("button", { name: "Training" }).click();
    await page.waitForURL(/tutorial=1/);
    await page.locator(".versus").waitFor({ state: "detached", timeout: LOAD }).catch(() => {});
    await page.waitForFunction(() => window.__bl?.m?.time > 0.3, null, { timeout: LOAD });
    await clickToPlay(page);
    await expectText(page.locator(".tut"), /Training\s*1 \/ 12\s*Look around/);
    const done = await bl(page, async () => {
      const g = window.__bl, me = g.me, c = g.controls, m = g.m, spawn = { ...me.pos }, ids = [];
      const inp = { mx: 0, mz: 0, jump: false, crouch: false, fire: false, ads: 0, reload: false, ability: null };
      c.sample = () => ({ walk: false, use: false, drop: false, slot: c.slot, ...inp, yaw: c.yaw, pitch: c.pitch });
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const gameWait = async (sec) => { const t0 = m.time; while (m.time < t0 + sec) await wait(50); }; // the suite's software GL runs the game clock slow
      const reset = () => Object.assign(inp, { mx: 0, mz: 0, jump: false, crouch: false, fire: false, ads: 0, reload: false, ability: null });
      const stepId = () => document.querySelector(".tut b")?.textContent ?? "";
      const until = async (title, act, ms = 30000) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { act(); await wait(50); if (!stepId().includes(title) && !stepId().startsWith("✓")) break; } reset(); ids.push(stepId()); };
      const still = () => m.players.filter((d) => d.dummy && d.alive && Math.hypot(d.vel.x, d.vel.z) < 0.1).sort((a, b) => Math.hypot(a.pos.x - me.pos.x, a.pos.z - me.pos.z) - Math.hypot(b.pos.x - me.pos.x, b.pos.z - me.pos.z))[0];
      const aim = (head) => { const d = still(); if (!d) return false; const dx = d.pos.x - me.pos.x, dz = d.pos.z - me.pos.z; c.yaw = Math.atan2(-dx, -dz); c.pitch = Math.atan2(d.pos.y + (head ? 1.66 : 1.15) - (me.pos.y + 1.62), Math.hypot(dx, dz)); return true; };
      let n = 0;
      await until("Look around", () => { c.yaw += Math.sin(n++ / 4) * 0.2; });
      await until("Move", () => { inp.mz = 1; });
      await until("Jump", () => { inp.jump = n++ % 10 === 0; });
      await until("Crouch", () => { inp.crouch = true; });
      await until("Buy a gun", () => { if (!me.primary) g.buy("lancer"); c.slot = "primary"; });
      me.pos = { ...spawn }; me.vel = { x: 0, y: 0, z: 0 };
      const tap = (head, ads = 0) => () => { inp.ads = ads; inp.fire = aim(head) && n++ % 8 === 0; };
      await until("Shoot the targets", tap(false), 60000);
      await until("Go for the head", tap(true), 60000);
      await until("Aim down sights", tap(false, 1), 60000);
      await until("Reload", () => { inp.reload = true; });
      await gameWait(2.8);
      let k = 0;
      await until("Switch weapons", () => { c.slot = Math.floor(k++ / 12) % 2 ? "primary" : "sidearm"; }); // keep swapping: a slow frame can miss one short press
      await gameWait(0.4);
      await until("Use an ability", () => { inp.ability = n++ % 20 === 0 ? "C" : null; });
      await gameWait(1.5);
      await until("Your ultimate", () => { inp.ability = n++ % 20 === 0 ? "X" : null; });
      await gameWait(1.2);
      return { ids, end: stepId(), trained: JSON.parse(localStorage.getItem("tokkor:v1:profile") ?? "{}").trained };
    });
    note(`steps: ${done.ids.join(" → ")}`);
    assert.equal(done.end, "Training complete", `stuck: ${done.end}`);
    assert.equal(done.trained, true, "finishing saves it");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/select/, { timeout: 15_000 });
    await page.goto(`${BASE}/`);
    await expectText(page.locator(".nx-train:not(.new)"), /^Training$/);
  });

  // Bullet holes by what's hit: a brick wall (stone), a crate (wood), a shed (metal) on Kiln; a wall-bang holes the
  // crate going in; nothing is marked under the floor.
  await scenario("impacts: holes by surface (brick, crate, steel), entry holes through cover, none under the floor", async (page, note) => {
    await match(page, { mode: "practice" });
    await clickToPlay(page);
    const got = {};
    for (const kind of ["wall", "low", "high"]) {
      const r = await bl(page, async (kind) => {
        const g = window.__bl, m = g.m, p = g.me, c = g.controls, fx = g.renderer.fx;
        const solid = m.map.boxes.filter((x) => x.kind !== "ability");
        const free = (x, z) => x > 1 && z > 1 && x < m.map.size.x - 1 && z < m.map.size.z - 1 && !solid.some((s) => x > s.min[0] - 0.5 && x < s.max[0] + 0.5 && z > s.min[2] - 0.5 && z < s.max[2] + 0.5);
        for (const bx of m.map.boxes.filter((x) => x.kind === kind)) for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const cx = (bx.min[0] + bx.max[0]) / 2, cz = (bx.min[2] + bx.max[2]) / 2;
          const fx0 = nx ? (nx > 0 ? bx.max[0] : bx.min[0]) : cx, fz0 = nz ? (nz > 0 ? bx.max[2] : bx.min[2]) : cz;
          if (!free(fx0 + nx * 2.5, fz0 + nz * 2.5) || !free(fx0 + nx * 1.2, fz0 + nz * 1.2)) continue;
          p.pos = { x: fx0 + nx * 2.5, y: 0, z: fz0 + nz * 2.5 }; p.vel = { x: 0, y: 0, z: 0 };
          p.primary = "lancer"; p.slot = "primary"; p.ammo.lancer = { mag: 25, reserve: 75 }; c.slot = "primary";
          c.yaw = Math.atan2(nx, nz); c.pitch = Math.atan2(Math.min(1, bx.max[1] - 0.25) - 1.62, 2.5);
          const before = fx.markN, cell = fx.marks.geometry.getAttribute("cell");
          let n = 0;
          c.sample = () => ({ mx: 0, mz: 0, yaw: c.yaw, pitch: c.pitch, jump: false, crouch: false, walk: false, fire: n++ % 6 === 0 && n < 40, ads: 0, slot: "primary", reload: false, ability: null, use: false, drop: false });
          const t0 = m.time; // game time: the suite's software GL runs the clock slower than the wall's
          while (m.time < t0 + 1.5) await new Promise((r) => setTimeout(r, 50));
          const cells = [], under = [], M = new (g.renderer.camera.matrix.constructor)();
          for (let i = before; i < fx.markN; i++) { const j = i % fx.marks.instanceMatrix.count; cells.push(cell.getX(j)); fx.marks.getMatrixAt(j, M); under.push(M.elements[13]); }
          return { cells, minY: Math.min(...under), shots: p.shots, at: [p.pos.x, p.pos.z], n: [nx, nz], phase: m.phase };
        }
        return null;
      }, kind);
      assert.ok(r, `no ${kind} box with room in front of it`);
      got[kind] = r;
    }
    note(`holes: ${Object.entries(got).map(([k, r]) => `${k} [${[...new Set(r.cells)]}] lowest y ${r.minY.toFixed(2)} (${r.shots} shots from ${r.at.map((v) => v.toFixed(1))})`).join(" · ")}`);
    assert.ok(got.wall.cells.includes(0), "brick shows stone holes");
    assert.ok(got.low.cells.includes(1), "a crate shows wood holes (the entry, a rifle goes through it)");
    assert.ok(got.high.cells.includes(2), "a shed shows metal holes");
    for (const r of Object.values(got)) assert.ok(r.minY > -0.05, `a hole under the floor (y ${r.minY})`);
  });

  // No text over other text, cut off, or truncated, on every menu and the HUD's main states, at 1280×720 and 1024×640
  // (ui-audit.mjs: overlaps are confirmed by pixels, so text hidden under a panel doesn't count).
  await scenario("UI text: nothing overlaps, is cut off or truncated (menus, HUD, armory, summary) at 1280×720 and 1024×640", async (page, note) => {
    const { auditText, freeze, unfreeze, visibleOverlaps } = await import("./ui-audit.mjs");
    const bad = [];
    const check = async (label) => {
      await page.waitForTimeout(1200); // entrance animations
      await page.evaluate(freeze);
      const r = await page.evaluate(auditText, null), overlaps = await visibleOverlaps(page, r.pairs);
      await page.evaluate(unfreeze);
      for (const x of [...overlaps.map((o) => `overlap ${o}`), ...r.clipped.map((c) => `cut ${c}`), ...r.ellipsis.map((e) => `truncated ${e}`)]) bad.push(`${label}: ${x}`);
    };
    for (const [width, height] of [[1280, 720], [1024, 640]]) {
      await page.setViewportSize({ width, height });
      const at = `${width}×${height}`;
      await fresh(page, { profile: { name: "Maximilian_Long", trained: true } });
      await page.evaluate(() => {
        localStorage.setItem("tokkor:v1:mastery", JSON.stringify({ rider: 52000, news: 160000, ammu: 21000 }));
        localStorage.setItem("tokkor:v1:stats", JSON.stringify({ matches: 128, wins: 70, losses: 50, draws: 8, kills: 2412, deaths: 1890, headshots: 601, shots: 30000, hits: 9100, xp: 45230, winDay: "" }));
        localStorage.setItem("tokkor:v1:history", JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ at: i, result: ["win", "loss", "draw"][i % 3], score: [5, i % 6], hero: "rider", map: "driftyard", difficulty: "hard", kills: 23, deaths: 17, assists: 9, headshots: 4, seconds: 900 }))));
      });
      await page.goto(`${BASE}/`); await check(`home ${at}`);
      await page.getByRole("button", { name: "Career" }).click(); await check(`career ${at}`);
      await page.getByRole("button", { name: "Settings" }).first().click(); await check(`settings ${at}`);
      await page.goto(`${BASE}/how-to-play`); await check(`how to play ${at}`);
      await page.goto(`${BASE}/select`); await check(`hero select ${at}`);
      await page.goto(`${BASE}/online`); await check(`online ${at}`);
    }
    // the match: buy phase, the Armory, the summary (1024×640: the tightest)
    await match(page);
    await clickToPlay(page);
    await freezeBots(page);
    await check("buy phase 1024×640");
    await bl(page, () => window.__bl.toggleBuy(true)); await check("armory 1024×640");
    await bl(page, () => window.__bl.toggleBuy(false));
    await toCombat(page);
    await bl(page, () => { const m = window.__bl.m; m.score = [4, 2]; m.players.filter((p) => p.team === 1).forEach((p) => { p.alive = false; p.hp = 0; }); });
    await until(page, () => window.__bl.m.phase === "end");
    await skipEnd(page);
    await page.locator(".lu-next").waitFor({ timeout: 120_000 });
    await page.waitForTimeout(800);
    await check("line-up 1024×640");
    await page.locator(".lu-next").click();
    await page.locator(".pn-ms").waitFor({ timeout: 10_000 });
    await check("match summary 1024×640");
    for (const b of bad) note(b);
    assert.equal(bad.length, 0, `${bad.length} text problems (listed above)`);
  });

  await scenario("performance: no shader compiles after warm(), no geometry/texture growth", async (page, note) => {
    await match(page, { difficulty: "hard" });
    const p0 = await bl(page, () => window.__bl.renderer.renderer.info.programs.length);
    await clickToPlay(page);
    await toCombat(page);
    const m0 = await bl(page, () => ({ ...window.__bl.renderer.renderer.info.memory, t: window.__bl.m.time }));
    await sim(page, 30, 600_000);
    const p30 = await bl(page, () => window.__bl.renderer.renderer.info.programs.length);
    note(`programs: after warm ${p0}, after 30 s ${p30}`);
    // program lookups (three.js recomputes a material's shader key, ~25 KB of garbage each): only a new effect's first
    // draw should need one. A see-through double-sided material drawn in two passes made ~3 a frame (render.ts singlePass).
    await bl(page, () => {
      const R = window.__bl.renderer;
      let proto = null;
      R.scene.traverse((o) => { if (!proto && o.material && !Array.isArray(o.material)) { let q = Object.getPrototypeOf(o.material); while (q && !Object.prototype.hasOwnProperty.call(q, "customProgramCacheKey")) q = Object.getPrototypeOf(q); proto = q; } });
      const orig = proto.customProgramCacheKey;
      window.__lookups = { n: 0, f0: R.renderer.info.render.frame, undo: () => { proto.customProgramCacheKey = orig; } };
      proto.customProgramCacheKey = function () { window.__lookups.n++; return orig.call(this); };
    });
    await sim(page, 30, 600_000);
    const lk = await bl(page, () => { const L = window.__lookups; L.undo(); return { n: L.n, frames: window.__bl.renderer.renderer.info.render.frame - L.f0, calls: window.__bl.renderer.renderer.info.render.calls }; });
    note(`program lookups: ${lk.n} in ${lk.frames} frames; draw calls in the last pass ${lk.calls}`);
    assert.ok(lk.n / Math.max(1, lk.frames) < 0.3, `shader program lookups every frame: ${lk.n} in ${lk.frames} frames`);
    const m60 = await bl(page, () => ({ ...window.__bl.renderer.renderer.info.memory, t: window.__bl.m.time, phase: window.__bl.m.phase, round: window.__bl.m.round, kills: window.__bl.m.players.reduce((n, p) => n + p.kills, 0) }));
    note(`memory: start ${JSON.stringify(m0)} → after 60 s ${JSON.stringify(m60)}`);
    assert.equal(p30, p0, "shader programs compiled mid-game");
    assert.ok(m60.geometries <= m0.geometries, `geometries grew ${m0.geometries} → ${m60.geometries}`);
    assert.ok(m60.textures <= m0.textures, `textures grew ${m0.textures} → ${m60.textures}`);
  });
}

const PRICES = { hornet: 1100, wasp: 1500, brute: 1700, ranger: 2100, lancer: 2900, halberd: 3100, kite: 1000, longbow: 4600, gale: 1800, mauler: 3200, needle: 600 };

function assertNoOverlap(lines, label) {
  const xs = [...lines].sort((a, b) => a.at - b.at);
  for (let i = 1; i < xs.length; i++) {
    const prevEnd = xs[i - 1].at + xs[i - 1].dur;
    assert.ok(xs[i].at >= prevEnd - 1e-3, `${label}: announcer line ${i} starts at ${xs[i].at.toFixed(2)} s while line ${i - 1} plays until ${prevEnd.toFixed(2)} s`);
  }
}

async function expectText(locator, re, timeout = 10_000) {
  const want = typeof re === "string" ? new RegExp(re.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : re;
  const deadline = Date.now() + timeout;
  let last = "";
  while (Date.now() < deadline) {
    last = (await locator.textContent().catch(() => "")) ?? "";
    if (want.test(last)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`expected text ${want} but got "${last.slice(0, 200)}"`);
}

// ---------- run ----------
takeLock();
let exit = 1;
try {
  const up = await fetch(BASE).then((r) => r.ok, () => false);
  if (!up) throw new Error(`no dev server at ${BASE} (set E2E_URL)`);
  browser = await chromium.launch({
    executablePath: process.env.E2E_CHROME || undefined,
    headless: !process.env.E2E_HEADED,
    slowMo: Number(process.env.E2E_SLOWMO ?? 0),
    args: [...(process.env.E2E_GPU ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]), "--autoplay-policy=user-gesture-required"],
  });
  context = await browser.newContext({ viewport: VIEW, serviceWorkers: "block" });
  await context.addInitScript(INIT);
  await main();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; failed: ${failed.map((r) => r.name).join(" | ")}` : ""}`);
  if (process.env.E2E_OUT) writeFileSync(process.env.E2E_OUT, JSON.stringify(results, null, 2));
  exit = failed.length ? 1 : 0;
} catch (e) {
  console.error(e);
} finally {
  await browser?.close().catch(() => {});
  clearInterval(beat);
  freeLock();
}
process.exit(exit);
