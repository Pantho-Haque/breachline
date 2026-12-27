// The pictures Facebook, Messenger and WhatsApp show for a duel link and a party link: apps/web/public/ui/duel.jpg and
// party.jpg, from the heroes' portraits.
// Run again when the faces change: E2E_CHROME=<a Chrome> node tools/duel-card.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../apps/web/package.json", import.meta.url))("playwright-core");
const pub = new URL("../apps/web/public/", import.meta.url), data = (f, type) => `data:${type};base64,${readFileSync(new URL(f, pub)).toString("base64")}`;
const hero = (id, css) => `<img src="${data(`portraits/${id}-card.webp`, "image/webp")}" style="${css}">`;
const b = await chromium.launch(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {});
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
const draw = async (file, title, line, heroes) => {
  await p.setContent(`<style>@font-face{font-family:B;src:url(${data("fonts/baloo-da-2-bengali.woff2", "font/woff2")});font-weight:400 900}
body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;font-family:B;background:repeating-conic-gradient(from 0deg at 50% 70%,#ffcf1f 0 9deg,#ff8a00 9deg 18deg)}
img{position:absolute;height:900px;filter:drop-shadow(0 0 5px #fff) drop-shadow(0 0 5px #fff) drop-shadow(0 14px 18px #0006)}
h1{position:absolute;left:0;right:0;top:22px;margin:0;text-align:center;font-size:128px;line-height:1.15;font-weight:800;color:#ffe03a;-webkit-text-stroke:20px #c2132f;paint-order:stroke fill;transform:rotate(-2deg)}
p{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);margin:0;padding:6px 38px 2px;font-size:54px;font-weight:800;color:#fff;background:#12060f;border-radius:16px;white-space:nowrap}
b{position:absolute;left:50%;top:300px;transform:translate(-50%,0) rotate(-6deg);font:italic 900 150px "Arial Black",Arial;color:#fff;-webkit-text-stroke:16px #12060f;paint-order:stroke fill}</style>
${heroes}<b>VS</b><h1>${title}</h1><p>${line}</p>`);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: new URL(`ui/${file}.jpg`, pub).pathname, type: "jpeg", quality: 86 });
};
await draw("duel", "পারলে হারাও!", "টক্কর · ৭৫ সেকেন্ডের লড়াই", hero("mama", "left:30px;top:165px") + hero("rider", "right:30px;top:165px;transform:scaleX(-1)"));
const three = (ids, side, flip) => ids.map((id, i) => hero(id, `height:760px;top:${[215, 215, 185][i]}px;${side}:${[-95, 185, 35][i]}px;${flip}`)).join("");
await draw("party", "পার্টিতে আয়!", "টক্কর · বন্ধুদের সাথে ৩ বনাম ৩", three(["helper", "ammu", "mama"], "left", "") + three(["news", "guard", "rider"], "right", "transform:scaleX(-1)"));
await b.close();
