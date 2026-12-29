// Dev-only: every finished video is kept on this device by itself, the last six, so leaving the result page loses nothing.
// The Record page shows them. Browser storage: clearing the site's data clears them, the download button is for good.
const STORE = "tokkor-my-videos", KEEP = 6;
export interface Kept { key: string; player: string; score: number; at: number; blob: Blob }

export async function keepClip(blob: Blob, player: string, score: number): Promise<boolean> {
  try {
    const c = await caches.open(STORE), at = Date.now();
    await c.put(`/my-video/${at}`, new Response(blob, { headers: { "content-type": blob.type, "x-player": encodeURIComponent(player), "x-score": String(score) } }));
    for (const old of (await c.keys()).slice(0, -KEEP)) await c.delete(old); // oldest first
    return true;
  } catch { return false; } // no storage (a private window, a full phone): the page must not say it was kept
}

export async function keptClips(): Promise<Kept[]> {
  try {
    const c = await caches.open(STORE), out: Kept[] = [];
    for (const k of await c.keys()) { const r = await c.match(k); if (r) out.push({ key: k.url, at: Number(k.url.split("/").pop()), player: decodeURIComponent(r.headers.get("x-player") ?? ""), score: Number(r.headers.get("x-score")), blob: await r.blob() }); }
    return out.reverse();
  } catch { return []; }
}

/** What a friend sees in the share sheet: tokkor-with-nanau.mp4. Any alphabet; only what a file name can't hold goes. */
export const fileName = (player: string) => `tokkor-with-${player.trim().replace(/[\\/:*?"<>|.\s\p{Cc}]+/gu, "-").replace(/^-+|-+$/g, "") || "me"}`;
export const clipFile = (b: Blob, player: string) => new File([b], `${fileName(player)}.${b.type.includes("mp4") ? "mp4" : "webm"}`, { type: b.type });
export function saveFile(f: File) {
  const a = document.createElement("a"), url = URL.createObjectURL(f);
  a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
