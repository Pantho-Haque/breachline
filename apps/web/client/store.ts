// Game files (models, textures, the sky) kept on this device in Cache Storage, so a visit after the first downloads
// nothing. The build lists every file with a hash of its content (next.config.ts): a file is fetched again only when
// its hash changes, and stored copies of old versions are deleted. The loaders read stored copies through blob: URLs.

/** "/textures/brick/color.webp" → [content hash, bytes] */
const MANIFEST: Record<string, [string, number]> = JSON.parse(process.env.NEXT_PUBLIC_ASSET_MANIFEST || "{}");
const STORE = "tokkor-files";
const urls = new Map<string, string>();

/** The stored copy of a game file once download() has run; the plain path otherwise (and for files the build didn't list). */
export const fileUrl = (path: string) => urls.get(path) ?? path;

/** The full guns come one by one behind the game (HeroStage.tsx, place()): until then the light ones are in hand. */
const FULL_GUN = /\/guns\/(small\/)?[^/]+\.glb$/;

/** What a phone waits for: it plays on light graphics, which read no sky and only the colour of a surface, and only the
 *  duel's places. Those come one at a time (place(), below); a file left out here still loads by its plain path if asked for. */
export const forPhone = (path: string) => !/\/heroes\/[^/]+\.glb$/.test(path) && !FULL_GUN.test(path) && !path.startsWith("/maps/") && !path.endsWith(".hdr") && (!path.startsWith("/textures/") || (path.endsWith("/color.webp") && !/^\/textures\/(salt|concrete|cap|wall|road|leafcard)\//.test(path)));
/** Computers don't need the phones' half-size models. Maps come as for a phone: the chosen place, then the others behind the menu. */
export const forComputer = (path: string) => !path.includes("/small/") && !FULL_GUN.test(path) && !path.startsWith("/maps/");
/** The files a match on `map` reads (world.ts THEMES): the detailed model and its floor, or the light model. None for a map drawn by code. */
export function mapFiles(map: string, detailed: boolean) {
  const hd = [`/maps/${map}-hd.glb`, `/maps/${map}-ground.webp`];
  return (detailed && hd.every((f) => MANIFEST[f]) ? hd : [`/maps/${map}.glb`]).filter((f) => MANIFEST[f]);
}

/** Bytes still to fetch this visit; `update`: an earlier version is stored, so this is an update, not the first install. */
export interface Download { loaded: number; total: number; update: boolean }

const keyOf = (u: string) => { const x = new URL(u, location.href); return x.pathname + x.search; };

const STALL = 20_000; // no bytes for this long: the connection is dead even if nobody said so
const TRIES = 5;
/** A pause before the next try: longer each time, over at once when the phone is back online. */
const pause = (n: number) => new Promise<void>((r) => { const go = () => { clearTimeout(t); globalThis.removeEventListener?.("online", go); r(); }, t = setTimeout(go, Math.min(8000, 500 * 2 ** n)); globalThis.addEventListener?.("online", go); });

/** Fetches a file, reporting bytes as they arrive (taken back if it fails, so a retry doesn't count them twice). */
async function fetchCounting(url: string, add: (n: number) => void): Promise<Blob> {
  let got = 0;
  const stop = new AbortController();
  let dead = setTimeout(() => stop.abort(), STALL);
  const alive = () => { clearTimeout(dead); dead = setTimeout(() => stop.abort(), STALL); };
  try {
    // no-store: the copy kept is the one in Cache Storage, not a second one in the browser's HTTP cache
    const res = await fetch(url, { cache: "no-store", signal: stop.signal });
    if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
    const parts: BlobPart[] = [];
    const reader = res.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) { parts.push(r.value); alive(); got += r.value.length; add(r.value.length); }
    return new Blob(parts, { type: res.headers.get("content-type") ?? "" });
  } catch (e) {
    add(-got);
    throw e;
  } finally { clearTimeout(dead); }
}

/** A few tries, so a lift, a tunnel or a load-shedding router doesn't end the download. */
async function fetchFile(url: string, add: (n: number) => void): Promise<Blob> {
  for (let n = 0; ; n++) try { return await fetchCounting(url, add); } catch (e) { if (n >= TRIES - 1) throw e; await pause(n); }
}

const getting = new Map<string, Promise<void>>();
/** Bytes here so far of the files place() is fetching. */
const got = new Map<string, number>();
/** One file kept on this device: a map, a full gun. Asked for twice at once, it is fetched once. */
export function place(path: string): Promise<void> {
  const known = MANIFEST[path];
  if (!known || urls.has(path)) return Promise.resolve();
  let job = getting.get(path);
  if (!job) {
    const key = `${path}?v=${known[0]}`;
    job = (async () => {
      const store = await globalThis.caches?.open(STORE).catch(() => null) ?? null;
      let blob = await store?.match(key).then((r) => r?.blob()).catch(() => undefined);
      if (!blob) { blob = await fetchFile(key, (n) => got.set(path, (got.get(path) ?? 0) + n)); await store?.put(key, new Response(blob, { headers: { "content-type": blob.type } })).catch(() => {}); }
      urls.set(path, URL.createObjectURL(blob));
    })().finally(() => { getting.delete(path); got.delete(path); });
    getting.set(path, job);
  }
  return job;
}

/** place() for several, reporting the bytes as they come, also of those already on their way. */
export async function gather(paths: string[], onProgress: (d: Download) => void): Promise<void> {
  const need = paths.filter((p) => MANIFEST[p] && !urls.has(p));
  if (!need.length) return;
  const size = (p: string) => MANIFEST[p]![1], total = need.reduce((n, p) => n + size(p), 0);
  const jobs = Promise.all(need.map(place));
  const tell = setInterval(() => { // nothing fetched yet: it may be coming from this device, which needs no bar
    const loaded = need.reduce((n, p) => n + (urls.has(p) ? size(p) : got.get(p) ?? 0), 0);
    if (loaded) onProgress({ loaded, total, update: false });
  }, 150);
  try { await jobs; } finally { clearInterval(tell); }
}

/** Makes every listed file (`want`: only those) available from this device, fetching only those missing or changed. Rejects if one can't be fetched. */
export async function download(onProgress: (d: Download) => void, want = (_path: string) => true): Promise<void> {
  // Cache Storage is missing on plain-http origins and can refuse (private windows): then files are kept in memory for this visit.
  const store = await globalThis.caches?.open(STORE).catch(() => null) ?? null;
  // Files kept under the game's first name move over instead of downloading again.
  if (store && await caches.has("breachline-files").catch(() => false)) {
    const old = await caches.open("breachline-files");
    for (const r of await old.keys()) { const hit = await old.match(r); if (hit) await store.put(r, hit).catch(() => {}); }
    await caches.delete("breachline-files");
  }
  const stored = new Set(((await store?.keys().catch(() => [])) ?? []).map((r) => keyOf(r.url)));
  const files = Object.entries(MANIFEST).filter(([path]) => !urls.has(path) && want(path)).map(([path, [hash, size]]) => ({ path, size, key: `${path}?v=${hash}` }));
  const missing = files.filter((f) => !stored.has(f.key));
  const d: Download = { loaded: 0, total: missing.reduce((s, f) => s + f.size, 0), update: stored.size > 0 };
  const add = (n: number) => { d.loaded += n; onProgress({ ...d }); };
  onProgress({ ...d });
  await Promise.all(files.map(async (f) => {
    let blob = stored.has(f.key) ? await store!.match(f.key).then((r) => r?.blob()).catch(() => undefined) : undefined;
    if (!blob) {
      blob = await fetchFile(f.key, add);
      await store?.put(f.key, new Response(blob, { headers: { "content-type": blob.type } })).catch(() => {}); // disk full: in memory this visit
    }
    urls.set(f.path, URL.createObjectURL(blob));
  }));
  // Old versions: everything in the store this build doesn't list (completed files stay, so a failed visit resumes).
  const keep = new Set(Object.entries(MANIFEST).map(([path, [hash]]) => `${path}?v=${hash}`));
  for (const r of (await store?.keys().catch(() => [])) ?? []) if (!keep.has(keyOf(r.url))) void store!.delete(r);
}
