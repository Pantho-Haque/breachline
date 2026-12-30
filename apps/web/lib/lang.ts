// The player's language: Bangla first, English one tap away, kept in this browser. The newer pages hold both lines
// (`t("বাংলা", "English")`); every other line is written in English in its component and swapped for its Bangla (bn.ts) as
// it appears. The swap runs before the browser paints, so nobody sees the English first.
// ponytail: a page made on the server shows its English until its script runs, and a line missing from bn.ts stays English
// (window.__missed lists those); move the words into the components if either ever hurts.
import { useSyncExternalStore } from "react";
import { HEROES, MAPS } from "@tokkor/game";
import { BN, BN_RE } from "./bn";

export type Lang = "bn" | "en";
export const LANG_KEY = "tokkor:v1:lang";
export const getLang = (): Lang => { try { return localStorage.getItem(LANG_KEY) === "en" ? "en" : "bn"; } catch { return "bn"; } };
/** Reloads: the swap can't be undone line by line. */
export const setLang = (l: Lang) => { try { localStorage.setItem(LANG_KEY, l); } catch { /* no storage: Bangla */ } location.reload(); };
const never = () => () => {};
/** The language, and the line for it. The server writes Bangla. */
export function useLang() {
  const lang = useSyncExternalStore<Lang>(never, getLang, () => "bn");
  return { lang, t: (bn: string, en: string) => (lang === "bn" ? bn : en) };
}

const words = new Map(Object.entries(BN));
for (const h of HEROES) { words.set(h.name, h.bn); words.set(h.name.toUpperCase(), h.bn); }
export const placeName = (id: string, l: Lang) => { const n = (MAPS as Record<string, { name: string }>)[id]?.name ?? id; return l === "bn" ? words.get(n) ?? n : n; };
for (const [k, v] of [...words]) if (k.length > 2 && !words.has(k.toLowerCase())) words.set(k.toLowerCase(), v); // the HUD writes some in capitals

const part = (s: string) => words.get(s) ?? (s.length > 2 ? words.get(s.toLowerCase()) : undefined);
const seen = new Map<string, string | null>(); // the HUD says the same things over and over
/** The line in Bangla, or null when there is none. */
export function toBangla(s: string): string | null {
  if (!/[A-Za-z]/.test(s)) return null;
  const was = seen.get(s);
  if (was !== undefined) return was;
  const k = s.trim().replace(/\s+/g, " ").replace(/^[·◆▸✓]\s*/, "").replace(/\s*·$/, "");
  let out = part(k);
  if (out === undefined) for (const [re, to] of BN_RE) { const m = k.match(re); if (m) { out = to.replace(/\$(\d)/g, (_, i) => toBangla(m[i]!) ?? m[i]!); break; } }
  if (out === undefined && k.includes(" · ")) { // several short facts on one line: only when each is known
    const all = k.split(" · ").map((p) => (/[A-Za-z]{2}/.test(p) ? toBangla(p) : p));
    if (!all.includes(null)) out = all.join(" · ");
  }
  const raw = s.trim().replace(/^[·◆▸✓]\s*/, "").replace(/\s*·$/, ""), got = out === undefined ? null : s.replace(raw, () => out!);
  if (seen.size > 2000) seen.clear();
  seen.set(s, got);
  return got;
}

/** For words drawn on a canvas, which the swap below never sees. */
export const inLang = (s: string) => (getLang() === "bn" ? toBangla(s) ?? s : s);

const ATTRS = ["aria-label", "title", "placeholder"];
let on = false;
/** Once, after the first page is live. `translate="no"` keeps a part as it is: names people typed. */
export function startLang() {
  if (on || getLang() === "en") return;
  on = true;
  const missed = ((window as unknown as { __missed?: Set<string> }).__missed = new Set<string>()); // what still has no Bangla
  const text = (n: Node) => {
    const s = n.nodeValue ?? "";
    if (!/[A-Za-z]/.test(s) || n.parentElement?.closest('[translate="no"], script, style')) return;
    const b = toBangla(s);
    if (b !== null) { if (b !== s) n.nodeValue = b; } else if (/[A-Za-z]{3}/.test(s)) missed.add(s.trim());
  };
  const attrs = (e: Element, only = ATTRS) => { for (const a of only) { const s = e.getAttribute(a), b = s && toBangla(s); if (b && b !== s) e.setAttribute(a, b); } };
  const swap = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) text(n);
    else if (n instanceof Element && !/^(SCRIPT|STYLE|TEXTAREA|NEXTJS-PORTAL)$/.test(n.tagName)) { attrs(n); n.childNodes.forEach(swap); }
  };
  swap(document.body);
  new MutationObserver((ms) => { for (const m of ms) if (m.type === "characterData") text(m.target); else if (m.type === "attributes") attrs(m.target as Element, [m.attributeName!]); else m.addedNodes.forEach(swap); })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
