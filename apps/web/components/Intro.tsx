"use client";
// The opening: a line is drawn across the dark, the letters of টক্কর crash together on it, and the screen breaks along it onto the menu.
// All CSS (app/home.css) and in the first HTML, so it runs before any script loads. Once per tab, only when you land on
// the menu; any key or tap skips it; never with reduced motion. INTRO_GATE (app/layout.tsx) decides before first paint.
import { useEffect } from "react";
import { Logo } from "@/components/Logo";

export function Intro() {
  useEffect(() => {
    const root = document.documentElement, off = () => { root.dataset.intro = "off"; };
    if (root.dataset.intro) return;
    const t = setTimeout(off, 4000); // long over by then: the menu's own entrance too
    addEventListener("pointerdown", off, true); addEventListener("keydown", off, true);
    return () => { clearTimeout(t); removeEventListener("pointerdown", off, true); removeEventListener("keydown", off, true); };
  }, []);
  return (
    <div className="intro" aria-hidden="true">
      <div><Logo /></div>
      <div><Logo /></div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 57L100 43" /></svg>
    </div>
  );
}
