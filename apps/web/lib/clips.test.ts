import { afterEach, describe, expect, it, vi } from "vitest";
import { fileName, keepClip, keptClips } from "./clips";

describe("the saved file's name", () => {
  it("has the player in it, in any alphabet", () => {
    expect(fileName("nanau")).toBe("tokkor-with-nanau");
    expect(fileName("রাফি")).toBe("tokkor-with-রাফি");
  });
  it("can't be broken by what a player typed", () => {
    expect(fileName("  ")).toBe("tokkor-with-me");
    expect(fileName("../../etc")).toBe("tokkor-with-etc");
    expect(fileName('a b/c\\d:"e"<f>|g?*\n')).not.toMatch(/[\s\\/:*?"<>|]/);
  });
});

describe("keeping videos", () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = () => { const m = new Map<string, Response>(); vi.stubGlobal("caches", { open: async () => ({ put: async (k: string, r: Response) => { m.set(k, r); }, keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (k: { url: string }) => m.delete(k.url), match: async (k: { url: string }) => m.get(k.url)?.clone() }) }); };
  it("keeps the last six, newest first, with the name and score", async () => {
    store(); const now = vi.spyOn(Date, "now");
    for (let i = 1; i <= 8; i++) { now.mockReturnValue(1000 + i); expect(await keepClip(new Blob(["x"], { type: "video/mp4" }), "রাফি", i * 100)).toBe(true); }
    now.mockRestore(); const kept = await keptClips();
    expect(kept.map((k) => k.score)).toEqual([800, 700, 600, 500, 400, 300]);
    expect(kept[0]!.player).toBe("রাফি");
  });
  it("says so when the browser has no storage", async () => {
    vi.stubGlobal("caches", { open: async () => { throw new Error("no"); } });
    expect(await keepClip(new Blob([]), "a", 1)).toBe(false); expect(await keptClips()).toEqual([]);
  });
});
