// Opens the game with no internet, or a bad one, once it has been played: pages come from the network first (so an update
// is never held back) and from the last good copy when that fails or takes too long. Code and versioned pictures, whose
// address changes with their content, come from the copy first. The models and maps keep their own store (client/store.ts).
const PAGES = "tokkor-pages", CODE = "tokkor-code", WAIT = 5000, MOST = 400;

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(PAGES).then((c) => Promise.all(["/", "/duel", "/play"].map((p) => c.add(p).catch(() => {})))));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

async function page(req, url) {
  const store = await caches.open(PAGES);
  const net = fetch(req).then((res) => {
    // /play reads its address in the browser: one copy serves every match. Others are kept only without a query.
    if (res.ok && !res.redirected && (url.pathname === "/play" || !url.search)) void store.put(url.pathname, res.clone()).catch(() => {});
    return res;
  });
  const kept = await store.match(url.pathname);
  if (!kept) return net;
  net.catch(() => {});
  return Promise.race([net.catch(() => kept), new Promise((r) => setTimeout(() => r(kept), WAIT))]);
}

async function code(req) {
  const store = await caches.open(CODE), kept = await store.match(req);
  if (kept) return kept;
  const res = await fetch(req);
  if (res.status === 200) {
    await store.put(req, res.clone()).catch(() => {}); // disk full: no copy
    // ponytail: old builds leave by age (first in, first out); name the store after the build if it ever holds a build's worth too much
    const keys = await store.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MOST))) void store.delete(k);
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const { request: req } = e, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || req.headers.has("range")) return;
  if (req.mode === "navigate") e.respondWith(page(req, url));
  else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/fonts/") || (/^\/(portraits|voice|taunts|ui|sfx)\//.test(url.pathname) && url.searchParams.has("v"))) e.respondWith(code(req));
});
