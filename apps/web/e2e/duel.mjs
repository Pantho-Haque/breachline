// The "beat me" duel end to end, as two friends live it: Rafi plays all 75 seconds with real keys and shots, shares the
// poster and link, Nadia opens it in her own browser, loses, tries again, wins and sends it back. Plus what goes wrong
// around it: pausing, broken links, share sheets that fail, phones, small laptops.
//   node e2e/duel.mjs                       (a server on http://localhost:3200, or DUEL_URL=…; it needs __bl: `next dev`,
//                                            or a build with NEXT_PUBLIC_PERF=1)
//   DUEL_ONLY="phone,links" node e2e/duel.mjs   E2E_CHROME=<path>   DUEL_SW=1 (software graphics, much slower)
import assert from "node:assert/strict";
import { chromium, devices } from "playwright-core";

const BASE = (process.env.DUEL_URL ?? "http://localhost:3200").replace(/\/$/, "");
const ONLY = (process.env.DUEL_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const LOAD = 180_000;
const browser = await chromium.launch({
  ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}),
  args: [...(process.env.DUEL_SW ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]), "--mute-audio"],
});

/** Headless Chrome refuses pointer lock with GPU graphics on: a stand-in with the same events. `share`: what the share sheet does. */
const INIT = ({ share, profile }) => {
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
  if (profile && !localStorage.getItem("breachline:v1:profile")) localStorage.setItem("breachline:v1:profile", JSON.stringify(profile));
};

const errors = [];
async function person(who, opts = {}, view = { viewport: { width: 1280, height: 800 } }) {
  const context = await browser.newContext(view), page = await context.newPage();
  await page.addInitScript(INIT, opts);
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${who}: ${m.text().slice(0, 300)}`); });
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
const over = (page, ms = LOAD) => page.locator(".duel-over canvas.on").waitFor({ timeout: ms });
/** Skips to the end with these numbers on the board (the full 75 seconds are played once, by Rafi). */
const cut = async (page, stats) => { await page.evaluate((s) => { Object.assign(window.__bl.me, s); window.__bl.m.clock = 0.05; }, stats); await over(page); };
const quick = async (page, q) => { await page.goto(`${BASE}/play?duel=1&hero=ember&${q}`); await waitMatch(page); await begin(page); };
const urlIn = (s) => s.match(/https?:\S+/)[0];

const scenarios = {
  async "story: Rafi plays it all and shares, Nadia loses, tries again, wins, and dares Rafi back"(note) {
    const rafi = await person("Rafi", { share: "ok", profile: { name: "Player", hero: "ember", difficulty: "easy" } });
    await rafi.goto(BASE);
    await rafi.getByRole("link", { name: /Beat me/ }).click();
    await rafi.waitForURL(/\/duel/);
    await rafi.getByLabel("Your name on the poster").fill("Rafi");
    await rafi.getByRole("button", { name: "Start" }).click();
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
    await text(rafi, ".duel-score b", new RegExp(`^${shown}$`));
    note(`Rafi: ${me.kills} kills, ${me.headshots} headshots, ${me.deaths} deaths = ${shown} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    assert.equal(await rafi.evaluate(() => localStorage.getItem("breachline:v1:history")), null, "a duel isn't saved as a match");
    await rafi.getByRole("button", { name: "Challenge a friend" }).click();
    await rafi.waitForFunction(() => window.__shared.length);
    const sent = (await rafi.evaluate(() => window.__shared))[0], link = urlIn(sent.text);
    assert.equal(sent.file.type, "image/jpeg");
    assert.ok(sent.file.size > 60_000 && sent.file.size < 2_000_000, `a poster worth sending (${sent.file.size} bytes)`);

    const nadia = await person("Nadia", { profile: { name: "নাদিয়া", hero: "mend", difficulty: "hard" } });
    await nadia.goto(link);
    await text(nadia, ".duel-card", new RegExp(`Rafi scored ${shown} in`));
    await nadia.getByRole("button", { name: "Beat Rafi" }).click();
    const second = await waitMatch(nadia);
    assert.deepEqual(second, first, "her match is his: map, spots, guns, dice");
    assert.equal(await nadia.evaluate(() => window.__bl.me.hero), "mend", "with her own hero");
    await begin(nadia);
    await text(nadia, ".duel-chip", new RegExp(`beat Rafi: ${shown}`, "i"));
    await cut(nadia, { kills: 0, headshots: 0, deaths: 4 });
    await text(nadia, ".duel-side h2", /Rafi is still ahead/);
    await text(nadia, ".duel-score b", /^0$/);

    await nadia.getByRole("button", { name: "Try again" }).click();
    assert.deepEqual(await waitMatch(nadia), first, "trying again is the same match from the start");
    await begin(nadia);
    await nadia.evaluate((k) => { window.__bl.me.kills = k; }, me.kills + me.headshots + 3);
    await text(nadia, ".duel-chip.ahead", /ahead of Rafi/i);
    await cut(nadia, { deaths: 0, headshots: 0 });
    await text(nadia, ".duel-side h2", /You beat Rafi/);
    await nadia.getByRole("button", { name: "Copy link" }).click();
    await text(nadia, ".duel-note", /Link copied/);
    const back = urlIn((await nadia.evaluate(() => window.__copied))[0]);
    await rafi.goto(back);
    await text(rafi, ".duel-card", new RegExp(`নাদিয়া scored ${((me.kills + me.headshots + 3) * 100).toLocaleString("en")} in`));
    assert.equal(new URL(back).searchParams.get("s"), new URL(link).searchParams.get("s"), "still the same match");
  },

  async "pause: the clock stops, runs on, and leaving asks first"() {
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
    await text(p, ".pn-confirm", /Leave now\?/i);
  },

  async "links: broken, hostile and decorated ones"() {
    const p = await person("links");
    for (const q of ["", "m=kiln&s=5", "m=mirpur&s=99999999", "m=mirpur&s=abc", "m=constructor&s=5", "m=mirpur&m=uttara"]) {
      await p.goto(`${BASE}/duel?${q}`);
      await text(p, "h1", /পাড়ার লড়াই/);
      assert.equal(await p.getByRole("button", { name: "Start" }).count(), 1, `"${q}" offers a fresh duel`);
    }
    await p.goto(`${BASE}/duel?${new URLSearchParams({ m: "uttara", s: "5", h: "../../x", n: '<img src=x onerror="window.__bad=1">', p: "300", fbclid: "abc" })}`);
    await text(p, ".duel-card", /<img src=x onerr scored 300 in Uttara/);
    assert.equal(await p.evaluate(() => window.__bad), undefined, "a name is only ever text");
    await p.goto(`${BASE}/duel?m=uttara&s=5&n=Rafi&p=-50`);
    await text(p, "h1", /পাড়ার লড়াই/); // an impossible score: the match without a rival
    await p.goto(`${BASE}/duel?m=mirpur&s=5&n=Rafi&h=ember&p=1200&fbclid=abc`);
    const og = (k) => p.locator(`meta[property="og:${k}"]`).getAttribute("content");
    assert.match(await og("title"), /Rafi.*মিরপুর.*1,200/);
    const pic = await p.request.get(new URL(new URL(await og("image")).pathname, BASE).href);
    assert.ok(pic.ok() && /image\/jpeg/.test(pic.headers()["content-type"]), "the preview picture is there");
  },

  async "sharing: no share sheet, a failed one, a cancelled one, no clipboard"() {
    const want = { none: /Link copied/, fail: /Link copied/, cancel: /^$/, nothing: /https?:.*\/duel\?/ };
    await Promise.all(Object.entries(want).map(async ([share, said], i) => {
      const p = await person(`share ${share}`, { share });
      await quick(p, `m=${["mirpur", "gulshan2", "uttara", "mirpur"][i]}&s=${20 + i}&d=easy`);
      await cut(p, { kills: 5, headshots: 1, deaths: 0 });
      await p.getByRole("button", { name: "Challenge a friend" }).click();
      await p.waitForTimeout(600);
      await text(p, ".duel-note", said);
      assert.equal((await p.evaluate(() => window.__copied)).length, share === "none" || share === "fail" ? 1 : 0, `${share}: copied`);
      const [file] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Save poster" }).click()]);
      assert.equal(file.suggestedFilename(), "breachline-poster.jpg");
      await p.context().close();
    }));
  },

  async "phone: says what it needs, hands over the link, fits the screen"() {
    const p = await person("phone", {}, devices["Pixel 7"]);
    await p.goto(`${BASE}/duel?m=uttara&s=9&n=Rafi&h=mend&p=875`);
    await text(p, ".duel-card", /Rafi scored 875 .*keyboard and mouse/);
    assert.equal(await p.getByRole("button", { name: /Beat Rafi/ }).count(), 0, "no button that can't work");
    await p.getByRole("button", { name: "Copy link" }).click();
    await text(p, ".duel-card", /Link copied/);
    assert.match((await p.evaluate(() => window.__copied))[0], /\/duel\?m=uttara&s=9&n=Rafi/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
  },

  async "home: the duel and the party both fit without scrolling"() {
    const p = await person("home");
    for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [1024, 640]]) {
      await p.setViewportSize({ width, height });
      await p.goto(BASE);
      for (const el of [p.getByRole("link", { name: /Beat me/ }), p.getByRole("button", { name: /Create a party/i })]) {
        await el.waitFor();
        await p.waitForTimeout(900); // the entrance animation
        const b = await el.boundingBox();
        assert.ok(b.y >= 0 && b.y + b.height <= height, `${await el.innerText()} is on screen at ${width}×${height} (bottom ${Math.round(b.y + b.height)})`);
      }
    }
  },
};

let failed = 0;
await Promise.all(Object.entries(scenarios).filter(([n]) => !ONLY.length || ONLY.some((o) => n.includes(o))).map(async ([name, run]) => {
  const notes = [], t = Date.now();
  let why = "";
  try { await run((s) => notes.push(s)); } catch (e) { why = e.message; failed++; }
  console.log(`${why ? "FAIL" : "PASS"}  ${name}  (${((Date.now() - t) / 1000).toFixed(1)} s)${notes.map((n) => `\n      · ${n}`).join("")}${why && `\n      ✗ ${why.split("\n").slice(0, 8).join("\n        ")}`}`);
}));
if (errors.length) { failed++; console.log(`FAIL  page errors\n      ✗ ${[...new Set(errors)].slice(0, 8).join("\n        ")}`); }
await browser.close();
process.exit(failed ? 1 : 0);
