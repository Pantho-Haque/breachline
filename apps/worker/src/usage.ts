// The cost guard: at most MAX_MATCHES_PER_DAY online matches start per UTC day, so a busy day can never
// push the Durable Objects free tier past its cap mid-match. One 15-minute 3v3 ≈ 5,400 billed requests.

export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
/** "0" (or less) switches online play off; unset or junk falls back to 11. */
const maxPerDay = (env: { MAX_MATCHES_PER_DAY: string }) => {
  const n = Number.parseInt(env.MAX_MATCHES_PER_DAY, 10);
  return Number.isNaN(n) ? 11 : Math.max(0, n);
};

/** Claims a match slot for today. Returns false when today's budget is spent. */
export async function claimMatchSlot(env: { DB: D1Database; MAX_MATCHES_PER_DAY: string }, now = Date.now()): Promise<boolean> {
  const max = maxPerDay(env);
  if (max === 0) return false; // the INSERT below doesn't check the cap for a day's first match
  const row = await env.DB.prepare(
    `INSERT INTO daily_usage (day, matches) VALUES (?1, 1)
     ON CONFLICT(day) DO UPDATE SET matches = matches + 1 WHERE matches < ?2
     RETURNING matches`,
  ).bind(today(now), max).first<{ matches: number }>();
  return !!row;
}

export async function usage(env: { DB: D1Database; MAX_MATCHES_PER_DAY: string }) {
  const row = await env.DB.prepare("SELECT matches FROM daily_usage WHERE day = ?").bind(today()).first<{ matches: number }>();
  return { day: today(), matches: row?.matches ?? 0, max: maxPerDay(env) };
}
