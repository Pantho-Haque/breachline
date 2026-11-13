#!/usr/bin/env node
// Exports the production D1 database to <dir>/<date>.sql (gitignored: it holds player data).
//   pnpm run backup          → backups/2026-11-04.sql
// Restore into a fresh database with: pnpm wrangler d1 execute breachline --remote --file backups/<date>.sql
import { spawnSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../", import.meta.url).pathname;
const dir = join(root, process.argv[2] ?? "backups");
mkdirSync(dir, { recursive: true });
const file = join(dir, `${new Date().toISOString().slice(0, 10)}.sql`);
const r = spawnSync("pnpm", ["exec", "wrangler", "d1", "export", "breachline", "--remote", "--output", file], { cwd: join(root, "apps/worker"), stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);
console.log(`✓ ${file} (${(statSync(file).size / 1024).toFixed(0)} KB)`);
