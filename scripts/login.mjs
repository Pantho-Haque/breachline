#!/usr/bin/env node
// Runs before every deploy (trackima's pattern): makes sure you're logged in to Vercel, and asks you to log in if not.
//   node scripts/login.mjs vercel       → vercel, plus the project link in apps/web/.vercel
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url).pathname;
const web = `${root}apps/web/`;
const quiet = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};
const ask = (title, cmd, args, cwd) => {
  console.log(`\n▶ ${title}`);
  if (spawnSync(cmd, args, { cwd, stdio: "inherit" }).status !== 0) { console.error(`✗ ${title} didn't finish. Nothing was deployed.`); process.exit(1); }
};

const checks = {
  vercel() {
    const who = () => quiet("pnpm", ["exec", "vercel", "whoami"], web);
    if (!who().ok) ask("Log in to Vercel", "pnpm", ["exec", "vercel", "login"], web);
    const user = who();
    if (!user.ok) { console.error("✗ Still not logged in to Vercel."); process.exit(1); }
    console.log(`✓ Vercel: ${user.out.trim().split("\n").at(-1)}`);
    // Without a link, Vercel would set up a project on its own. Ask instead: create or pick "breachline" once.
    if (!existsSync(`${web}.vercel/project.json`)) {
      ask('Link apps/web to your Vercel project (pick or create "breachline")', "pnpm", ["exec", "vercel", "link"], web);
    }
  },
};

const target = process.argv[2];
if (!checks[target]) { console.error("usage: node scripts/login.mjs vercel"); process.exit(2); }
checks[target]();
