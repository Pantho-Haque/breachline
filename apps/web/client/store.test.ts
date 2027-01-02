// The download on a bad connection: it tries again by itself, counts bytes once, and gives up in the end.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let calls = 0, plan: ("drop" | "stall" | "ok")[] = [];
beforeEach(() => {
  vi.useFakeTimers(); vi.resetModules(); calls = 0;
  process.env.NEXT_PUBLIC_ASSET_MANIFEST = JSON.stringify({ "/a.bin": ["h", 4] });
  vi.stubGlobal("location", { href: "http://x/" });
  vi.stubGlobal("fetch", async (_: string, o: { signal: AbortSignal }) => {
    const what = plan[calls++] ?? "ok";
    let sent = 0;
    const body = new ReadableStream({
      start(c) { o.signal.addEventListener("abort", () => c.error(new Error("aborted"))); },
      pull(c) {
        if (!sent++) return c.enqueue(new Uint8Array(2));
        if (what === "drop") return c.error(new Error("network"));
        if (what === "stall") return new Promise<void>(() => {});
        c.enqueue(new Uint8Array(2)); c.close();
      },
    });
    return new Response(body);
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("a dropped and a stalled connection are tried again, and bytes aren't counted twice", async () => {
  plan = ["drop", "stall", "ok"];
  const { download, fileUrl } = await import("./store");
  let last = { loaded: 0, total: 0 };
  const p = download((d) => { last = d; });
  await vi.advanceTimersByTimeAsync(60_000);
  await p;
  expect(calls).toBe(3); expect(last).toMatchObject({ loaded: 4, total: 4 });
  expect(fileUrl("/a.bin")).toMatch(/^blob:/);
});
it("gives up after five tries, so the player gets a Try again button", async () => {
  plan = Array(9).fill("drop");
  const { download } = await import("./store");
  const p = download(() => {}).then(() => "ok", () => "failed");
  await vi.advanceTimersByTimeAsync(120_000);
  expect(await p).toBe("failed"); expect(calls).toBe(5);
});

it("a phone leaves out what light graphics never read, and fetches a map once however often it is asked for", async () => {
  process.env.NEXT_PUBLIC_ASSET_MANIFEST = JSON.stringify({ "/maps/uttara.glb": ["h", 4], "/textures/sky.hdr": ["h", 4], "/textures/brick/normal.webp": ["h", 4], "/textures/brick/color.webp": ["h", 4], "/assets-glb/anims.glb": ["h", 4] });
  plan = [];
  const { download, fileUrl, forPhone, place } = await import("./store");
  const p = download(() => {}, forPhone); await vi.advanceTimersByTimeAsync(100); await p;
  expect(calls).toBe(2); expect(fileUrl("/textures/sky.hdr")).toBe("/textures/sky.hdr");
  const q = Promise.all([place("/maps/uttara.glb"), place("/maps/uttara.glb")]); await vi.advanceTimersByTimeAsync(100); await q;
  expect(calls).toBe(3); expect(fileUrl("/maps/uttara.glb")).toMatch(/^blob:/);
});

it("a computer waits for its own place only, in the model its graphics read, and sees another one arrive", async () => {
  const maps = Object.fromEntries(["mirpur", "uttara"].flatMap((m) => [`/maps/${m}.glb`, `/maps/${m}-hd.glb`, `/maps/${m}-ground.webp`]).map((f) => [f, ["h", 4]]));
  process.env.NEXT_PUBLIC_ASSET_MANIFEST = JSON.stringify({ ...maps, "/textures/sky.hdr": ["h", 4], "/assets-glb/heroes/mama.glb": ["h", 4], "/assets-glb/guns/lancer.glb": ["h", 4] });
  plan = [];
  const { download, fileUrl, forComputer, gather, mapFiles } = await import("./store");
  const first = mapFiles("mirpur", true);
  expect(first).toEqual(["/maps/mirpur-hd.glb", "/maps/mirpur-ground.webp"]);
  expect(mapFiles("mirpur", false)).toEqual(["/maps/mirpur.glb"]); expect(mapFiles("kiln", true)).toEqual([]);
  const p = download(() => {}, (f) => forComputer(f) || first.includes(f)); await vi.advanceTimersByTimeAsync(100); await p;
  expect(calls).toBe(4); // the sky, the hero and the two files of Mirpur
  plan = ["ok", "ok", "ok", "ok", "ok", "stall"]; // the second file hangs: the first is counted while it does
  let seen = { loaded: 0, total: 0 };
  const q = gather(mapFiles("uttara", true), (d) => { seen = d; }); await vi.advanceTimersByTimeAsync(1000);
  expect(seen).toMatchObject({ loaded: 6, total: 8 });
  await vi.advanceTimersByTimeAsync(30_000); await q;
  expect(fileUrl("/maps/uttara-hd.glb")).toMatch(/^blob:/);
});
