#!/usr/bin/env node
// Playing with friends, end to end: up to seven real browsers in one party over real WebRTC. The only stand-in is the
// relay that introduces them: a tiny Nostr relay in this script (so runs repeat, need no internet, and can lose
// messages on purpose). `node apps/web/e2e/online.mjs` measures the netcode and uses the public relays.
//
//   PARTY_URL=http://localhost:3200 node apps/web/e2e/party.mjs        (needs a dev server: `next dev`)
//   PARTY_ONLY="lobby,host" …   only scenarios whose name includes one of these · PARTY_SHOTS=dir saves pictures
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright-core";
import { Relay } from "./relay.mjs";

const BASE = (process.env.PARTY_URL ?? "http://localhost:3200").replace(/\/$/, "");
const ONLY = (process.env.PARTY_ONLY ?? "").split(",").filter(Boolean), SHOTS = process.env.PARTY_SHOTS;
const MAPS = { gulshan2: "Gulshan 2", mirpur: "Mirpur 10", uttara: "Uttara", kiln: "Kiln" };
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ---------- players ----------
const INIT = () => {
  try { sessionStorage.blIntro = 1; localStorage.setItem("tokkor:v1:lang", "en"); } catch { /* a blank page */ } // straight to the menu, in English: these tests read it
  let locked = null; // pointer lock granted at once, like a desktop browser after a click
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get() { return locked; } });
  const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
  const R = window.RTCPeerConnection; window.__pcs = []; // so the test can break a connection
  window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); window.__pcs.push(this); } };
  const W = window.Worker; // the host's match worker, so the test can skip waits (host.worker.ts "test")
  window.Worker = class extends W { postMessage(m, ...r) { if (m?.t === "init") window.__match = this; return super.postMessage(m, ...r); } };
};
const button = (p, name) => p.page.getByRole("button", { name, exact: true });
const until = (p, fn, arg, timeout = 15_000) => p.page.waitForFunction(fn, arg, { timeout });
const host = (p, o) => p.page.evaluate((o) => window.__match.postMessage({ t: "test", ...o }), o);
const lobby = (p) => p.page.evaluate(() => [...document.querySelectorAll(".online-team")].map((t) => [...t.querySelectorAll(".online-member > span:has(small)")].map((s) => s.firstChild.textContent)));
const sees = (p, a, b) => until(p, ([a, b]) => [a, b].every((names, i) => { const got = [...(document.querySelectorAll(".online-team")[i]?.querySelectorAll(".online-member > span:has(small)") ?? [])].map((s) => s.firstChild.textContent); return got.length === names.length && names.every((n) => got.includes(n)); }), [a, b]).catch(async () => assert.deepEqual(await lobby(p), [a, b], `${p.name}'s lobby`));
const alert = async (p, re, ms = 40_000) => { const e = p.page.getByRole("alert").filter({ hasText: re }).first(); await e.waitFor({ timeout: ms }); return e; };

class Game {
  relay = new Relay(); players = []; errors = [];
  constructor(browser) { this.browser = browser; }
  async player(name, view = {}) {
    const ctx = await this.browser.newContext({ viewport: { width: 1024, height: 640 }, permissions: ["microphone"], ...view });
    await ctx.addInitScript(INIT);
    await this.relay.attach(ctx, name);
    const page = await ctx.newPage(), p = { name, page, ctx };
    page.on("pageerror", (e) => this.errors.push(`${name}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/favicon|WebSocket connection/.test(`${m.text()} ${m.location().url}`)) this.errors.push(`${name}: ${m.text().slice(0, 250)}`); });
    page.on("dialog", (d) => d.accept().catch(() => {}));
    await page.goto(`${BASE}/how-to-play`);
    await page.evaluate((n) => {
      localStorage.setItem("tokkor:v1:profile", JSON.stringify({ name: n, hero: "rider", difficulty: "normal", mode: "standard" }));
      localStorage.setItem("tokkor:v1:settings", JSON.stringify({ preset: "low", volume: 0 }));
    }, name);
    this.players.push(p);
    return p;
  }
  /** The first player opens a party from the menu; the others join it by code from theirs. */
  async party(names) {
    const ps = await Promise.all(names.map((n) => this.player(n)));
    await ps[0].page.goto(BASE); await ps[0].page.getByRole("link", { name: "With friends" }).click();
    if (this.query) await ps[0].page.goto(`${BASE}/online${this.query}`);
    await button(ps[0], "Create a party").click();
    this.code = (await ps[0].page.locator(".online-code b").textContent({ timeout: 30_000 })).trim();
    for (const p of ps.slice(1)) await this.join(p); // in order, so teams are known: the first three are Team A
    return ps;
  }
  async join(p, code = this.code) {
    await p.page.goto(`${BASE}/online`);
    for (let i = 0; i < 20 && !(await button(p, "Join").isEnabled()); i++) { // typed before the page is live, it's lost: type again
      await p.page.getByLabel("Party code").fill(""); await p.page.getByLabel("Party code").fill(code.toLowerCase());
      await p.page.waitForTimeout(250);
    }
    await button(p, "Join").click();
    await p.page.locator(".online-member.me").waitFor({ timeout: 40_000 });
  }
  /** Everyone readies, the host starts, everyone locks in, and the match is up on every screen. */
  async match(ps, map) {
    for (const p of ps) await button(p, "Ready").click();
    const name = MAPS[map];
    await ps[0].page.getByRole("radio", { name }).click();
    for (const p of ps.slice(1)) await p.page.locator(".online-map", { hasText: name }).waitFor({ timeout: 5_000 }); // friends see the host's choice
    if (SHOTS) await ps[1].page.screenshot({ path: `${SHOTS}/lobby-guest.png` });
    await button(ps[0], "Start hero select").click();
    for (const p of ps) { await p.page.locator(".sel-lock").waitFor({ timeout: 15_000 }); await p.page.locator(".sel-lock").click(); }
    const last = ps.at(-1).page; await last.locator(".count", { hasText: "3" }).waitFor({ timeout: 10_000 }); // everyone is in: three, two, one
    if (SHOTS) { await last.waitForTimeout(350); await last.screenshot({ path: `${SHOTS}/lobby-count.png` }); }
    await this.inMatch(ps, map);
  }
  async inMatch(ps, map) {
    await Promise.all(ps.map(async (p) => {
      await p.page.waitForURL(/\/play\?online=/, { timeout: 30_000 });
      await until(p, () => window.__bl?.m && window.__bl.opts.online && !window.__bl.opts.online.closed, null, 120_000);
      await p.page.getByText("Click to play").waitFor({ timeout: 60_000 });
      await p.page.mouse.click(512, 320);
      p.id = await p.page.evaluate(() => window.__bl.local);
    }));
    const at = await Promise.all(ps.map((p) => p.page.evaluate(() => ({ mid: new URLSearchParams(location.search).get("online"), map: window.__bl.m.map.id, url: new URLSearchParams(location.search).get("map") }))));
    for (const x of at) assert.deepEqual(x, { mid: at[0].mid, map, url: map }, "everyone is in the same match on the same map");
  }
  async close() { await Promise.all(this.players.map((p) => p.ctx.close().catch(() => {}))); }
}
/** What a player's screen says about the match (names, teams and heroes by id). */
const roster = (p) => p.page.evaluate(() => window.__bl.m.players.map((x) => [x.id, x.name, x.team, x.hero, x.bot]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
const see = (p, id) => p.page.evaluate((id) => { const x = window.__bl.m.players.find((q) => q.id === id); return { x: x.pos.x, z: x.pos.z, hp: x.hp, alive: x.alive, kills: x.kills }; }, id);
const phase = (p, ph) => until(p, (ph) => window.__bl.m.phase === ph, ph, 20_000);

const shot = (p, name) => SHOTS && p.page.screenshot({ path: `${SHOTS}/${name}.png` });

// ---------- scenarios ----------
// loopback, with the microphone permission below (without it a page only offers its default route): otherwise a VPN on
// this machine carries, and slows, even the traffic between two local browsers
const browser = await chromium.launch({ ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}), args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", "--allow-loopback-in-peer-connection"] });
let failed = 0, ran = 0;
async function scenario(name, fn) {
  if (ONLY.length && !ONLY.some((o) => name.includes(o))) return;
  const g = new Game(browser), t0 = Date.now(); let why = "";
  try { await fn(g); assert.deepEqual([...new Set(g.errors)].slice(0, 4), [], "no page errors"); }
  catch (e) { why = String(e?.message ?? e).split("\n").slice(0, 8).join("\n     "); if (SHOTS) for (const p of g.players) await p.page.screenshot({ path: `${SHOTS}/fail-${name.slice(0, 20).replace(/\W+/g, "-")}-${p.name}.png` }).catch(() => {}); }
  await g.close(); ran++; if (why) failed++;
  console.log(`${why ? "FAIL" : "PASS"}  ${name}  (${((Date.now() - t0) / 1000).toFixed(1)} s)${why ? `\n     ${why}` : ""}`);
}

await scenario("lobby: six friends join, a seventh is told it's full, teams and ready work, leaving frees the seat", async (g) => {
  const ps = await g.party(["Ana", "Ben", "Cy", "Dee", "Eli", "Fay"]), [a, b, , d] = ps;
  for (const p of ps) await sees(p, ["Ana", "Ben", "Cy"], ["Dee", "Eli", "Fay"]);
  const late = await g.player("Gus");
  await late.page.goto(`${BASE}/online?code=${g.code}&join=1`);
  await alert(late, /party is full/);
  await button(d, "Leave party").click();
  for (const p of [a, b]) await sees(p, ["Ana", "Ben", "Cy"], ["Eli", "Fay"]);
  await button(b, "Switch here").click();
  for (const p of [a, b]) await sees(p, ["Ana", "Cy"], ["Ben", "Eli", "Fay"]);
  assert.equal(await button(a, "Switch here").count(), 0, "Team B is full: no switch");
  assert.equal(await button(b, "Start hero select").count(), 0, "only the host can start");
  const left = ps.filter((p) => p !== d);
  for (const p of left.slice(1)) await button(p, "Ready").click();
  assert.ok(await button(a, "Start hero select").isDisabled(), "the host isn't ready yet");
  await button(a, "Ready").click();
  await until(a, () => [...document.querySelectorAll("button")].some((x) => x.textContent === "Start hero select" && !x.disabled));
  await button(b, "Not ready").click();
  await until(a, () => [...document.querySelectorAll("button")].some((x) => x.textContent === "Start hero select" && x.disabled));
  if (SHOTS) await a.page.screenshot({ path: `${SHOTS}/lobby.png` });
});

await scenario("joining: a lost first message is retried, a wrong code says so", async (g) => {
  let from = 0, lost = 0; // the friend's relays swallow everything for their first 9 s (the library then waits a minute)
  g.relay.lose = (name) => name === "Ben" && Date.now() - (from ||= Date.now()) < 9_000 && !!++lost;
  const [a, b] = await g.party(["Ana", "Ben"]);
  assert.ok(lost > 0, "messages were lost");
  await sees(a, ["Ana", "Ben"], []); await sees(b, ["Ana", "Ben"], []);
  const c = await g.player("Cy");
  await c.page.goto(`${BASE}/online?code=ZZZZZZ&join=1`);
  await alert(c, /No open party with that code/);
});

await scenario("hero select: a teammate's locked hero is taken, a latecomer is turned away, the host leaving tells everyone", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  for (const p of [a, b]) await button(p, "Ready").click();
  await button(a, "Start hero select").click();
  for (const p of [a, b]) await p.page.locator(".sel-lock").waitFor();
  await a.page.locator(".sel-tile").nth(3).click();
  await a.page.locator(".sel-lock").click();
  await b.page.waitForTimeout(500);
  await b.page.locator(".sel-tile").nth(3).click(); // only opens it to look at
  const late = await g.player("Cy");
  await late.page.goto(`${BASE}/online?code=${g.code}&join=1`);
  await alert(late, /already picking heroes or playing/);
  if (SHOTS) await b.page.screenshot({ path: `${SHOTS}/select.png` });
  await a.page.goto("about:blank"); // the host closes the tab
  await alert(b, /host's page closed/i, 5_000); // they may be reloading it: wait for them
  await alert(b, /couldn't reach the host again/i, 90_000);
  await b.page.getByRole("button", { name: "Create a party" }).waitFor({ timeout: 5_000 }); // and can start over
});

await scenario("invite: a friend on a phone opens the link, says who they are once, and plays with touch controls", async (g) => {
  const [a] = await g.party(["Ana"]);
  await a.page.evaluate(() => { navigator.clipboard.writeText = async (s) => { window.__copied = s; }; });
  await button(a, "Copy invite link").click();
  const link = await a.page.evaluate(() => window.__copied);
  assert.match(link, new RegExp(`/online\\?code=${g.code}&join=1&from=Ana$`));
  const b = await g.player("Player", { ...devices["Pixel 7"], viewport: { width: 839, height: 380 } }); // nobody has named this browser yet
  await b.page.addInitScript(() => { delete Element.prototype.requestFullscreen; });
  await b.page.goto(link);
  await b.page.locator(".intro-tap").tap();
  await b.page.getByText("Ana invited you").waitFor();
  assert.ok(await button(b, "Join").isDisabled(), "a name first");
  await b.page.getByLabel("Your name").fill("Ben");
  await button(b, "Join").tap();
  await b.page.locator(".online-member.me").waitFor({ timeout: 40_000 });
  for (const p of [a, b]) await sees(p, ["Ana", "Ben"], []);
  await b.page.reload(); // they come back in by themselves
  await b.page.locator(".intro-tap").tap({ timeout: 3_000 }).catch(() => {});
  await b.page.locator(".online-member.me").waitFor({ timeout: 15_000 });
  for (const p of [a, b]) await sees(p, ["Ana", "Ben"], []);
  for (const p of [a, b]) await button(p, "Ready").click();
  await button(a, "Start hero select").click();
  await b.page.locator(".sel-lock").waitFor();
  for (const p of [a, b]) await p.page.locator(".sel-lock").click();
  await b.page.getByText("Tap to play").waitFor({ timeout: 90_000 });
  await b.page.touchscreen.tap(420, 60);
  await b.page.locator(".tc").waitFor();
  assert.deepEqual(await b.page.evaluate(() => window.__bl.m.players.filter((q) => !q.bot).map((q) => q.name).sort()), ["Ana", "Ben"]);
});

await scenario("reload: a friend who reloads in the lobby, in hero select or in the match keeps their seat", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  const pid = () => b.page.evaluate(() => JSON.parse(sessionStorage.getItem("tokkor:seat")).key);
  await b.page.reload();
  await b.page.locator(".online-member.me").waitFor({ timeout: 15_000 });
  await sees(a, ["Ana", "Ben"], []);
  for (const p of [a, b]) await button(p, "Ready").click();
  await button(a, "Start hero select").click();
  for (const p of [a, b]) await p.page.locator(".sel-lock").waitFor({ timeout: 15_000 });
  const key = await pid();
  await b.page.reload();
  await b.page.locator(".sel-lock").waitFor({ timeout: 15_000 });
  for (const p of [b, a]) await p.page.locator(".sel-lock").click();
  await b.page.waitForURL(/\/play\?online=/, { timeout: 30_000 });
  const map = new URL(b.page.url()).searchParams.get("map");
  await g.inMatch([a, b], map);
  await host(a, { still: true });
  const id = b.id, t0 = Date.now();
  await b.page.reload();
  await until(a, (id) => window.__bl.m.players.find((x) => x.id === id).bot, id); // a bot meanwhile
  await g.inMatch([b], map);
  console.log(`     back in the match ${((Date.now() - t0) / 1000).toFixed(1)} s after the reload`);
  assert.equal(b.id, id, "the same player"); assert.equal(await pid(), key, "the same seat");
  assert.equal(await a.page.evaluate((id) => window.__bl.m.players.find((x) => x.id === id).bot, id), false, "and the bot is gone");
  await host(a, { score: [4, 4], phaseT: 0.05 }); await a.page.waitForTimeout(500); await host(a, { phaseT: 0.05 });
  for (const p of [a, b]) await until(p, () => window.__bl.m.over, null, 40_000);
  await b.page.reload(); // on the result: the match is over, so back to the lobby
  await b.page.locator(".online-member.me").waitFor({ timeout: 20_000 });
});

await scenario("connection: one that breaks mends itself, in the lobby and in the match", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  const cut = () => a.page.evaluate(() => { for (const c of window.__pcs.splice(0)) c.close(); });
  await cut();
  await b.page.getByText("Connection lost").waitFor({ timeout: 10_000 });
  await b.page.getByText("Connection lost").waitFor({ state: "detached", timeout: 30_000 });
  await sees(a, ["Ana", "Ben"], []);
  await g.match([a, b], "kiln");
  await host(a, { still: true });
  const id = b.id, t0 = Date.now();
  await cut();
  await alert(b, /Connection lost/, 10_000);
  if (SHOTS) await b.page.screenshot({ path: `${SHOTS}/lost.png` });
  await b.page.getByRole("alert").filter({ hasText: "Connection lost" }).waitFor({ state: "detached", timeout: 40_000 });
  await b.page.getByText("Click to play").waitFor({ timeout: 40_000 });
  console.log(`     mended in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await b.page.mouse.click(512, 320);
  assert.equal(await b.page.evaluate(() => window.__bl.local), id, "the same player");
  const from = await see(b, id);
  await host(a, { phaseT: 0.05 }); await phase(b, "combat");
  await b.page.keyboard.down("KeyW"); await b.page.waitForTimeout(1000); await b.page.keyboard.up("KeyW"); await b.page.waitForTimeout(700);
  const to = await see(a, id);
  assert.ok(Math.hypot(to.x - from.x, to.z - from.z) > 1.5, "the host sees Ben walk again");
});

await scenario("loading: the match waits for a friend who is still downloading", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  let open; const gate = new Promise((r) => { open = r; });
  await b.page.route(/\/maps\/|\/assets(-glb)?\/|\/textures\//, async (r) => { await gate; await r.continue(); });
  await b.page.waitForTimeout(3_000); await b.page.evaluate(() => caches.delete("tokkor-files"));
  await b.page.reload({ waitUntil: "commit" }); await b.page.locator(".online-member.me").waitFor({ timeout: 15_000 }); // nothing downloaded yet
  for (const p of [a, b]) await button(p, "Ready").click();
  await button(a, "Start hero select").click();
  for (const p of [a, b]) { await p.page.locator(".sel-lock").waitFor({ timeout: 15_000 }); await p.page.locator(".sel-lock").click(); }
  await a.page.getByText("Click to play").waitFor({ timeout: 120_000 }); await a.page.mouse.click(512, 320);
  await a.page.getByText("Waiting for Ben to load").waitFor({ timeout: 5_000 });
  await a.page.waitForTimeout(3_000);
  if (SHOTS) await a.page.screenshot({ path: `${SHOTS}/waiting.png` });
  const clock = () => a.page.evaluate(() => window.__bl.m.phaseTotal - window.__bl.m.phaseT);
  assert.ok(await clock() < 0.3, `the clock stands still (${await clock()} s gone)`);
  open();
  await b.page.getByText("Click to play").waitFor({ timeout: 60_000 });
  await until(a, () => window.__bl.m.phaseTotal - window.__bl.m.phaseT > 1);
  assert.equal(await a.page.getByText("Waiting for Ben").count(), 0);
});

await scenario("small things: the code fits its box, a link has a picture, a wrong code fails soon", async (g) => {
  const a = await g.player("Ana");
  for (const [w, h] of [[1280, 720], [900, 700], [390, 800], [740, 360]]) {
    const path = "/online"; await a.page.setViewportSize({ width: w, height: h }); await a.page.goto(BASE + path); await a.page.waitForTimeout(1200); // the menu fades in
    const box = a.page.getByLabel("Party code"); await box.fill("WWWWWW");
    if (SHOTS) await a.page.screenshot({ path: `${SHOTS}/code-${w}.png` });
    const s = await box.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    assert.ok(s[0] <= s[1], `the code fits at ${w} px on ${path}: ${s}`);
  }
  const og = await a.page.locator('meta[property="og:image"]').getAttribute("content");
  assert.equal((await a.page.request.get(BASE + new URL(og).pathname)).status(), 200);
  assert.match(og, /party\.jpg/);
  const t0 = Date.now();
  await a.page.goto(`${BASE}/online?code=ZZZZZZ&join=1`);
  await alert(a, /No open party with that code/);
  const s = (Date.now() - t0) / 1000; console.log(`     wrong code: ${s.toFixed(1)} s`);
  assert.ok(s < 18, `${s} s`);
});

await scenario("blocked: two networks that can't reach each other say so, and looking can be stopped", async (g) => {
  const [a] = await g.party(["Ana"]);
  const b = await g.player("Ben");
  await b.page.addInitScript(() => { const R = window.RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(c) { super({ ...c, iceTransportPolicy: "relay" }); } }; }); // direct ways closed, and no relay
  await b.page.goto(`${BASE}/online?code=${g.code}&join=1`);
  await b.page.getByText("Found them. Connecting").waitFor({ timeout: 12_000 });
  await alert(b, /your networks won't connect/);
  await sees(a, ["Ana"], []);
  await b.page.getByLabel("Party code").fill("ZZZZZZ");
  await button(b, "Join").click();
  await button(b, "Cancel").click();
  await button(b, "Create a party").waitFor({ timeout: 5_000 });
});

await scenario("duel result: the Together button opens a party, and its start takes both to hero select", async (g) => {
  const a = await g.player("Ana"), b = await g.player("Ben");
  await a.page.goto(`${BASE}/play?duel=1&hero=mama&m=uttara&s=9&d=easy`);
  await a.page.getByText("Click to play").waitFor({ timeout: 120_000 });
  await a.page.mouse.click(512, 300);
  const end = async () => { await until(a, () => window.__bl.m.clock < 75); await a.page.evaluate(() => { window.__bl.m.clock = 0.05; }); await a.page.locator(".rs[data-end]").waitFor({ timeout: 30_000 }); };
  await end();
  await a.page.getByRole("button", { name: /^Together/ }).click();
  g.code = (await a.page.locator(".online-code b").textContent({ timeout: 30_000 })).trim();
  await g.join(b);
  await sees(a, ["Ana", "Ben"], []);
  if (SHOTS) await a.page.screenshot({ path: `${SHOTS}/duel-party.png` });
  await sees(a, ["Ana", "Ben"], []);
  for (const p of [b, a]) await button(p, "Ready").click();
  await button(a, "Start hero select").click();
  for (const p of [a, b]) await p.page.locator(".sel-lock").waitFor({ timeout: 15_000 });
  assert.match(a.page.url(), /\/online/);
});

for (const map of ["gulshan2", "mirpur", "uttara"]) await scenario(`match on ${map}: friends move, duel, drop to a bot, finish, and play again`, async (g) => {
  const [a, b, c] = await g.party(["Ana", "Ben", "Cy"]); // Ana (host) and Ben on A; Cy moves to B
  await button(c, "Switch here").click();
  await sees(a, ["Ana", "Ben"], ["Cy"]);
  const ps = [a, b, c];
  await g.match(ps, map);
  const rs = await Promise.all(ps.map(roster));
  assert.deepEqual(rs[1], rs[0]); assert.deepEqual(rs[2], rs[0], "the same line-up on every screen");
  assert.deepEqual(rs[0].filter((x) => !x[4]).map((x) => `${x[1]} ${x[2]}`).sort(), ["Ana 0", "Ben 0", "Cy 1"]);
  assert.equal(rs[0].length, 6, "bots fill the empty seats");
  await host(a, { still: true, phaseT: 0.05 });
  for (const p of ps) await phase(p, "combat");

  // a friend walks with the real W key: the others see them where they see themselves
  const from = await see(b, b.id);
  await b.page.keyboard.down("KeyW"); await b.page.waitForTimeout(1200); await b.page.keyboard.up("KeyW");
  await b.page.waitForTimeout(600);
  const to = await see(b, b.id);
  assert.ok(Math.hypot(to.x - from.x, to.z - from.z) > 2, `Ben walked ${Math.hypot(to.x - from.x, to.z - from.z).toFixed(1)} m`);
  for (const p of [a, c]) {
    const t0 = Date.now(), off = async () => { const s = await see(p, b.id); return Math.hypot(s.x - to.x, s.z - to.z); };
    let d = await off(); const trace = [d.toFixed(1)];
    while (d > 0.5 && Date.now() - t0 < 4_000) { await p.page.waitForTimeout(250); d = await off(); trace.push(d.toFixed(1)); }
    const net = await b.page.evaluate(() => { const c = window.__bl.opts.online.core; return `rtt ${Math.round(c.rtt * 1000)} ms`; });
    if (process.env.PARTY_TRACE) console.log(p.name, "sees Ben off by", trace.join(" "), net);
    assert.ok(d < 0.5, `${p.name} still sees Ben ${d.toFixed(2)} m off after ${Date.now() - t0} ms (${net})`);
  }

  // a duel: Cy (guest) and Ben face each other 8 m apart on site A; Cy shoots with the real mouse button
  const duel = await a.page.evaluate(() => {
    const m = window.__bl.m.map, C = m.size.x / m.w, open = (r, c) => ".ab".includes(m.rows[r]?.[c] ?? "#"), s = m.sites.A;
    for (let r = Math.floor(s.z0 / C); r < s.z1 / C; r++) for (let c0 = Math.floor(s.x0 / C) - 2; c0 < s.x1 / C; c0++)
      if ([0, 1, 2, 3, 4, 5].every((i) => [-1, 0, 1].every((k) => open(r + k, c0 + i)))) return { z: (r + 0.5) * C, x0: (c0 + 0.5) * C, x1: (c0 + 4.5) * C };
    return null;
  });
  assert.ok(duel, "an open 8 m lane on site A");
  // which yaw looks along +x: ask the game itself (forward for yaw 0 is found by where W went)
  const face = await b.page.evaluate(([f, t]) => { const y = window.__bl.me.yaw, went = Math.atan2(t.x - f.x, t.z - f.z); return y - went; }, [from, to]);
  await host(a, { place: { [c.id]: { x: duel.x0, z: duel.z, yaw: 0 }, [b.id]: { x: duel.x1, z: duel.z, yaw: 0 } } });
  await until(c, ([x, z]) => Math.hypot(window.__bl.me.pos.x - x, window.__bl.me.pos.z - z) < 0.3, [duel.x0, duel.z]);
  await c.page.waitForTimeout(600);
  const aim = await c.page.evaluate(([id, k]) => {
    const G = window.__bl, me = G.me, t = G.m.players.find((p) => p.id === id), dx = t.pos.x - me.pos.x, dz = t.pos.z - me.pos.z;
    G.controls.yaw = Math.atan2(dx, dz) + k; G.controls.pitch = -0.06; return Math.hypot(dx, dz);
  }, [b.id, face]);
  assert.ok(aim > 6 && aim < 10, `Cy sees Ben ${aim.toFixed(1)} m away`);
  const before = (await see(c, c.id)).kills;
  for (let i = 0; i < 40 && (await see(c, b.id)).alive; i++) { await c.page.mouse.down(); await c.page.waitForTimeout(80); await c.page.mouse.up(); await c.page.waitForTimeout(220); }
  for (const p of ps) { await until(p, (id) => !window.__bl.m.players.find((x) => x.id === id).alive, b.id, 5_000).catch(() => assert.fail(`${p.name} never saw Ben go down (hp ${p === c ? "?" : ""})`)); assert.equal((await see(p, c.id)).kills, before + 1, `${p.name} sees Cy's kill`); }
  if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/${map}-duel.png` });

  // Ben leaves from the pause menu: a bot takes the seat, the others play on
  await b.page.keyboard.press("Escape"); await b.page.evaluate(() => document.exitPointerLock());
  await button(b, "Quit match").click(); await b.page.getByRole("link", { name: "Quit match" }).click();
  await b.page.waitForURL(`${BASE}/`);
  for (const p of [a, c]) await until(p, (id) => window.__bl.m.players.find((x) => x.id === id).bot === true, b.id).catch(() => assert.fail(`${p.name}: no bot took Ben's seat`));

  // match point: the next round ends it; both see the same result and go back to the party
  await host(a, { score: [4, 4], phaseT: 0.05 }); // the round clock runs out: the defenders win
  for (const p of [a, c]) await until(p, () => window.__bl.m.over, null, 40_000);
  const res = await Promise.all([a, c].map((p) => p.page.evaluate(() => ({ score: [...window.__bl.m.score], winner: window.__bl.m.result?.winner }))));
  assert.deepEqual(res[0], res[1], "the same result on both screens");
  // each side sees its own end: one wins, one loses, each with its own team lined up; then the same table for both
  const ends = await Promise.all([a, c].map(async (p) => {
    await p.page.locator(".lu-next").waitFor({ timeout: 20_000 });
    await p.page.waitForTimeout(1200); await shot(p, `${map}-end-${p.name}`);
    const end = await p.page.evaluate(() => ({ won: document.querySelector(".lu").classList.contains("win"), lost: document.querySelector(".lu").classList.contains("loss"), names: [...document.querySelectorAll(".lu-name")].map((x) => x.textContent).sort(), team: window.__bl.m.players.filter((x) => x.team === window.__bl.me.team).map((x) => x.name).sort() }));
    await p.page.locator(".lu-next").click();
    await p.page.waitForTimeout(700); await shot(p, `${map}-table-${p.name}`);
    return { ...end, rows: await p.page.evaluate(() => [...document.querySelectorAll(".pn-all tbody tr")].map((r) => [r.querySelector(".nm b").firstChild.textContent, ...[...r.querySelectorAll("td")].slice(3).map((x) => x.textContent)].join(" "))) };
  }));
  assert.ok(ends.every((e) => e.won !== e.lost) && ends[0].won !== ends[1].won, "one side sees a win, the other a loss");
  for (const e of ends) assert.deepEqual(e.names, e.team, "your own team in the row");
  assert.equal(ends[0].rows.length, 6); assert.deepEqual(ends[0].rows, ends[1].rows, "the same table on both screens");
  for (const p of [a, c]) await p.page.getByRole("link", { name: "Back to the party" }).click({ timeout: 30_000 });
  for (const p of [a, c]) await sees(p, ["Ana"], ["Cy"]);
  await g.join(b); // Ben comes back with the same code
  for (const p of ps) await sees(p, ["Ana", "Ben"], ["Cy"]);
  await g.match(ps, map); // and they play another
});

await scenario("host closes the tab mid-match: guests are told at once", async (g) => {
  const [a, b, c] = await g.party(["Ana", "Ben", "Cy"]);
  await g.match([a, b, c], "kiln");
  await a.page.goto("about:blank");
  for (const p of [b, c]) await alert(p, /host's page closed/i, 5_000);
  await shot(b, "host-closed");
});

await scenario("host leaves mid-match: guests are told and can get out", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  await g.match([a, b], "kiln");
  await a.page.evaluate(() => document.exitPointerLock());
  await button(a, "Quit match").click(); await shot(a, "host-quit"); await a.page.getByRole("link", { name: "Close the party" }).click();
  const box = await alert(b, /host left/i, 15_000);
  if (SHOTS) await b.page.screenshot({ path: `${SHOTS}/host-left.png` });
  assert.ok(await b.page.locator(".quit-x a").isVisible(), "or out to the menu");
  await box.getByRole("link", { name: "Play online" }).click();
  await b.page.getByRole("button", { name: "Create a party" }).click(); // starts a party of their own
  await b.page.locator(".online-member.me").waitFor();
  await a.page.getByRole("link", { name: "With friends" }).click(); await button(a, "Create a party").click(); // the host can too, and isn't pulled back into the old match
  await a.page.locator(".online-member.me").waitFor();
});

/** A party ready to fight over a slow line (75 ± 15 ms each way), nobody but the friends moving. */
async function slowMatch(g, names) {
  const ps = await g.party(names), [a] = ps;
  await g.match(ps, "kiln");
  await host(a, { still: true, phaseT: 0.05 });
  for (const p of ps) await phase(p, "combat");
  return ps;
}

await scenario("charge: a friend is told they have it, drops it with G, another takes it with F and plants on a slow line without a hitch", async (g) => {
  g.query = "?netsim=75,15";
  const [a, b] = await slowMatch(g, ["Ana", "Ben"]);
  const site = await a.page.evaluate(() => { // a spot on site A with room around it
    const { rows, size, w } = window.__bl.m.map, cell = size.x / w, at = (r, c) => rows[r]?.[c] === "a";
    for (let r = 1; r < rows.length; r++) for (let c = 1; c < rows[r].length; c++) if ([0, 1, 2].every((i) => [0, 1, 2].every((j) => at(r + i, c + j)))) return { x: (c + 1.5) * cell, z: (r + 1.5) * cell };
  });
  await host(a, { charge: a.id });
  await a.page.locator(".have", { hasText: "You have the Charge" }).waitFor({ timeout: 5_000 });
  await a.page.locator(".stack .gun.chg").waitFor(); await shot(a, "charge-mine");
  await host(a, { place: { [a.id]: { ...site, yaw: 0 }, [b.id]: { x: site.x + 1.5, z: site.z, yaw: 0 } } });
  await a.page.keyboard.press("KeyG");
  await until(b, () => window.__bl.m.charge.state === "dropped");
  assert.equal(await a.page.locator(".stack .gun.chg").count(), 0, "it's out of the carrier's hands");
  await host(a, { place: { [b.id]: { ...site, yaw: 0 } } });
  await b.page.locator(".act", { hasText: "Take the Charge" }).waitFor({ timeout: 5_000 }); await shot(b, "charge-take");
  await b.page.keyboard.press("KeyF");
  await b.page.locator(".stack .gun.chg").waitFor({ timeout: 5_000 });
  const prompt = b.page.locator(".act", { hasText: "Press and hold F" });
  await prompt.waitFor({ timeout: 5_000 }); await shot(b, "charge-plant");
  await b.page.evaluate(() => { const l = window.__acting = []; setInterval(() => l.push(window.__bl.m.players.find((p) => p.id === window.__bl.local).acting), 16); });
  const t0 = Date.now();
  await b.page.keyboard.down("KeyF"); await b.page.waitForTimeout(1500); await shot(b, "charge-planting");
  await until(b, () => window.__bl.m.charge.state === "planted", null, 10_000);
  const took = (Date.now() - t0) / 1000, l = await b.page.evaluate(() => window.__acting);
  await b.page.keyboard.up("KeyF");
  const stops = l.slice(l.indexOf(true), l.lastIndexOf(true)).filter((x) => !x).length;
  console.log(`     planted in ${took.toFixed(1)} s, ping ${await b.page.locator(".net-ping").innerText()}`);
  assert.equal(stops, 0, "planting never stops and starts again");
  const fast = await b.page.evaluate(async () => { let n = 0; for (const c of window.__pcs) for (const r of (await c.getStats()).values()) if (r.type === "data-channel" && r.label === "fast") n += r.messagesSent; return n; });
  assert.ok(fast > 100, `commands go over the line that never waits (${fast})`);
  await shot(b, "charge-planted");
});

await scenario("host again: a host who opens the party's own link is its host, in the lobby and after a match", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]), link = `${BASE}/online?code=${g.code}&join=1&from=Ana`;
  const same = async () => {
    for (const p of [a, b]) await sees(p, ["Ana", "Ben"], []);
    await button(a, "Ready").waitFor();
    assert.equal(await a.page.locator(".online-code b").innerText(), g.code, "the same code");
    assert.equal(await a.page.locator(".party-modes button:not(:disabled)").count(), 4, "Ana runs it");
  };
  await a.page.goto(link); await a.page.locator(".online-member.me").waitFor({ timeout: 30_000 }); await same();
  await a.page.goto("about:blank"); await b.page.waitForTimeout(1500); await shot(b, "host-away"); // closed, then the link again
  await a.page.goto(link); await a.page.locator(".online-member.me").waitFor({ timeout: 30_000 }); await same();
  await g.match([a, b], "kiln");
  await a.page.goto(link); await a.page.locator(".online-member.me").waitFor({ timeout: 30_000 }); // mid-match: the match is gone, the party isn't
  await b.page.getByRole("link", { name: /party/i }).first().click().catch(() => {});
  await b.page.locator(".online-member.me").waitFor({ timeout: 40_000 }); await same();
  await g.match([a, b], "kiln"); // and it plays
});

await scenario("match types: the host picks Team Deathmatch, everyone sees it, a kill scores for the team", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  await button(b, "Switch").click().catch(() => b.page.getByRole("button", { name: /Switch/ }).first().click());
  await a.page.getByRole("radio", { name: /Team Deathmatch/ }).click();
  await b.page.locator(".party-modes button", { hasText: "Team Deathmatch" }).waitFor({ timeout: 5_000 }); await shot(a, "modes-host"); await shot(b, "modes-guest");
  await g.match([a, b], "kiln");
  for (const p of [a, b]) assert.equal(await p.page.evaluate(() => window.__bl.m.mode), "teamdm");
  // a friend with the knife out buys a gun: it's in their hand, and stays there
  await b.page.keyboard.press("Digit3"); await until(b, () => window.__bl.me.slot === "knife");
  const gun = await b.page.evaluate(() => { const g = window.__bl, id = g.me.primary === "lancer" ? "ranger" : "lancer"; g.buy(id); return id; });
  await until(b, (id) => window.__bl.me.primary === id && window.__bl.me.slot === "primary", gun, 3_000); await b.page.waitForTimeout(700);
  assert.deepEqual(await b.page.evaluate(() => [window.__bl.me.primary, window.__bl.me.slot]), [gun, "primary"], "the bought gun stays in hand");
  await a.page.waitForTimeout(1500); await shot(b, "teamdm");
  await until(b, () => window.__bl.m.score[0] + window.__bl.m.score[1] > 0, null, 90_000); // the bots see to it
  await shot(a, "teamdm-score");
});

await scenario("host ends the match: the party stays, everyone is back in its lobby and can play again", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  await g.match([a, b], "kiln");
  await a.page.evaluate(() => document.exitPointerLock());
  await button(a, "Quit match").click(); await a.page.getByText("End match, keep the party").click();
  await a.page.locator(".online-member.me").waitFor({ timeout: 20_000 });
  await b.page.getByText("The match was stopped").waitFor({ timeout: 5_000 }); await shot(b, "match-stopped");
  await b.page.getByRole("link", { name: /party/i }).first().click();
  await b.page.locator(".online-member.me").waitFor({ timeout: 20_000 });
  for (const p of [a, b]) await sees(p, ["Ana", "Ben"], []);
  await g.match([a, b], "kiln");
});

await scenario("last team standing: no Charge, no respawn, visible at the end, and the round goes to the team that is left", async (g) => {
  const [a, b] = await g.party(["Ana", "Ben"]);
  await b.page.getByRole("button", { name: /Switch/ }).first().click();
  await a.page.getByRole("radio", { name: /Last Team Standing/ }).click();
  await b.page.locator(".party-modes button", { hasText: "Last Team Standing" }).waitFor({ timeout: 5_000 }); await shot(a, "elim-lobby");
  await g.match([a, b], "mirpur");
  assert.equal(await a.page.evaluate(() => window.__bl.m.charge.carrier), null, "nobody has a Charge");
  await a.page.waitForTimeout(700); await shot(a, "elim-buy");
  await host(a, { still: true, phaseT: 0.05 }); for (const p of [a, b]) await phase(p, "combat");
  await b.page.waitForTimeout(1000); await shot(b, "elim-fight");
  await host(a, { phaseT: 14 });
  await b.page.getByText("Everyone is visible now").waitFor({ timeout: 5_000 }); await b.page.waitForTimeout(400); await shot(b, "elim-visible");
  await host(a, { phaseT: 0.05 });
  for (const p of [a, b]) await until(p, () => window.__bl.m.rounds.length === 1 || window.__bl.m.score[0] + window.__bl.m.score[1] === 1);
  await a.page.waitForTimeout(900); await shot(a, "elim-end");
  await until(b, () => window.__bl.m.round === 2 && window.__bl.m.phase === "buy", null, 15_000);
});

await scenario("full match: six friends, three a side, all in one match", async (g) => {
  const ps = await g.party(["Ana", "Ben", "Cy", "Dee", "Eli", "Fay"]), [a] = ps;
  await g.match(ps, "gulshan2");
  const rs = await Promise.all(ps.map(roster));
  for (const r of rs) assert.deepEqual(r, rs[0], "the same line-up on every screen");
  assert.ok(rs[0].every((x) => !x[4]), "no bots: all six seats are friends");
  await host(a, { phaseT: 0.05 });
  for (const p of ps) await phase(p, "combat");
  await Promise.all(ps.map((p) => p.page.keyboard.down("KeyW"))); await a.page.waitForTimeout(1500);
  await Promise.all(ps.map((p) => p.page.keyboard.up("KeyW"))); await a.page.waitForTimeout(800);
  const own = await Promise.all(ps.map((p) => see(p, p.id)));
  for (const p of ps) for (const [i, q] of ps.entries()) { const s = await see(p, q.id), d = Math.hypot(s.x - own[i].x, s.z - own[i].z); assert.ok(d < 0.5, `${p.name} sees ${q.name} ${d.toFixed(2)} m off`); }
  if (SHOTS) await ps[1].page.screenshot({ path: `${SHOTS}/six.png` });
});

await browser.close();
console.log(`${ran - failed}/${ran} passed`);
process.exit(failed || !ran ? 1 : 0);
