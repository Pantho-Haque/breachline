// Step 5b: the shop-sign atlas for the Dhaka maps: 40 invented signs (4 columns × 10 rows of 512 × 204 px; a sign is
// 2 × 0.8 m) in Bangla, drawn by headless Chromium so Bengali conjuncts shape correctly. Font: Noto Sans Bengali (OFL,
// from Google Fonts at build time; only the rendered atlas ships). No real brands, no phone numbers.
// Writes apps/web/public/textures/signs/color.webp. Needs Playwright's Chromium: npx playwright-core install chromium-headless-shell
// Usage (from apps/web): node ../../tools/maps/signs.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

if (!process.argv.includes("--force")) { console.error("Retired: tools/maps/textures.mjs makes this now, and running this would overwrite it (--force runs it anyway)."); process.exit(1); }

const root = new URL("../../", import.meta.url).pathname;
const { chromium } = await import(join(root, "apps/web/node_modules/playwright-core/index.mjs"));
export const SIGNS = [
  "মায়ের দোয়া স্টোর", "বিসমিল্লাহ ফার্মেসী", "নিউ ঢাকা টেইলার্স", "ভাই ভাই টেলিকম", "আল-আমিন হোটেল", "সততা ইলেকট্রনিক্স",
  "জননী ভ্যারাইটিজ স্টোর", "নিউ মডার্ন সেলুন", "হক বস্ত্রালয়", "আদর্শ লাইব্রেরি", "রূপসী বিউটি পার্লার", "বাংলা হোটেল",
  "মা ফার্মেসী", "সোনালী কম্পিউটার", "করিম ডেকোরেটর", "নিউ স্টার টেইলার্স", "রহমান ট্রেডার্স", "মদিনা জেনারেল স্টোর",
  "চাঁদ মিয়ার চা স্টল", "সবুজ বাংলা ফল ভান্ডার", "নিউ আলো অপটিক্স", "পদ্মা হার্ডওয়্যার", "মেঘনা ইলেকট্রিক", "বন্ধু মোবাইল সেন্টার",
  "শাপলা কনফেকশনারী", "আনন্দ বেকারি", "তাজ ফ্যাশন", "নূর জুয়েলার্স", "সেবা ডায়াগনস্টিক সেন্টার", "প্রিয় ফটোকপি",
  "নীলা ক্লথ স্টোর", "মিতালী ভাতের হোটেল", "সোনার বাংলা মিষ্টান্ন ভান্ডার", "স্বপ্ন সুজ", "সাথী ফার্নিচার", "দোয়েল স্টেশনারি",
  "নিউ সিটি ল্যাব", "আপন কিচেন মার্ট", "আশা ট্রাভেলস", "রিয়া কসমেটিকস",
];
const SUBS = ["পাইকারি ও খুচরা বিক্রেতা", "এখানে সকল প্রকার মালামাল পাওয়া যায়", "প্রোঃ মোঃ আব্দুল করিম", "স্থাপিত ১৯৯৮", ""];
// [background, text, accent]: the usual Dhaka sign palettes (green/red flex, yellow, white with red, blue)
const PAL = [["#0b6b3a", "#ffffff", "#ffd23a"], ["#c8161d", "#ffffff", "#ffe08a"], ["#ffd400", "#c8161d", "#0b3d91"], ["#ffffff", "#c8161d", "#0b6b3a"],
  ["#0b3d91", "#ffffff", "#ffd400"], ["#1d1d1f", "#ffd400", "#ffffff"], ["#e85d0c", "#ffffff", "#1d1d1f"], ["#6d1b7b", "#ffffff", "#ffd400"]];

const html = `<!doctype html><html><head>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@500;800&display=block">
</head><body style="margin:0"><canvas id="c" width="2048" height="2048"></canvas></body></html>`;
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "networkidle" });
const data = await page.evaluate(async ({ SIGNS, SUBS, PAL }) => {
  await document.fonts.load('800 80px "Noto Sans Bengali"', "বাংলা");
  await document.fonts.load('500 30px "Noto Sans Bengali"', "বাংলা");
  const c = document.getElementById("c"), x = c.getContext("2d"), CW = 512, CH = 204.8;
  SIGNS.forEach((name, i) => {
    const [bg, fg, ac] = PAL[(i * 5) % PAL.length], sub = SUBS[(i * 3) % SUBS.length], X = (i % 4) * CW, Y = Math.floor(i / 4) * CH;
    x.fillStyle = bg; x.fillRect(X, Y, CW, CH);
    x.fillStyle = ac; x.fillRect(X, Y + CH - 14, CW, 8); x.fillRect(X, Y + 6, CW, 6); // accent bands
    x.strokeStyle = "rgba(0,0,0,0.35)"; x.lineWidth = 6; x.strokeRect(X + 3, Y + 3, CW - 6, CH - 6);
    x.fillStyle = fg; x.textAlign = "center"; x.textBaseline = "middle";
    let size = 84; x.font = `800 ${size}px "Noto Sans Bengali"`;
    while (x.measureText(name).width > CW - 40 && size > 30) x.font = `800 ${(size -= 4)}px "Noto Sans Bengali"`;
    x.fillText(name, X + CW / 2, Y + (sub ? CH * 0.42 : CH / 2));
    if (sub) { x.font = '500 28px "Noto Sans Bengali"'; x.fillStyle = ac; x.fillText(sub, X + CW / 2, Y + CH * 0.78); }
    // weathering: a few streaks and a darker bottom edge
    const g = x.createLinearGradient(0, Y, 0, Y + CH); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(40,30,20,0.25)");
    x.fillStyle = g; x.fillRect(X, Y, CW, CH);
  });
  return c.toDataURL("image/webp", 0.86);
}, { SIGNS, SUBS, PAL });
await browser.close();
const dir = join(root, "apps/web/public/textures/signs");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "color.webp"), Buffer.from(data.split(",")[1], "base64"));
console.log(`signs: ${SIGNS.length} signs → public/textures/signs/color.webp`);
