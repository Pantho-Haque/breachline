#!/usr/bin/env node
// Puts what tools/cast/handling.py worked out for each character (assets-src/cast/handling/<who>.json) into one small file for
// the game: apps/web/client/handling.json. What the guns do is the same for everyone and kept once; the holds are per hero.
//   node tools/cast/handling.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const WHO = ["rider", "mama", "helper", "news", "guard", "ammu"], out = { guns: {}, who: {} };
for (const who of WHO) {
  const f = new URL(`../../assets-src/cast/handling/${who}.json`, import.meta.url);
  if (!existsSync(f)) { console.warn(`⚠ no ${who}.json: this hero keeps rider's hands (tools/cast/handling.py)`); out.who[who] = out.who.rider; continue; }
  const d = JSON.parse(readFileSync(f, "utf8")), guns = {};
  for (const [id, { show, plan, back, ...own }] of Object.entries(d.guns)) {
    out.guns[id] ??= { ...show, plan };
    if (JSON.stringify(out.guns[id].plan) !== JSON.stringify(plan)) own.plan = plan; // a hero whose hands take their own way
    guns[id] = own;
  }
  out.who[who] = { hands: d.hands, guns };
}
const to = new URL("../../apps/web/client/handling.json", import.meta.url), s = JSON.stringify(out);
writeFileSync(to, s + "\n");
console.log(`✓ handling.json: ${Object.keys(out.guns).length} guns, ${Math.round(s.length / 1024)} KB`);
