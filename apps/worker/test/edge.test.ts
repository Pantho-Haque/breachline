// Edge cases on top of hardening.test.ts: hostile bodies and names, token malleability, lobby-code aliasing,
// the cost guard's kill switch and day boundary, non-object WebSocket messages, lobby start races, late joins.
import { describe, expect, it, vi } from "vitest";
import { netIn, netOut } from "./net-sock";
import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { sign, verify, type MatchTicket } from "../src/auth";
import { claimMatchSlot, today, usage } from "../src/usage";
import type { Seat } from "../src/match-room";

const ORIGIN = "http://localhost:3000";
const call = (path: string, init: RequestInit = {}) => exports.default.fetch(new Request(`http://localhost${path}`, init));
const raw = (body: string, cookie?: string, method = "POST"): RequestInit =>
  ({ method, body, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) } });
const json = (body: unknown, cookie?: string, method = "POST") => raw(JSON.stringify(body), cookie, method);

async function guest(name = "Ada") {
  const res = await call("/api/players", json({ name }));
  expect(res.status).toBe(201);
  const body = await res.json<{ id: string; name: string }>();
  return { cookie: res.headers.get("Set-Cookie")!.split(";")[0]!, id: body.id, name: body.name };
}

type Msg = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Sock { ws: WebSocket; msgs: Msg[]; closed: { code: number } | null; send(o: unknown): void }
function wrap(ws: WebSocket): Sock {
  ws.accept();
  const s: Sock = { ws, msgs: [], closed: null, send: (o) => ws.send(typeof o === "string" || o instanceof ArrayBuffer ? o : JSON.stringify(netOut(o))) };
  ws.addEventListener("message", (e) => { try { netIn(s.msgs, JSON.parse(e.data as string)); } catch { /* not JSON */ } });
  ws.addEventListener("close", (e) => { s.closed = { code: e.code }; });
  return s;
}
const waitFor = <T>(fn: () => T | undefined | null | false, timeout = 3000): Promise<T> =>
  vi.waitFor(() => { const v = fn(); if (!v) throw new Error("still waiting"); return v; }, { timeout, interval: 10 });
const settle = (ms = 100) => new Promise((r) => setTimeout(r, ms));
const lastLobby = (s: Sock): Msg | undefined => [...s.msgs].reverse().find((m) => m.t === "lobby");
const ws = { Upgrade: "websocket", Origin: ORIGIN };

async function newLobby(cookie: string) {
  return (await (await call("/api/lobbies", { method: "POST", headers: { Cookie: cookie } })).json<{ code: string }>()).code;
}
async function openLobby(code: string, cookie: string) {
  const { ticket } = await (await call(`/api/lobbies/${code}/ticket`, { method: "POST", headers: { Cookie: cookie } })).json<{ ticket: string }>();
  const res = await call(`/lobby/${code}?ticket=${encodeURIComponent(ticket)}`, { headers: ws });
  expect(res.status).toBe(101);
  return wrap(res.webSocket!);
}
const matchTicket = (mid: string, pid: string) => sign({ kind: "match", mid, pid, exp: Date.now() + 60_000 } satisfies MatchTicket, env.MATCH_TICKET_SECRET);
async function openMatch(mid: string, pid: string) {
  const res = await call(`/match/${mid}?ticket=${encodeURIComponent(await matchTicket(mid, pid))}`, { headers: ws });
  return { res, sock: res.status === 101 ? wrap(res.webSocket!) : null };
}
async function room(seats: Seat[]) {
  const mid = crypto.randomUUID();
  const stub = env.MATCH.get(env.MATCH.idFromName(mid));
  await stub.init(mid, seats, "kiln");
  return { mid, stub };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inDO = <R>(stub: DurableObjectStub, fn: (r: any) => R) => (runInDurableObject as any)(stub, fn) as Promise<Awaited<R>>;
const resetUsage = () => env.DB.prepare("DELETE FROM daily_usage").run();

// =====================================================================================================
describe("HTTP bodies that parse but aren't objects", () => {
  const good = { score: [5, 3], hero: "kestrel", map: "kiln", kills: 1, deaths: 1, assists: 0, headshots: 0, seconds: 100 };

  it("POST /api/matches answers 400 (not 500) to null, numbers, strings, arrays and booleans", async () => {
    const { cookie } = await guest("Nul");
    for (const body of ["null", "5", '"x"', "[]", "true", "[1,2]"]) expect((await call("/api/matches", raw(body, cookie))).status, body).toBe(400);
    expect((await call("/api/matches", json(good, cookie))).status).toBe(201);
  });

  it("POST /api/players and PATCH /api/me answer 400 to the same", async () => {
    const { cookie } = await guest("Nul2");
    for (const body of ["null", "5", '"Ada"', '["Ada"]', "false"]) {
      expect((await call("/api/players", raw(body))).status, body).toBe(400);
      expect((await call("/api/me", raw(body, cookie, "PATCH"))).status, body).toBe(400);
    }
  });

  it("a 1 MB body is a 400, not a crash", async () => {
    expect((await call("/api/players", json({ name: "x".repeat(1 << 20) }))).status).toBe(400);
    const { cookie } = await guest("Big");
    expect((await call("/api/matches", json({ ...good, map: "k".repeat(1 << 20) }, cookie))).status).toBe(400);
  });

  it("content type is not enforced (design: SameSite=Lax keeps cross-site form posts cookieless)", async () => {
    const res = await call("/api/players", { method: "POST", body: JSON.stringify({ name: "Txt" }), headers: { "Content-Type": "text/plain" } });
    expect(res.status).toBe(201);
  });
});

describe("profile names", () => {
  it("refuses invisible, bidi, control and markup characters", async () => {
    for (const name of ["a​b", "‮abc", "a\tb", "a\rb", "&amp;", "a\"b", "a'b", "a/b", "a\\b", "\u0007", "a;b", "﻿"])
      expect((await call("/api/players", json({ name }))).status, JSON.stringify(name)).toBe(400);
  });

  it("counts code points, not UTF-16 units, and trims Unicode whitespace", async () => {
    const astral = "\u{1D49C}".repeat(16); // 16 letters, 32 UTF-16 units: the regex and the D1 CHECK both count 16
    expect((await guest(astral)).name).toBe(astral);
    expect((await call("/api/players", json({ name: "\u{1D49C}".repeat(17) }))).status).toBe(400);
    expect((await guest("  Ada 　")).name).toBe("Ada");
    expect((await guest(`  ${"y".repeat(16)}  `)).name).toBe("y".repeat(16));
  });

  it("decomposed accents (NFD) are refused: \\p{M} isn't in the whitelist (known limitation, NFC works)", async () => {
    expect((await call("/api/players", json({ name: "Zoë" }))).status).toBe(400);
    expect((await guest("Zoë")).name).toBe("Zoë");
  });

  it("SQL-shaped names that pass the whitelist are stored literally", async () => {
    const g = await guest("x OR 1-1 --");
    expect((await (await call("/api/me", { headers: { Cookie: g.cookie } })).json<{ name: string }>()).name).toBe("x OR 1-1 --");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM players WHERE name = 'x OR 1-1 --'").first<{ n: number }>())!.n).toBe(1);
  });
});

describe("history and leaderboard ignore query strings", () => {
  it("limit/offset/order params can't widen or inject", async () => {
    const { cookie } = await guest("Qs");
    const qs = "?limit=100000&offset=-1&order=rating;DROP%20TABLE%20players--&pid=%27%20OR%201=1--";
    const lb = await (await call(`/api/leaderboard${qs}`)).json<unknown[]>();
    expect(lb.length).toBeLessThanOrEqual(20);
    expect(await (await call(`/api/matches${qs}`, { headers: { Cookie: cookie } })).json()).toEqual([]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM players").first()).toBeTruthy();
  });
});

// =====================================================================================================
describe("signed tokens", () => {
  it("every one-character change anywhere in a match ticket is refused at /match", async () => {
    const g = await guest("Flip");
    const { mid } = await room([{ pid: g.id, name: "F", hero: "kestrel", team: 0 }]);
    const t = await matchTicket(mid, g.id);
    for (let i = 0; i < t.length; i++) {
      if (t[i] === ".") continue;
      const flipped = t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
      expect(await verify(flipped, env.MATCH_TICKET_SECRET), `index ${i} of ${t.length}`).toBeNull();
    }
    // the last signature character carries 4 padding bits: changing only those must not give a second valid spelling
    const sig = t.split(".")[1]!;
    const last = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const idx = last.indexOf(sig.at(-1)!);
    const twin = t.slice(0, -1) + last[idx ^ 1];
    expect(await verify(twin, env.MATCH_TICKET_SECRET)).toBeNull();
    expect((await call(`/match/${mid}?ticket=${encodeURIComponent(twin)}`, { headers: ws })).status).toBe(401);
  });

  it("refuses extra segments, a missing exp and non-object payloads", async () => {
    const t = await sign({ pid: "p_x", exp: Date.now() + 60_000 }, "s");
    expect(await verify(`${t}.extra`, "s")).toBeNull();
    expect(await verify(`${t}.`, "s")).toBeNull();
    expect(await verify(await sign({ pid: "p_x" }, "s"), "s")).toBeNull(); // no exp: would never expire
    expect(await verify(await sign({ pid: "p_x", exp: "9999999999999" }, "s"), "s")).toBeNull();
    expect(await verify(await sign({ pid: "p_x", exp: Date.now() + 60_000 }, "s"), "s")).toMatchObject({ pid: "p_x" });
  });

  it("a session token in the ticket query (or vice versa) is refused", async () => {
    const g = await guest("Mix");
    const session = decodeURIComponent(g.cookie.split("=")[1]!);
    expect((await call(`/lobby/ABCDEF?ticket=${encodeURIComponent(session)}`, { headers: ws })).status).toBe(401);
    const lt = await sign({ kind: "lobby", code: "ABCDEF", pid: g.id, name: "Mix", exp: Date.now() + 60_000 }, env.MATCH_TICKET_SECRET);
    expect((await call("/api/me", { headers: { Cookie: `bl_session=${lt}` } })).status).toBe(401);
  });
});

describe("lobby codes", () => {
  it("only ASCII letters and digits: Unicode case folding can't alias another lobby", async () => {
    const g = await guest("Code");
    const post = (code: string) => call(`/api/lobbies/${encodeURIComponent(code)}/ticket`, { method: "POST", headers: { Cookie: g.cookie } });
    // "ı".toUpperCase() is "I", "ﬀ" becomes "FF", "ß" becomes "SS"
    for (const code of ["ıııııı", "abcdﬀ", "abcdß", "ABCDE\u0000", "ＡＢＣＤＥＦ", "x".repeat(1000), " ABCDEF", "ABCDE "])
      expect((await post(code)).status, JSON.stringify(code)).toBe(400);
    expect((await post("abc123")).status).toBe(200);
  });

  it("a lowercase /lobby/ path reaches the same lobby as the uppercase ticket", async () => {
    const g = await guest("Low");
    const code = await newLobby(g.cookie);
    const { ticket } = await (await call(`/api/lobbies/${code}/ticket`, { method: "POST", headers: { Cookie: g.cookie } })).json<{ ticket: string }>();
    const res = await call(`/lobby/${code.toLowerCase()}?ticket=${encodeURIComponent(ticket)}`, { headers: ws });
    expect(res.status).toBe(101);
    const s = wrap(res.webSocket!);
    await waitFor(() => lastLobby(s)?.members.length === 1);
    s.ws.close();
  });
});

// =====================================================================================================
describe("cost guard", () => {
  const at = (iso: string) => Date.parse(iso);

  it("MAX_MATCHES_PER_DAY=0 is a kill switch, negative too; empty or junk falls back to 11", async () => {
    await resetUsage();
    const day = at("2026-03-01T12:00:00Z");
    for (const max of ["0", "-3"]) {
      expect(await claimMatchSlot({ DB: env.DB, MAX_MATCHES_PER_DAY: max }, day), max).toBe(false);
      expect((await usage({ DB: env.DB, MAX_MATCHES_PER_DAY: max })).max).toBe(0);
    }
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM daily_usage").first()).toEqual({ n: 0 });
    for (const max of ["", "abc"]) expect((await usage({ DB: env.DB, MAX_MATCHES_PER_DAY: max })).max, max).toBe(11);
    await resetUsage();
  });

  it("the day flips exactly at midnight UTC", async () => {
    await resetUsage();
    const before = at("2026-12-31T23:59:59.999Z"), after = at("2027-01-01T00:00:00.000Z");
    expect(today(before)).toBe("2026-12-31");
    expect(today(after)).toBe("2027-01-01");
    expect(await claimMatchSlot(env, before)).toBe(true);
    expect(await claimMatchSlot(env, before)).toBe(true);
    expect(await claimMatchSlot(env, before)).toBe(false);
    expect(await claimMatchSlot(env, after)).toBe(true);
    await resetUsage();
  });

  it("concurrent claims never overshoot the cap", async () => {
    await resetUsage();
    const day = at("2026-05-05T05:05:05Z");
    const got = await Promise.all(Array.from({ length: 8 }, () => claimMatchSlot(env, day)));
    expect(got.filter(Boolean)).toHaveLength(2); // MAX_MATCHES_PER_DAY = 2 in tests
    expect(await env.DB.prepare("SELECT matches FROM daily_usage WHERE day = '2026-05-05'").first()).toEqual({ matches: 2 });
    await resetUsage();
  });
});

// =====================================================================================================
describe("lobby: hostile and flaky clients", () => {
  it("non-object JSON, binary frames and unknown kinds are ignored and the lobby keeps working", async () => {
    const [a, b] = await Promise.all([guest("Jn1"), guest("Jn2")]);
    const code = await newLobby(a.cookie);
    const sa = await openLobby(code, a.cookie), sb = await openLobby(code, b.cookie);
    await waitFor(() => lastLobby(sa)?.members.length === 2);
    const before = JSON.stringify(lastLobby(sa)!.members);
    for (const junk of ["null", "5", '"hero"', "[]", "true", "{}", new Uint8Array([123, 125]).buffer])
      sb.send(junk);
    sb.send({ t: "kick", pid: a.id });
    sb.send({ t: "lobby", members: [] });
    sb.send({ t: "team", team: 1, ready: true, hero: "__proto__", pid: a.id, host: true }); // only the team field counts
    await settle(200);
    expect(sa.closed).toBeNull();
    expect(sb.closed).toBeNull();
    const mem = lastLobby(sa)!.members as Msg[];
    expect(mem.map((m) => m.pid)).toEqual([a.id, b.id]);
    expect(mem[1]).toMatchObject({ team: 1, ready: false, host: false });
    expect(JSON.parse(before)[0]).toEqual(mem[0]);
    // still alive: a valid message after the junk is applied
    sb.send({ t: "ready", ready: true });
    await waitFor(() => lastLobby(sa)?.members[1].ready === true);
    sa.ws.close(); sb.ws.close();
  });

  it("ready toggling settles on the last message, and un-readying blocks the start", async () => {
    await resetUsage();
    const a = await guest("Tg");
    const s = await openLobby(await newLobby(a.cookie), a.cookie);
    for (let i = 0; i < 9; i++) s.send({ t: "ready", ready: i % 2 === 0 }); // ends on true
    s.send({ t: "ready", ready: false });
    s.send({ t: "start" });
    expect((await waitFor(() => s.msgs.find((m) => m.t === "error"))).reason).toMatch(/ready/i);
    expect(lastLobby(s)!.members[0].ready).toBe(false);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM daily_usage").first()).toEqual({ n: 0 });
    s.ws.close();
  });

  it("when the host leaves, the next member to join becomes host and can start", async () => {
    await resetUsage();
    const [a, b, c] = await Promise.all([guest("Hs1"), guest("Hs2"), guest("Hs3")]);
    const code = await newLobby(a.cookie);
    const sa = await openLobby(code, a.cookie), sb = await openLobby(code, b.cookie), sc = await openLobby(code, c.cookie);
    await waitFor(() => lastLobby(sb)?.members.length === 3);
    sa.ws.close(1000, "bye");
    const after = await waitFor(() => { const l = lastLobby(sb); return l?.members.length === 2 && l; });
    expect(after.members.map((m: Msg) => [m.pid, m.host])).toEqual([[b.id, true], [c.id, false]]);
    sc.send({ t: "ready", ready: true }); sb.send({ t: "ready", ready: true });
    await waitFor(() => lastLobby(sb)?.members.every((m: Msg) => m.ready));
    sc.send({ t: "start" });
    expect((await waitFor(() => sc.msgs.find((m) => m.t === "error"))).reason).toMatch(/host/i);
    sb.send({ t: "start" });
    await waitFor(() => sb.msgs.find((m) => m.t === "start") && sc.msgs.find((m) => m.t === "start"));
    sb.ws.close(); sc.ws.close();
    await resetUsage();
  });

  it("someone who joins while a start is in flight gets no ticket for a match they aren't seated in", async () => {
    await resetUsage();
    const [a, b, late] = await Promise.all([guest("Rs1"), guest("Rs2"), guest("Rs3")]);
    const code = await newLobby(a.cookie);
    const stub = env.LOBBY.get(env.LOBBY.idFromName(code));
    const sa = await openLobby(code, a.cookie), sb = await openLobby(code, b.cookie);
    sa.send({ t: "ready", ready: true }); sb.send({ t: "ready", ready: true });
    await waitFor(() => lastLobby(sa)?.members.length === 2 && lastLobby(sa)!.members.every((m: Msg) => m.ready));
    // hold the match room's init until we say go, so a join (and a leave) lands inside start()
    const gate = globalThis as { __go?: boolean };
    gate.__go = false;
    await inDO(stub, (lobby) => {
      const real = lobby.env.MATCH;
      lobby.env = { ...lobby.env, MATCH: {
        idFromName: (n: string) => real.idFromName(n),
        get: (id: DurableObjectId) => ({ init: async (...args: unknown[]) => {
          while (!gate.__go) await new Promise((r) => setTimeout(r, 10));
          return real.get(id).init(...args);
        } }),
      } };
    });
    sa.send({ t: "start" });
    await settle(50);
    const sl = await openLobby(code, late.cookie);
    await waitFor(() => lastLobby(sl)?.members.length === 3);
    gate.__go = true;
    const ta = await waitFor(() => sa.msgs.find((m) => m.t === "start"));
    await waitFor(() => sb.msgs.find((m) => m.t === "start"));
    await settle(150);
    expect(sl.msgs.some((m) => m.t === "start"), "the late joiner got a ticket for a match without a seat").toBe(false);
    expect(lastLobby(sl)!.members.find((m: Msg) => m.pid === late.id).ready).toBe(false);
    const mres = await openMatch(ta.mid, late.id);
    expect(mres.res.status).toBe(403);
    await inDO(stub, (lobby) => { lobby.env = env; });
    sa.ws.close(); sb.ws.close(); sl.ws.close();
    await resetUsage();
  });

  it("a member dropping mid-start doesn't stop the others getting their tickets", async () => {
    await resetUsage();
    const [a, b, c] = await Promise.all([guest("Dm1"), guest("Dm2"), guest("Dm3")]);
    const code = await newLobby(a.cookie);
    const stub = env.LOBBY.get(env.LOBBY.idFromName(code));
    const sa = await openLobby(code, a.cookie), sb = await openLobby(code, b.cookie), sc = await openLobby(code, c.cookie);
    for (const s of [sa, sb, sc]) s.send({ t: "ready", ready: true });
    await waitFor(() => lastLobby(sa)?.members.length === 3 && lastLobby(sa)!.members.every((m: Msg) => m.ready));
    const gate = globalThis as { __go2?: boolean };
    gate.__go2 = false;
    await inDO(stub, (lobby) => {
      const real = lobby.env.MATCH;
      lobby.env = { ...lobby.env, MATCH: {
        idFromName: (n: string) => real.idFromName(n),
        get: (id: DurableObjectId) => ({ init: async (...args: unknown[]) => {
          while (!gate.__go2) await new Promise((r) => setTimeout(r, 10));
          return real.get(id).init(...args);
        } }),
      } };
    });
    sa.send({ t: "start" });
    await settle(50);
    sb.ws.close(1000, "network blip");
    await settle(100);
    gate.__go2 = true;
    await waitFor(() => sa.msgs.find((m) => m.t === "start"));
    await waitFor(() => sc.msgs.find((m) => m.t === "start"));
    await inDO(stub, (lobby) => { lobby.env = env; });
    sa.ws.close(); sc.ws.close();
    await resetUsage();
  });
});

// =====================================================================================================
describe("match room: hostile and late clients", () => {
  it("non-object JSON, binary frames, overflowing numbers and unknown kinds never stall the room", async () => {
    const g = await guest("Mj");
    const { mid, stub } = await room([{ pid: g.id, name: "Mj", hero: "kestrel", team: 0 }]);
    const s = (await openMatch(mid, g.id)).sock!;
    await waitFor(() => s.msgs.some((m) => m.t === "snap"));
    for (const junk of ["null", "0", '"input"', "[]", "false", new Uint8Array(2000).buffer, '{"t":"input","cmd":null}', '{"t":"input","cmd":{"mx":1e999,"yaw":-1e999}}'])
      s.send(junk);
    s.send({ t: "end" }); s.send({ t: "score", score: [5, 0] }); s.send({ t: "buy", item: { length: 1 } }); s.send({ t: "request", item: null });
    await settle(150);
    const n = s.msgs.length;
    await settle(400);
    expect(s.msgs.length, "snapshots stopped").toBeGreaterThan(n + 3);
    expect(s.closed).toBeNull();
    expect(await inDO(stub, (r) => [r.m.over, r.m.score, r.inputs[g.id]?.mx ?? 0, r.inputs[g.id]?.yaw ?? 0])).toEqual([false, [0, 0], 0, 0]);
    s.ws.close();
  });

  it("the same ticket can reconnect mid-match within its lifetime; the old socket is replaced", async () => {
    const g = await guest("Same");
    const { mid } = await room([{ pid: g.id, name: "S", hero: "kestrel", team: 0 }]);
    const t = encodeURIComponent(await matchTicket(mid, g.id));
    const one = wrap((await call(`/match/${mid}?ticket=${t}`, { headers: ws })).webSocket!);
    await waitFor(() => one.msgs.some((m) => m.t === "welcome"));
    const two = wrap((await call(`/match/${mid}?ticket=${t}`, { headers: ws })).webSocket!);
    await waitFor(() => two.msgs.some((m) => m.t === "welcome"));
    expect((await waitFor(() => one.closed)).code).toBe(4000);
    two.ws.close();
  });

  it("after the match is over, a still-valid ticket is refused instead of opening a socket nobody closes", async () => {
    const a = await guest("Ov1");
    const { mid, stub } = await room([{ pid: a.id, name: "A", hero: "kestrel", team: 0 }]);
    const s = (await openMatch(mid, a.id)).sock!;
    await waitFor(() => s.msgs.some((m) => m.t === "snap"));
    await inDO(stub, (r) => { r.m.result = { winner: 0, reason: "rounds" }; r.m.over = true; });
    await waitFor(() => s.closed, 5000);
    const late = await openMatch(mid, a.id);
    expect(late.res.status).toBe(410);
    expect(await inDO(stub, (r) => [r.timer, r.sockets.size])).toEqual([null, 0]);
  }, 10_000);
});
