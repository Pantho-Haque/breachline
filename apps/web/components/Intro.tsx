"use client";
// The opening: a line is drawn across the dark, the letters of টক্কর crash together on it, and the screen breaks along it
// onto the page you came for. All CSS (intro.css) and in the first HTML, so it runs before any script loads.
// INTRO_GATE (app/layout.tsx) decides before first paint:
// - a computer: by itself, once per tab, on the menu and a duel link; any key or press skips it; never with reduced motion.
// - a phone: on every fresh page but the match (which has its own "Tap to play"). It waits for a tap, because only a tap may
//   fill the screen and turn it sideways; from then on the menus stay that way, like an installed game.
import { useEffect } from "react";
import { Logo } from "@/components/Logo";
import { goFull } from "@/lib/fullscreen";
import { startLang } from "@/lib/lang";
import "@/lib/install";
import { isTouch } from "@/lib/touch";
import "./intro.css";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Intro() {
  // On every page, like this component. But /online and /play sit inside <Suspense>, which wakes up after this effect, and
  // React rebuilds it if its words have already changed: those two start it themselves.
  useEffect(() => { if (!/^\/(online|play)/.test(location.pathname)) startLang(); }, []);
  useEffect(() => {
    const root = document.documentElement, off = () => { root.dataset.intro = "off"; };
    if (isTouch()) { // Android's Back leaves full screen: the next tap anywhere fills it again
      const full = () => { void goFull(); };
      addEventListener("click", full);
      return () => removeEventListener("click", full);
    }
    if (root.dataset.intro) return;
    const t = setTimeout(off, 4000); // long over by then: the menu's own entrance too
    addEventListener("pointerdown", off, true); addEventListener("keydown", off, true);
    return () => { clearTimeout(t); removeEventListener("pointerdown", off, true); removeEventListener("keydown", off, true); };
  }, []);
  const start = async () => {
    const root = document.documentElement;
    root.dataset.intro = "tap-ok";
    await Promise.race([goFull(), wait(1500)]);
    await wait(250); // the turned page settles
    root.dataset.intro = "go";
    await wait(1300);
    root.dataset.intro = "off";
  };
  return (
    <div className="intro">
      <div><Logo /></div>
      <div><Logo /></div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 57L100 43" /></svg>
      <button type="button" className="intro-tap" onClick={start}><span lang="bn">শুরু করতে ট্যাপ করো<small lang="en">Tap to start</small></span></button>
    </div>
  );
}
