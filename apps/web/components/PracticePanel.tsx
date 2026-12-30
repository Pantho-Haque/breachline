"use client";
import { HEROES, heroById, type AbilityKey } from "@tokkor/game";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { HudState } from "@/client/game";
import { keyLabel } from "@/client/objective";
import type { Settings } from "@/lib/storage";
import { AbilityIcon } from "./AbilityIcon";
import { AbilityPreview } from "./AbilityPreview";
import { Portrait } from "./Portrait";
import "./practice.css";

// the same capped 3D stage and ability demos as agent select, mounted only while the sheet is open
const HeroStage = dynamic(() => import("./HeroStage").then((m) => m.HeroStage), { ssr: false });
const BIND: Record<AbilityKey, "abilityC" | "abilityQ" | "abilityE" | "abilityX"> = { C: "abilityC", Q: "abilityQ", E: "abilityE", X: "abilityX" };
const SLOT: Record<AbilityKey, string> = { C: "Ability", Q: "Ability", E: "Signature", X: "Ultimate" };

export interface PracticeActions { hero: (id: string) => void; toggle: (k: "refill" | "ult") => void; reset: () => void; close: () => void; open: () => void }

/** Practice range: the current agent's abilities (always on screen), what they're doing to the targets, and the P panel. */
export function PracticePanel({ s, keys, act }: { s: HudState; keys: Settings["keys"]; act: PracticeActions }) {
  const o = s.practiceOpts, open = !!o?.open;
  const [demo, setDemo] = useState<{ hero: string; k: AbilityKey } | null>(null); // the ability playing in the sheet's stage
  // the sheet: Esc closes it (the pointer is already free, so the browser does nothing), 1–6 pick like agent select
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); act.close(); }
      const h = HEROES[Number(e.key) - 1];
      if (h && !e.repeat) act.hero(h.id);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [open, act]);
  if (!o) return null;
  const hero = heroById(s.hero);
  const shown = demo?.hero === hero.id ? demo.k : null;
  const hit = s.practice?.filter((r) => r.fx.length) ?? [];
  return (
    <>
      <aside className="pr-card panel" style={{ ["--hero" as string]: hero.color }} aria-label="Your abilities">
        <header><Portrait hero={hero.id} size={34} /><span className="pr-who"><b>{hero.name}</b><small>{hero.role}</small></span>
          <button type="button" className="pr-change" onClick={(e) => { e.stopPropagation(); act.open(); }}>Change agent <kbd>P</kbd></button></header>
        <ul>
          {s.abilities.map((a) => (
            <li key={a.key} className={a.ready ? "" : "off"}>
              <span className="pr-ic"><AbilityIcon kind={a.kind} size={18} /></span>
              <kbd>{keyLabel(keys[BIND[a.key]])}</kbd>
              <span className="pr-txt"><b>{a.name}</b><small>{a.desc}</small></span>
              <em>{a.count}</em>
            </li>
          ))}
        </ul>
        <footer>
          <span className={o.refill ? "on" : ""}>{`Refill ${o.refill ? "instant" : "normal"}`}</span>
          <span className={o.ult ? "on" : ""}>{`Ult ${o.ult ? "always ready" : "earned by play"}`}</span>
          <span><kbd>{keyLabel(keys.reset)}</kbd> reset</span>
        </footer>
        {hit.length > 0 && (
          <div className="pr-fx" aria-live="polite">
            <div className="eyebrow">On targets</div>
            {hit.map((r) => <div key={r.id}><small>{r.label}</small>{r.fx.map((f) => <i key={f} className={`fx-${f}`}>{f}</i>)}</div>)}
          </div>
        )}
      </aside>

      {o.open && (
        <div className="overlay pr-sheet" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) act.close(); }}>
          <div className="panel sheet" role="dialog" aria-label="Practice range">
            <div className="pr-head">
              <div><div className="eyebrow">Practice range</div><h2>Pick an agent</h2></div>
              <button type="button" className="btn" onClick={act.close}>Back to range <kbd>P</kbd> <kbd>Esc</kbd></button>
            </div>
            <div className="pr-roster" role="radiogroup" aria-label="Agents">
              {HEROES.map((h, i) => (
                <button key={h.id} type="button" role="radio" aria-checked={h.id === hero.id} className="pr-agent" style={{ ["--hero" as string]: h.color }}
                  onClick={() => act.hero(h.id)}>
                  <Portrait hero={h.id} variant="card" size={64} />
                  <b>{h.name}</b><small>{h.role}</small><kbd className="pr-num">{i + 1}</kbd>
                </button>
              ))}
            </div>
            <div className="pr-demo" style={{ ["--hero" as string]: hero.color }}>
              <div className="pr-stage">
                <HeroStage hero={hero.id} ability={shown} className="pr-canvas" />
                {shown ? <AbilityPreview ability={hero.abilities[shown]} k={shown} /> : <div className="ap-hint">Click an ability to watch what it does</div>}
              </div>
              <ul className="pr-list">
                {(["C", "Q", "E", "X"] as const).map((k) => {
                  const a = hero.abilities[k];
                  return (
                    <li key={k}>
                      <button type="button" className="pr-ab" aria-pressed={shown === k} onClick={() => setDemo(shown === k ? null : { hero: hero.id, k })} title={`Watch ${a.name}`}>
                        <span className="pr-ic"><AbilityIcon kind={a.kind} size={22} /></span>
                        <kbd>{keyLabel(keys[BIND[k]])}</kbd>
                        <span className="pr-txt"><b>{a.name}</b> <small>{SLOT[k]}</small><span className="muted">{a.desc}</span></span>
                        <span className="pr-play">{shown === k ? "■" : "▶"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="pr-opts">
              <label><input type="checkbox" checked={o.refill} onChange={() => act.toggle("refill")} /> Instant refill <small>{(["abilityC", "abilityQ", "abilityE"] as const).map((k) => keyLabel(keys[k])).join(", ")} come back as soon as they're used</small></label>
              <label><input type="checkbox" checked={o.ult} onChange={() => act.toggle("ult")} /> Ultimate always ready</label>
              <button type="button" className="btn" onClick={act.reset}>Reset cooldowns and targets <kbd>{keyLabel(keys.reset)}</kbd></button>
            </div>
            <p className="muted pr-tip">Targets show what your abilities do to them: slowed, blind, revealed, burning, exposed, dazed, pinned, dragged, detained.</p>
          </div>
        </div>
      )}
    </>
  );
}
