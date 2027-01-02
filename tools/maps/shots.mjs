// Player's-eye pictures of a map in the real renderer, to judge its look: node tools/maps/shots.mjs <id> <outDir>
//   Needs the dev server (E2E_URL, default http://localhost:3200) and E2E_CHROME. Views: [name, row, col, yaw°, pitch°, eye m];
//   yaw 0 looks north (up the grid), 90 west. SHOT="r,c,yaw,pitch,eye" takes one custom view, several apart with ";". SIZE=1920x1080 for large ones.
import { mkdirSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.E2E_PLAYWRIGHT ?? new URL("../../apps/web/node_modules/playwright-core/index.mjs", import.meta.url).href);
const VIEWS = {
  kiln: [["card", 26, 20, 0, 4]], driftyard: [["card", 24, 19, 0, 5]], saltworks: [["card", 26, 21, 0, 4]],
  gulshan2: [["t-spawn", 52, 39.5, 0], ["circle", 36, 45, 35, 4], ["mid-north", 24, 40, -20, 5], ["a-main", 41, 13, 0], ["a-site", 26, 10, -50], ["bank-lane", 25, 27, 30], ["b-site", 25, 70, 60], ["b-main", 45, 64, 0], ["market", 41, 41, -90], ["north-ave", 8, 14, -95], ["south-ave", 48, 66, 90], ["d-spawn", 3, 39, 180]],
  mirpur: [["t-spawn", 54, 39.5, 0, 6], ["circle", 50, 28, -40, 10], ["mid", 39, 34, 0, 3], ["under-station", 22, 45, 180, 8], ["a-main", 41, 12, 0], ["a-site", 26, 10, -50], ["b-site", 27, 70, 60], ["b-main", 41, 66, 0], ["hawkers", 35, 17, -90], ["platform-rd", 8, 14, -95], ["east-rd", 45, 68, 90], ["d-spawn", 3, 39, 180, 10]],
  uttara: [["t-spawn", 53, 38, 0], ["highway", 45, 62, 0, 4], ["highway-n", 16, 71, 190, 4], ["b-site", 26, 72, 60], ["arcade", 42, 38, -90], ["atrium", 33, 33, -40, 4], ["a-main", 44, 12, 0], ["a-site", 26, 10, -50, 5], ["mosque", 27, 20, 40, 8], ["north-rd", 8, 14, -95], ["bus-stand", 48, 12, -90, 3], ["d-spawn", 3, 41, 180]],
};
const [id, out] = process.argv.slice(2);
const views = process.env.SHOT ? process.env.SHOT.split(";").map((s, i) => [`custom${i || ""}`, ...s.split(",").map(Number)]) : VIEWS[id];
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.E2E_CHROME, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const [width, height] = (process.env.SIZE ?? "1280x720").split("x").map(Number);
const page = await browser.newPage({ viewport: { width, height } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text().slice(0, 300)));
if (process.env.PRESET) await page.addInitScript((preset) => localStorage.setItem("tokkor:v1:settings", JSON.stringify({ ...JSON.parse(localStorage.getItem("tokkor:v1:settings") ?? "{}"), preset })), process.env.PRESET); // low: what phones see
await page.goto(`${process.env.E2E_URL ?? "http://localhost:3200"}/play?map=${id}&hero=rider&allies=mama,helper&enemies=news,guard,ammu&difficulty=normal&mode=standard`);
await page.waitForFunction(() => window.__bl?.m?.time > 0, null, { timeout: 120_000 });
await page.waitForTimeout(2500); // textures upload, static shadows settle
for (const [name, r, c, yaw, pitch = 0, eye = 1.6] of views) {
  const url = await page.evaluate(([r, c, yaw, pitch, eye]) => {
    const R = window.__bl.renderer;
    R.adaptive = false; R.renderer.setPixelRatio(1);
    R.barrier.visible = false; // the place, not the match
    for (const a of R.avatars.values()) a.root.visible = false;
    const { renderer, scene, camera } = window.__bl.renderer, cam = camera.clone(false);
    cam.position.set(c * 2 + 1, eye, r * 2 + 1);
    cam.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, "YXZ");
    cam.layers.set(0);
    cam.updateMatrixWorld(true);
    renderer.render(scene, cam);
    return renderer.domElement.toDataURL("image/jpeg", 0.9);
  }, [r, c, yaw, pitch, eye]);
  writeFileSync(`${out}/${id}-${name}.jpg`, Buffer.from(url.split(",")[1], "base64"));
}
await browser.close();
