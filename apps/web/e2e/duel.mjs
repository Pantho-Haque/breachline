// The "beat me" duel end to end, as two friends live it: Rafi plays all 75 seconds with real keys and shots, shares the
// poster and link, Nadia opens it in her own browser, loses, tries again, wins and sends it back. Plus what goes wrong
// around it: pausing, broken links, share sheets that fail, small laptops. And a phone, played by touch alone.
//   node e2e/duel.mjs                       (a server on http://localhost:3200, or DUEL_URL=…; it needs __bl: `next dev`,
//                                            or a build with NEXT_PUBLIC_PERF=1)
//   DUEL_ONLY="phone,links" node e2e/duel.mjs   E2E_CHROME=<path>   DUEL_SW=1 (software graphics, much slower)
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium, devices } from "playwright-core";

const BASE = (process.env.DUEL_URL ?? "http://localhost:3200").replace(/\/$/, "");
const ONLY = (process.env.DUEL_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const LOAD = 180_000;
const browser = await chromium.launch({
  ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}),
  args: [...(process.env.DUEL_SW ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]), "--mute-audio"],
});

/** Headless Chrome refuses pointer lock with GPU graphics on: a stand-in with the same events. `share`: what the share sheet does. */
const INIT = ({ share, profile, intro, lang = "en" }) => {
  try { localStorage.setItem("tokkor:v1:lang", lang); } catch { /* a blank page */ } // the tests read the English lines
  if (!intro) { // straight to the page: past the logo, and a phone's "Tap to start"
    try { sessionStorage.blIntro = 1; } catch { /* a blank page */ }
    addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.intro = "off"; });
  }
  let locked = null;
  const change = () => queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () { if (locked !== this) { locked = this; change(); } return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; change(); } };
  window.__copied = []; window.__shared = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { if (share === "nothing") throw new Error("blocked"); window.__copied.push(t); } } });
  Object.defineProperty(navigator, "canShare", { configurable: true, value: share === "ok" || share === "cancel" || share === "fail" ? () => true : undefined });
  Object.defineProperty(navigator, "share", { configurable: true, value: async (d) => {
    if (share !== "ok") throw new DOMException("no", share === "cancel" ? "AbortError" : "NotAllowedError");
    window.__shared.push({ text: d.text, file: d.files?.[0] && { name: d.files[0].name, type: d.files[0].type, size: d.files[0].size } });
  } });
  if (profile && !localStorage.getItem("tokkor:v1:profile")) localStorage.setItem("tokkor:v1:profile", JSON.stringify(profile));
};

const errors = [];
async function person(who, opts = {}, view = { viewport: { width: 1280, height: 800 } }) {
  const context = await browser.newContext(view), page = await context.newPage();
  await page.addInitScript(INIT, opts);
  page.on("console", (m) => { if (m.type() === "error" && !(who === "offline" && /ERR_INTERNET_DISCONNECTED|Failed to (fetch|load)/.test(m.text())) && !m.location()?.url.includes("/fonts/")) errors.push(`${who}: ${m.text().slice(0, 300)}`); });
  page.on("pageerror", (e) => errors.push(`${who}: ${e.message.slice(0, 300)}`));
  page.on("dialog", (d) => d.accept().catch(() => {}));
  return page;
}
const text = async (page, sel, want) => {
  const box = page.locator(sel).first(), end = Date.now() + 20_000;
  let got = "";
  while (Date.now() < end) { got = (await box.innerText({ timeout: 2000 }).catch(() => "")).replace(/\s+/g, " "); if (want.test(got)) return got; await page.waitForTimeout(100); }
  assert.fail(`${sel} says "${got}", not ${want}`);
};
/** The loaded match, before its first click. */
const state = (page) => page.evaluate(() => { const m = window.__bl.m; return { map: m.map.id, clock: m.clock, dice: m.rng, spots: m.players.map((p) => [p.pos.x, p.pos.z, p.primary]) }; });
const waitMatch = async (page) => { await page.getByText("Click to play").waitFor({ timeout: LOAD }); return state(page); };
const begin = async (page) => { await page.mouse.click(640, 300); await page.waitForFunction(() => window.__bl.m.clock < 75, null, { timeout: 20_000 }); };
const over = (page, ms = LOAD) => page.locator(".rs[data-end]").waitFor({ timeout: ms });
/** Skips to the end with these numbers on the board (the full 75 seconds are played once, by Rafi). */
const cut = async (page, stats) => { await page.evaluate((s) => { Object.assign(window.__bl.me, s); window.__bl.m.clock = 0.05; }, stats); await over(page); };
const quick = async (page, q) => { await page.goto(`${BASE}/play?duel=1&hero=mama&${q}`); await waitMatch(page); await begin(page); };
const urlIn = (s) => s.match(/https?:\S+/)[0];

/** What is wrong with the layout on screen now: words too small to read, buttons too small to press, things cut off or lying over each other. */
const flaws = (page, { min, tap, apart = [] }) => page.evaluate(({ min, tap, apart }) => {
  const out = [], W = innerWidth, H = innerHeight, seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 1;
  if (document.documentElement.scrollWidth > W) out.push(`the page is ${document.documentElement.scrollWidth} wide on a ${W} screen`);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const e = n.parentElement, t = n.data.trim();
    if (!t || !seen(e) || e.closest("script,style,[aria-hidden=true]")) continue;
    const size = parseFloat(getComputedStyle(e).fontSize) * (e.currentCSSZoom ?? 1);
    if (size && size < min - 0.01) out.push(`"${t.slice(0, 24)}" is ${size.toFixed(1)} px`);
  }
  for (const e of document.querySelectorAll("button, a, input:not([type=range],[type=checkbox])")) {
    if (!seen(e) || (e.closest(".rs-pick, .rs nav, .pn-body, .home-main, .home-top") && !e.matches(".primary, .home-play"))) continue; // (secondary rows may be a little lower)
    const r = e.getBoundingClientRect();
    if (Math.min(r.width, r.height) < tap - 0.5) out.push(`${e.ariaLabel ?? e.textContent.slice(0, 24)} is ${Math.round(r.width)}×${Math.round(r.height)}`);
    if (r.left < -1 || r.right > W + 1) out.push(`${e.ariaLabel ?? e.textContent.slice(0, 24)} runs off the side`);
  }
  const boxes = apart.flatMap((q) => [...document.querySelectorAll(q)].filter(seen).map((e) => [q, e.getBoundingClientRect()]));
  for (const [q, r] of boxes) if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push(`${q} is cut off`);
  boxes.forEach(([a, r], i) => boxes.slice(i + 1).forEach(([b, k]) => { if (r.left < k.right - 1 && k.left < r.right - 1 && r.top < k.bottom - 1 && k.top < r.bottom - 1) out.push(`${a} lies over ${b}`); }));
  return [...new Set(out)];
}, { min, tap, apart });

const scenarios = {
  async "looks: every screen reads and presses well on a computer and three phones, sharp, bright and smooth"(note) {
    const screens = [["computer", 1440, 900], ["small phone", 375, 667], ["phone", 412, 915], ["big phone", 430, 932]];
    const bad = []; // all of them, not only the first
    for (const [what, w, h] of screens) { // one at a time: it times the frames
      const phone = w < 700, p = await person(`looks (${what})`, {}, phone ? { ...devices["Pixel 7"], viewport: { width: w, height: h } } : { viewport: { width: w, height: h } });
      if (phone) await p.addInitScript(() => { delete Element.prototype.requestFullscreen; });
      const up = () => p.setViewportSize({ width: w, height: h }), side = () => phone && p.setViewportSize({ width: h, height: w - 20 });
      const good = async (where, more = {}) => { await p.waitForTimeout(phone ? 900 : 1100); bad.push(...(await flaws(p, { min: phone ? 11 : 10, tap: phone ? 40 : 24, ...more })).map((f) => `${what}, ${where}: ${f}`)); };
      await p.goto(BASE);
      const play = p.locator(".home-play");
      await play.waitFor();
      await good("Home");
      const b = await p.locator(".home-play").boundingBox();
      assert.ok(b.height < 130 && b.y + b.height <= h, `${what}: the play button is a button, not a page (${Math.round(b.width)}×${Math.round(b.height)})`);
      if (phone) { await side(); await good("Home held sideways"); assert.ok(await play.evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight)); await up(); }
      await p.goto(`${BASE}/duel`); await play.waitFor();
      await good("the invite");
      if (phone) { await side(); await good("the invite held sideways"); }
      await p.getByRole("button", { name: "Play", exact: true }).click();
      await p.getByText(/(Tap|Click) to play/).waitFor({ timeout: LOAD });
      if (phone) await p.touchscreen.tap(h / 2, 60); else await p.mouse.click(w / 2, 300);
      await p.waitForFunction(() => window.__bl.m.clock < 75);
      await good("playing", { apart: phone ? [".minimap", ".top", ".vitals", ".ammo", ".tc-key", ".tc-stick"] : [".minimap", ".top", ".vitals", ".ammo"] });
      const look = await p.evaluate(async () => {
        const g = window.__bl, gl = g.renderer.renderer, c = document.createElement("canvas"), x = c.getContext("2d"), ratio = gl.getPixelRatio();
        c.width = 160; c.height = 90;
        let n = 0, sum = 0, black = 0; const t0 = performance.now(), gaps = []; let last = t0;
        await new Promise((r) => { const f = (t) => { gaps.push(t - last); last = t; if (++n % 30 === 0) { g.renderer.renderer.render(g.renderer.scene, g.renderer.camera); x.drawImage(gl.domElement, 0, 0, 160, 90); const d = x.getImageData(0, 0, 160, 90).data; for (let i = 0; i < d.length; i += 4) { const l = 0.21 * d[i] + 0.72 * d[i + 1] + 0.07 * d[i + 2]; sum += l; if (l < 20) black++; } } if (t - t0 < 4000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); });
        const shots = Math.floor(n / 30) * 14400;
        return { fps: (n / (performance.now() - t0)) * 1000, slow: gaps.sort((a, b) => a - b)[Math.floor(gaps.length * 0.95)], ratio, light: sum / shots, black: black / shots };
      });
      assert.ok(look.ratio >= (phone ? 1.25 : 0.6), `${what}: sharp enough (${look.ratio})`);
      assert.ok(look.light > 55 && look.black < 0.25, `${what}: bright enough to see (${look.light.toFixed(0)}, ${(look.black * 100).toFixed(0)}% black)`);
      if (!process.env.DUEL_SW) assert.ok(look.fps > 50, `${what}: smooth (${look.fps.toFixed(0)} fps)`);
      note(`${what}: ${look.fps.toFixed(0)} fps, 95% of frames within ${look.slow.toFixed(0)} ms, picture ${look.ratio.toFixed(2)}×, brightness ${look.light.toFixed(0)}`);
      if (phone) { await p.getByRole("button", { name: "Pause" }).tap(); await good("the pause menu"); await p.getByRole("button", { name: /Settings/ }).tap(); await good("Settings in a match"); await p.getByRole("button", { name: "Resume" }).tap(); await p.locator(".tc").waitFor(); }
      await p.evaluate(() => { window.__bl.m.clock = 0.05; });
      await over(p);
      await good("the result");
      if (phone) { await up(); await good("the result upright"); }
      await p.context().close();
    }
    assert.equal(bad.length, 0, bad.join("\n"));
  },

  async "story: Rafi plays it all and shares, Nadia loses, tries again, wins, and dares Rafi back"(note) {
    const rafi = await person("Rafi", { share: "ok", profile: { name: "Player", hero: "mama", difficulty: "easy" } });
    await rafi.addInitScript(() => { // a slow phone: its last pictures take a while, and a quick tap on share must wait for them
      const flush = window.VideoEncoder?.prototype.flush;
      if (flush) VideoEncoder.prototype.flush = async function () { await new Promise((done) => setTimeout(done, 1500)); return flush.call(this); };
    });
    await rafi.goto(BASE);
    await rafi.getByLabel("Your name").fill("Rafi");
    await rafi.locator(".home-play").click(); // one press from the menu to the duel
    const first = await waitMatch(rafi);
    assert.equal(first.clock, 75);
    await rafi.waitForTimeout(1500);
    assert.deepEqual(await state(rafi), first, "nothing moves before the first click");
    await begin(rafi);
    const t0 = Date.now();
    // Real keys and a real mouse button; only the aim is steered, at the nearest enemy in sight.
    await rafi.evaluate(() => {
      const g = window.__bl;
      window.__aim = setInterval(() => {
        const me = g.me, to = g.m.players.filter((p) => p !== me && p.alive).map((p) => ({ p, d: Math.hypot(p.pos.x - me.pos.x, p.pos.z - me.pos.z) })).sort((a, b) => a.d - b.d)[0];
        if (!to) return;
        g.controls.yaw = Math.atan2(me.pos.x - to.p.pos.x, me.pos.z - to.p.pos.z); g.controls.pitch = Math.atan2(to.p.pos.y + 1.2 - (me.pos.y + 1.62), to.d);
      }, 16);
    });
    await rafi.keyboard.down("KeyW");
    let live = 0;
    while (await rafi.evaluate(() => !window.__bl.m.over)) {
      await rafi.mouse.down(); await rafi.waitForTimeout(260); await rafi.mouse.up();
      await rafi.keyboard.press(["KeyA", "KeyD", "Space"][live++ % 3], { delay: 180 });
      if (live % 12 === 0) await rafi.keyboard.press("KeyR");
      assert.ok(Date.now() - t0 < 200_000, "the duel ends");
    }
    await rafi.keyboard.up("KeyW");
    await over(rafi);
    const me = await rafi.evaluate(() => { const { kills, headshots, deaths, shots } = window.__bl.me; return { kills, headshots, deaths, shots, secs: window.__bl.m.time }; });
    assert.ok(Math.abs(me.secs - 75) < 0.2, `75 seconds of play (${me.secs})`);
    assert.ok(me.shots > 20 && me.kills > 0, `the shots were real (${JSON.stringify(me)})`);
    const score = Math.max(0, me.kills * 100 + me.headshots * 25 - me.deaths * 25), shown = score.toLocaleString("en");
    await text(rafi, ".rs li.me strong", new RegExp(`^${shown}$`));
    note(`Rafi: ${me.kills} kills, ${me.headshots} headshots, ${me.deaths} deaths = ${shown} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    assert.equal(await rafi.evaluate(() => localStorage.getItem("tokkor:v1:history")), null, "a duel isn't saved as a match");
    assert.deepEqual(await rafi.evaluate(() => [...document.fonts].filter((f) => f.family === "Poster").map((f) => f.status)), ["loaded", "loaded"], "the poster's own lettering");
    await rafi.getByRole("button", { name: /^Send to/ }).click();
    await rafi.waitForFunction(() => window.__shared.length);
    const sent = (await rafi.evaluate(() => window.__shared))[0], link = urlIn(sent.text);
    assert.match(sent.file.type, /^video\//, "his best kill goes with the link");
    assert.ok(sent.file.size > 200_000 && sent.file.size < 9_000_000, `small enough to send (${sent.file.size} bytes)`);

    const nadia = await person("Nadia", { profile: { name: "নাদিয়া", hero: "ammu", difficulty: "hard" } });
    await nadia.goto(link);
    await text(nadia, ".nx-dare", new RegExp(`Rafi scored in .* ${shown} Beat it`));
    await nadia.getByRole("button", { name: "Play", exact: true }).click();
    const second = await waitMatch(nadia);
    assert.deepEqual(second, first, "her match is his: map, spots, guns, dice");
    assert.equal(await nadia.evaluate(() => window.__bl.me.hero), "ammu", "with her own hero");
    await begin(nadia);
    await text(nadia, ".duel-chip", new RegExp(`beat Rafi: ${shown}`, "i"));
    await cut(nadia, { kills: 0, headshots: 0, deaths: 4 });
    await text(nadia, ".rs h1", /You lost/);
    await text(nadia, ".rs li.me strong", /^0$/);

    await nadia.getByRole("button", { name: "Try again" }).click();
    assert.deepEqual(await waitMatch(nadia), first, "trying again is the same match from the start");
    await begin(nadia);
    await nadia.evaluate((k) => { window.__bl.me.kills = k; }, me.kills + me.headshots + 3);
    await text(nadia, ".duel-chip.ahead", /ahead of Rafi/i);
    await cut(nadia, { deaths: 0, headshots: 0 });
    await text(nadia, ".rs h1", /You won!/);
    await nadia.getByRole("button", { name: /Just the game link/ }).click();
    await text(nadia, ".rs-link", /Copied/);
    const back = urlIn((await nadia.evaluate(() => window.__copied))[0]);
    await rafi.goto(back);
    await text(rafi, ".nx-dare", new RegExp(`নাদিয়া scored in .* ${((me.kills + me.headshots + 3) * 100).toLocaleString("en")} Beat it`));
    assert.equal(new URL(back).searchParams.get("s"), new URL(link).searchParams.get("s"), "still the same match");
  },

  async "pause: the clock stops, runs on, and Back pauses first"() {
    const p = await person("pause");
    await quick(p, "m=mirpur&s=11&d=easy");
    await p.evaluate(() => document.exitPointerLock()); // Esc
    await text(p, ".pn-pause", /Paused/i);
    const at = await p.evaluate(() => window.__bl.m.clock);
    await p.waitForTimeout(1200);
    assert.equal(await p.evaluate(() => window.__bl.m.clock), at, "paused");
    await p.getByRole("button", { name: "Resume" }).click();
    await p.waitForFunction((c) => window.__bl.m.clock < c - 0.5, at, { timeout: 15_000 });
    await p.goBack();
    await text(p, ".pn-pause", /Paused/i); // Back pauses first; Back again leaves (e2e/leave.mjs)
  },

  async "links: broken, hostile and decorated ones"() {
    const p = await person("links");
    for (const q of ["", "m=kiln&s=5", "m=mirpur&s=99999999", "m=mirpur&s=abc", "m=constructor&s=5", "m=mirpur&m=uttara"]) {
      await p.goto(`${BASE}/duel?${q}`);
      await text(p, "h1", /Street duel/);
      assert.equal(await p.getByRole("button", { name: "Play", exact: true }).count(), 1, `"${q}" offers a fresh duel`);
    }
    await p.goto(`${BASE}/duel?${new URLSearchParams({ m: "uttara", s: "5", h: "../../x", n: '<img src=x onerror="window.__bad=1">', p: "300", fbclid: "abc" })}`);
    await text(p, ".nx-dare", /<img src=x onerr scored in Uttara 300/);
    assert.equal(await p.evaluate(() => window.__bad), undefined, "a name is only ever text");
    await p.goto(`${BASE}/duel?m=uttara&s=5&n=Rafi&p=-50`);
    await text(p, "h1", /Street duel/); // an impossible score: the match without a rival
    await p.goto(`${BASE}/duel?m=mirpur&s=5&n=Rafi&h=mama&p=1200&fbclid=abc`);
    const og = (k) => p.locator(`meta[property="og:${k}"]`).getAttribute("content");
    assert.match(await og("title"), /Rafi.*মিরপুর.*1,200/);
    const pic = await p.request.get(new URL(new URL(await og("image")).pathname, BASE).href);
    assert.ok(pic.ok() && /image\/jpeg/.test(pic.headers()["content-type"]), "the preview picture is there");
  },

  async "sharing: no share sheet, a failed one, a cancelled one, no clipboard"() {
    const want = { none: /Copied/, fail: /Copied/, cancel: /Just the game link/, nothing: /https?:.*\/duel\?/ };
    const one = async ([share, said], i) => {
      const p = await person(`share ${share}`, { share });
      if (share === "nothing") await p.route("**/fonts/**", (r) => r.abort()); // the poster still comes, in the device's own font
      await quick(p, `m=${["mirpur", "gulshan2", "uttara", "mirpur"][i]}&s=${20 + i}&d=easy`);
      await cut(p, { kills: 5, headshots: 1, deaths: 0 });
      await p.getByRole("button", { name: /^Send to/ }).click();
      if (share === "cancel") await p.waitForTimeout(600);
      await text(p, share === "nothing" ? ".rs-note" : ".rs-link", said);
      assert.equal((await p.evaluate(() => window.__copied)).length, share === "none" || share === "fail" ? 1 : 0, `${share}: copied`);
      const [file] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: /^Saved?$/ }).click()]);
      assert.equal(file.suggestedFilename(), "tokkor-with-Player.jpg");
      if (share === "none") { // all five posters: each one shows, looks different, and is what gets saved
        const seen = new Set();
        for (const name of ["Match result", "Lost notice", "Marksheet", "Player card", "Breaking news"]) {
          await p.getByRole("radio", { name }).click();
          await p.getByRole("img", { name: `Poster: ${name}` }).waitFor();
          await p.waitForTimeout(400);
          seen.add(await p.locator(".rs-poster").evaluate((c) => c.toDataURL("image/jpeg", 0.5)));
        }
        assert.equal(seen.size, 5, "five different posters");
        assert.ok(await p.locator(".rs-strip canvas").evaluateAll((cs) => cs.every((c) => c.getContext("2d").getImageData(80, 100, 1, 1).data[3] === 255)), "each has its small picture");
      }
      await p.context().close();
    };
    const all = Object.entries(want); // two at a time: four matches loading at once starve each other
    await Promise.all([one(all[0], 0), one(all[1], 1)]); await Promise.all([one(all[2], 2), one(all[3], 3)]);
  },

  async "video: a real kill becomes an upright clip with sound, sent with the link"(note) {
    const p = await person("video", { share: "ok", profile: { name: "রাফি", hero: "mama", difficulty: "easy" } });
    await p.goto(`${BASE}/duel?test=1`);
    await p.getByLabel(/Enemy.s name/).fill("Nadia");
    await p.getByRole("button", { name: "Play", exact: true }).click();
    await waitMatch(p);
    assert.equal(await p.evaluate(() => window.__bl.m.players.find((x) => x.id === "b3").name), "Nadia", "an enemy bot wears the friend's name");
    await begin(p);
    await p.evaluate(() => { // the enemies stand in the open in front of you; the shots are real
      const g = window.__bl;
      window.__aim = setInterval(() => {
        const me = g.me, to = g.m.players.filter((q) => q !== me && q.alive).map((q) => ({ q, d: Math.hypot(q.pos.x - me.pos.x, q.pos.z - me.pos.z) })).sort((a, b) => a.d - b.d)[0];
        if (!to) return;
        me.hp = 100; g.controls.yaw = Math.atan2(me.pos.x - to.q.pos.x, me.pos.z - to.q.pos.z) - me.recoilY; g.controls.pitch = Math.atan2(to.q.pos.y + 1.2 - (me.pos.y + 1.62), to.d) - me.recoilP; // pulls down like a player
      }, 16);
    });
    const end = Date.now() + 60_000;
    for (let i = 0; !(await p.evaluate(() => window.__bl.film.best)); i++) {
      // run, then stop to shoot: a bullet fired at a run goes wide
      await p.keyboard.down("KeyW"); await p.keyboard.press(["KeyA", "KeyD", "Space"][i % 3], { delay: 180 }); await p.waitForTimeout(250); await p.keyboard.up("KeyW");
      await p.waitForTimeout(150); await p.mouse.down(); await p.waitForTimeout(400); await p.mouse.up();
      if (i % 12 === 11) await p.keyboard.press("KeyR");
      assert.ok(Date.now() < end, "a kill within a minute");
    }
    await p.waitForTimeout(Number(process.env.DUEL_PLAY ?? 0) * 1000);
    await p.evaluate(() => { clearInterval(window.__aim); window.__bl.m.clock = 0.05; });
    const v = p.locator(".rs video");
    await v.waitFor({ timeout: 60_000 });
    const check = async () => {
      const got = await v.evaluate(async (el) => {
        const buf = await (await fetch(el.src)).arrayBuffer(), ctx = new OfflineAudioContext(1, 48000, 48000);
        const pcm = (await ctx.decodeAudioData(buf.slice(0))).getChannelData(0), loud = []; // a loudness per half second
        let peak = 0; for (let i = 0; i < pcm.length; i += 24000) { let sum = 0; for (let j = i; j < Math.min(pcm.length, i + 24000); j++) { peak = Math.max(peak, Math.abs(pcm[j])); sum += pcm[j] ** 2; } loud.push(Math.sqrt(sum / 24000)); }
        const bytes = new Uint8Array(buf); let bin = ""; for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return { w: el.videoWidth, h: el.videoHeight, secs: pcm.length / 48000, peak, loud, size: buf.byteLength, b64: btoa(bin) };
      });
      const who = await p.locator(".rs-strip [aria-checked=true]:not([hidden])").getAttribute("aria-label");
      if (process.env.DUEL_KEEP) writeFileSync(`${process.env.DUEL_KEEP}/${who.replaceAll(" ", "-")}.mp4`, Buffer.from(got.b64, "base64"));
      assert.deepEqual([got.w, got.h], [720, 1280], "upright");
      assert.ok(got.secs > 7 && got.secs < 15, `${who}: about ten seconds (${got.secs.toFixed(1)})`);
      assert.ok(got.peak > 0.3 && got.loud.slice(0, -1).every((x) => x > 0.004), `${who}: sound all the way through (${got.peak.toFixed(2)}, ${got.loud.map((x) => x.toFixed(3))})`);
      assert.ok(got.size > 200_000 && got.size < 9_000_000, `small enough to send (${got.size})`);
      assert.equal(await v.evaluate((el) => el.muted), false, "it plays with its sound on");
      return { who, ...got };
    };
    // a poster instead of the video: what you see is what goes; then back to the video
    await p.getByRole("tab", { name: "Picture" }).click();
    await p.getByRole("radio", { name: "Lost notice" }).click();
    await p.getByRole("img", { name: "Poster: Lost notice" }).waitFor();
    await p.getByRole("button", { name: /^Send to/ }).click();
    await p.waitForFunction(() => window.__shared.length);
    assert.equal((await p.evaluate(() => window.__shared.splice(0)))[0].file.type, "image/jpeg", "the poster on show is what's sent");
    await p.getByRole("tab", { name: "Video" }).click();
    await v.waitFor();
    const first = await check();
    await p.getByRole("button", { name: /^Send to/ }).click();
    await p.waitForFunction(() => window.__shared.length);
    const sent = (await p.evaluate(() => window.__shared))[0], q = new URL(urlIn(sent.text)).searchParams;
    assert.match(sent.file.type, /^video\//);
    assert.deepEqual([q.get("f"), q.get("test"), q.get("n")], [null, null, "রাফি"], "the friend's link carries only the challenge");
    const cast = p.locator(".rs-strip [role=radio]:not([hidden])");
    assert.equal(await cast.count(), 6);
    for (let i = 0, made = 0; i < 6 && made < (process.env.DUEL_KEEP ? 5 : 1); i++) { // another character: another voice, not only other words
      if (await cast.nth(i).getAttribute("aria-label") === first.who) continue;
      await cast.nth(i).click(); made++;
      await p.getByRole("progressbar", { name: "Making your video" }).waitFor();
      await v.waitFor({ timeout: 60_000 });
      const other = await check(), n = Math.min(first.loud.length, other.loud.length);
      const apart = first.loud.slice(0, n).reduce((a, x, k) => a + Math.abs(x - other.loud[k]), 0) / n;
      assert.ok(other.who !== first.who && apart > 0.01, `${other.who} sounds different from ${first.who} (${apart.toFixed(3)})`);
    }
    note(await text(p, ".duel-facts", /made in/));
  },

  async "phone: Nadia opens the link, turns the phone, and plays it all with her thumbs"(note) {
    const upright = devices["Pixel 7"].viewport, sideways = { width: 839, height: 360 };
    const p = await person("phone", { share: "ok" }, { ...devices["Pixel 7"], viewport: upright });
    await p.addInitScript(() => { delete Element.prototype.requestFullscreen; }); // like an iPhone (and full screen can't be resized here)
    const fits = async (what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what}: no sideways scroll`);
    await p.goto(BASE);
    await p.locator(".home-play").waitFor(); assert.ok(await p.getByRole("link", { name: "With friends" }).isVisible(), "the party is one tap further");
    await fits("Home");
    await p.goto(`${BASE}/duel?m=uttara&s=9&n=Rafi&h=ammu&p=875`);
    await text(p, ".nx-dare", /Rafi scored in Uttara 875/);
    await fits("the invite");
    await p.getByLabel("Your name").fill("Nadia");
    await p.getByRole("radio", { name: "Cha-er Mama" }).tap();
    assert.equal(await p.getByRole("radio", { name: "Cha-er Mama" }).getAttribute("aria-checked"), "true", "you choose who you play as");
    await p.getByRole("button", { name: "Play", exact: true }).tap();
    await text(p, ".tc-turn", /Turn your phone sideways/);
    await p.setViewportSize(sideways);
    await p.getByText("Tap to play").waitFor({ timeout: LOAD });
    assert.equal(await p.locator(".tc-turn").isVisible(), false);
    assert.equal(await p.evaluate(() => window.__bl.m.clock), 75, "the clock waits for the tap");
    await p.touchscreen.tap(420, 60);
    await p.locator(".tc").waitFor();

    const cdp = await p.context().newCDPSession(p), fingers = new Map();
    /** One finger down, along or up; the others stay put. (For Chrome, touchEnd lists the fingers that lift.) */
    const touch = async (type, id, x, y) => {
      const lifted = fingers.get(id);
      if (type === "touchEnd") fingers.delete(id); else fingers.set(id, { id, x, y });
      await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [lifted] : [...fingers.values()] });
    };
    const me = () => p.evaluate(() => { const g = window.__bl; return { x: g.me.pos.x, z: g.me.pos.z, yaw: g.controls.yaw, shots: g.me.shots, slot: g.me.slot, clock: g.m.clock }; });
    const middle = async (name) => { const b = await p.getByRole("button", { name }).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

    // every button is on screen and none covers another
    const boxes = await p.locator(".tc-key").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { n: e.ariaLabel, x: r.x + r.width / 2, y: r.y + r.height / 2, r: r.width / 2 }; }));
    assert.equal(boxes.length, 8, "eight thumb buttons");
    for (const a of boxes) {
      assert.ok(a.x - a.r >= 0 && a.x + a.r <= sideways.width && a.y - a.r >= 0 && a.y + a.r <= sideways.height && a.r >= 21, `${a.n} is on screen and big enough`);
      for (const b of boxes) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r, `${a.n} and ${b.n} don't overlap`);
    }

    await p.evaluate(() => { window.__bl.me.safeUntil = 1e9; }); // nobody shoots her down while the buttons are tried
    // both thumbs at once: walk and turn; then lifting them stops both
    const t0 = await me();
    await p.evaluate((yaw) => { // an enemy on the crosshair all the while: aim help must not hold her back
      const g = window.__bl, foe = g.m.players.find((q) => q.team !== g.me.team), end = performance.now() + 1500;
      (function hold() { foe.pos.x = g.me.pos.x - Math.sin(yaw) * 7; foe.pos.z = g.me.pos.z - Math.cos(yaw) * 7; foe.pos.y = g.me.pos.y; if (performance.now() < end) requestAnimationFrame(hold); })();
    }, t0.yaw);
    const mid = () => p.locator(".tc-stick").boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2]), [sx, sy] = await mid();
    await touch("touchStart", 1, sx + 20, sy + 15); await touch("touchMove", 1, sx, sy - 60); // off its middle: the stick doesn't come to the thumb
    assert.deepEqual(await mid(), [sx, sy], "the stick stays in its corner");
    await touch("touchStart", 2, 560, 120);
    for (let i = 1; i <= 8; i++) { await touch("touchMove", 2, 560 - i * 10, 120); await p.waitForTimeout(100); } // slowly: a quick swipe outruns the help anyway
    const t1 = await me();
    assert.ok(Math.hypot(t1.x - t0.x, t1.z - t0.z) > 0.5, "the left thumb walks");
    assert.ok(t1.yaw - t0.yaw > 0.25, `the right thumb turns left (${(t1.yaw - t0.yaw).toFixed(2)})`);
    assert.equal(t1.shots, 0, "neither shoots");
    await touch("touchEnd", 2);
    await p.waitForTimeout(200);
    assert.deepEqual(await p.evaluate(() => [window.__bl.controls.stick.z, window.__bl.controls.engaged]), [1, false], "lifting one thumb leaves the other walking");
    await touch("touchEnd", 1);
    await p.waitForTimeout(500);
    const t2 = await me(); await p.waitForTimeout(300); const t3 = await me();
    assert.ok(Math.hypot(t3.x - t2.x, t3.z - t2.z) > 0.3 && t3.yaw === t2.yaw, "the stick stays where the thumb left it: still walking, not turning");
    assert.equal(await p.locator(".tc-stick.kept").count(), 1, "and it shows");
    assert.deepEqual(await mid(), [sx, sy], "still in its corner");
    // the left thumb is free now: beside the stick it turns her, and she walks on
    await touch("touchStart", 1, 260, 150); for (let i = 1; i <= 5; i++) { await touch("touchMove", 1, 260 + i * 10, 150); await p.waitForTimeout(30); } await touch("touchEnd", 1);
    assert.ok(t3.yaw - (await me()).yaw > 0.1, "the left thumb turns right while the stick is held");
    assert.equal(await p.evaluate(() => window.__bl.controls.stick.z), 1, "and she keeps walking");
    const still = async (why) => {
      await p.waitForTimeout(500);
      const a = await me(); await p.waitForTimeout(300); const b = await me();
      assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.05, why);
      assert.deepEqual([await p.evaluate(() => window.__bl.controls.stick.z), await p.locator(".tc-stick.kept").count()], [0, 0], why);
    };
    await touch("touchStart", 1, sx, sy - 40); await touch("touchEnd", 1);
    await still("a tap on the stick stops");
    await touch("touchStart", 1, sx, sy); await touch("touchMove", 1, sx, sy - 60);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] }); fingers.clear();
    await still("a finger the phone takes away stops");
    await touch("touchStart", 1, sx, sy); await touch("touchMove", 1, sx, sy - 60); await touch("touchEnd", 1);
    await p.evaluate(() => { const g = window.__bl; g.me.hp = 0; g.me.diedAt = g.m.time; g.me.alive = false; });
    await p.waitForFunction(() => window.__bl.controls.stick.z === 0, null, { timeout: 5000 });
    await p.evaluate(() => { const g = window.__bl; g.me.hp = 100; g.me.alive = true; });
    await still("dying stops");

    await p.getByRole("button", { name: "Change weapon" }).tap();
    await p.waitForFunction(() => window.__bl.me.slot === "sidearm");
    await p.getByRole("button", { name: "Change weapon" }).tap();
    await p.waitForFunction(() => window.__bl.me.slot === "primary");
    await p.getByRole("button", { name: "Aim", exact: true }).tap();
    assert.equal(await p.evaluate(() => window.__bl.controls.ads), 1);
    await p.getByRole("button", { name: "Aim", exact: true }).tap();
    assert.equal(await p.evaluate(() => window.__bl.controls.ads), 0);

    // turned upright (or the pause button): the clock stops until Resume
    await p.setViewportSize(upright);
    await text(p, ".tc-turn", /Turn your phone/);
    const at = (await me()).clock;
    await p.waitForTimeout(700);
    assert.equal((await me()).clock, at, "upright: paused");
    await p.setViewportSize(sideways);
    await p.getByRole("button", { name: "Resume" }).tap();
    await p.locator(".tc").waitFor();

    await p.evaluate(() => { window.__bl.me.safeUntil = 0; });
    // the rest of the duel, thumbs only: look towards the nearest enemy by dragging, short bursts while one is in sight
    // (`grip` drops then), and another way with the stick when a wall stops her
    const [fx, fy] = await middle("Shoot"), home = [600, 150];
    let [x, y] = home, way = 0, firing = 0, was = await me();
    await touch("touchStart", 1, sx, sy); await touch("touchMove", 1, sx, sy - 60);
    await touch("touchStart", 2, x, y);
    for (let i = 1; ; i++) {
      const s = await p.evaluate(() => {
        const g = window.__bl, me = g.me, c = g.controls;
        if (g.m.over) return null;
        const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), k = 0.006 * c.grip;
        const near = g.m.players.filter((q) => q !== me && q.alive).map((q) => { const d = Math.hypot(q.pos.x - me.pos.x, q.pos.z - me.pos.z); return { d, yaw: wrap(Math.atan2(me.pos.x - q.pos.x, me.pos.z - q.pos.z) - c.yaw), pitch: Math.atan2(q.pos.y + 1.2 - me.pos.y - 1.62, d) - c.pitch }; }).sort((a, b) => a.d - b.d)[0];
        return { seen: me.alive && c.grip < 1, dx: near ? -near.yaw / k : 0, dy: near ? -near.pitch / k : 0 };
      });
      if (!s) break;
      if (s.seen && !firing) { await touch("touchStart", 3, fx, fy); firing = i; } else if (firing && (!s.seen || i - firing > 9)) { await touch("touchEnd", 3); firing = 0; }
      const step = (v) => Math.max(-60, Math.min(60, v * 0.5)), nx = x + step(s.dx), ny = y + step(s.dy);
      if (nx < 400 || nx > 740 || ny < 60 || ny > 200) { await touch("touchEnd", 2); [x, y] = home; await touch("touchStart", 2, x, y); } // out of room: lift and start again
      else { [x, y] = [nx, ny]; await touch("touchMove", 2, x, y); }
      if (i % 25 === 0) {
        const now = await me();
        if (Math.hypot(now.x - was.x, now.z - was.z) < 1) way += 2; else way = 0;
        was = now;
        await touch("touchMove", 1, 130 + Math.sin(way) * 60, 230 - Math.cos(way) * 60);
      }
      await p.waitForTimeout(25);
    }
    await over(p);
    const r = await p.evaluate(() => { const { kills, headshots, deaths, shots, hits } = window.__bl.me; return { kills, headshots, deaths, shots, hits, secs: window.__bl.m.time }; });
    assert.ok(Math.abs(r.secs - 75) < 0.2 && r.shots > 20 && r.hits > 0 && r.kills > 0, `a real duel by touch (${JSON.stringify(r)})`);
    const score = Math.max(0, r.kills * 100 + r.headshots * 25 - r.deaths * 25).toLocaleString("en");
    await text(p, ".rs li.me strong", new RegExp(`^${score}$`));
    note(`thumbs: ${r.kills} kills, ${r.headshots} headshots, ${r.deaths} deaths = ${score}, ${r.hits}/${r.shots} hits`);

    for (const v of [sideways, upright]) {
      await p.setViewportSize(v);
      let b;
      for (let i = 0; i < 20; i++) { // the page is still laying itself out (turned a moment ago, the video arriving)
        await p.getByRole("button", { name: /^Send to/ }).scrollIntoViewIfNeeded();
        b = await p.getByRole("button", { name: /^Send to/ }).boundingBox();
        if (b.y + b.height <= v.height) break;
        await p.waitForTimeout(100);
      }
      assert.ok(b.x >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height, `the share button fits ${v.width}×${v.height}`);
    }
    await p.getByRole("button", { name: /^Send to/ }).tap();
    await p.waitForFunction(() => window.__shared.length);
    assert.match((await p.evaluate(() => window.__shared))[0].text, new RegExp(`n=Nadia&h=\\w+&p=${score.replace(",", "")}`));
  },

  async "thumbs: fire modes, crouch, tilt, moved buttons and first steps"(note) {
    const view = { ...devices["Pixel 7"], viewport: { width: 839, height: 380 } };
    const p = await person("thumbs", {}, view);
    await p.addInitScript(() => { delete Element.prototype.requestFullscreen; });
    // Settings from the menu: every choice, then the buttons moved by hand
    await p.goto(BASE); await p.getByRole("button", { name: "Settings", exact: true }).tap();
    for (const n of ["Automatic", "Always"]) await p.getByRole("radio", { name: n, exact: true }).tap();
    await p.locator(".pn-switch", { has: p.getByRole("switch", { name: "Second fire button" }) }).tap();
    await p.getByRole("button", { name: "Move buttons" }).tap();
    const ed = p.locator(".tc-edit"), cdp = await p.context().newCDPSession(p);
    const drag = async (l, dx, dy) => { const b = await l.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); for (let i = 1; i <= 5; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx * i / 5, y: y + dy * i / 5 }] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); return b; };
    const jump = ed.getByRole("button", { name: "Jump" }), was = await drag(jump, -260, -60); await p.waitForTimeout(200); const now = await jump.boundingBox();
    assert.ok(Math.abs(now.x - was.x + 260) < 3 && Math.abs(now.y - was.y + 60) < 3, `a button goes where it is dragged (${JSON.stringify([was, now])})`);
    await drag(ed.getByRole("button", { name: "Reload" }), 900, 900); await p.waitForTimeout(200);
    const r = await ed.getByRole("button", { name: "Reload" }).boundingBox(); assert.ok(r.x + r.width <= 840 && r.y + r.height <= 381, "never off the screen");
    await drag(ed.getByRole("button", { name: "Reload" }), -120, 0);
    if (process.env.DUEL_SHOTS) await p.screenshot({ path: `${process.env.DUEL_SHOTS}/editor.png` });
    await ed.getByRole("button", { name: "Save" }).tap(); await ed.waitFor({ state: "detached" });
    if (process.env.DUEL_SHOTS) await p.screenshot({ path: `${process.env.DUEL_SHOTS}/settings.png` });

    // a duel: the files were already here, the buttons are where they were put, and the first steps go as they are done
    await p.goto(`${BASE}/duel`); await p.getByText("Ready to play.").waitFor({ timeout: LOAD });
    const t0 = Date.now(); await p.getByRole("button", { name: "Play", exact: true }).tap();
    await p.getByText("Tap to play").waitFor({ timeout: LOAD }); note(`START to ready ${Date.now() - t0} ms`);
    await p.touchscreen.tap(420, 60); await p.locator(".tc").waitFor();
    const j = await p.locator(".tc .tc-jump").boundingBox(); assert.ok(Math.abs(j.x - now.x) < 3 && Math.abs(j.y - now.y) < 3, "the same place in the match");
    await p.evaluate(() => { const g = window.__bl; g.me.safeUntil = 1e9; g.me.hp = 1e9; }); // her first shot ends the protection, and the others shoot back
    await text(p, ".tc-step", /left thumb/);
    if (process.env.DUEL_SHOTS) await p.screenshot({ path: `${process.env.DUEL_SHOTS}/steps.png` });
    const c = (x) => p.evaluate(x);
    const sb = await p.locator(".tc-stick").boundingBox(), sx = sb.x + sb.width / 2, sy = sb.y + sb.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx, y: sy }] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx + 20, y: sy - 60 }] });
    await text(p, ".tc-step", /right thumb/); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await drag(p.locator(".tc-look"), -110, 0);
    await text(p, ".tc-step", /red button/);
    const b = await p.getByRole("button", { name: "Shoot, left hand" }).boundingBox();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + 30, y: b.y + 30 }] }); await p.waitForFunction(() => window.__bl.me.shots > 2); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await p.locator(".tc-step").waitFor({ state: "detached" });
    // the pistol: held, it keeps shooting
    await p.getByRole("button", { name: "Change weapon" }).tap(); await p.waitForFunction(() => window.__bl.me.slot === "sidearm"); await p.waitForTimeout(600);
    const n0 = await c(() => window.__bl.me.shots);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + 30, y: b.y + 30 }] }); await p.waitForFunction((n) => window.__bl.me.shots >= n + 3, n0, { timeout: 10_000 }).catch(() => {}); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.ok(await c(() => window.__bl.me.shots) >= n0 + 3, "a held pistol keeps shooting");
    // crouch: tap and stay down, tap and stand
    const crouch = p.getByRole("button", { name: "Crouch" });
    await crouch.tap(); await p.waitForFunction(() => window.__bl.me.crouching); await p.locator(".tc-crouch.held").waitFor();
    await crouch.tap(); await p.waitForFunction(() => !window.__bl.me.crouching);
    // tilt: a turn of the phone turns the view
    const y0 = await c(() => window.__bl.controls.yaw);
    await c(() => { for (let i = 0; i < 20; i++) dispatchEvent(new DeviceMotionEvent("devicemotion", { rotationRate: { alpha: 40, beta: 40, gamma: 0 }, interval: 16 })); });
    assert.ok(Math.abs(await c(() => window.__bl.controls.yaw) - y0) > 0.1, "tilting turns the view");
    // automatic fire: an enemy put in front of the crosshair is shot at with no finger on the screen; looking away stops it
    const hit = await c(async () => {
      const g = window.__bl, me = g.me, foe = g.m.players.find((q) => q !== me && q.alive), n = me.shots, C = g.m.map.size.x / g.m.map.w;
      const open = (x, z) => ".ab".includes(g.m.map.rows[Math.floor(z / C)]?.[Math.floor(x / C)] ?? "#");
      let yaw = 0; for (let a = 0; a < 6.28; a += 0.2) if ([1, 2, 3, 4, 5, 6, 7].every((d) => open(me.pos.x - Math.sin(a) * d, me.pos.z - Math.cos(a) * d))) { yaw = a; break; }
      g.bots.think = () => ({}); foe.crouching = false; // it stands still: a step or a duck between two frames lost the target. The aim is pulled down with the kick, or it goes over a short hero
      for (let i = 0; i < 90; i++) { foe.alive = true; foe.hp = 1e6; foe.pos.x = me.pos.x - Math.sin(yaw) * 6; foe.pos.z = me.pos.z - Math.cos(yaw) * 6; foe.pos.y = me.pos.y; g.controls.yaw = yaw - me.recoilY; g.controls.pitch = -0.08 - me.recoilP; await new Promise(requestAnimationFrame); }
      const on = me.shots - n; foe.pos.x = me.pos.x + Math.sin(yaw) * 6; g.controls.yaw = yaw; await new Promise((r) => setTimeout(r, 300)); return [on, g.controls.auto];
    });
    await p.evaluate(() => { window.__bl.m.clock = 0.05; }); await p.getByRole("button", { name: "Play again" }).waitFor({ timeout: 20_000 });
    const t1 = Date.now(); await p.getByRole("button", { name: "Play again" }).tap(); await p.getByRole("button", { name: "Go without the video" }).tap({ timeout: 1500 }).catch(() => {}); // there was a kill: its video was still being made
    await p.waitForFunction(() => window.__bl.m.clock > 60 && window.__bl.m.clock < 75, null, { timeout: 20_000 }); note(`Play again to playing: ${Date.now() - t1} ms`);
    assert.ok(hit[0] >= 2, `automatic fire shoots (${hit[0]})`); note(`automatic: ${hit[0]} shots in 1.5 s`);
  },

  async "offline: played once, it opens and plays with no internet"() {
    const p = await person("offline"), net = p.context();
    await p.goto(`${BASE}/duel`); await p.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
    await p.reload(); await p.getByRole("button", { name: "Play", exact: true }).click(); await waitMatch(p);
    await p.waitForTimeout(500); await net.setOffline(true);
    await p.goto(BASE); await p.locator(".home-logo .logo").waitFor();
    await p.goto(`${BASE}/duel`); await p.getByRole("button", { name: "Play", exact: true }).click();
    assert.equal((await waitMatch(p)).clock, 75, "a duel starts offline");
    await net.setOffline(false);
  },

  async "slow line: a phone fetches only what it needs, and a cut connection carries on by itself"(note) {
    const p = await person("offline", {}, { ...devices["Pixel 7"], viewport: { width: 839, height: 380 }, serviceWorkers: "block" }); // (its name: lost requests are logged as errors, and are the point)
    await p.addInitScript(() => { delete Element.prototype.requestFullscreen; });
    const got = []; let cut = 0;
    await p.route(/\/(assets-glb|maps|textures)\//, async (r) => { const u = new URL(r.request().url()).pathname; got.push(u); if (/mama|anims/.test(u) && cut < 4) { cut++; return r.abort("internetdisconnected"); } return r.continue(); });
    const first = p.waitForResponse((r) => r.url().includes("anims.glb"), { timeout: LOAD });
    await p.goto(`${BASE}/duel?m=uttara&s=9&n=Rafi&h=ammu&p=875`); await first; await p.getByText("Ready to play.").waitFor({ timeout: LOAD });
    assert.ok(cut >= 2, "the line was cut"); assert.ok(!got.some((u) => /normal\.webp|arm\.webp|sky\.hdr/.test(u)), "nothing light graphics never use");
    await p.getByRole("button", { name: "Play", exact: true }).tap(); await p.getByText("Tap to play").waitFor({ timeout: LOAD });
    assert.deepEqual(got.filter((u) => /normal\.webp|sky\.hdr/.test(u)), [], "nor in the match");
    assert.ok(got.length === new Set(got).size + cut, `no file twice (${got.length} requests, ${new Set(got).size} files, ${cut} cut)`); note(`${new Set(got).size} files, ${cut} cut and fetched again`);
  },

  async "opening: the logo plays once, breaks open onto the menu, and any key skips it"() {
    const p = await person("opening", { intro: true }), shown = () => p.locator(".intro").evaluate((e) => getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility === "visible");
    await p.goto(BASE, { waitUntil: "commit" });
    assert.ok(await shown(), "it plays when you arrive");
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".intro")).visibility === "hidden", null, { timeout: 4000 });
    const b = await p.locator(".home-play").boundingBox();
    assert.ok(await p.evaluate(({ x, y, width, height }) => !!document.elementFromPoint(x + width / 2, y + height / 2).closest(".home-play"), b), "nothing is left over the Play button");
    await p.reload();
    assert.equal(await shown(), false, "not again in the same tab");
    const q = await person("opening, skipped", { intro: true });
    await q.goto(BASE);
    await q.waitForFunction(() => Object.keys(document.querySelector(".home")).some((k) => k.startsWith("__react"))); // the page is live
    await q.keyboard.press("Space");
    assert.equal(await q.locator(".intro").evaluate((e) => getComputedStyle(e).display), "none", "a key skips it");
    const r = await person("opening, less motion", { intro: true }, { viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    await r.goto(BASE);
    assert.equal(await r.locator(".intro").evaluate((e) => getComputedStyle(e).display), "none", "never for people who asked for less motion");
    // a phone: every page waits for one tap, which fills the screen and turns it; the pages after it don't ask again
    const t = await person("opening, phone", { intro: true }, { ...devices["Pixel 7"], viewport: { width: 839, height: 380 } });
    await t.addInitScript(() => {
      let on = null;
      Object.defineProperty(Document.prototype, "fullscreenElement", { configurable: true, get: () => on });
      Element.prototype.requestFullscreen = async function () { on = this; };
      ScreenOrientation.prototype.lock = async (o) => { window.__turned = o; };
    });
    for (const path of ["/", "/duel", "/how-to-play"]) {
      await t.goto(BASE + path);
      await t.waitForTimeout(1500);
      await t.getByRole("button", { name: /Tap to start/ }).tap();
      await t.waitForFunction(() => document.documentElement.dataset.intro === "off", null, { timeout: 6000 });
      assert.equal(await t.locator(".intro").evaluate((e) => getComputedStyle(e).display), "none", `${path}: the opening is gone`);
      assert.deepEqual(await t.evaluate(() => [!!document.fullscreenElement, window.__turned]), [true, "landscape"], `${path}: full and sideways`);
    }
    await t.goto(`${BASE}/online`);
    await t.getByRole("button", { name: /Tap to start/ }).tap();
    await t.getByRole("button", { name: "Create a party" }).waitFor();
  },

  async "teams: 3v3 on a phone, by touch alone: menu, hero, shop, abilities, plant and defuse"(note) {
    for (const [w, h] of [[839, 380], [720, 340]]) {
      const p = await person("teams", {}, { ...devices["Pixel 7"], viewport: { width: w, height: h } });
      await p.addInitScript(() => { delete Element.prototype.requestFullscreen; });
      const shot = async (n) => { if (process.env.DUEL_SHOTS) await p.screenshot({ path: `${process.env.DUEL_SHOTS}/teams-${w}-${n}.png` }); };
      const btn = (name) => p.getByRole("button", { name, exact: true });
      const seen = async (l, what) => { let b = await l.boundingBox(); for (let was = null; JSON.stringify(b) !== JSON.stringify(was);) { was = b; await p.waitForTimeout(80); b = await l.boundingBox(); } /* pages rise 14 px as they open */ assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1 && b.height >= 40, `${what} is on screen and big enough at ${w}×${h} (${JSON.stringify(b)})`); };
      await p.goto(BASE);
      await seen(p.getByRole("button", { name: "3v3 against bots" }), "the 3v3 button"); await p.getByRole("button", { name: "3v3 against bots" }).tap();
      await p.waitForTimeout(500); await p.getByRole("radio", { name: /^(Plant & Defuse|চার্জ মিশন)/ }).tap(); await p.getByRole("radio", { name: /Mirpur/ }).tap();
      await seen(p.locator(".home-play"), "Play"); await shot("setup"); await p.locator(".home-play").tap();
      await p.evaluate(() => { const r = Math.random; Math.random = () => 0.9 + r() * 0.1; }); // the bot teammates choose late, not the hero this test wants first
      await p.waitForURL(/\/select/); await p.waitForTimeout(800);
      for (const n of ["Delivery Bhai", "Darwan Chacha", "Ammu"]) { const l = p.locator(".sel-tile", { hasText: n }); await seen(l, n); assert.ok((await l.boundingBox()).height < 104, `${n}: a short card`); }
      await p.locator(".sel-tile", { hasText: "Bus Helper" }).tap(); await seen(p.locator(".sel-lock"), "Lock in"); await p.waitForTimeout(500); await shot("hero"); await p.locator(".sel-lock").tap();
      await p.waitForURL(/\/play/); await p.getByText("Tap to play").waitFor({ timeout: LOAD });
      await p.evaluate(() => { const g = window.__bl; g.bots.think = () => ({}); g.m.phaseT = 90; g.me.funds = 9000; Object.assign(g.m.charge, { state: "carried", carrier: g.me.id }); }); // time to look around; the bots stand still
      await p.touchscreen.tap(w / 2, 40); await btn("Shop").waitFor();
      const boxes = await p.locator(".tc-key").evaluateAll((els) => els.filter((e) => getComputedStyle(e).visibility === "visible").map((e) => { const r = e.getBoundingClientRect(); return { n: e.ariaLabel, l: r.left, t: r.top, r: r.right, b: r.bottom, round: r.width === r.height }; }));
      assert.equal(boxes.length, 14, "eight buttons, four abilities, the shop and Drop the Charge");
      for (const a of boxes) {
        assert.ok(a.l >= 0 && a.t >= 0 && a.r <= w && a.b <= h, `${a.n} is on screen`);
        for (const b of boxes) if (a !== b && a.round && b.round) assert.ok(Math.hypot(a.l + a.r - b.l - b.r, a.t + a.b - b.t - b.b) / 2 >= (a.r - a.l + b.r - b.l) / 2 - 1, `${a.n} and ${b.n} don't overlap at ${w}×${h}`);
          else if (a !== b) assert.ok(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t, `${a.n} and ${b.n} don't overlap at ${w}×${h}`);
      }

      // the shop: buy a rifle, sell it with a second tap, buy it and both abilities
      await btn("Shop").tap(); const buy = (id) => p.locator(`[data-buy="${id}"]`).tap(), mine = () => p.evaluate(() => { const g = window.__bl; return { gun: g.me.primary, C: g.me.charges.C, Q: g.me.charges.Q }; });
      await buy("lancer"); assert.equal((await mine()).gun, "lancer"); await shot("shop");
      await buy("lancer"); assert.equal((await mine()).gun, null, "a second tap sells it back");
      await buy("lancer"); await buy("C"); await buy("Q");
      assert.deepEqual(await mine().then((x) => [x.gun, x.C > 0, x.Q > 0]), ["lancer", true, true]);
      await p.getByRole("button", { name: "Done" }).tap(); await btn("Shop").waitFor();

      // out of the gate: an ability that aims first is cancelled by its own button, then placed with the fire button
      await p.evaluate(() => { const g = window.__bl; g.m.phaseT = 0.02; }); await p.waitForFunction(() => window.__bl.m.phase === "combat");
      await btn("Shop").waitFor({ state: "detached", timeout: 3000 }); // no shop in the fight
      const keys = await p.evaluate(() => { const g = window.__bl; g.me.ult = 99; const out = {}; for (const k of ["C", "Q", "E", "X"]) out[g.controls.hooks.aimable(k) ? "aim" : "now"] ??= k; return out; });
      note(JSON.stringify(keys)); assert.ok(keys.aim && keys.now, "one of each kind");
      const ab = p.locator(`.tc-ab${keys.aim}`), used = (k) => p.evaluate((k) => { const g = window.__bl; return k === "E" ? !g.ready("E") : k === "X" ? g.me.ult < 99 : g.me.charges[k]; }, k), was = await used(keys.aim);
      await ab.tap(); await p.waitForFunction(() => window.__bl.controls.aiming); await p.waitForTimeout(200); await shot("aim");
      await ab.tap(); await p.waitForFunction(() => !window.__bl.controls.aiming); assert.deepEqual(await used(keys.aim), was, "cancelled: still there");
      await ab.tap(); await p.waitForFunction(() => window.__bl.controls.aiming);
      const shots = await p.evaluate(() => window.__bl.me.shots); await btn("Shoot").tap();
      await p.waitForTimeout(500); assert.notDeepEqual(await used(keys.aim), was, "placed"); assert.equal(await p.evaluate(() => window.__bl.me.shots), shots, "without firing the gun");
      await p.waitForTimeout(500); const had = await used(keys.now); await p.locator(`.tc-ab${keys.now}`).tap(); await p.waitForTimeout(700); assert.notDeepEqual(await used(keys.now), had, "the other kind goes at once");

      // on the site with the Charge: the Plant button appears, a tap is not enough, a hold plants it; on the other side the same button defuses
      const cdp = await p.context().newCDPSession(p);
      const holdUse = async (name, done) => {
        await btn(name).waitFor(); const b = await btn(name).boundingBox();
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + 40, y: b.y + 25 }] });
        await p.waitForTimeout(700); await shot(name); await p.waitForFunction(done, null, { timeout: 30_000 });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      assert.equal(await btn("Plant").count(), 0, "no Plant button away from a site");
      await p.evaluate(() => {
        const g = window.__bl, m = g.m, C = m.map.size.x / m.map.w; let at;
        m.map.rows.forEach((row, r) => [...row].forEach((ch, c) => { if (!at && ch === "a" && [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => m.map.rows[r + a]?.[c + b] === "a"))) at = [r, c]; }));
        Object.assign(g.me.pos, { x: (at[1] + 0.5) * C, y: 0, z: (at[0] + 0.5) * C }); m.charge.state = "carried"; m.charge.carrier = g.me.id;
      });
      await holdUse("Plant", () => window.__bl.m.phase === "planted");
      await p.evaluate(() => { const g = window.__bl; g.m.round = 99; }); // after the swap
      await holdUse("Defuse", () => window.__bl.m.charge.state === "defused");
      await p.context().close();
    }
  },

  async "home: the duel and the party both fit without scrolling"() {
    const p = await person("home");
    for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [1024, 640]]) {
      await p.setViewportSize({ width, height });
      await p.goto(BASE);
      for (const el of [p.locator(".home-play"), p.getByRole("link", { name: "With friends" }), p.getByRole("button", { name: "3v3 against bots" })]) {
        await el.waitFor();
        await p.waitForTimeout(900); // the entrance animation
        const b = await el.boundingBox();
        assert.ok(b.y >= 0 && b.y + b.height <= height, `${await el.innerText()} is on screen at ${width}×${height} (bottom ${Math.round(b.y + b.height)})`);
      }
      await p.getByRole("button", { name: "3v3 against bots" }).click(); // the match panel: every choice, and Play, on screen
      for (const el of [p.getByRole("radio", { name: "Easy" }), p.getByRole("radio", { name: "Uttara" }), p.locator(".home-play")]) {
        const b = await el.boundingBox();
        assert.ok(b.y >= 56 && b.y + b.height <= height, `the match panel fits at ${width}×${height}`);
      }
    }
  },
};

let failed = 0;
const go = async ([name, run]) => {
  const notes = [], t = Date.now();
  let why = "";
  try { await run((s) => notes.push(s)); } catch (e) { why = e.message; failed++; }
  console.log(`${why ? "FAIL" : "PASS"}  ${name}  (${((Date.now() - t) / 1000).toFixed(1)} s)${notes.map((n) => `\n      · ${n}`).join("")}${why && `\n      ✗ ${why.split("\n").slice(0, 60).join("\n        ")}`}`);
};
const chosen = Object.entries(scenarios).filter(([n]) => !ONLY.length || ONLY.some((o) => n.startsWith(o)));
for (const one of chosen.filter(([n]) => n.startsWith("looks"))) await go(one); // alone: it times the frames
const rest = chosen.filter(([n]) => !n.startsWith("looks"));
await Promise.all([1, 2, 3, 4].map(async () => { while (rest.length) await go(rest.shift()); })); // more at once share one graphics card, and matches crawl
if (errors.length) { failed++; console.log(`FAIL  page errors\n      ✗ ${[...new Set(errors)].slice(0, 8).join("\n        ")}`); }
await browser.close();
process.exit(failed ? 1 : 0);
