// Getting in and out: every way into a match fills the screen, and from every moment of a match (loading, before the
// first click, playing, paused, over, phone held upright) you are out in a press or two. Also the name: no old one left.
//   node e2e/leave.mjs   (a server with __bl on http://localhost:3200, or LEAVE_URL=…)   LEAVE_ONLY="phone"   E2E_CHROME=<path>
import assert from "node:assert/strict";
import { chromium, devices } from "playwright-core";

const BASE = (process.env.LEAVE_URL ?? "http://localhost:3200").replace(/\/$/, "");
const ONLY = (process.env.LEAVE_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const LOAD = 120_000;
const browser = await chromium.launch({ ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}), args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"] });

/** Stand-ins: headless Chrome has no pointer lock with the GPU on, and can't resize a full-screen phone.
 *  `full`: "real", "fake" (a phone's, noting how it is turned), "none" (an iPhone), "refused". */
const INIT = ({ full, mode }) => {
  try { sessionStorage.blIntro = 1; if (mode) localStorage.setItem("tokkor:v1:profile", JSON.stringify({ name: "Rafi", hero: "mama", difficulty: "easy", mode, map: "mirpur", trained: false })); } catch { /* a blank page */ }
  try { localStorage.setItem("tokkor:v1:lang", "en"); } catch { /* a blank page */ } // the tests read the English lines
  addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.intro = "off"; }); // past a phone's "Tap to start"
  let locked = null;
  const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
  if (full === "none") delete Element.prototype.requestFullscreen;
  if (full === "refused") Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("no"));
  if (full === "fake") {
    let on = null;
    Object.defineProperty(Document.prototype, "fullscreenElement", { configurable: true, get: () => on });
    Element.prototype.requestFullscreen = async function () { on = this; };
    Document.prototype.exitFullscreen = async () => { on = null; };
    ScreenOrientation.prototype.lock = async (o) => { window.__turned = o; };
  }
};
const errors = [];
async function person(who, opts = {}, view = { viewport: { width: 1280, height: 720 } }) {
  const context = await browser.newContext(view), page = await context.newPage();
  await page.addInitScript(INIT, { full: "real", ...opts });
  page.on("console", (m) => { if (m.type() === "error" && !m.location()?.url.includes("/fonts/")) errors.push(`${who}: ${m.text().slice(0, 300)}`); });
  page.on("pageerror", (e) => errors.push(`${who}: ${e.message.slice(0, 300)}`));
  return page;
}
const full = (p, want, why) => p.waitForFunction((w) => !!document.fullscreenElement === w, want, { timeout: 8000 }).catch(() => assert.fail(`${why}: full screen should be ${want}`));
const locked = (p, want, why) => p.waitForFunction((w) => window.__bl?.controls.locked === w, want, { timeout: 10_000 }).catch(() => assert.fail(`${why}: playing should be ${want}`));
const at = async (p, path) => { await p.waitForURL((u) => u.pathname === path, { timeout: 20_000 }); };
const home = async (p, why, big = false) => { await at(p, "/"); await full(p, big, why); assert.equal(await p.locator(".stage").count(), 0, why); };
const ready = (p) => p.getByText(/(Click|Tap) to play/).waitFor({ timeout: LOAD });
const begin = async (p) => { await ready(p); await p.mouse.click(640, 560); await locked(p, true, "the first click"); };
const paused = (p) => p.locator(".pn-pause .pn-title", { hasText: "Paused" }).waitFor({ timeout: 10_000 });
const esc = (p) => p.keyboard.press("Escape");
const duel = async (p) => { await p.goto(`${BASE}/duel?m=mirpur&s=7`); await p.getByRole("button", { name: "Play", exact: true }).click(); await at(p, "/play"); };
const quit = (p) => p.getByRole("link", { name: /^Quit/ });

const scenarios = {
  async "hero select: Lock in fills the screen, Esc while it loads quits"() {
    const p = await person("select", { mode: "standard" });
    await p.goto(BASE);
    await p.getByRole("button", { name: "3v3 against bots" }).click(); await p.getByRole("button", { name: "Play", exact: true }).last().click();
    await at(p, "/select"); await full(p, false, "still choosing");
    await p.getByRole("button", { name: /Lock in/i }).click();
    await full(p, true, "locked in");
    await at(p, "/play"); await p.locator(".versus").waitFor(); await full(p, true, "loading");
    assert.ok(await quit(p).isVisible(), "the loading screen has a Quit button");
    await esc(p); await home(p, "Esc while loading");
  },

  async "bots: Esc opens the menu, Esc resumes, one press quits"() {
    const p = await person("bots", { mode: "deathmatch" });
    await p.goto(BASE);
    await p.getByRole("button", { name: "3v3 against bots" }).click(); await p.getByRole("button", { name: "Play", exact: true }).last().click();
    await full(p, true, "Play"); await begin(p);
    await full(p, true, "playing");
    await p.locator(".esc-tip").waitFor(); assert.equal(await quit(p).count(), 0, "nothing to press by accident while playing");
    await esc(p); await paused(p); await locked(p, false, "Esc"); await full(p, true, "paused");
    await esc(p); await locked(p, true, "Esc again");
    await esc(p); await paused(p);
    assert.equal(await quit(p).count(), 1);
    await quit(p).click(); await home(p, "Quit match");
    assert.equal(await p.evaluate(() => localStorage.getItem("tokkor:v1:history")), null, "an unfinished match isn't saved");
  },

  async "before the first click: the Quit button, or Esc"() {
    const p = await person("ready");
    await duel(p); await full(p, true, "Start"); await ready(p);
    await quit(p).click(); await home(p, "the Quit button");
    await duel(p); await ready(p); await esc(p); await home(p, "Esc");
  },

  async "training and the Armory: Esc closes what is open, never the match"() {
    const p = await person("training", { mode: "standard" });
    await p.goto(BASE);
    await p.getByRole("button", { name: /training/i }).click();
    await full(p, true, "training"); await begin(p);
    await p.keyboard.press("KeyB"); await p.locator(".bx").waitFor(); await esc(p); await p.locator(".bx").waitFor({ state: "detached" });
    await locked(p, true, "the Armory closed"); assert.ok(p.url().includes("/play"));
    await p.keyboard.press("KeyP"); await p.locator(".pr-sheet").waitFor(); await esc(p); await p.locator(".pr-sheet").waitFor({ state: "detached" });
    await p.waitForTimeout(500); assert.ok(p.url().includes("/play"), "Esc closed the practice panel, not the match");
    await locked(p, true, "the panel closed");
    await esc(p); await paused(p); await p.getByRole("button", { name: /^Settings/ }).click(); await esc(p); await paused(p);
    await quit(p).click(); await home(p, "training");
  },

  async "Back: the first pauses, the second leaves"() {
    const p = await person("back");
    await duel(p); await begin(p);
    await p.goBack(); await paused(p); assert.ok(p.url().includes("/play"));
    await p.getByRole("button", { name: "Resume" }).click(); await locked(p, true, "Resume");
    await p.goBack(); await paused(p); await p.goBack();
    await at(p, "/duel"); await full(p, false, "left by Back");
  },

  async "the result: Try again keeps the screen full, Esc and Menu let it go"() {
    const p = await person("result"), end = async () => { await p.evaluate(() => { window.__bl.m.clock = 0.05; }); await p.locator(".rs").waitFor({ timeout: 60_000 }); };
    await duel(p); await begin(p); await end();
    await esc(p); await full(p, false, "Esc on the result"); assert.ok(p.url().includes("/play"), "the result stays");
    await p.getByRole("button", { name: "Play again" }).click(); await full(p, true, "Try again");
    await p.locator(".rs").waitFor({ state: "detached" }); await begin(p); await end();
    await p.getByRole("button", { name: "Menu", exact: true }).click(); await home(p, "Menu");
  },

  async "closing the tab: asked while playing 3v3, not with the menu open, never in a duel"() {
    const asks = async (p) => { let asked = false; p.on("dialog", (d) => { asked = true; void d.accept(); }); await p.close({ runBeforeUnload: true }); for (let i = 0; i < 20 && !p.isClosed(); i++) await new Promise((r) => setTimeout(r, 100)); return asked; };
    const go = async (who, q) => { const p = await person(who); await p.goto(`${BASE}/play?${q}`); await begin(p); return p; };
    const a = await go("close 3v3", "mode=standard&map=mirpur&hero=mama");
    assert.equal(await asks(a), true, "playing 3v3");
    const b = await go("close paused", "mode=standard&map=mirpur&hero=mama"); await esc(b); await paused(b);
    assert.equal(await asks(b), false, "the menu is open");
    assert.equal(await asks(await go("close duel", "duel=1&m=mirpur&s=7")), false, "a duel");
  },

  async "a browser that refuses full screen still plays and quits"() {
    const p = await person("refused", { full: "refused" });
    await duel(p); await begin(p); await esc(p); await paused(p); await quit(p).click(); await home(p, "quit");
  },

  async "phone: Android fills the screen and turns; out by thumb from everywhere"() {
    const view = { ...devices["Pixel 7"], viewport: { width: 412, height: 839 } };
    // on Android the menus stay full screen, like an app
    for (const kind of ["fake", "none"]) {
      const p = await person(kind === "fake" ? "Android" : "iPhone", { full: kind }, view);
      const up = () => p.setViewportSize({ width: 412, height: 839 }), side = () => p.setViewportSize({ width: 839, height: 380 });
      const start = async () => { await up(); await p.goto(`${BASE}/duel?m=mirpur&s=7`); await p.getByRole("button", { name: "Play", exact: true }).tap(); await at(p, "/play"); };
      const big = async (l) => { const b = await l.boundingBox(); assert.ok(b.width >= 44 && b.height >= 44, `${kind}: big enough for a thumb (${Math.round(b.width)}×${Math.round(b.height)})`); };
      await start();
      if (kind === "fake") { await full(p, true, "Start"); assert.equal(await p.evaluate(() => window.__turned), "landscape"); }
      await p.locator(".tc-turn").waitFor(); await big(quit(p)); await quit(p).tap(); await home(p, "quit from the turn-your-phone card", kind === "fake");
      await start(); await side(); await big(quit(p)); await quit(p).tap(); await home(p, "quit while loading", kind === "fake");
      await start(); await side(); await ready(p); await p.touchscreen.tap(400, 330); await locked(p, true, "a tap");
      const pause = p.getByRole("button", { name: "Pause" }); await big(pause); await pause.tap(); await paused(p);
      const q = quit(p).filter({ visible: true }); assert.equal(await q.count(), 1, "one Quit on the pause menu"); await big(q);
      assert.ok(await q.evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight), `${kind}: Quit shows without scrolling`);
      await p.getByRole("button", { name: "Resume" }).tap(); await locked(p, true, "Resume");
      await up(); await locked(p, false, "turned upright"); await big(quit(p).filter({ visible: true }).first()); await side();
      await p.goBack(); await at(p, "/duel"); // paused already: Back leaves
      await start(); await side(); await ready(p); await p.touchscreen.tap(400, 330); await locked(p, true, "a tap");
      await pause.tap(); await q.tap(); await home(p, "Quit match", kind === "fake");
      await p.context().close();
    }
  },

  async "the name: টক্কর everywhere, and nobody loses their save or their downloads"() {
    const p = await person("name", { full: "refused" });
    await p.goto(`${BASE}/how-to-play`);
    await p.evaluate(async () => {
      localStorage.setItem("breachline:v1:profile", JSON.stringify({ name: "Purono", hero: "helper", difficulty: "hard", mode: "fast" }));
      localStorage.setItem("breachline:v1:stats", JSON.stringify({ matches: 3, wins: 2, kills: 31, xp: 900 }));
      await (await caches.open("breachline-files")).put("/old?v=1", new Response("kept"));
    });
    for (const path of ["/", "/how-to-play", "/select", "/online", "/duel", "/duel?m=mirpur&s=7&n=Nadia&p=900&h=mama", "/nowhere", "/play?duel=1&m=mirpur&s=7"]) {
      await p.goto(BASE + path); await p.waitForTimeout(700);
      const html = await p.evaluate(() => document.title + document.body.innerText + [...document.querySelectorAll("[aria-label],[alt],[title]")].map((e) => `${e.ariaLabel} ${e.alt} ${e.title}`).join(" ") + [...document.querySelectorAll("meta")].map((e) => e.content).join(" "));
      assert.doesNotMatch(html.replaceAll(new URL(BASE).host, ""), /breach/i, path);
      if (!path.includes("&n=")) assert.match(await p.title(), /টক্কর|Tokkor/, path);
    }
    await p.goto(BASE); await p.locator(".home-logo .logo").waitFor();
    assert.equal(await p.locator(".nx-me input").inputValue(), "Purono", "the old save carries over");
    await p.goto(`${BASE}/play?duel=1&m=mirpur&s=7`); await ready(p);
    assert.ok(!(await p.evaluate(() => caches.keys())).includes("breachline-files"), "the old file store moved over");
  },
};

let failed = 0;
const run = Object.entries(scenarios).filter(([n]) => !ONLY.length || ONLY.some((o) => n.startsWith(o)));
const one = async ([name, f]) => { const t = Date.now(); try { await f(); console.log(`PASS  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${String(e.message ?? e).split("\n").slice(0, 6).join("\n      ")}`); } };
const queue = [...run]; // three at a time: more and the graphics card holds them all up
await Promise.all([0, 1, 2].map(async () => { for (let s; (s = queue.shift());) await one(s); }));
await browser.close();
const bad = [...new Set(errors)].filter((e) => !/404/.test(e)); // /nowhere is one
if (bad.length) { failed++; console.log("FAIL  errors in the console\n      " + bad.join("\n      ")); }
console.log(failed ? `${failed} failed` : `all ${run.length} passed`);
process.exit(failed ? 1 : 0);
