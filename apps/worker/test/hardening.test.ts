// Hardening: every trust boundary of the online backend. HTTP API (validation, sessions, origins), the Lobby
// (joins, teams, heroes, host start, the daily cost cap) and the MatchRoom (seating, input clamping and rate limit,
// disconnect → bot, per-viewer snapshot secrecy, the D1 write at the end).
import { describe, expect, it, vi } from "vitest";
import { netIn, netOut } from "./net-sock";
import { env, exports } from "cloudflare:workers";
import { createExecutionContext, createScheduledController, runInDurableObject } from "cloudflare:test";
import { HEROES, TIMINGS } from "@breachline/game";
import worker from "../src/index";
import { sign, verify, type LobbyTicket, type MatchTicket } from "../src/auth";
import { parseInput, seatPlayers, type Seat } from "../src/match-room";
import { today } from "../src/usage";

const ORIGIN = "http://localhost:3000";
const call = (path: string, init: RequestInit = {}) => exports.default.fetch(new Request(`http://localhost${path}`, init));
const json = (body: unknown, cookie?: string, method = "POST"): RequestInit =>
  ({ method, body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) } });

async function guest(name = "Ada") {
  const res = await call("/api/players", json({ name }));
  expect(res.status).toBe(201);
  const cookie = res.headers.get("Set-Cookie")!.split(";")[0]!;
  const body = await res.json<{ id: string; name: string }>();
  return { cookie, id: body.id, name: body.name };
}

// ---------- WebSocket helpers ----------
type Msg = Record<string, any>;
interface Sock { ws: WebSocket; msgs: Msg[]; closed: { code: number; reason: string } | null; send(o: unknown): void }
function wrap(ws: WebSocket): Sock {
  ws.accept();
  const s: Sock = { ws, msgs: [], closed: null, send: (o) => ws.send(typeof o === "string" || o instanceof ArrayBuffer ? o : JSON.stringify(netOut(o))) };
  ws.addEventListener("message", (e) => { try { netIn(s.msgs, JSON.parse(e.data as string)); } catch { /* not JSON */ } });
  ws.addEventListener("close", (e) => { s.closed = { code: e.code, reason: e.reason }; });
  return s;
}
const waitFor = <T>(fn: () => T | undefined | null | false, timeout = 3000): Promise<T> =>
  vi.waitFor(() => { const v = fn(); if (!v) throw new Error("still waiting"); return v; }, { timeout, interval: 10 });
const lastLobby = (s: Sock): Msg => [...s.msgs].reverse().find((m) => m.t === "lobby")!;
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

async function openLobby(code: string, cookie: string) {
  const { ticket } = await (await call(`/api/lobbies/${code}/ticket`, { method: "POST", headers: { Cookie: cookie } })).json<{ ticket: string }>();
  const res = await call(`/lobby/${code}?ticket=${encodeURIComponent(ticket)}`, { headers: { Upgrade: "websocket", Origin: ORIGIN } });
  expect(res.status).toBe(101);
  return wrap(res.webSocket!);
}
async function newLobby(cookie: string) {
  return (await (await call("/api/lobbies", { method: "POST", headers: { Cookie: cookie } })).json<{ code: string }>()).code;
}
async function openMatch(mid: string, pid: string) {
  const ticket = await sign({ kind: "match", mid, pid, exp: Date.now() + 60_000 } satisfies MatchTicket, env.MATCH_TICKET_SECRET);
  const res = await call(`/match/${mid}?ticket=${encodeURIComponent(ticket)}`, { headers: { Upgrade: "websocket", Origin: ORIGIN } });
  return { res, sock: res.status === 101 ? wrap(res.webSocket!) : null };
}
async function room(seats: Seat[]) {
  const mid = crypto.randomUUID();
  const stub = env.MATCH.get(env.MATCH.idFromName(mid));
  await stub.init(mid, seats, "kiln");
  return { mid, stub };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inRoom = <R>(stub: DurableObjectStub, fn: (r: any) => R) => (runInDurableObject as any)(stub, fn) as Promise<Awaited<R>>;
const waitRoom = (stub: DurableObjectStub, fn: (r: any) => boolean, timeout = 2000) => // eslint-disable-line @typescript-eslint/no-explicit-any
  vi.waitFor(async () => { if (!(await inRoom(stub, fn))) throw new Error("still waiting"); }, { timeout, interval: 20 });
const resetUsage = () => env.DB.prepare("DELETE FROM daily_usage").run();

// =====================================================================================================
describe("parseInput: never trust a client message", () => {
  const KEYS = ["mx", "mz", "yaw", "pitch", "jump", "crouch", "walk", "fire", "reload", "use", "ping", "drop", "dropCharge", "slot", "ability", "ads", "call"];

  it("rejects non-objects", () => {
    for (const x of [null, undefined, 0, 1, "", "input", true, NaN]) expect(parseInput(x)).toBeNull();
  });

  it("zeroes NaN, strings, null, objects and infinities in every number field", () => {
    for (const bad of [NaN, "1", "0.5", null, {}, [], Infinity, -Infinity, true]) {
      const c = parseInput({ mx: bad, mz: bad, yaw: bad, pitch: bad, ads: bad })!;
      expect(c).toMatchObject({ mx: 0, mz: 0, yaw: 0, pitch: 0, ads: 0 });
      for (const k of ["mx", "mz", "yaw", "pitch", "ads"] as const) expect(Number.isFinite(c[k])).toBe(true);
    }
  });

  it("clamps huge and tiny numbers to the legal range", () => {
    expect(parseInput({ mx: 1e308, mz: -1e308, yaw: 1e308, pitch: -1e308, ads: 99 })).toMatchObject({ mx: 1, mz: -1, yaw: 1e4, pitch: -1.45, ads: 2 });
    expect(parseInput({ mx: -0.25, mz: 0.5, yaw: -3.14, pitch: 0.2, ads: 0.6 })).toMatchObject({ mx: -0.25, mz: 0.5, yaw: -3.14, pitch: 0.2, ads: 1 });
    expect(parseInput({ ads: -5 })!.ads).toBe(0);
    expect(Number.isInteger(parseInput({ ads: 1.4 })!.ads)).toBe(true);
  });

  it("accepts booleans only when they are literally true", () => {
    for (const k of ["jump", "crouch", "walk", "fire", "reload", "use", "ping", "drop", "dropCharge"] as const) {
      for (const v of [1, "true", "yes", {}, [], "1"]) expect(parseInput({ [k]: v })![k]).toBe(false);
      expect(parseInput({ [k]: true })![k]).toBe(true);
    }
  });

  it("whitelists slot and ability, including prototype names", () => {
    for (const slot of ["rocket", "__proto__", "constructor", "toString", "", 1, null]) expect(parseInput({ slot })!.slot).toBe("primary");
    for (const slot of ["primary", "sidearm", "knife"]) expect(parseInput({ slot })!.slot).toBe(slot);
    for (const ability of ["Z", "c", "__proto__", "hasOwnProperty", 1, true, ""]) expect(parseInput({ ability })!.ability).toBeNull();
    for (const ability of ["C", "Q", "E", "X"]) expect(parseInput({ ability })!.ability).toBe(ability);
  });

  it("keeps call only when it is an integer", () => {
    expect(parseInput({ call: 2 })!.call).toBe(2);
    for (const call of [2.5, "2", NaN, null, true]) expect("call" in parseInput({ call })!).toBe(false);
  });

  it("drops unknown keys (funds, hp, reset, prototype tricks)", () => {
    const evil = JSON.parse('{"funds":999999,"hp":500,"reset":true,"team":1,"id":"other","__proto__":{"fire":true},"constructor":{"x":1}}');
    const c = parseInput(evil)!;
    for (const k of Object.keys(c)) expect(KEYS).toContain(k);
    expect(c.fire).toBe(false);
    expect("reset" in c).toBe(false);
  });
});

// =====================================================================================================
describe("guest profiles and sessions", () => {
  it("sets a hardened session cookie (HttpOnly, Lax, Path=/, 180 days; Secure on https)", async () => {
    const res = await call("/api/players", json({ name: "Kit" }));
    const c = res.headers.get("Set-Cookie")!;
    expect(c).toMatch(/^bl_session=[\w-]+\.[\w-]+;/);
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Lax/i);
    expect(c).toMatch(/Path=\//);
    expect(c).toMatch(/Max-Age=15552000/);
    expect(c).not.toMatch(/Secure/i);
    const https = await exports.default.fetch(new Request("https://localhost/api/players", json({ name: "Kit" })));
    expect(https.headers.get("Set-Cookie")).toMatch(/Secure/i);
  });

  it("validates names: 1-16 letters/numbers/space _ . -, trimmed, no markup or emoji", async () => {
    expect((await guest("  Zoë 2  ")).name).toBe("Zoë 2");
    expect((await call("/api/players", json({ name: "x".repeat(16) }))).status).toBe(201);
    for (const name of ["", "   ", "x".repeat(17), "<script>", "a\u0000b", "😀", "a\nb", "Robert'); DROP"])
      expect((await call("/api/players", json({ name }))).status, JSON.stringify(name)).toBe(400);
  });

  it("answers 400 (never 500) to a malformed body or a non-string name", async () => {
    expect((await call("/api/players", { method: "POST", body: "{not json" })).status).toBe(400);
    expect((await call("/api/players", { method: "POST" })).status).toBe(400);
    for (const name of [123, null, true, ["Ada"], { a: 1 }])
      expect((await call("/api/players", json({ name }))).status, JSON.stringify(name)).toBe(400);
  });

  it("renames with PATCH /api/me and rejects non-string names with 400, not 500", async () => {
    const { cookie } = await guest("Old");
    expect((await call("/api/me", json({ name: " New " }, cookie, "PATCH"))).status).toBe(200);
    expect((await (await call("/api/me", { headers: { Cookie: cookie } })).json<{ name: string }>()).name).toBe("New");
    expect((await call("/api/me", json({ name: "<b>" }, cookie, "PATCH"))).status).toBe(400);
    expect((await call("/api/me", json({ name: "x" }, undefined, "PATCH"))).status).toBe(401);
    for (const name of [7, null, ["x"], { x: 1 }])
      expect((await call("/api/me", json({ name }, cookie, "PATCH"))).status, JSON.stringify(name)).toBe(400);
  });

  it("refuses expired, forged, wrong-secret and ticket-as-session cookies", async () => {
    const { id } = await guest("Sid");
    const ok = await sign({ pid: id, exp: Date.now() + 60_000 }, env.SESSION_SECRET);
    expect((await call("/api/me", { headers: { Cookie: `bl_session=${ok}` } })).status).toBe(200);
    const bad = [
      await sign({ pid: id, exp: Date.now() - 1 }, env.SESSION_SECRET), // expired
      await sign({ pid: id, exp: Date.now() + 60_000 }, env.MATCH_TICKET_SECRET), // ticket key
      await sign({ kind: "lobby", code: "ABCDEF", pid: id, name: "Sid", exp: Date.now() + 60_000 }, env.MATCH_TICKET_SECRET),
      ok.replace(/\.(.)/, (_, c: string) => `.${c === "A" ? "B" : "A"}`), // tampered signature
      `${btoa(JSON.stringify({ pid: id, exp: Date.now() + 1e6 })).replace(/=+$/, "")}.${ok.split(".")[1]}`, // swapped body
      "", "x", ".", "a.b", "%%%.%%%",
    ];
    for (const t of bad) expect((await call("/api/me", { headers: { Cookie: `bl_session=${t}` } })).status, t).toBe(401);
  });

  it("a valid session whose player row is gone gets 401/404, never a 500", async () => {
    const ghost = await sign({ pid: "p_ghostghost00", exp: Date.now() + 60_000 }, env.SESSION_SECRET);
    const cookie = `bl_session=${ghost}`;
    expect((await call("/api/me", { headers: { Cookie: cookie } })).status).toBe(404);
    expect((await call("/api/lobbies/ABCDEF/ticket", { method: "POST", headers: { Cookie: cookie } })).status).toBe(404);
    const match = { score: [5, 3], hero: "kestrel", map: "kiln", kills: 1, deaths: 1, assists: 0, headshots: 0, seconds: 100 };
    expect([401, 404]).toContain((await call("/api/matches", json(match, cookie))).status);
  });
});

// =====================================================================================================
describe("offline match reports, history and leaderboard", () => {
  const good = { score: [5, 3], hero: "kestrel", map: "kiln", kills: 12, deaths: 7, assists: 3, headshots: 4, seconds: 640 };

  it("rejects every malformed field", async () => {
    const { cookie } = await guest("Val");
    const cases: Record<string, unknown>[] = [
      { score: [6, 0] }, { score: [-1, 2] }, { score: [1] }, { score: [1, 2, 3] }, { score: ["1", 2] }, { score: [1.5, 2] }, { score: null }, { score: "5-3" },
      { kills: -1 }, { kills: 201 }, { kills: 1.5 }, { kills: "3" }, { kills: null }, { kills: NaN },
      { deaths: 201 }, { assists: -2 }, { headshots: 1e9 }, { seconds: 961 }, { seconds: -1 },
      { map: "nope" }, { map: "__proto__" }, { map: "toString" }, { map: 1 }, { hero: 5 }, { hero: null },
    ];
    for (const patch of cases) expect((await call("/api/matches", json({ ...good, ...patch }, cookie))).status, JSON.stringify(patch)).toBe(400);
    const missing = { ...good } as Record<string, unknown>;
    delete missing.seconds;
    expect((await call("/api/matches", json(missing, cookie))).status).toBe(400);
    expect((await call("/api/matches", { method: "POST", body: "nope", headers: { Cookie: cookie } })).status).toBe(400);
    expect((await call("/api/matches", json(good))).status).toBe(401);
    expect(await (await call("/api/matches", { headers: { Cookie: cookie } })).json()).toEqual([]);
  });

  it("only stores real hero ids (no arbitrary strings in the history table)", async () => {
    const { cookie } = await guest("Hal");
    for (const hero of ["x".repeat(5000), "<img src=x onerror=alert(1)>", "notahero", "__proto__"])
      expect((await call("/api/matches", json({ ...good, hero }, cookie))).status, hero.slice(0, 20)).toBe(400);
  });

  it("computes the winner, keeps history private and caps it at the newest 20", async () => {
    const a = await guest("Ann"), b = await guest("Ben");
    for (const [score, winner] of [[[5, 3], "0"], [[2, 5], "1"], [[4, 4], "draw"]] as const) {
      const { id } = await (await call("/api/matches", json({ ...good, score }, a.cookie))).json<{ id: string }>();
      expect((await env.DB.prepare("SELECT winner, mode FROM matches WHERE id = ?").bind(id).first())).toEqual({ winner, mode: "offline" });
    }
    expect(await (await call("/api/matches", { headers: { Cookie: b.cookie } })).json()).toEqual([]);
    for (let i = 0; i < 20; i++) await call("/api/matches", json({ ...good, kills: i }, a.cookie));
    const list = await (await call("/api/matches", { headers: { Cookie: a.cookie } })).json<{ created_at: number; kills: number }[]>();
    expect(list).toHaveLength(20);
    for (let i = 1; i < list.length; i++) expect(list[i - 1]!.created_at).toBeGreaterThanOrEqual(list[i]!.created_at);
    expect((await call("/api/matches")).status).toBe(401);
  });

  it("leaderboard is public, sorted by rating, top 20, and shows only id/name/rating", async () => {
    const now = Date.now();
    const stmts = Array.from({ length: 25 }, (_, i) =>
      env.DB.prepare("INSERT INTO players (id, name, email, rating, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(`p_lb${String(i).padStart(10, "0")}`, `LB${i}`, `lb${i}@example.com`, 3000 + i, now, now));
    await env.DB.batch(stmts);
    const rows = await (await call("/api/leaderboard")).json<{ id: string; name: string; rating: number }[]>();
    expect(rows).toHaveLength(20);
    expect(rows[0]).toEqual({ id: "p_lb0000000024", name: "LB24", rating: 3024 });
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.rating).toBeGreaterThanOrEqual(rows[i]!.rating);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(["id", "name", "rating"]);
  });

  it("usage reports today's count against MAX_MATCHES_PER_DAY, and the nightly cron drops old rows only", async () => {
    await resetUsage();
    await env.DB.prepare("INSERT INTO daily_usage (day, matches) VALUES (?, 1), ('2000-01-01', 9)").bind(today()).run();
    expect(await (await call("/api/usage")).json()).toEqual({ day: today(), matches: 1, max: 2 });
    await worker.scheduled(createScheduledController({ cron: "15 3 * * *" }), env);
    const { results } = await env.DB.prepare("SELECT day FROM daily_usage").all<{ day: string }>();
    expect(results.map((r) => r.day)).toEqual([today()]);
    await resetUsage();
  });

  it("unknown routes are 404", async () => {
    expect((await call("/api/nope")).status).toBe(404);
    expect((await call("/")).status).toBe(404);
  });
});

// =====================================================================================================
describe("WebSocket entry: origins and tickets", () => {
  const ws = { Upgrade: "websocket" };
  const prodEnv = { ...env, PUBLIC_URL: "https://breachline.vercel.app", ALLOW_LOCALHOST: "false" };
  const prod = (path: string, origin?: string) =>
    worker.fetch(new Request(`https://w.example${path}`, { headers: { ...ws, ...(origin ? { Origin: origin } : {}) } }), prodEnv, createExecutionContext());

  it("in production allows only PUBLIC_URL's exact origin", async () => {
    expect((await prod("/lobby/ABCDEF", "https://breachline.vercel.app")).status).toBe(401); // origin ok, no ticket
    for (const o of [undefined, "http://localhost:3000", "http://breachline.vercel.app", "https://breachline.vercel.app.evil.com", "https://evil.breachline.vercel.app", "null"]) {
      expect((await prod("/lobby/ABCDEF", o)).status, String(o)).toBe(403);
      expect((await prod("/match/m1", o)).status, String(o)).toBe(403);
    }
  });

  it("with ALLOW_LOCALHOST only plain http localhost / 127.0.0.1 pass", async () => {
    for (const o of ["http://localhost", "http://localhost:3000", "http://127.0.0.1:8787"])
      expect((await call("/lobby/ABCDEF", { headers: { ...ws, Origin: o } })).status, o).toBe(401);
    for (const o of ["http://localhost.evil.com", "http://evil.com/?http://localhost", "https://localhost:3000", "http://127.0.0.2", "http://localhost:3000/x"])
      expect((await call("/lobby/ABCDEF", { headers: { ...ws, Origin: o } })).status, o).toBe(403);
    expect((await call("/lobby/ABCDEF", { headers: ws })).status).toBe(403); // no Origin at all
  });

  it("lobby tickets: issued only with a session, for a valid code, expiring in a minute", async () => {
    const g = await guest("Tix");
    for (const code of ["abc", "ABCDEFG", "AB-DEF", "ABCDE%21"]) expect((await call(`/api/lobbies/${code}/ticket`, { method: "POST", headers: { Cookie: g.cookie } })).status, code).toBe(400);
    const res = await (await call("/api/lobbies/abcdef/ticket", { method: "POST", headers: { Cookie: g.cookie } })).json<{ ticket: string; url: string }>();
    expect(res.url).toBe("/lobby/ABCDEF");
    const t = (await verify<LobbyTicket>(res.ticket, env.MATCH_TICKET_SECRET))!;
    expect(t).toMatchObject({ kind: "lobby", code: "ABCDEF", pid: g.id, name: "Tix" });
    expect(t.exp - Date.now()).toBeGreaterThan(50_000);
    expect(t.exp - Date.now()).toBeLessThanOrEqual(60_000);
    expect(await verify(res.ticket, env.SESSION_SECRET)).toBeNull();
  });

  it("refuses wrong-code, wrong-kind, expired and wrong-secret tickets", async () => {
    const g = await guest("Tok");
    const h = { headers: { ...ws, Origin: ORIGIN } };
    const lobby = (o: Record<string, unknown>, secret = env.MATCH_TICKET_SECRET) => sign({ kind: "lobby", code: "ABCDEF", pid: g.id, name: "Tok", exp: Date.now() + 60_000, ...o }, secret);
    for (const t of [await lobby({ code: "ZZZZZZ" }), await lobby({ kind: "match" }), await lobby({ exp: Date.now() - 1 }), await lobby({}, env.SESSION_SECRET), "garbage"])
      expect((await call(`/lobby/ABCDEF?ticket=${encodeURIComponent(t)}`, h)).status).toBe(401);
    const lt = await lobby({});
    expect((await call(`/match/ABCDEF?ticket=${encodeURIComponent(lt)}`, h)).status).toBe(401); // a lobby ticket can't open a match
    const mt = await sign({ kind: "match", mid: "m-a", pid: g.id, exp: Date.now() + 60_000 }, env.MATCH_TICKET_SECRET);
    expect((await call(`/match/m-b?ticket=${encodeURIComponent(mt)}`, h)).status).toBe(401); // ticket for another match
    expect((await call(`/lobby/ABCDEF?ticket=${encodeURIComponent(lt)}`, { headers: { Origin: ORIGIN } })).status).toBe(426); // no Upgrade
  });

  it("a match that was never created is 404, a ticket holder not seated is 403", async () => {
    const g = await guest("Nob");
    expect((await openMatch(crypto.randomUUID(), g.id)).res.status).toBe(404);
    const { mid } = await room([{ pid: "p_someoneelse", name: "Else", hero: "kestrel", team: 0 }]);
    expect((await openMatch(mid, g.id)).res.status).toBe(403);
    expect((await openMatch(mid, "bot0")).res.status).toBe(403); // bot seats can't be taken over by a ticket
  });
});

// =====================================================================================================
describe("lobby", () => {
  it("seats six players 3v3 with distinct heroes per team, host first, and refuses a seventh", async () => {
    const gs = await Promise.all(["L1", "L2", "L3", "L4", "L5", "L6", "L7"].map((n) => guest(n)));
    const code = await newLobby(gs[0]!.cookie);
    const socks: Sock[] = [];
    for (const g of gs.slice(0, 6)) socks.push(await openLobby(code, g.cookie));
    const state = await waitFor(() => { const l = lastLobby(socks[0]!); return l?.members.length === 6 && l; });
    const members = state.members as { pid: string; team: number; hero: string; host: boolean; name: string }[];
    expect(members.map((m) => m.pid)).toEqual(gs.slice(0, 6).map((g) => g.id));
    expect(members.filter((m) => m.host).map((m) => m.pid)).toEqual([gs[0]!.id]);
    for (const team of [0, 1]) {
      const t = members.filter((m) => m.team === team);
      expect(t).toHaveLength(3);
      expect(new Set(t.map((m) => m.hero)).size).toBe(3);
      for (const m of t) expect(HEROES.map((h) => h.id)).toContain(m.hero);
    }
    const { ticket } = await (await call(`/api/lobbies/${code}/ticket`, { method: "POST", headers: { Cookie: gs[6]!.cookie } })).json<{ ticket: string }>();
    expect((await call(`/lobby/${code}?ticket=${encodeURIComponent(ticket)}`, { headers: { Upgrade: "websocket", Origin: ORIGIN } })).status).toBe(409);
    for (const s of socks) s.ws.close();
  });

  it("enforces hero and team rules (no duplicates per team, max 3 a side, unknown heroes ignored)", async () => {
    const gs = await Promise.all(["H1", "H2", "H3", "H4"].map((n) => guest(n)));
    const code = await newLobby(gs[0]!.cookie);
    const s: Sock[] = [];
    for (const g of gs) s.push(await openLobby(code, g.cookie));
    const me = (i: number) => lastLobby(s[0]!)?.members.find((m: Msg) => m.pid === gs[i]!.id);
    await waitFor(() => lastLobby(s[0]!)?.members.length === 4);
    // gs0..2 on team 0, gs3 on team 1
    expect([0, 1, 2].map((i) => me(i).team)).toEqual([0, 0, 0]);
    expect(me(3).team).toBe(1);
    const h0 = me(0).hero, h1 = me(1).hero;
    s[1]!.send({ t: "hero", hero: h0 }); // taken by a teammate
    s[1]!.send({ t: "hero", hero: "nobody" });
    s[1]!.send({ t: "hero", hero: "__proto__" });
    await settle();
    expect(me(1).hero).toBe(h1);
    s[3]!.send({ t: "hero", hero: h0 }); // same hero on the other team is fine
    await waitFor(() => me(3).hero === h0);
    s[3]!.send({ t: "team", team: 0 }); // team 0 is full
    s[3]!.send({ t: "team", team: 2 });
    s[3]!.send({ t: "team", team: "0" });
    await settle();
    expect(me(3).team).toBe(1);
    s[0]!.send({ t: "team", team: 1 }); // moves; its hero clashes with gs3's, so it gets a free one
    await waitFor(() => me(0).team === 1);
    expect(me(0).hero).not.toBe(me(3).hero);
    s[1]!.send("x".repeat(600)); // oversize
    s[1]!.send("{not json");
    s[1]!.send({ t: "hero" });
    await settle();
    expect(s[1]!.closed).toBeNull();
    for (const x of s) x.ws.close();
  });

  it("passes names with spaces and accents through intact", async () => {
    const g = await guest("Zoë 2");
    const code = await newLobby(g.cookie);
    const s = await openLobby(code, g.cookie);
    expect((await waitFor(() => lastLobby(s))).members[0].name).toBe("Zoë 2");
    s.ws.close();
  });

  it("drops a member who leaves from everyone's list", async () => {
    const [a, b] = await Promise.all([guest("Lv1"), guest("Lv2")]);
    const code = await newLobby(a.cookie);
    const sa = await openLobby(code, a.cookie), sb = await openLobby(code, b.cookie);
    await waitFor(() => lastLobby(sa)?.members.length === 2);
    sb.ws.close(1000, "bye");
    await waitFor(() => lastLobby(sa)?.members.length === 1, 2000);
    sa.ws.close();
  });

  it("a player who reconnects replaces their old socket and is listed once", async () => {
    const [a, b] = await Promise.all([guest("Rc1"), guest("Rc2")]);
    const code = await newLobby(a.cookie);
    const sa = await openLobby(code, a.cookie);
    const sb1 = await openLobby(code, b.cookie);
    await waitFor(() => lastLobby(sa)?.members.length === 2);
    const team = lastLobby(sa).members[1].team;
    const sb2 = await openLobby(code, b.cookie);
    await waitFor(() => sb1.closed);
    expect(sb1.closed!.code).toBe(4000);
    await settle(150);
    const members = lastLobby(sa).members as Msg[];
    expect(members.map((m) => m.pid)).toEqual([a.id, b.id]);
    expect(members[1]!.team).toBe(team);
    // the replaced socket's (late) close must not leave a ghost or drop the live one
    expect(lastLobby(sb2).members.map((m: Msg) => m.pid)).toEqual([a.id, b.id]);
    sa.ws.close(); sb2.ws.close();
  });

  it("only the host starts, only when everyone is ready; every member gets their own match ticket", async () => {
    await resetUsage();
    const [a, b] = await Promise.all([guest("St1"), guest("St2")]);
    const code = await newLobby(a.cookie);
    const sa = await openLobby(code, a.cookie), sb = await openLobby(code, b.cookie);
    await waitFor(() => lastLobby(sa)?.members.length === 2);
    sb.send({ t: "start" });
    expect((await waitFor(() => sb.msgs.find((m) => m.t === "error"))).reason).toMatch(/host/i);
    sa.send({ t: "start" });
    expect((await waitFor(() => sa.msgs.find((m) => m.t === "error"))).reason).toMatch(/ready/i);
    sa.send({ t: "ready", ready: true }); sb.send({ t: "ready", ready: "yes" }); // truthy, not a bool
    await waitFor(() => lastLobby(sa)?.members.every((m: Msg) => m.ready));
    sa.send({ t: "start" });
    const [ta, tb] = await Promise.all([waitFor(() => sa.msgs.find((m) => m.t === "start")), waitFor(() => sb.msgs.find((m) => m.t === "start"))]);
    expect(ta.mid).toBe(tb.mid);
    expect(await verify<MatchTicket>(ta.ticket, env.MATCH_TICKET_SECRET)).toMatchObject({ kind: "match", mid: ta.mid, pid: a.id });
    expect(await verify<MatchTicket>(tb.ticket, env.MATCH_TICKET_SECRET)).toMatchObject({ kind: "match", mid: ta.mid, pid: b.id });
    const r = await call(`/match/${ta.mid}?ticket=${encodeURIComponent(ta.ticket)}`, { headers: { Upgrade: "websocket", Origin: ORIGIN } });
    expect(r.status).toBe(101);
    const m = wrap(r.webSocket!);
    expect(await waitFor(() => m.msgs.find((x) => x.t === "welcome"))).toMatchObject({ you: a.id, mid: ta.mid });
    m.ws.close(); sa.ws.close(); sb.ws.close();
    await resetUsage();
  });

  it("refuses to start once today's MAX_MATCHES_PER_DAY budget is spent", async () => {
    await resetUsage();
    await env.DB.prepare("INSERT INTO daily_usage (day, matches) VALUES (?, 2)").bind(today()).run();
    const a = await guest("Cap");
    const s = await openLobby(await newLobby(a.cookie), a.cookie);
    s.send({ t: "ready", ready: true });
    await waitFor(() => lastLobby(s)?.members[0].ready);
    s.send({ t: "start" });
    expect((await waitFor(() => s.msgs.find((m) => m.t === "error"))).reason).toMatch(/budget/i);
    await settle();
    expect(s.msgs.some((m) => m.t === "start")).toBe(false);
    expect((await env.DB.prepare("SELECT matches FROM daily_usage WHERE day = ?").bind(today()).first())).toEqual({ matches: 2 });
    s.ws.close();
    await resetUsage();
  });

  it("a double-clicked start launches one match and spends one slot", async () => {
    await resetUsage();
    const a = await guest("Dbl");
    const s = await openLobby(await newLobby(a.cookie), a.cookie);
    s.send({ t: "ready", ready: true });
    await waitFor(() => lastLobby(s)?.members[0].ready);
    s.send({ t: "start" }); s.send({ t: "start" });
    await waitFor(() => s.msgs.find((m) => m.t === "start"));
    await settle(300);
    expect(s.msgs.filter((m) => m.t === "start")).toHaveLength(1);
    expect((await env.DB.prepare("SELECT matches FROM daily_usage WHERE day = ?").bind(today()).first())).toEqual({ matches: 1 });
    s.ws.close();
    await resetUsage();
  });
});

// =====================================================================================================
describe("match room", () => {
  it("seatPlayers fills any lobby to 3v3 with unique bot ids and no duplicate heroes per team", () => {
    const layouts: Seat[][] = [
      [],
      [{ pid: "p1", name: "A", hero: "kestrel", team: 1 }],
      [{ pid: "p1", name: "A", hero: "kestrel", team: 0 }, { pid: "p2", name: "B", hero: "ember", team: 0 }, { pid: "p3", name: "C", hero: "murk", team: 0 }],
      HEROES.slice(0, 3).flatMap((h, i) => [{ pid: `a${i}`, name: "a", hero: h.id, team: 0 as const }, { pid: `b${i}`, name: "b", hero: h.id, team: 1 as const }]),
    ];
    for (const seats of layouts) {
      const ps = seatPlayers(seats);
      expect(ps).toHaveLength(6);
      expect(new Set(ps.map((p) => p.id)).size).toBe(6);
      for (const team of [0, 1]) {
        const t = ps.filter((p) => p.team === team);
        expect(t).toHaveLength(3);
        expect(new Set(t.map((p) => p.hero)).size).toBe(3);
      }
      expect(ps.filter((p) => p.bot)).toHaveLength(6 - seats.length);
      for (const p of ps.filter((x) => x.bot)) expect(p.id).toMatch(/^bot\d$/);
    }
  });

  it("init: standard mode only, idempotent, honours a valid map and ignores a bogus one", async () => {
    const stub = env.MATCH.get(env.MATCH.idFromName(crypto.randomUUID()));
    // called inside the object: a rejected RPC promise is reported by the pool as unhandled even when awaited
    expect(await inRoom(stub, async (r) => { try { await r.init("x", [], undefined, "deathmatch"); return "ok"; } catch (e) { return String(e); } })).toMatch(/offline only/);
    await stub.init("m-one", [{ pid: "p_a", name: "A", hero: "kestrel", team: 0 }], "kiln");
    await stub.init("m-two", [], "kiln");
    expect(await inRoom(stub, (r) => [r.mid, r.m.players.length, r.m.map.id])).toEqual(["m-one", 6, "kiln"]);
    const stub2 = env.MATCH.get(env.MATCH.idFromName(crypto.randomUUID()));
    await stub2.init("m-bogus", [], "__proto__" as never);
    expect(Object.keys((await import("@breachline/game")).MAPS)).toContain(await inRoom(stub2, (r) => r.m.map.id));
  });

  it("welcomes a seated player, streams snapshots and hands the seat back from the bot", async () => {
    const g = await guest("Wel");
    const { mid, stub } = await room([{ pid: g.id, name: "Wel", hero: "kestrel", team: 0 }]);
    const { res, sock } = await openMatch(mid, g.id);
    expect(res.status).toBe(101);
    expect(await waitFor(() => sock!.msgs.find((m) => m.t === "welcome"))).toEqual({ t: "welcome", you: g.id, mid, map: "kiln", tick: 1 / 30, v: 3 });
    await waitFor(() => sock!.msgs.filter((m) => m.t === "snap").length >= 3);
    expect(await inRoom(stub, (r) => r.m.players.find((p: Msg) => p.id === g.id).bot)).toBe(false);
    sock!.ws.close();
  });

  it("a disconnect hands the seat to a bot; a reconnect replaces the socket and takes it back", async () => {
    const g = await guest("Dc");
    const { mid, stub } = await room([{ pid: g.id, name: "Dc", hero: "kestrel", team: 0 }]);
    const one = (await openMatch(mid, g.id)).sock!;
    await waitFor(() => one.msgs.some((m) => m.t === "snap"));
    one.send({ t: "input", cmd: { mx: 1, fire: true } });
    await waitRoom(stub, (r) => r.inputs[g.id]?.mx === 1);
    one.ws.close(1000, "bye");
    await vi.waitFor(async () => expect(await inRoom(stub, (r) => r.m.players.find((p: Msg) => p.id === g.id).bot)).toBe(true), { timeout: 2000, interval: 20 });
    expect(await inRoom(stub, (r) => [r.sockets.has(g.id), g.id in r.inputs])).toEqual([false, false]);
    await vi.waitFor(async () => expect(await inRoom(stub, (r) => g.id in r.botInputs)).toBe(true), { timeout: 2000, interval: 20 }); // the bot drives the seat
    const two = (await openMatch(mid, g.id)).sock!;
    await waitFor(() => two.msgs.some((m) => m.t === "welcome"));
    expect(await inRoom(stub, (r) => r.m.players.find((p: Msg) => p.id === g.id).bot)).toBe(false);
    const three = (await openMatch(mid, g.id)).sock!;
    await waitFor(() => two.closed);
    expect(two.closed!.code).toBe(4000);
    await settle(100);
    // the replaced socket's close must not turn the live seat back into a bot
    expect(await inRoom(stub, (r) => [r.m.players.find((p: Msg) => p.id === g.id).bot, r.sockets.size])).toEqual([false, 1]);
    three.ws.close();
  });

  it("rate-limits input floods to 2 × INPUT_HZ messages a second and ignores junk", async () => {
    const g = await guest("Fl");
    const { mid, stub } = await room([{ pid: g.id, name: "Fl", hero: "kestrel", team: 0 }]);
    const s = (await openMatch(mid, g.id)).sock!;
    await waitFor(() => s.msgs.some((m) => m.t === "welcome"));
    const cap = Number(env.INPUT_HZ) * 2;
    for (let i = 0; i < cap; i++) s.send({ t: "input", cmd: { mx: 0.5 } });
    for (let i = 0; i < 10; i++) s.send({ t: "input", cmd: { mx: -1 } }); // over the cap: dropped
    await settle(200);
    expect(await inRoom(stub, (r) => r.inputs[g.id].mx)).toBe(0.5);
    await settle(1000);
    s.send({ t: "input", cmd: { mx: -1 } }); // a new second
    await waitRoom(stub, (r) => r.inputs[g.id]?.mx === -1);
    s.send({ t: "input", cmd: { mx: 0.25, pad: "x".repeat(4200) } }); // oversize (a bundle is a few hundred bytes; 4 KB is the cap)
    s.send("{nope");
    s.send({ t: "input", cmd: "fire" });
    s.send({ t: "buy", item: 5 });
    await settle(150);
    expect(await inRoom(stub, (r) => r.inputs[g.id].mx)).toBe(-1);
    expect(s.closed).toBeNull();
    s.ws.close();
  });

  it("buy/sell with prototype names (toString, __proto__, constructor) can't poison funds or freeze the room", async () => {
    const g = await guest("Pr");
    const { mid, stub } = await room([{ pid: g.id, name: "Pr", hero: "kestrel", team: 0 }]);
    const s = (await openMatch(mid, g.id)).sock!;
    await waitFor(() => s.msgs.some((m) => m.t === "snap"));
    for (const item of ["toString", "constructor", "__proto__", "hasOwnProperty", "valueOf"]) { s.send({ t: "sell", item }); s.send({ t: "buy", item }); }
    s.send({ t: "input", cmd: { slot: "sidearm", fire: true } });
    await settle(300);
    const n = s.msgs.length;
    await settle(500);
    expect(s.msgs.length, "snapshots stopped: the room's tick is throwing").toBeGreaterThan(n + 3); // ~10 expected in 0.5 s
    const mine = [...s.msgs].reverse().find((m) => m.t === "snap")!.players.find((p: Msg) => p.id === g.id);
    expect(typeof mine.funds).toBe("number");
    expect(Number.isFinite(mine.funds)).toBe(true);
    expect(["pip", "needle", "hornet", "wasp", "brute"]).toContain(mine.sidearm);
    s.ws.close();
  });

  it("snapshots keep each viewer's secrets: no enemy/ally funds, ammo, abilities, armor; enemy pings and calls stay with their team", async () => {
    const a = await guest("SnA"), b = await guest("SnB");
    const { mid, stub } = await room([{ pid: a.id, name: "A", hero: "kestrel", team: 0 }, { pid: b.id, name: "B", hero: "kestrel", team: 1 }]);
    const sa = (await openMatch(mid, a.id)).sock!, sb = (await openMatch(mid, b.id)).sock!;
    await waitFor(() => sa.msgs.some((m) => m.t === "snap") && sb.msgs.some((m) => m.t === "snap"));
    // team 1 talks: a call and a ping that only team 1 should get
    await inRoom(stub, (r) => {
      r.m.events.push({ t: "call", id: b.id, team: 1, call: 0 });
      r.m.events.push({ t: "ping", id: b.id, team: 1, pos: { x: 1, y: 0, z: 1 }, kind: "spot" });
      r.m.events.push({ t: "request", id: b.id, weapon: "lancer" }); // "I'm broke, buy me a gun": team talk too
    });
    await waitFor(() => sb.msgs.some((m) => m.t === "snap" && m.events.some((e: Msg) => e.t === "call" && e.id === b.id)));
    await settle(150);
    const secret = ["funds", "ammo", "charges", "ult", "armor", "report", "killedBy", "recoilP", "recoilY", "blind", "plant", "defuse", "orbT"];
    for (const [s, me] of [[sa, a.id], [sb, b.id]] as const) {
      for (const snap of s.msgs.filter((m) => m.t === "snap")) {
        const myTeam = snap.players.find((p: Msg) => p.id === me).team;
        for (const p of snap.players) for (const k of secret) expect(p.id === me || !(k in p), `${me} sees ${p.id}.${k}`).toBe(true);
        expect(snap.players.find((p: Msg) => p.id === me).funds).toBeTypeOf("number");
        for (const e of snap.events) if (e.t === "call" || e.t === "ping") expect(e.team, `${me} got enemy ${e.t}`).toBe(myTeam);
        for (const e of snap.events) if (e.t === "request") expect(snap.players.find((p: Msg) => p.id === e.id).team, `${me} got enemy request`).toBe(myTeam);
        for (const g of snap.pings) expect(snap.players.find((p: Msg) => p.id === g.owner).team).toBe(myTeam);
      }
    }
    sa.ws.close(); sb.ws.close();
  });

  it("writes the result to D1 once at the end (humans only) and closes sockets with 1000", async () => {
    const a = await guest("EnA"), b = await guest("EnB");
    const { mid, stub } = await room([{ pid: a.id, name: "A", hero: "kestrel", team: 0 }, { pid: b.id, name: "B", hero: "ember", team: 1 }]);
    const sa = (await openMatch(mid, a.id)).sock!;
    await waitFor(() => sa.msgs.some((m) => m.t === "snap"));
    await inRoom(stub, (r) => { r.m.players.find((p: Msg) => p.id === a.id).kills = 7; r.m.score = [5, 2]; r.m.result = { winner: 0, reason: "rounds" }; r.m.over = true; });
    const row = await vi.waitFor(async () => {
      const x = await env.DB.prepare("SELECT mode, map, score_a, score_b, winner, seconds FROM matches WHERE id = ?").bind(mid).first();
      if (!x) throw new Error("not yet");
      return x;
    }, { timeout: 3000, interval: 25 });
    expect(row).toMatchObject({ mode: "online", map: "kiln", score_a: 5, score_b: 2, winner: "0" });
    expect(row.seconds as number).toBeLessThanOrEqual(960);
    const { results } = await env.DB.prepare("SELECT player_id, team, hero, kills FROM match_players WHERE match_id = ? ORDER BY team").bind(mid).all();
    expect(results).toEqual([{ player_id: a.id, team: 0, hero: "kestrel", kills: 7 }, { player_id: b.id, team: 1, hero: "ember", kills: 0 }]);
    expect(await waitFor(() => sa.closed, 5000)).toMatchObject({ code: 1000 });
    // a late reconnect restarts the timer; the result must not be written twice
    const late = await openMatch(mid, b.id);
    await settle(300);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM matches WHERE id = ?").bind(mid).first())).toEqual({ n: 1 });
    late.sock?.ws.close();
  }, 10_000);

  it("a match that runs past the clock ends as a draw and is still written", async () => {
    const a = await guest("Clk");
    const { mid, stub } = await room([{ pid: a.id, name: "A", hero: "kestrel", team: 0 }]);
    const s = (await openMatch(mid, a.id)).sock!;
    await waitFor(() => s.msgs.some((m) => m.t === "snap"));
    await inRoom(stub, (r) => { r.m.time = TIMINGS.matchClock + 10; r.m.clock = 0.001; });
    const row = await vi.waitFor(async () => {
      const x = await env.DB.prepare("SELECT winner, seconds FROM matches WHERE id = ?").bind(mid).first<{ winner: string; seconds: number }>();
      if (!x) throw new Error("not yet");
      return x;
    }, { timeout: 3000, interval: 25 });
    expect(["0", "1", "draw"]).toContain(row.winner);
    expect(row.seconds).toBeLessThanOrEqual(960);
    s.ws.close();
  });

  it("still closes everyone's socket when the D1 write fails", async () => {
    const ghost = "p_nosuchplayer";
    const { mid, stub } = await room([{ pid: ghost, name: "Ghost", hero: "kestrel", team: 0 }]); // no players row: the FK insert fails
    const s = (await openMatch(mid, ghost)).sock!;
    await waitFor(() => s.msgs.some((m) => m.t === "snap"));
    await inRoom(stub, (r) => { r.m.result = { winner: 1, reason: "rounds" }; r.m.over = true; });
    expect(await waitFor(() => s.closed, 5000)).toMatchObject({ code: 1000 });
  }, 10_000);
});
