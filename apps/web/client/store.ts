// Game files (models, textures, the sky) kept on this device in Cache Storage, so a visit after the first downloads
// nothing. The build lists every file with a hash of its content (next.config.ts): a file is fetched again only when
// its hash changes, and stored copies of old versions are deleted. The loaders read stored copies through blob: URLs.

/** "/textures/brick/color.webp" → [content hash, bytes] */
const MANIFEST: Record<string, [string, number]> = JSON.parse(process.env.NEXT_PUBLIC_ASSET_MANIFEST || "{}");
const STORE = "tokkor-files";
const urls = new Map<string, string>();

/** The stored copy of a game file once download() has run; the plain path otherwise (and for files the build didn't list). */
export const fileUrl = (path: string) => urls.get(path) ?? path;

/** Bytes still to fetch this visit; `update`: an earlier version is stored, so this is an update, not the first install. */
export interface Download { loaded: number; total: number; update: boolean }

const keyOf = (u: string) => { const x = new URL(u, location.href); return x.pathname + x.search; };

/** Fetches a file, reporting bytes as they arrive (taken back if it fails, so a retry doesn't count them twice). */
async function fetchCounting(url: string, add: (n: number) => void): Promise<Blob> {
  let got = 0;
  try {
    // no-store: the copy kept is the one in Cache Storage, not a second one in the browser's HTTP cache
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
    const parts: BlobPart[] = [];
    const reader = res.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) { parts.push(r.value); got += r.value.length; add(r.value.length); }
    return new Blob(parts, { type: res.headers.get("content-type") ?? "" });
  } catch (e) {
    add(-got);
    throw e;
  }
}

/** Makes every listed file available from this device, fetching only those missing or changed. Rejects if one can't be fetched (twice). */
export async function download(onProgress: (d: Download) => void): Promise<void> {
  // Cache Storage is missing on plain-http origins and can refuse (private windows): then files are kept in memory for this visit.
  const store = await globalThis.caches?.open(STORE).catch(() => null) ?? null;
  // Files kept under the game's first name move over instead of downloading again.
  if (store && await caches.has("breachline-files").catch(() => false)) {
    const old = await caches.open("breachline-files");
    for (const r of await old.keys()) { const hit = await old.match(r); if (hit) await store.put(r, hit).catch(() => {}); }
    await caches.delete("breachline-files");
  }
  const stored = new Set(((await store?.keys().catch(() => [])) ?? []).map((r) => keyOf(r.url)));
  const files = Object.entries(MANIFEST).filter(([path]) => !urls.has(path)).map(([path, [hash, size]]) => ({ path, size, key: `${path}?v=${hash}` }));
  const missing = files.filter((f) => !stored.has(f.key));
  const d: Download = { loaded: 0, total: missing.reduce((s, f) => s + f.size, 0), update: stored.size > 0 };
  const add = (n: number) => { d.loaded += n; onProgress({ ...d }); };
  onProgress({ ...d });
  await Promise.all(files.map(async (f) => {
    let blob = stored.has(f.key) ? await store!.match(f.key).then((r) => r?.blob()).catch(() => undefined) : undefined;
    if (!blob) {
      blob = await fetchCounting(f.key, add).catch(() => fetchCounting(f.key, add)); // one retry for a dropped connection
      await store?.put(f.key, new Response(blob, { headers: { "content-type": blob.type } })).catch(() => {}); // disk full: in memory this visit
    }
    urls.set(f.path, URL.createObjectURL(blob));
  }));
  // Old versions: everything in the store this build doesn't list (completed files stay, so a failed visit resumes).
  const keep = new Set(Object.entries(MANIFEST).map(([path, [hash]]) => `${path}?v=${hash}`));
  for (const r of (await store?.keys().catch(() => [])) ?? []) if (!keep.has(keyOf(r.url))) void store!.delete(r);
}
