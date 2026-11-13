import { describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { sign, verify } from "../src/auth";
import { parseInput, seatPlayers } from "../src/match-room";
import { claimMatchSlot } from "../src/usage";

const call = (path: string, init: RequestInit = {}) => exports.default.fetch(new Request(`http://localhost${path}`, init));
async function guest(name = "Ada") {
  const res = await call("/api/players", { method: "POST", body: JSON.stringify({ name }), headers: { "Content-Type": "application/json" } });
  const cookie = res.headers.get("Set-Cookie")!.split(";")[0]!;
  return { res, cookie, body: await res.json<{ id: string; name: string }>() };
}

describe("api", () => {
  it("is healthy and reports the protocol", async () => {
    expect(await (await call("/api/health")).json()).toEqual({ ok: true, protocol: 3 });
  });

  it("creates a guest with a signed session cookie", async () => {
    const { res, cookie, body } = await guest();
    expect(res.status).toBe(201);
    expect(cookie).toMatch(/^bl_session=/);
    const me = await (await call("/api/me", { headers: { Cookie: cookie } })).json<{ id: string; name: string }>();
    expect(me.id).toBe(body.id);
    expect((await call("/api/me")).status).toBe(401);
    expect((await call("/api/me", { headers: { Cookie: "bl_session=forged.token" } })).status).toBe(401);
  });

  it("rejects bad names", async () => {
    const res = await call("/api/players", { method: "POST", body: JSON.stringify({ name: "x".repeat(40) }) });
    expect(res.status).toBe(400);
  });

  it("records an offline match and lists it", async () => {
    const { cookie } = await guest("Bo");
    const match = { score: [5, 3], hero: "kestrel", map: "kiln", kills: 12, deaths: 7, assists: 3, headshots: 4, seconds: 640 };
    const res = await call("/api/matches", { method: "POST", body: JSON.stringify(match), headers: { Cookie: cookie } });
    expect(res.status).toBe(201);
    const list = await (await call("/api/matches", { headers: { Cookie: cookie } })).json<{ mode: string; kills: number }[]>();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ mode: "offline", kills: 12 });
    const bad = await call("/api/matches", { method: "POST", body: JSON.stringify({ ...match, score: [9, 0] }), headers: { Cookie: cookie } });
    expect(bad.status).toBe(400);
  });

  it("hands lobby tickets only to players with a session", async () => {
    const { cookie } = await guest("Cy");
    const { code } = await (await call("/api/lobbies", { method: "POST", headers: { Cookie: cookie } })).json<{ code: string }>();
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    const ok = await call(`/api/lobbies/${code}/ticket`, { method: "POST", headers: { Cookie: cookie } });
    expect(ok.status).toBe(200);
    expect((await call(`/api/lobbies/${code}/ticket`, { method: "POST" })).status).toBe(401);
  });

  it("refuses WebSockets from other origins and without a ticket", async () => {
    const ws = { Upgrade: "websocket" };
    expect((await call("/lobby/ABCDEF", { headers: { ...ws, Origin: "https://evil.example" } })).status).toBe(403);
    expect((await call("/lobby/ABCDEF", { headers: { ...ws, Origin: "http://localhost:3000" } })).status).toBe(401);
  });
});

describe("cost guard", () => {
  it("stops starting matches once today's budget is used", async () => {
    const day = Date.UTC(2026, 10, 4, 12);
    expect(await claimMatchSlot(env, day)).toBe(true);
    expect(await claimMatchSlot(env, day)).toBe(true);
    expect(await claimMatchSlot(env, day)).toBe(false); // MAX_MATCHES_PER_DAY = 2 in tests
    expect(await claimMatchSlot(env, day + 864e5)).toBe(true); // next UTC day
  });
});

describe("tickets and match input", () => {
  it("signs, verifies, expires and rejects tampering", async () => {
    const t = await sign({ kind: "match", mid: "m1", pid: "p1", exp: Date.now() + 1000 }, "secret");
    expect(await verify(t, "secret")).toMatchObject({ mid: "m1" });
    expect(await verify(t, "other")).toBeNull();
    expect(await verify(t.replace(/^./, "x"), "secret")).toBeNull();
    expect(await verify(await sign({ exp: Date.now() - 1 }, "secret"), "secret")).toBeNull();
  });

  it("clamps and whitelists every input field", () => {
    const cmd = parseInput({ mx: 9, mz: -9, yaw: Infinity, pitch: 5, fire: "yes", slot: "rocket", ability: "Z", jump: true })!;
    expect(cmd).toMatchObject({ mx: 1, mz: -1, yaw: 0, pitch: 1.45, fire: false, slot: "primary", ability: null, jump: true });
    expect(parseInput("nope")).toBeNull();
    expect(parseInput({ dropCharge: true })!.dropCharge).toBe(true);
    expect(parseInput({ dropCharge: 1 })!.dropCharge).toBe(false);
  });

  it("fills empty seats with bots to make 3v3, without duplicate heroes on a team", () => {
    const players = seatPlayers([{ pid: "p1", name: "Ada", hero: "kestrel", team: 0 }]);
    expect(players).toHaveLength(6);
    expect(players.filter((p) => p.team === 0)).toHaveLength(3);
    const team0 = players.filter((p) => p.team === 0).map((p) => p.hero);
    expect(new Set(team0).size).toBe(3);
    expect(players.filter((p) => p.bot)).toHaveLength(5);
  });
});
