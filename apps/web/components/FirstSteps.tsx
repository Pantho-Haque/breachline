"use client";
// The first duel on a phone: one thing to do at a time, said where the thumb goes, gone once it's done. Never again after.
import { useEffect, useState } from "react";
import type { LocalGame } from "@/client/game";
import { load, save } from "@/lib/storage";

const STEPS = [
  { side: "left", bn: "বাঁ আঙুল দিয়ে হাঁটো", en: "Slide your left thumb to walk" },
  { side: "right", bn: "ডান আঙুল দিয়ে চারপাশে দেখো", en: "Slide your right thumb to look" },
  { side: "right", bn: "লাল বাটন চেপে গুলি করো", en: "Hold the red button to shoot" },
] as const;

export function FirstSteps({ g }: { g: LocalGame }) {
  const [n, setN] = useState(() => (load("profile").thumbs ? STEPS.length : 0));
  useEffect(() => {
    if (n >= STEPS.length) return;
    const me = g.me, x = me.pos.x, z = me.pos.z, yaw = g.controls.yaw, shots = me.shots;
    const done = [() => Math.hypot(me.pos.x - x, me.pos.z - z) > 1.5, () => Math.abs(g.controls.yaw - yaw) > 0.4, () => me.shots > shots][n]!;
    const t = setInterval(() => {
      if (!done()) return;
      if (n === STEPS.length - 1) save("profile", { ...load("profile"), thumbs: true });
      setN(n + 1);
    }, 150);
    return () => clearInterval(t);
  }, [n, g]);
  const s = STEPS[n];
  return s ? <div className={`tc-step ${s.side}`} key={n} role="status"><b lang="bn">{s.bn}</b><span>{s.en}</span></div> : null;
}
