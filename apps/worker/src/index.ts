// The game's API (through Vercel's /api proxy, same origin, cookie session) plus the two WebSocket
// entry points browsers open directly with a short signed ticket.
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { HEROES, MAPS, PROTOCOL } from "@breachline/game";
import { lobbyCode, randomId, sign, verify, type LobbyTicket, type MatchTicket, type Session } from "./auth";
import { scheduled } from "./jobs";
import { usage } from "./usage";

export { Lobby } from "./lobby";
export { MatchRoom } from "./match-room";

type AppEnv = { Bindings: Env; Variables: { pid: string | null } };
const app = new Hono<AppEnv>();
const SESSION_DAYS = 180;
const NAME = /^[\p{L}\p{N} _.-]{1,16}$/u;

app.use("/api/*", async (c, next) => {
  const s = await verify<Session>(getCookie(c, "bl_session"), c.env.SESSION_SECRET);
  c.set("pid", s?.pid ?? null);
  await next();
});
const needPlayer = (c: Context<AppEnv>) => c.get("pid") ?? null;

app.get("/api/health", (c) => c.json({ ok: true, protocol: PROTOCOL }));
app.get("/api/usage", async (c) => c.json(await usage(c.env)));

// Guest profile: a name and a signed cookie. Linking an email comes later (M6).
app.post("/api/players", async (c) => {
  const body = await c.req.json<{ name?: unknown }>().catch(() => ({} as { name?: unknown }));
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!NAME.test(name)) return c.json({ error: "Names are 1-16 letters, numbers, spaces, _ . -" }, 400);
  const id = randomId("p_"), now = Date.now();
  await c.env.DB.prepare("INSERT INTO players (id, name, created_at, last_seen_at) VALUES (?, ?, ?, ?)").bind(id, name, now, now).run();
  const token = await sign({ pid: id, exp: now + SESSION_DAYS * 864e5 }, c.env.SESSION_SECRET);
  setCookie(c, "bl_session", token, { httpOnly: true, secure: new URL(c.req.url).protocol === "https:", sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86400 });
  return c.json({ id, name }, 201);
});

app.get("/api/me", async (c) => {
  const pid = needPlayer(c);
  if (!pid) return c.json({ error: "no session" }, 401);
  const me = await c.env.DB.prepare(
    `SELECT p.id, p.name, p.rating, COUNT(mp.match_id) AS matches, COALESCE(SUM(mp.kills), 0) AS kills, COALESCE(SUM(mp.deaths), 0) AS deaths
     FROM players p LEFT JOIN match_players mp ON mp.player_id = p.id WHERE p.id = ? GROUP BY p.id`,
  ).bind(pid).first();
  if (!me) return c.json({ error: "no such player" }, 404);
  await c.env.DB.prepare("UPDATE players SET last_seen_at = ? WHERE id = ?").bind(Date.now(), pid).run();
  return c.json(me);
});

app.patch("/api/me", async (c) => {
  const pid = needPlayer(c);
  if (!pid) return c.json({ error: "no session" }, 401);
  const body = await c.req.json<{ name?: unknown }>().catch(() => ({} as { name?: unknown }));
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!NAME.test(name)) return c.json({ error: "bad name" }, 400);
  const { meta } = await c.env.DB.prepare("UPDATE players SET name = ? WHERE id = ?").bind(name, pid).run();
  if (!meta.changes) return c.json({ error: "no such player" }, 404);
  return c.json({ ok: true });
});

// Offline results are reported by the browser, so they count for history only, never for rating.
app.post("/api/matches", async (c) => {
  const pid = needPlayer(c);
  if (!pid) return c.json({ error: "no session" }, 401);
  const b = (await c.req.json<Record<string, unknown> | null>().catch(() => null)) ?? {}; // a "null" body parses too
  const int = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : null);
  const score = Array.isArray(b.score) ? b.score.map((x) => int(x, 5)) : [];
  const fields = { kills: int(b.kills, 200), deaths: int(b.deaths, 200), assists: int(b.assists, 200), headshots: int(b.headshots, 200), seconds: int(b.seconds, 960) };
  if (score.length !== 2 || score.includes(null) || Object.values(fields).includes(null) || !HEROES.some((h) => h.id === b.hero) || typeof b.map !== "string" || !Object.hasOwn(MAPS, b.map))
    return c.json({ error: "invalid match" }, 400);
  if (!(await c.env.DB.prepare("SELECT 1 FROM players WHERE id = ?").bind(pid).first())) return c.json({ error: "no such player" }, 401);
  const [a, z] = score as [number, number];
  const id = randomId("m_");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO matches (id, mode, map, score_a, score_b, winner, seconds, created_at) VALUES (?, 'offline', ?, ?, ?, ?, ?, ?)")
      .bind(id, b.map, a, z, a === z ? "draw" : a > z ? "0" : "1", fields.seconds, Date.now()),
    c.env.DB.prepare("INSERT INTO match_players (match_id, player_id, team, hero, kills, deaths, assists, headshots) VALUES (?, ?, 0, ?, ?, ?, ?, ?)")
      .bind(id, pid, b.hero, fields.kills, fields.deaths, fields.assists, fields.headshots),
  ]);
  return c.json({ id }, 201);
});

app.get("/api/matches", async (c) => {
  const pid = needPlayer(c);
  if (!pid) return c.json({ error: "no session" }, 401);
  const { results } = await c.env.DB.prepare(
    `SELECT m.id, m.mode, m.map, m.score_a, m.score_b, m.winner, m.seconds, m.created_at, mp.team, mp.hero, mp.kills, mp.deaths, mp.assists
     FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.player_id = ? ORDER BY m.created_at DESC LIMIT 20`,
  ).bind(pid).all();
  return c.json(results);
});

app.get("/api/leaderboard", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, name, rating FROM players ORDER BY rating DESC, last_seen_at DESC LIMIT 20").all();
  return c.json(results);
});

// ---------- online play ----------

app.post("/api/lobbies", async (c) => {
  if (!needPlayer(c)) return c.json({ error: "no session" }, 401);
  return c.json({ code: lobbyCode() }, 201);
});

app.post("/api/lobbies/:code/ticket", async (c) => {
  const pid = needPlayer(c);
  if (!pid) return c.json({ error: "no session" }, 401);
  const raw = c.req.param("code");
  if (!/^[A-Za-z0-9]{6}$/.test(raw)) return c.json({ error: "bad code" }, 400); // before toUpperCase: "ı" becomes "I", "ß" becomes "SS"
  const code = raw.toUpperCase();
  const p = await c.env.DB.prepare("SELECT name FROM players WHERE id = ?").bind(pid).first<{ name: string }>();
  if (!p) return c.json({ error: "no such player" }, 404);
  const ticket = await sign({ kind: "lobby", code, pid, name: p.name, exp: Date.now() + 60_000 } satisfies LobbyTicket, c.env.MATCH_TICKET_SECRET);
  return c.json({ ticket, url: `/lobby/${code}` });
});

function originAllowed(req: Request, env: Env) {
  const origin = req.headers.get("Origin");
  if (!origin) return false;
  if (env.ALLOW_LOCALHOST === "true" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  try { return origin === new URL(env.PUBLIC_URL).origin; } catch { return false; }
}

const forward = (req: Request, stub: { fetch(r: Request): Promise<Response> }, extra: Record<string, string>) => {
  const headers = new Headers(req.headers);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return stub.fetch(new Request(req.url, { headers }));
};

app.get("/lobby/:code", async (c) => {
  if (!originAllowed(c.req.raw, c.env)) return c.text("origin not allowed", 403);
  const t = await verify<LobbyTicket>(c.req.query("ticket"), c.env.MATCH_TICKET_SECRET);
  const code = c.req.param("code").toUpperCase();
  if (!t || t.kind !== "lobby" || t.code !== code) return c.text("bad ticket", 401);
  return forward(c.req.raw, c.env.LOBBY.get(c.env.LOBBY.idFromName(code)), { "x-pid": t.pid, "x-name": encodeURIComponent(t.name) });
});

app.get("/match/:id", async (c) => {
  if (!originAllowed(c.req.raw, c.env)) return c.text("origin not allowed", 403);
  const t = await verify<MatchTicket>(c.req.query("ticket"), c.env.MATCH_TICKET_SECRET);
  const mid = c.req.param("id");
  if (!t || t.kind !== "match" || t.mid !== mid) return c.text("bad ticket", 401);
  return forward(c.req.raw, c.env.MATCH.get(c.env.MATCH.idFromName(mid)), { "x-pid": t.pid });
});

export default { fetch: app.fetch, scheduled } satisfies ExportedHandler<Env>;
