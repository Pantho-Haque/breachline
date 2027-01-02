#!/usr/bin/env node
// The whole game in pictures and film: opens every page and every state a player can reach, on a computer and on a phone,
// and puts it all on one page (tour/index.html). It is also a test: each picture is checked for page errors, sideways
// scroll, the old look's colours and, in Bangla, for English that was left behind.
//   node apps/web/e2e/tour.mjs                     needs a dev server (`next dev`) at http://localhost:3200, or TOUR_URL=…
//   TOUR_ONLY="menu,phone" …                       only those parts; the page keeps what the other parts made before ("none": only rebuild the page)
//   TOUR_OUT=dir   E2E_CHROME=<path>               where it goes (default: tour/ in the repo) · which Chrome
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { Relay } from "./relay.mjs";

const BASE = (process.env.TOUR_URL ?? "http://localhost:3200").replace(/\/$/, "");
const OUT = process.env.TOUR_OUT ?? new URL("../../../tour", import.meta.url).pathname;
const ONLY = (process.env.TOUR_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean), LOAD = 150_000;
for (const d of ["shots", "videos", "data"]) mkdirSync(`${OUT}/${d}`, { recursive: true });
const browser = await chromium.launch({ ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : { channel: "chrome" }), args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", "--allow-loopback-in-peer-connection"] });

const PC = { viewport: { width: 1440, height: 810 } };
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const UPRIGHT = { ...PHONE, viewport: { width: 390, height: 844 } };
const HISTORY = Array.from({ length: 7 }, (_, i) => ({ at: 1766900000000 - i * 9e6, result: ["win", "loss", "win", "draw"][i % 4], score: [[5, 3], [2, 5], [5, 4], [4, 4]][i % 4], hero: ["mama", "rider", "ammu"][i % 3], map: ["mirpur", "gulshan2", "uttara"][i % 3], difficulty: "normal", kills: 14 - i, deaths: 6 + i, assists: 3, headshots: 4, seconds: 640 }));
const PLAYED = { stats: { matches: 28, wins: 17, losses: 9, draws: 2, kills: 412, deaths: 290, headshots: 141, shots: 5200, hits: 1710, xp: 15230, winDay: "" }, mastery: { mama: 26000, rider: 9000, ammu: 3000 }, history: HISTORY, best: { "mirpur:easy": 1425 } };

/** What a real player's browser would have: past the logo, a saved name, the mouse granted at once. */
const INIT = ({ lang, intro, save, full }) => {
  try {
    if (!intro) sessionStorage.blIntro = 1;
    localStorage.setItem("tokkor:v1:lang", lang);
    for (const [k, v] of Object.entries(save)) if (!localStorage.getItem(`tokkor:v1:${k}`)) localStorage.setItem(`tokkor:v1:${k}`, JSON.stringify(v));
  } catch { /* a blank page */ }
  if (!intro) addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.intro = "off"; });
  let locked = null; const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
  if (!full) delete Element.prototype.requestFullscreen;
};

/** Everything wrong with what is on screen now. */
const LOOK = () => {
  const out = [], bn = document.documentElement.lang === "bn", seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`scrolls sideways: ${document.documentElement.scrollWidth} on ${innerWidth}`);
  for (const e of document.querySelectorAll("button, a")) { const b = e.getBoundingClientRect(); if (b.width && seen(e) && b.right > innerWidth + 1 && b.left < innerWidth && !e.closest(".bx, .rs-strip") && e.contains(document.elementFromPoint(b.left + 3, b.top + b.height / 2))) out.push(`runs off the side: ${e.textContent.slice(0, 30)}`); }
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), left = new Set();
  for (let n; bn && (n = walk.nextNode());) { // short codes, keys, units and names stay as they are
    const t = n.data.trim();
    if (/[\u0980-\u09ff]{2}/.test(t) && parseFloat(getComputedStyle(n.parentElement).letterSpacing) > 0.4 && seen(n.parentElement)) out.push(`Bangla pulled apart: ${t.slice(0, 40)}`);
    if (/[A-Za-z]{3}/.test(t) && seen(n.parentElement) && !n.parentElement.closest('[translate="no"], script, style, kbd, pre, nextjs-portal, .nx-lang, .nx-other, .stats, .perf') && !/OpenStreetMap/.test(t) && !/^[A-Z0-9]{6}$/.test(t) && !/^(English|Esc|Tab|Shift|Ctrl|Alt|Space|MVP|ACS|K\/D(\/A)?|XP|Tokkor|(Ctrl|Shift|Alt) \([^)]+\)|Chrome|Safari|[\d,.:+−-]* ?(XP|HP|MB|fps|ms))$/i.test(t)) left.add(t.slice(0, 60));
  }
  for (const t of left) out.push(`English left: ${t}`);
  const old = new Set(); // the old look: mint accents and navy panels
  for (const e of document.querySelectorAll("body *")) {
    if (!seen(e) || e.closest("svg, canvas, nextjs-portal, .minimap, .pt, .xhair, .crosshair, .set-xh, input[type=color]") || /xh|cross/i.test(String(e.parentElement?.className))) continue;
    const s = getComputedStyle(e);
    for (const c of [e.style.color ? "" : s.color, /* a hero's own */ s.backgroundColor, e.style.color ? "" : s.borderTopColor]) {
      const m = c.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/); if (!m || (m[4] !== undefined && +m[4] < 0.25)) continue;
      const [r, g, b] = [+m[1], +m[2], +m[3]];
      if (g > 170 && g - r > 70 && g > b + 5 && c !== "rgb(123, 227, 107)") /* Ammu's own colour */ old.add(`${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]} ${c}`); // mint
      else if (b < 70 && b - r > 14 && b > g) old.add(`${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]} ${c}`); // navy
    }
  }
  for (const c of [...old].slice(0, 6)) out.push(`old colour: ${c}`);
  return out;
};

let part = null; // the one being toured: { id, title, items, errors }
async function person(who, view = PC, { lang = "bn", intro = false, save = {}, relay = null, full = false } = {}) {
  const ctx = await browser.newContext({ ...view, permissions: ["microphone"] });
  await ctx.addInitScript(INIT, { lang, intro, full, save: { profile: { name: "রাফি", hero: "mama", difficulty: "easy", mode: "standard", map: "mirpur", trained: true }, tips: { matches: 2, seen: [] }, ...save } });
  if (relay) await relay.attach(ctx, who);
  const p = await ctx.newPage(), mine = part;
  p.on("pageerror", (e) => mine.errors.push(`${who}: ${e.message.slice(0, 200)}`));
  p.on("console", (m) => { if (m.type() === "error" && !/favicon|WebSocket connection|404 \(Not Found\)|Download the React/.test(m.text())) mine.errors.push(`${who}: ${m.text().slice(0, 200)}`); });
  p.on("dialog", (d) => d.accept().catch(() => {}));
  return p;
}
/** One picture, checked. `say`: what it shows. */
async function snap(p, name, say, { wait = 900, whole = false } = {}) {
  await p.waitForTimeout(wait);
  const file = `${part.id}-${String(part.items.length + 1).padStart(2, "0")}-${name}.jpg`, wrong = await p.evaluate(LOOK).catch((e) => [`not checked: ${e.message.slice(0, 80)}`]);
  await p.screenshot({ path: `${OUT}/shots/${file}`, type: "jpeg", quality: 84, fullPage: whole });
  part.items.push({ kind: "shot", src: `shots/${file}`, say, wrong, ...p.viewportSize() });
}
/** Films what the page draws while `act` runs. */
async function film(p, name, say, act) {
  const dir = `${OUT}/videos/.${name}`, cdp = await p.context().newCDPSession(p), at = []; let over = false;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => { if (over) return; writeFileSync(`${dir}/${String(at.length).padStart(5, "0")}.jpg`, Buffer.from(data, "base64")); at.push(metadata.timestamp); void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: 1280, maxHeight: 720 });
  try { await act(); } finally { over = true; await cdp.send("Page.stopScreencast").catch(() => {}); }
  writeFileSync(`${dir}/list.txt`, at.map((t, i) => `file '${String(i).padStart(5, "0")}.jpg'\nduration ${Math.max(0.001, (at[i + 1] ?? t + 0.05) - t).toFixed(4)}`).join("\n"));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-i", `${dir}/list.txt`, "-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", `${OUT}/videos/${name}.mp4`]);
  rmSync(dir, { recursive: true, force: true });
  part.items.push({ kind: "video", src: `videos/${name}.mp4`, say: `${say} (${at.length} frames in ${(at.at(-1) - at[0]).toFixed(0)} s, no sound)`, wrong: [], ...p.viewportSize() });
}

// ---------- playing ----------
const until = (p, fn, arg, timeout = 40_000) => p.waitForFunction(fn, arg, { timeout, polling: 80 });
const bl = (p, fn, arg) => p.evaluate(fn, arg);
const TAP = /(খেলতে (ক্লিক|ট্যাপ) করো|(Click|Tap) to play)/;
const ready = (p) => p.getByText(TAP).waitFor({ timeout: LOAD });
const begin = async (p) => { await ready(p); const { width, height } = p.viewportSize(); if (width < 1000) await p.touchscreen.tap(width / 2, 50); else await p.mouse.click(width / 2, height / 2); await p.getByText(TAP).waitFor({ state: "detached", timeout: 15_000 }); };
const still = (p) => bl(p, () => { window.__bl.bots.think = () => ({}); });
const combat = async (p) => { await bl(p, () => { const m = window.__bl.m; if (m.phase === "buy") m.phaseT = 0.02; }); await until(p, () => window.__bl.m.phase === "combat"); };
/** Turns you to the nearest enemy, close enough to fill some of the picture. */
const face = (p, gap = 6) => bl(p, (gap) => {
  const g = window.__bl, me = g.me, foe = g.m.players.find((x) => x.alive && x !== me && (g.m.mode === "deathmatch" || x.team !== me.team)); if (!foe) return;
  const yaw = g.controls.yaw; Object.assign(foe.pos, { x: me.pos.x - Math.sin(yaw) * gap, y: me.pos.y, z: me.pos.z - Math.cos(yaw) * gap }); g.controls.pitch = -0.05;
}, gap);
/** Real shots at whoever is nearest: aims for you, fires with the mouse. */
async function fight(p, secs, { stop = () => false } = {}) {
  await bl(p, () => {
    const g = window.__bl; clearInterval(window.__aim);
    window.__aim = setInterval(() => {
      const me = g.me, ffa = g.m.mode === "deathmatch" || new URLSearchParams(location.search).has("duel"), to = g.m.players.filter((q) => q !== me && q.alive && (ffa || q.team !== me.team)).map((q) => ({ q, d: Math.hypot(q.pos.x - me.pos.x, q.pos.z - me.pos.z) })).sort((a, b) => a.d - b.d)[0];
      if (!to) return;
      const yaw = Math.atan2(me.pos.x - to.q.pos.x, me.pos.z - to.q.pos.z) - me.recoilY, turn = Math.atan2(Math.sin(yaw - g.controls.yaw), Math.cos(yaw - g.controls.yaw));
      me.hp = Math.max(me.hp, 60); g.controls.yaw += turn * 0.18; g.controls.pitch += (Math.atan2(to.q.pos.y + 1.25 - (me.pos.y + 1.62), to.d) - me.recoilP - g.controls.pitch) * 0.2;
    }, 16);
  });
  const end = Date.now() + secs * 1000;
  for (let i = 0; Date.now() < end && !(await stop()); i++) {
    await p.keyboard.down("KeyW"); await p.keyboard.press(["KeyA", "KeyD", "Space"][i % 3], { delay: 180 }); await p.waitForTimeout(250); await p.keyboard.up("KeyW");
    await p.waitForTimeout(120); await p.mouse.down(); await p.waitForTimeout(420); await p.mouse.up();
    if (i % 9 === 8) await p.keyboard.press("KeyR");
  }
  await bl(p, () => clearInterval(window.__aim));
}
const endDuel = async (p, stats) => { await bl(p, (s) => { Object.assign(window.__bl.me, s); window.__bl.m.clock = 0.05; }, stats); await p.locator(".rs[data-end]").waitFor({ timeout: 60_000 }); };
const duelAt = (p, q) => p.goto(`${BASE}/play?duel=1&hero=mama&${q}`);
const MATCH = "map=mirpur&hero=mama&allies=rider,ammu&enemies=news,guard,helper&difficulty=easy&mode=standard";
/** On site A with the Charge. */
const onSite = (p) => bl(p, () => {
  const g = window.__bl, m = g.m, C = m.map.size.x / m.map.w; let at;
  m.map.rows.forEach((row, r) => [...row].forEach((ch, c) => { if (!at && ch === "a" && [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => m.map.rows[r + a]?.[c + b] === "a"))) at = [r, c]; }));
  Object.assign(g.me.pos, { x: (at[1] + 0.5) * C, y: 0, z: (at[0] + 0.5) * C }); m.charge.state = "carried"; m.charge.carrier = g.me.id;
});

const parts = {
  menu: ["Menu, on a computer", async () => {
    const first = await person("first visit", PC, { intro: true });
    await first.goto(BASE, { waitUntil: "commit" }); await first.locator(".intro").waitFor(); await snap(first, "intro", "The opening logo", { wait: 1500 });
    await first.context().close();
    const p = await person("menu", PC, { save: { profile: { name: "রাফি", hero: "mama", difficulty: "easy", mode: "standard", map: "mirpur" } } });
    await p.goto(BASE); await p.getByText("গেম রেডি").waitFor({ timeout: LOAD }); await snap(p, "menu", "The menu, first visit", { wait: 2500 });
    await p.getByRole("radio", { name: "গুলশান" }).click(); await p.getByRole("radio", { name: "আম্মু" }).click(); await snap(p, "menu-gulshan", "Another place and another hero", { wait: 2000 });
    await p.getByRole("button", { name: "3v3, বটের সাথে" }).click(); await snap(p, "setup", "3v3 against bots: difficulty, mode, map");
    await p.getByRole("button", { name: "রেকর্ড" }).click(); await snap(p, "career-empty", "Career before any match");
    await p.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(`tokkor:v1:${k}`, JSON.stringify(v)); }, PLAYED);
    await p.reload(); await p.getByRole("button", { name: "রেকর্ড" }).click(); await snap(p, "career", "Career after 28 matches"); await p.locator(".home-main").evaluate((e) => { for (const x of [e, ...e.querySelectorAll("*")]) x.scrollTop = 1e4; }); await snap(p, "career-more", "Career, scrolled down", { wait: 400 });
    await p.getByRole("button", { name: "সেটিংস" }).click(); await snap(p, "settings", "Settings");
    const tabs = p.locator(".home-settings [role=tab]"); for (let i = 1; i < await tabs.count(); i++) { await tabs.nth(i).click(); await snap(p, `settings-${i + 1}`, `Settings: ${(await tabs.nth(i).innerText()).trim()}`, { wait: 400 }); }
    await p.goto(`${BASE}/how-to-play`); await snap(p, "how-to-play", "How to play (the whole page)", { whole: true });
    await p.goto(`${BASE}/duel`); await p.getByText("গেম রেডি").waitFor({ timeout: LOAD }); await snap(p, "duel-new", "A new duel", { wait: 1800 });
    await p.goto(`${BASE}/duel?m=uttara&s=9&n=নাদিয়া&h=ammu&p=875`); await p.getByText("গেম রেডি").waitFor({ timeout: LOAD }); await snap(p, "challenge", "A friend's challenge link", { wait: 1800 });
    await p.goto(`${BASE}/online`); await snap(p, "online", "Play with friends");
    await p.goto(`${BASE}/online?code=ABCDEF&from=নাদিয়া`); await snap(p, "online-invited", "Opened from a friend's party link");
    await p.goto(`${BASE}/nowhere`); await snap(p, "404", "An address with nothing on it");
    const broken = await person("broken page"); part.errors = part.errors.filter((e) => !e.startsWith("broken")); // its errors are the point
    await broken.addInitScript(() => { const real = Number.prototype.toLocaleString; Number.prototype.toLocaleString = function (...a) { if (!window.__fine) throw new Error("a test error"); return real.apply(this, a); }; });
    await broken.goto(`${BASE}/how-to-play`); await broken.getByRole("alert").first().waitFor({ timeout: 15_000 }); await snap(broken, "error", "When a page breaks", { wait: 4000 }); part.errors = part.errors.filter((e) => !e.startsWith("broken"));
  }],
  select: ["Choosing a hero, 3v3", async () => {
    const p = await person("select");
    await p.goto(BASE); await p.getByRole("button", { name: "3v3, বটের সাথে" }).click(); await p.locator(".home-play").click(); await p.waitForURL(/\/select/);
    await p.locator(".sel-lock").waitFor(); await snap(p, "select", "Hero select", { wait: 2500 });
    await p.locator(".sel-tile").nth(4).click(); await snap(p, "select-2", "Another hero", { wait: 1500 });
    await p.locator(".sel-ab, .sel-abil, [class*=sel-ab]").first().click().catch(() => {}); await snap(p, "select-ability", "An ability shown in action", { wait: 2500 });
    await p.locator(".sel-lock").click(); await snap(p, "locked", "Locked in", { wait: 300 });
    await p.waitForURL(/\/play/); await p.locator(".versus").waitFor(); await snap(p, "versus", "Both teams, while the map loads", { wait: 500 });
    await ready(p); await snap(p, "ready", "Loaded: one click starts it", { wait: 500 });
  }],
  match: ["3v3 match, on a computer", async () => {
    const p = await person("match", PC, { save: { tips: { matches: 0, seen: [] } } });
    await p.goto(`${BASE}/play?${MATCH}`); await begin(p); await still(p); await bl(p, () => { window.__bl.m.phaseT = 60; });
    await snap(p, "buy-phase", "Round 1, buy phase", { wait: 700 });
    await bl(p, () => { window.__bl.me.funds = 9000; }); await p.keyboard.press("KeyB"); await snap(p, "shop", "The shop");
    const cards = p.locator(".buy .bx-gun, .bx-card"), n = await cards.count(); for (const i of [3, 7, n - 1]) if (i < n && i >= 0) { await cards.nth(i).hover().catch(() => {}); await snap(p, `shop-${i}`, "The shop, another item", { wait: 350 }); }
    await bl(p, () => { const g = window.__bl; g.toggleBuy(false); g.me.primary = "lancer"; g.me.ammo.lancer = { mag: 25, reserve: 75 }; g.me.slot = "primary"; g.controls.slot = "primary"; g.me.armor = 50; }); await snap(p, "banner", "Ready behind the barrier", { wait: 700 });
    await p.keyboard.down("Tab"); await snap(p, "scoreboard", "Scoreboard (hold Tab)", { wait: 500 }); await p.keyboard.up("Tab");
    await p.keyboard.down("KeyM"); await snap(p, "big-map", "The big map (hold M)", { wait: 500 }); await p.keyboard.up("KeyM");
    await p.keyboard.down("KeyV"); await snap(p, "comms", "Calls to your team (hold V)", { wait: 500 }); await p.keyboard.up("KeyV");
    await combat(p); await snap(p, "round", "The round begins", { wait: 600 });
    await face(p); await p.mouse.down(); await snap(p, "shooting", "Shooting", { wait: 260 }); await p.mouse.up();
    await p.waitForTimeout(500); await face(p, 5); await bl(p, () => { const g = window.__bl, f = g.m.players.find((x) => x.alive && x.team !== g.me.team); f.hp = 1; g.controls.pitch = 0.02; }); await p.mouse.down(); await p.waitForTimeout(500); await p.mouse.up(); await snap(p, "kill", "A kill", { wait: 250 });
    await p.mouse.down({ button: "right" }); await snap(p, "aim", "Aiming down the sights", { wait: 600 }); await p.mouse.up({ button: "right" });
    await p.keyboard.press("KeyE"); await snap(p, "ability", "An ability in use", { wait: 500 }); await p.keyboard.press("KeyE");
    await onSite(p); await snap(p, "site", "On the site with the Charge", { wait: 700 });
    await p.keyboard.down("KeyF"); await snap(p, "planting", "Planting the Charge", { wait: 1200 }); await until(p, () => window.__bl.m.phase === "planted"); await p.keyboard.up("KeyF"); await snap(p, "planted", "Planted: guard it", { wait: 500 });
    await bl(p, () => { const g = window.__bl, m = g.m, me = g.me; me.hp = 0; me.alive = false; me.diedAt = m.time; me.deaths++; m.events.push({ t: "kill", killer: m.players.find((x) => x.team !== me.team && x.alive).id, victim: me.id, weapon: "lancer", head: true }); });
    await snap(p, "dead", "Killed: who, how, and a teammate's view", { wait: 1600 });
    await bl(p, () => { window.__bl.m.phaseT = 0.05; }); await until(p, () => window.__bl.m.phase === "end"); await snap(p, "round-end", "The round is over", { wait: 900 });
    await bl(p, () => { const m = window.__bl.m; m.round = m.map ? 4 : 4; m.phaseT = 0.02; }); await until(p, () => window.__bl.m.phase === "buy"); await snap(p, "swap", "Sides swap", { wait: 900 });
    await combat(p); await bl(p, () => { const m = window.__bl.m; Object.assign(m.charge, { state: "carried" }); }); await snap(p, "defend", "Defending", { wait: 700 });
    await bl(p, () => document.exitPointerLock()); await p.locator(".pn-pause").waitFor(); await snap(p, "pause", "Paused");
    await p.getByRole("button", { name: /সেটিংস/ }).first().click(); await snap(p, "pause-settings", "Settings inside a match", { wait: 500 });
    await p.keyboard.press("Escape"); await p.waitForTimeout(400); if (await p.locator(".pn-pause").count() === 0) await bl(p, () => document.exitPointerLock());
    await bl(p, () => { const g = window.__bl, m = g.m; m.score = [4, 3]; const t = g.me.team; m.score[t] = 4; m.players.filter((x) => x.team !== t).forEach((x) => { x.alive = false; x.hp = 0; }); });
    await p.getByRole("button", { name: /চালিয়ে যাও/ }).first().click().catch(() => {}); await until(p, () => ["end", "over"].includes(window.__bl.m.phase)); await bl(p, () => { const m = window.__bl.m; if (m.phase === "end") m.phaseT = 0.02; });
    await p.locator(".lu-next").waitFor({ timeout: 60_000 }); await snap(p, "victory", "You won: your team lines up, and two heroes talk", { wait: 2500 }); await p.locator(".lu-next").click(); await p.locator(".pn-ms").waitFor({ timeout: 10_000 }); await snap(p, "summary", "Then every player of both teams in one table", { wait: 3500 });
  }],
  new: ["New: weapons in your hands, the last team standing, how a match ends", async () => {
    const start = async (q) => { const p = await person("new"); await p.goto(`${BASE}/play?${q}`); await begin(p); await still(p); await combat(p); await bl(p, () => { window.__bl.m.phaseT = 90; }); return p; };
    const lose = (p, won) => bl(p, (won) => { const g = window.__bl, m = g.m, t = g.me.team, out = won ? 1 - t : t, st = [[9, 5, 3, 1410], [14, 4, 2, 2230], [6, 7, 6, 1105], [11, 8, 2, 1735], [7, 9, 4, 1190], [5, 10, 3, 860]]; m.players.forEach((q, i) => { [q.kills, q.deaths, q.assists, q.damage] = st[i]; q.primary = ["ranger", "mauler", "halberd", "kite", "lancer", "gale"][i]; }); m.score[1 - out] = 4; m.score[out] = 2; m.players.filter((q) => q.team === out).forEach((q) => { q.alive = false; q.hp = 0; }); }, won);
    const over = async (p) => { await until(p, () => ["end", "over"].includes(window.__bl.m.phase)); await bl(p, () => { const m = window.__bl.m; if (m.phase === "end") m.phaseT = 0.02; }); };
    const p = await start(MATCH);
    const take = (id) => bl(p, (id) => { const g = window.__bl, me = g.me, side = ["pip", "needle"].includes(id); if (id !== "knife") { me[side ? "sidearm" : "primary"] = id; me.ammo[id] = { mag: 20, reserve: 60 }; } me.slot = g.controls.slot = id === "knife" ? "knife" : side ? "sidearm" : "primary"; }, id);
    await film(p, "draws", "Every weapon comes to hand in its own way", async () => { for (const id of ["knife", "pip", "ranger", "brute", "longbow", "mauler"]) { await take(id); await p.waitForTimeout(1700); } });
    await take("ranger"); await p.waitForTimeout(1600); await p.keyboard.press("KeyY"); await snap(p, "inspect", "Looking over the gun (Y)", { wait: 1100 });
    await lose(p, false); await film(p, "defeat", "You lost: the row walks in", async () => { await over(p); await p.locator(".lu-next").waitFor({ timeout: 60_000 }); await p.waitForTimeout(6500); });
    await snap(p, "defeat", "You lost: what the losing side sees", { wait: 100 }); await p.locator(".lu-next").click(); await snap(p, "defeat-table", "The same table from the losing side", { wait: 2000 }); await p.context().close();
    const e = await start(MATCH.replace("standard", "elim")); await snap(e, "last-team", "Last Team Standing: no Charge, no way back", { wait: 1500 }); await e.context().close();
    const f = await person("phone", PHONE); await f.goto(`${BASE}/play?${MATCH}`); await begin(f); await still(f); await combat(f); await lose(f, true); await over(f); await f.locator(".lu-next").waitFor({ timeout: 60_000 });
    await snap(f, "phone-victory", "The win on a phone", { wait: 2600 }); await f.locator(".lu-next").tap(); await snap(f, "phone-table", "All six players on a phone", { wait: 1500 }); await f.context().close();
  }],
  modes: ["Training, practice range, deathmatch", async () => {
    await Promise.all([
      (async () => { const p = await person("training"); await p.goto(`${BASE}/play?mode=practice&tutorial=1&hero=mama&map=kiln`); await begin(p); await snap(p, "training", "Training: the first lesson"); await p.mouse.move(700, 300); for (let i = 0; i < 40; i++) await p.mouse.move(700 + i * 12, 300); await bl(p, () => { window.__bl.controls.yaw += 3.5; }); await snap(p, "training-2", "Training: the next lesson", { wait: 1800 }); await p.context().close(); })(),
      (async () => { const p = await person("practice"); await p.goto(`${BASE}/play?mode=practice&hero=ammu&map=mirpur`); await begin(p); await snap(p, "practice", "The practice range"); await p.keyboard.press("KeyP"); await snap(p, "practice-heroes", "The range: heroes and options"); await p.context().close(); })(),
      (async () => { const p = await person("deathmatch"); await p.goto(`${BASE}/play?${MATCH.replace("standard", "deathmatch").replace("mirpur", "gulshan2")}`); await begin(p); await snap(p, "deathmatch", "Deathmatch", { wait: 1500 }); await p.keyboard.down("Tab"); await snap(p, "deathmatch-scores", "Deathmatch scores", { wait: 400 }); await p.keyboard.up("Tab"); await p.context().close(); })(),
    ]);
  }],
  trouble: ["When something goes wrong", async () => {
    const p = await person("trouble"); await p.goto(`${BASE}/play?${MATCH}`); await begin(p);
    await bl(p, () => { const c = document.querySelector("canvas.game, .stage canvas"), gl = c.getContext("webgl2"); window.__lose = gl.getExtension("WEBGL_lose_context"); window.__lose.loseContext(); }); await snap(p, "graphics", "The graphics stopped", { wait: 900 });
    part.errors = part.errors.filter((e) => !/context lost|CONTEXT_LOST/i.test(e));
    await p.context().close();
    const o = await person("lost match"); await o.goto(`${BASE}/play?online=abcdef&map=mirpur&hero=mama`); await snap(o, "gone", "A match that no longer exists", { wait: 4000 }); await o.context().close();
    const d = await person("no game files"); await d.route(/\/(assets-glb|assets)\//, (r) => r.abort()); await d.goto(`${BASE}/play?${MATCH}`); await d.waitForTimeout(12_000); await snap(d, "no-files", "The game files can't be fetched"); part.errors = part.errors.filter((e) => !e.startsWith("no game files")); await d.context().close();
  }],
  duel: ["The 75-second duel and its result", async () => {
    const p = await person("duel"); await p.goto(BASE); await p.locator(".home-play").click(); await p.waitForURL(/\/play/); await begin(p); await snap(p, "playing", "Playing a duel", { wait: 1200 });
    await film(p, "duel", "A duel being played", () => fight(p, 14)); // then on, until there is a kill to make a video from
    await fight(p, 45, { stop: () => bl(p, () => !!window.__bl.film?.best) }); await snap(p, "playing-2", "The duel a little later", { wait: 100 });
    await endDuel(p, {}); await snap(p, "making", "The result while the video is made", { wait: 700 });
    await p.locator(".rs nav button").last().click(); await snap(p, "leaving", "Leaving too early: it waits for the video", { wait: 400 }); await p.getByRole("button", { name: "এখানেই থাকি" }).click().catch(() => {});
    await p.locator(".rs video").waitFor({ timeout: 90_000 }); await snap(p, "video", "The video is ready and plays", { wait: 1500 });
    const [f] = await Promise.all([p.waitForEvent("download"), p.locator(".rs-save").click()]); await f.saveAs(`${OUT}/videos/${f.suggestedFilename()}`); await snap(p, "saved", `Saved as ${f.suggestedFilename()}`, { wait: 400 });
    part.items.push({ kind: "video", tall: true, sound: true, src: `videos/${f.suggestedFilename()}`, say: "The video a player gets and sends (with sound)", wrong: [], width: 720, height: 1280 });
    await film(p, "result", "The result page", () => p.waitForTimeout(6000));
    await p.getByRole("tab", { name: "ছবি" }).click(); await snap(p, "poster", "Pictures instead of the video"); await p.locator(".rs-strip .tall").nth(2).click(); await snap(p, "poster-3", "Another picture", { wait: 700 });
    await p.context().close();
  }],
  results: ["Every way a duel can end", async () => {
    const ends = [["won", "n=নাদিয়া&h=ammu&p=300", { kills: 7, headshots: 3, deaths: 1 }, "You beat your friend"], ["lost", "n=নাদিয়া&h=ammu&p=1200", { kills: 4, headshots: 1, deaths: 2 }, "Your friend is ahead"], ["level", "n=নাদিয়া&h=ammu&p=400", { kills: 4, headshots: 0, deaths: 0 }, "Level"], ["solo", "", { kills: 6, headshots: 2, deaths: 1 }, "No friend yet"], ["zero", "", { kills: 0, headshots: 0, deaths: 3 }, "No kills at all"]];
    for (const [name, q, stats, say] of ends) { const p = await person(name); await duelAt(p, `m=uttara&s=9&d=easy&${q}`); await begin(p); await endDuel(p, stats); await snap(p, name, say, { wait: 1800 }); await p.context().close(); }
  }],
  phone: ["On a phone, held sideways", async () => {
    const a = await person("phone, first visit", PHONE, { intro: true, full: true }); await a.goto(BASE); await snap(a, "tap", "One tap: full screen and turned", { wait: 1800 }); await a.context().close();
    const p = await person("phone", PHONE, { save: PLAYED });
    await p.goto(BASE); await p.getByText("গেম রেডি").waitFor({ timeout: LOAD }); await snap(p, "menu", "The menu", { wait: 2000 });
    await p.getByRole("button", { name: "3v3, বটের সাথে" }).tap(); await snap(p, "setup", "3v3 setup");
    await p.getByRole("button", { name: "রেকর্ড" }).tap(); await snap(p, "career", "Career");
    await p.getByRole("button", { name: "সেটিংস" }).tap(); await snap(p, "settings", "Settings");
    const tabs = p.locator(".home-settings [role=tab]"); for (let i = 1; i < await tabs.count(); i++) { await tabs.nth(i).tap(); await snap(p, `settings-${i + 1}`, `Settings: ${(await tabs.nth(i).innerText()).trim()}`, { wait: 400 }); }
    await tabs.first().tap().catch(() => {}); await p.getByRole("button", { name: "বাটন সাজাও" }).tap(); await snap(p, "buttons", "Moving the buttons", { wait: 600 });
    await p.goto(`${BASE}/how-to-play`); await snap(p, "how-to-play", "How to play (the whole page)", { whole: true });
    await p.goto(`${BASE}/duel?m=mirpur&s=9&n=নাদিয়া&h=ammu&p=875`); await snap(p, "challenge", "A friend's challenge", { wait: 2000 });
    await p.goto(`${BASE}/online`); await snap(p, "online", "Play with friends");
    await p.goto(`${BASE}/select`); await p.locator(".sel-lock").waitFor(); await snap(p, "select", "Hero select", { wait: 2200 });
  }],
  thumbs: ["Playing on a phone", async () => {
    const p = await person("thumbs", PHONE); await p.goto(`${BASE}/play?${MATCH}`); await ready(p); await snap(p, "ready", "Loaded: one tap starts it", { wait: 400 });
    await begin(p); await still(p); await bl(p, () => { const g = window.__bl; g.m.phaseT = 90; g.me.funds = 9000; }); await snap(p, "buy-phase", "Buy phase", { wait: 800 });
    await p.getByRole("button", { name: /শপ/ }).first().tap(); await snap(p, "shop", "The shop", { wait: 700 }); await bl(p, () => { const g = window.__bl; g.toggleBuy(false); g.me.primary = "lancer"; g.me.ammo.lancer = { mag: 25, reserve: 75 }; g.me.slot = "primary"; g.controls.slot = "primary"; });
    await combat(p); await face(p); await snap(p, "round", "In the round, an enemy ahead", { wait: 500 });
    await onSite(p); await snap(p, "plant", "The yellow button: plant", { wait: 700 });
    await p.getByRole("button", { name: "থামাও" }).tap(); await snap(p, "pause", "Paused", { wait: 600 }); await p.getByRole("button", { name: /সেটিংস/ }).first().tap(); await snap(p, "pause-settings", "Settings in a match", { wait: 500 });
    await p.context().close();
    const d = await person("thumb duel", PHONE); await duelAt(d, "m=mirpur&s=7&d=easy&n=নাদিয়া&h=ammu&p=300"); await begin(d);
    await film(d, "phone-duel", "A duel on a phone", async () => { await bl(d, () => { const g = window.__bl; window.__aim = setInterval(() => { const me = g.me, to = g.m.players.filter((q) => q !== me && q.alive).map((q) => ({ q, d: Math.hypot(q.pos.x - me.pos.x, q.pos.z - me.pos.z) })).sort((a, b) => a.d - b.d)[0]; if (!to) return; me.hp = 100; const y = Math.atan2(me.pos.x - to.q.pos.x, me.pos.z - to.q.pos.z), t = Math.atan2(Math.sin(y - g.controls.yaw), Math.cos(y - g.controls.yaw)); g.controls.yaw += t * 0.1; g.controls.pitch = Math.atan2(to.q.pos.y + 1.2 - (me.pos.y + 1.62), to.d) - me.recoilP; }, 16); });
      const cdp = await d.context().newCDPSession(d), at = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints }), red = await d.getByRole("button", { name: "গুলি", exact: true }).boundingBox(), fire = { x: red.x + red.width / 2, y: red.y + red.height / 2, id: 2 };
      await at("touchStart", [{ x: 130, y: 260, id: 1 }]); await at("touchMove", [{ x: 130, y: 205, id: 1 }]);
      for (let i = 0; i < 9; i++) { await at("touchStart", [{ x: 130, y: 205, id: 1 }, fire]); await d.waitForTimeout(500); await at("touchEnd", [fire]); await d.waitForTimeout(500); } await at("touchEnd", [{ x: 130, y: 205, id: 1 }]); });
    await snap(d, "duel", "The duel", { wait: 100 }); await endDuel(d, { kills: 5, headshots: 2, deaths: 1 }); await snap(d, "result", "The result", { wait: 1500 });
    await d.setViewportSize(UPRIGHT.viewport); await snap(d, "result-upright", "The result, phone upright", { wait: 1000 });
  }],
  upright: ["On a phone, held upright", async () => {
    const p = await person("upright", UPRIGHT, { save: PLAYED });
    for (const [path, name, say] of [["/", "menu", "The menu"], ["/duel", "duel-new", "A new duel"], ["/duel?m=gulshan2&s=9&n=নাদিয়া&h=rider&p=875", "challenge", "A friend's challenge, as it opens from Messenger"], ["/online", "online", "Play with friends"], ["/how-to-play", "how-to-play", "How to play"], ["/nowhere", "404", "Nothing here"], ["/select", "select", "Hero select asks you to turn the phone"]]) { await p.goto(BASE + path); await snap(p, name, say, { wait: 2200 }); }
    await p.goto(BASE); await p.getByRole("button", { name: "রেকর্ড" }).tap(); await snap(p, "career", "Career"); await p.getByRole("button", { name: "সেটিংস" }).tap(); await snap(p, "settings", "Settings");
    await duelAt(p, "m=mirpur&s=7&d=easy"); await snap(p, "turn", "A match asks you to turn the phone", { wait: 1500 });
  }],
  friends: ["Playing with friends", async () => {
    const relay = new Relay(), a = await person("host", PC, { relay }), b = await person("guest", PHONE, { relay, save: { profile: { name: "নাদিয়া", hero: "ammu", difficulty: "easy", mode: "standard", map: "mirpur" } } });
    await a.goto(`${BASE}/online`); await a.getByRole("button", { name: "দল খোলো" }).click(); const code = (await a.locator(".online-code b").textContent({ timeout: 40_000 })).trim(); await snap(a, "alone", "Your party is open: send the link");
    await b.goto(`${BASE}/online?code=${code}&join=1`); await b.waitForTimeout(150); await snap(b, "joining", "A friend joins from a phone", { wait: 0 }); await b.locator(".online-member.me").waitFor({ timeout: 40_000 }); await snap(a, "two", "The friend is in", { wait: 600 });
    await a.getByRole("radio", { name: /^টিম ডেথম্যাচ/ }).click(); await snap(a, "types", "The host picks the match type"); await a.getByRole("radio", { name: /^চার্জ মিশন/ }).click();
    await b.getByRole("button", { name: "রেডি", exact: true }).tap(); await a.getByRole("button", { name: "রেডি", exact: true }).click(); await snap(a, "ready", "Everyone is ready"); await snap(b, "ready-guest", "What the friend sees", { wait: 100 });
    await a.getByRole("button", { name: "হিরো বাছাই শুরু করো" }).click(); await a.locator(".sel-lock").waitFor({ timeout: 20_000 }); await b.locator(".sel-lock").waitFor({ timeout: 20_000 }); await snap(a, "select", "Choosing heroes together", { wait: 1500 }); await snap(b, "select-guest", "The same on the phone", { wait: 100 });
    await a.locator(".sel-lock").click(); await b.locator(".sel-lock").tap(); await a.locator(".count").waitFor(); await snap(a, "count", "Everyone has locked in: three, two, one", { wait: 300 });
    for (const p of [a, b]) { await p.waitForURL(/online=/, { timeout: 40_000 }); await begin(p); } await snap(a, "match", "The online match", { wait: 900 }); await snap(b, "match-guest", "The same match on the phone", { wait: 100 });
    await a.goto("about:blank"); await b.getByText("হোস্ট এখন নেই").first().waitFor({ timeout: 10_000 }); await snap(b, "host-away", "The host's page closed: waiting for them", { wait: 600 });
    part.errors = part.errors.filter((e) => !/WebRTC|RTC|ICE/i.test(e));
  }],
  english: ["In English", async () => {
    const p = await person("english", PC, { lang: "en", save: { ...PLAYED, profile: { name: "Rafi", hero: "rider", difficulty: "easy", mode: "standard", map: "mirpur", trained: true } } });
    await p.goto(BASE); await snap(p, "menu", "The menu", { wait: 3000 }); await p.getByRole("button", { name: "Career" }).click(); await snap(p, "career", "Career"); await p.getByRole("button", { name: "Settings" }).click(); await snap(p, "settings", "Settings");
    await p.goto(`${BASE}/duel?m=mirpur&s=9&n=Nadia&h=ammu&p=875`); await snap(p, "challenge", "A challenge", { wait: 2500 }); await p.goto(`${BASE}/online`); await snap(p, "online", "Play with friends"); await p.goto(`${BASE}/how-to-play`); await snap(p, "how-to-play", "How to play", { whole: true });
    await p.goto(`${BASE}/select`); await p.locator(".sel-lock").waitFor(); await snap(p, "select", "Hero select", { wait: 2000 });
    await p.goto(`${BASE}/play?${MATCH}`); await begin(p); await snap(p, "match", "In a match"); await duelAt(p, "m=mirpur&s=9&d=easy&n=Nadia&h=ammu&p=300"); await begin(p); await endDuel(p, { kills: 6, headshots: 2, deaths: 1 }); await snap(p, "result", "The duel's result", { wait: 1800 });
  }],
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// The launch videos are made apart from the tour (brag-output/, not in git); the page shows the ones that are there.
const LAUNCH = [["../brag-output/brag-30s.mp4", "The main features in 35 seconds"], ["../brag-output/brag.mp4", "Every feature explained (8 min 10 s)"]].filter(([f]) => existsSync(`${OUT}/${f}`));
function page() {
  const all = Object.keys(parts).filter((id) => existsSync(`${OUT}/data/${id}.json`)).map((id) => JSON.parse(readFileSync(`${OUT}/data/${id}.json`, "utf8")));
  const films = all.flatMap((s) => s.items.filter((i) => i.kind === "video")), n = all.reduce((k, s) => k + s.items.filter((i) => i.kind === "shot").length, 0), bad = all.reduce((k, s) => k + (s.failed ? 1 : 0) + s.errors.length + s.items.filter((i) => i.wrong.length).length, 0);
  const item = (i) => `<figure class="${i.kind} ${i.height > i.width ? "tall" : ""}${i.wrong.length ? " bad" : ""}">${i.kind === "video" ? `<video src="${i.src}" controls ${i.sound ? "" : "autoplay muted"} loop playsinline preload="metadata"></video>` : `<a href="${i.src}"><img src="${i.src}" loading="lazy" alt="${esc(i.say)}"></a>`}<figcaption>${esc(i.say)}${i.wrong.length ? `<ul>${i.wrong.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}</figcaption></figure>`;
  writeFileSync(`${OUT}/index.html`, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>টক্কর: every screen</title><style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0c0d0f;color:#f2f1ee;font:16px/1.5 system-ui,"Bangla Sangam MN","Noto Sans Bengali",sans-serif}
header,section{max-width:1680px;margin:auto;padding:28px 32px}h1{font-size:2.2rem;margin:0}h2{font-size:1.4rem;margin:0 0 14px;border-bottom:1px solid #2c2e33;padding-bottom:8px}header p{color:#a9a7a1;margin:6px 0}
nav{position:sticky;top:0;z-index:2;background:#0c0d0ff2;border-bottom:1px solid #2c2e33;display:flex;gap:4px 18px;flex-wrap:wrap;padding:10px 32px}nav a{color:#f2f1ee;text-decoration:none;font-size:.92rem}nav a:hover{color:#d9ae5f}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:22px;align-items:start}.g.t{grid-template-columns:repeat(auto-fill,minmax(230px,1fr));margin-top:22px}figure{margin:0}img,video{width:100%;display:block;border:1px solid #2c2e33;background:#000}figcaption{padding:8px 0;color:#cfcdc7;font-size:.95rem}
.bad img{border-color:#e5604f}ul,.err{color:#e5604f;margin:4px 0;padding-left:18px;font-size:.85rem}@media(max-width:600px){header,section,nav{padding-inline:14px}.g{grid-template-columns:1fr}.g.t{grid-template-columns:1fr 1fr}}</style>
<header><h1>টক্কর: every screen</h1><p>${n} pictures and ${films.length} videos from the real game. ${bad ? `<b style="color:#e5604f">${bad} things to look at, marked in red.</b>` : "Nothing wrong found on any of them."} Click a picture to see it full size.</p></header>
<nav>${LAUNCH.length ? `<a href="#launch">Launch videos</a>` : ""}<a href="#videos">Videos</a>${all.map((s) => `<a href="#${s.id}">${esc(s.title)}</a>`).join("")}</nav>
${LAUNCH.length ? `<section id="launch"><h2>Launch videos</h2><div class="g">${LAUNCH.map(([f, say]) => `<figure><video src="${f}" controls playsinline preload="metadata"></video><figcaption>${say}, with sound</figcaption></figure>`).join("")}</div></section>` : ""}
<section id="videos"><h2>Videos</h2><div class="g">${films.filter((f) => f.height <= f.width).map(item).join("")}</div><div class="g t">${films.filter((f) => f.height > f.width).map(item).join("")}</div></section>
${all.map((s) => { const shots = s.items.filter((i) => i.kind === "shot"); return `<section id="${s.id}"><h2>${esc(s.title)}</h2>${s.failed ? `<p class="err">This part stopped early: ${esc(s.failed)}</p>` : ""}${s.errors.length ? `<ul>${s.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}<div class="g">${shots.filter((i) => i.height <= i.width).map(item).join("")}</div><div class="g t">${shots.filter((i) => i.height > i.width).map(item).join("")}</div></section>`; }).join("\n")}</html>`);
}

let bad = 0; page();
for (const [id, [title, run]] of Object.entries(parts)) {
  if (ONLY.length && !ONLY.includes(id)) continue;
  part = { id, title, items: [], errors: [], failed: "" };
  for (const f of readdirSync(`${OUT}/shots`)) if (f.startsWith(`${id}-`)) rmSync(`${OUT}/shots/${f}`); // last time's
  const t = Date.now(); try { await run(); } catch (e) { part.failed = e.message.split("\n").slice(0, 3).join(" "); }
  part.errors = [...new Set(part.errors)]; for (const c of browser.contexts()) await c.close().catch(() => {});
  writeFileSync(`${OUT}/data/${id}.json`, JSON.stringify(part)); page();
  const wrong = part.items.flatMap((i) => i.wrong.map((w) => `${i.src}: ${w}`)); if (part.failed || part.errors.length || wrong.length) bad++;
  console.log(`${part.failed || part.errors.length || wrong.length ? "LOOK" : "GOOD"}  ${id}: ${part.items.length} pictures and videos (${((Date.now() - t) / 1000).toFixed(0)} s)${part.failed && `\n      ✗ ${part.failed}`}${[...part.errors, ...new Set(wrong)].map((e) => `\n      · ${e}`).join("")}`);
}
await browser.close(); console.log(`${OUT}/index.html`); process.exit(bad ? 1 : 0);
