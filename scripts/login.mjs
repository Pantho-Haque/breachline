#!/usr/bin/env node
// Runs before every deploy (trackima's pattern): makes sure you're logged in, and asks you to log in if not.
//   node scripts/login.mjs cloudflare   → wrangler, and the account must be the game's own (account_id in wrangler.jsonc)
//   node scripts/login.mjs vercel       → vercel, plus the project link in apps/web/.vercel
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url).pathname;
const web = `${root}apps/web/`, worker = `${root}apps/worker/`;
const quiet = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};
const ask = (title, cmd, args, cwd) => {
  console.log(`\n▶ ${title}`);
  if (spawnSync(cmd, args, { cwd, stdio: "inherit" }).status !== 0) { console.error(`✗ ${title} didn't finish. Nothing was deployed.`); process.exit(1); }
};

const checks = {
  cloudflare() {
    const login = () => quiet("pnpm", ["exec", "wrangler", "whoami"], worker);
    const loggedIn = (r) => r.ok && !/not authenticated|not logged in/i.test(r.out);
    if (!loggedIn(login())) ask("Log in to Cloudflare with the GAME's account (a browser window opens)", "pnpm", ["exec", "wrangler", "login"], worker);
    const who = login();
    if (!loggedIn(who)) { console.error("✗ Still not logged in to Cloudflare."); process.exit(1); }
    // The game has its own account so it can't use up your other Workers' free quota. Refuse any other account.
    const config = readFileSync(`${worker}wrangler.jsonc`, "utf8");
    const want = /"account_id"\s*:\s*"([^"]+)"/.exec(config)?.[1];
    if (!want || want.startsWith("REPLACE_")) {
      console.error("✗ Set account_id in apps/worker/wrangler.jsonc to the game account's id (shown below), then run this again.\n");
      console.log(who.out);
      process.exit(1);
    }
    if (!who.out.includes(want)) {
      console.error(`✗ Wrangler is logged in to a different account than ${want}. Run \`pnpm wrangler logout\` and log in with the game's account.`);
      process.exit(1);
    }
    if (/"database_id"\s*:\s*"REPLACE_/.test(config)) {
      console.error("✗ Create the database first: `pnpm wrangler d1 create breachline`, then paste its database_id into apps/worker/wrangler.jsonc.");
      process.exit(1);
    }
    console.log(`✓ Cloudflare: game account ${want}`);
  },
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
if (!checks[target]) { console.error("usage: node scripts/login.mjs cloudflare|vercel"); process.exit(2); }
checks[target]();
