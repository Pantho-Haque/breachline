// Renders the hero portraits from the glb models and saves them to apps/web/public/portraits/.
// Needs the dev server (default http://localhost:3000) and playwright-core:
//   PW=/path/to/playwright-core/index.mjs CHROME=/path/to/chrome node tools/portraits.mjs [http://localhost:3200]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PW ?? "playwright-core");
const base = process.argv[2] ?? "http://localhost:3000";
const out = join(dirname(fileURLToPath(import.meta.url)), "../apps/web/public/portraits");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.goto(`${base}/dev/portraits`);
  await page.waitForFunction(() => window.__portraits, null, { timeout: 300000, polling: 500 });
  const shots = await page.evaluate(() => window.__portraits);
  if (shots.error) throw new Error(shots.error);
  for (const [name, url] of Object.entries(shots)) {
    const buf = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(join(out, `${name}.webp`), buf);
    console.log(name, `${(buf.length / 1024).toFixed(1)} KB`);
  }
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
} finally { await browser.close(); }
