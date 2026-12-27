import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const ask = (site = "same-origin") => GET(new Request("https://x.test/api/ice", { headers: { "sec-fetch-site": site } }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("gives nothing without a key, and nothing to other sites", async () => {
  vi.stubEnv("TURN_KEY_ID", ""); vi.stubEnv("TURN_KEY_API_TOKEN", "");
  expect(await (await ask()).json()).toEqual([]);
  expect((await ask("cross-site")).status).toBe(403);
});
it("with a key: passes on the relay's login, never the key; a failing relay service is no relay, not an error", async () => {
  vi.stubEnv("TURN_KEY_ID", "id"); vi.stubEnv("TURN_KEY_API_TOKEN", "sesame");
  const turn = { urls: ["turn:t.test:3478"], username: "u", credential: "c" };
  const call = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ iceServers: [{ urls: ["stun:s.test"] }, turn] }, { status: 201 }));
  vi.stubGlobal("fetch", call);
  const said = await (await ask()).text();
  expect(JSON.parse(said)).toEqual([turn]);
  expect(said).not.toContain("sesame");
  expect((call.mock.calls[0]![1].headers as Record<string, string>).Authorization).toBe("Bearer sesame");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
  const r = await ask();
  expect([r.status, await r.json()]).toEqual([200, []]);
});
