// Nightly cron (wrangler.jsonc "15 3 * * *"): keep the usage table small.
export async function scheduled(_event: ScheduledController, env: Env) {
  await env.DB.prepare("DELETE FROM daily_usage WHERE day < date('now', '-30 days')").run();
}
