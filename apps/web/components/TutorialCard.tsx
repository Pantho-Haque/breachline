"use client";
// The guided training's card (client/tutorial.ts): the step you're on, what to do, a bar that fills as you do it, and a
// tick when it's done. At the end: Enter goes to a match against bots.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { TutorialView } from "@/client/tutorial";
import { load, save } from "@/lib/storage";
import "./onboarding.css";

export function TutorialCard({ t }: { t: TutorialView }) {
  const router = useRouter();
  const finished = t.id === "done";
  useEffect(() => {
    if (!finished) return;
    const on = (e: KeyboardEvent) => {
      if (e.code !== "Enter") return;
      save("profile", { ...load("profile"), mode: "standard" });
      router.push("/select");
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [finished, router]);
  return (
    <div className={`tut${t.done ? " tut-ok" : ""}${finished ? " tut-end" : ""}`} role="status" aria-live="polite">
      <div className="tut-top"><span>Training</span><small>{finished ? "Done" : `${t.n} / ${t.total}`}</small></div>
      <b key={t.id}>{t.done && !finished ? "✓ " : ""}{t.title}</b>
      <p>{t.text}</p>
      {!finished && <div className="tut-bar"><i style={{ transform: `scaleX(${Math.min(1, t.progress)})` }} />{t.count && <small>{t.count}</small>}</div>}
      {finished && <p className="tut-next"><kbd>Enter</kbd> play a match vs bots · <kbd>Esc</kbd> the menu · or keep practising here</p>}
    </div>
  );
}
