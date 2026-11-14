// UI text audit for the e2e suite (run.mjs "UI text" scenarios). auditText runs in the page: every visible text run's
// inked box (Range rects, trimmed to the glyphs' real height); it reports text over other text (different elements,
// neither inside the other), text cut off by a clipping ancestor or the viewport, text cut with an ellipsis, and a
// scroll box that opens scrolled down. Text scrolled out of view inside a scroll box isn't drawn, so isn't counted.
// visibleOverlaps then keeps only overlaps where both texts show: hiding either changes the pixels there (text
// under an opaque panel doesn't). freeze/unfreeze hold animation still for those pixel comparisons.
export function auditText(rootSel) {
  const root = rootSel ? document.querySelector(rootSel) : document.body;
  if (!root) return { overlaps: [], clipped: [], ellipsis: [], n: 0 };
  const shown = (e) => { for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === "none" || s.visibility === "hidden" || +s.opacity < 0.05) return false; } return true; };
  const runs = [];
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  // the inked part of a line: a line box is the font's whole ascent+descent; glyphs fill less (display fonts far less)
  const ctx = document.createElement("canvas").getContext("2d");
  const ink = (el, text, r) => {
    const s = getComputedStyle(el);
    ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const t = s.textTransform === "uppercase" ? text.toUpperCase() : text;
    const m = ctx.measureText(t);
    const content = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent, base = r.top + (r.height - content) / 2 + m.fontBoundingBoxAscent;
    const top = Math.max(r.top, base - m.actualBoundingBoxAscent), bottom = Math.min(r.bottom, base + m.actualBoundingBoxDescent);
    return bottom > top ? { left: r.left, right: r.right, top, bottom, width: r.width, height: bottom - top } : r;
  };
  for (let t = tw.nextNode(); t; t = tw.nextNode()) {
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || ["SCRIPT", "STYLE", "NOSCRIPT", "OPTION"].includes(el.tagName) || !shown(el)) continue;
    range.selectNodeContents(t);
    const text = t.textContent.trim().replace(/\s+/g, " ");
    for (const r of range.getClientRects()) {
      if (r.width <= 1 || r.height <= 1) continue;
      // what a scrolling ancestor shows of it (scrolled out of view: not drawn, not a defect)
      let v = ink(el, text, r), hidden = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (!/(auto|scroll)/.test(s.overflowX + s.overflowY)) continue;
        const b = p.getBoundingClientRect();
        const c = { left: Math.max(v.left, b.left), right: Math.min(v.right, b.right), top: Math.max(v.top, b.top), bottom: Math.min(v.bottom, b.bottom) };
        if (c.right - c.left < 1 || c.bottom - c.top < 1) { hidden = true; break; }
        v = { ...c, width: c.right - c.left, height: c.bottom - c.top };
      }
      if (!hidden) runs.push({ el, r: v, box: r, text: text.slice(0, 40) });
    }
  }
  const name = (e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;
  const overlaps = new Set(), pairs = [], seen = new Set();
  let nid = 0;
  const idOf = (e) => (e.dataset.auditId ??= String(++nid));
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const a = runs[i], b = runs[j];
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const l = Math.max(a.r.left, b.r.left), t = Math.max(a.r.top, b.r.top), x = Math.min(a.r.right, b.r.right) - l, y = Math.min(a.r.bottom, b.r.bottom) - t;
    if (x > 2 && y > 1) {
      const label = `"${a.text}" (${name(a.el)}) × "${b.text}" (${name(b.el)})`;
      overlaps.add(label);
      const key = idOf(a.el) + "|" + idOf(b.el);
      if (!seen.has(key)) { seen.add(key); pairs.push({ a: idOf(a.el), b: idOf(b.el), label, rect: { x: Math.max(0, l), y: Math.max(0, t), width: Math.max(1, Math.min(x, innerWidth - l)), height: Math.max(1, Math.min(y, innerHeight - t)) } }); }
    }
  }
  const clipped = new Set(), ellipsis = new Set();
  for (const { el, r, text } of runs) {
    if (r.right > innerWidth + 2 || r.bottom > innerHeight + 2 || r.left < -2 || r.top < -2) {
      // off the viewport: only a problem when the page can't scroll there
      const scrollable = document.scrollingElement.scrollHeight > innerHeight + 2 && r.bottom > innerHeight;
      if (!scrollable) clipped.add(`"${text}" (${name(el)}) off screen`);
    }
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (!/(hidden|clip|auto|scroll)/.test(s.overflowX + s.overflowY)) continue;
      const box = p.getBoundingClientRect();
      const out = Math.max(box.left - r.left, r.right - box.right, (s.overflowY === "auto" || s.overflowY === "scroll") ? 0 : Math.max(box.top - r.top, r.bottom - box.bottom));
      if (out > 2) {
        const es = getComputedStyle(el);
        if (es.textOverflow === "ellipsis" || getComputedStyle(p).textOverflow === "ellipsis") ellipsis.add(`"${text}" (${name(el)})`);
        else clipped.add(`"${text}" (${name(el)}) cut by ${name(p)} by ${Math.round(out)} px`);
      }
      break;
    }
    // single-line ellipsis truncation (text fits its box but is cut with …)
    const es = getComputedStyle(el);
    if (es.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) ellipsis.add(`"${text}" (${name(el)})`);
  }
  // a scroll box that opens scrolled down hides its top (autoFocus on a button at the bottom did this to the summary)
  for (const e of root.querySelectorAll("*")) {
    const s = getComputedStyle(e);
    if (/(auto|scroll)/.test(s.overflowY) && e.scrollTop > 2 && shown(e)) clipped.add(`${name(e)} opens scrolled down ${Math.round(e.scrollTop)} px, hiding its top`);
  }
  return { overlaps: [...overlaps], pairs, clipped: [...clipped].filter((c) => !/\(span\.mark\./.test(c)), ellipsis: [...ellipsis], n: runs.length };
}

/** Freezes the page for pixel comparisons: no rAF loops (three.js), no CSS animation or transition. */
export function freeze() {
  // in a match: only the game's loop stops (the camera holds still; other loops, like the waypoints', keep running)
  if (window.__bl) { cancelAnimationFrame(window.__bl.raf); window.__bl.raf = 0; }
  else { window.__raf ??= window.requestAnimationFrame; window.requestAnimationFrame = () => 0; }
  const st = document.createElement("style");
  st.id = "__freeze";
  st.textContent = "*,*::before,*::after{animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}";
  document.head.appendChild(st);
}

/** Keeps the overlap pairs where both texts are visible in the overlap: hiding either changes the pixels there. */
export async function visibleOverlaps(page, pairs) {
  const out = [];
  const shot = (rect) => page.screenshot({ clip: rect, animations: "disabled" });
  const hide = (id, on) => page.evaluate(([id, on]) => { const e = document.querySelector(`[data-audit-id="${id}"]`); if (e) e.style.visibility = on ? "hidden" : ""; }, [id, on]);
  for (const p of pairs) {
    const base = await shot(p.rect), again = await shot(p.rect);
    if (!base.equals(again)) { out.push(`${p.label} [region animates: unverified]`); continue; }
    await hide(p.a, true); const noA = await shot(p.rect); await hide(p.a, false);
    await hide(p.b, true); const noB = await shot(p.rect); await hide(p.b, false);
    if (!noA.equals(base) && !noB.equals(base)) out.push(p.label);
  }
  return out;
}

/** Undoes freeze(): animations run again and the match's frame loop restarts (its chain broke while frozen). */
export function unfreeze() {
  if (window.__raf && !window.__bl) window.requestAnimationFrame = window.__raf;
  document.getElementById("__freeze")?.remove();
  const g = window.__bl;
  if (g && !g.m?.over) { const loop = (t) => { g.frame(t); g.raf = requestAnimationFrame(loop); }; g.last = performance.now(); g.raf = requestAnimationFrame(loop); }
}
