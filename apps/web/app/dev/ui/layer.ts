// Dev-only: keeps the preview on while the real game runs. Puts the look and the language on the page, sends the game's
// own links to the menu and to a duel to the preview's versions of them, and swaps English lines for Bangla as they appear.
// ponytail: text is swapped after React draws it, so a line can flash in English for a frame; shipping it means real strings.
import { HEROES, MAPS } from "@tokkor/game";
import { BN, BN_RE } from "./bn";
import "./ui-next.css";

export type Lang = "bn" | "en";
const KEY = "tokkor-ui-lang";
export const getLang = (): Lang => (localStorage.getItem(KEY) === "en" ? "en" : "bn");
export const setLang = (l: Lang) => { localStorage.setItem(KEY, l); location.assign(location.pathname + location.search); };

const words = new Map(Object.entries(BN));
for (const h of HEROES) { words.set(h.name, h.bn); words.set(h.name.toUpperCase(), h.bn); }
export const placeName = (id: string, l: Lang) => { const n = (MAPS as Record<string, { name: string }>)[id]?.name ?? id; return l === "bn" ? words.get(n) ?? n : n; };

for (const [k, v] of [...words]) if (k.length > 2 && !words.has(k.toLowerCase())) words.set(k.toLowerCase(), v); // the HUD writes some in capitals
const part = (s: string) => words.get(s) ?? (s.length > 2 ? words.get(s.toLowerCase()) : undefined);
export function toBangla(s: string): string | null {
  const k = s.trim().replace(/^[·◆▸]\s*/, "").replace(/\s*·$/, "");
  if (!/[A-Za-z]/.test(k)) return null;
  let out = part(k);
  if (out === undefined) for (const [re, to] of BN_RE) { const m = k.match(re); if (m) { out = to.replace(/\$(\d)/g, (_, i) => part(m[i]!) ?? m[i]!); break; } }
  return out === undefined ? null : s.replace(k, () => out);
}

let on = false;
export function startLayer() {
  const root = document.documentElement, lang = getLang();
  root.dataset.ui = "next"; root.dataset.lang = lang; root.lang = lang;
  if (on) return;
  on = true;
  void import("./result").then((m) => setInterval(m.watchResult, 80));
  setInterval(() => {
    const to = { "/": "/dev/ui", "/duel": /[?&]p=/.test(location.search) ? "/dev/ui/duel" : "/dev/ui" }[location.pathname];
    if (to) (window as unknown as { next: { router: { replace(u: string): void } } }).next.router.replace(to + (to.endsWith("duel") ? location.search : ""));
  }, 80);
  if (lang !== "bn") return;
  const missed = ((window as unknown as { __missed?: Set<string> }).__missed = new Set<string>()); // what still has no Bangla
  const swap = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const s = n.nodeValue ?? "", b = toBangla(s);
      if (b !== null) { if (b !== s) n.nodeValue = b; } else if (/[A-Za-z]{3}/.test(s)) missed.add(s.trim());
    } else if (n instanceof Element && !/^(SCRIPT|STYLE|TEXTAREA|NEXTJS-PORTAL)$/.test(n.tagName)) n.childNodes.forEach(swap);
  };
  swap(document.body);
  new MutationObserver((ms) => { for (const m of ms) if (m.type === "characterData") swap(m.target); else m.addedNodes.forEach(swap); })
    .observe(document.body, { subtree: true, childList: true, characterData: true });
}
