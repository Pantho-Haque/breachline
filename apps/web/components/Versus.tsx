"use client";
// The match-loading screen: both line-ups, the map, and the load bar.
import Link from "next/link";
import { MODES, heroById, type GameMap, type Mode, type Side } from "@tokkor/game";
import { loadFraction, loadLabel, type LoadState } from "./HeroStage";
import { MapPreview } from "./MapPreview";
import { Portrait } from "./Portrait";
import "./onboarding.css";

export interface Slot { name: string; hero?: string; me?: boolean }

function Card({ s, i, side }: { s: Slot; i: number; side: "us" | "them" }) {
  const h = s.hero ? heroById(s.hero) : null;
  return (
    <div className={`vs-card ${side}${s.me ? " me" : ""}`} style={{ ["--hero" as string]: h?.color ?? "#666", animationDelay: `${120 + i * 110}ms` }}>
      <Portrait hero={h?.id} size={52} team={s.me ? "me" : side === "us" ? "ally" : "enemy"} />
      <span className="vs-who">
        <b>{h?.name ?? "Random"}{s.me && <em className="vs-you">You</em>}</b>
        <small>{s.name}{h ? ` · ${h.role}` : ""}</small>
      </span>
    </div>
  );
}

const word = { atk: "Attacking", def: "Defending" } as const;

/** `onRetry`: shown with the error when trying again can help (a failed download). */
export function Versus({ map, us, them, load, error, onRetry, mode = "standard", side }: { map: GameMap; us: Slot[]; them: Slot[]; load: LoadState; error: string | null; onRetry?: () => void; mode?: Mode; side?: Side }) {
  // practice: just the map; deathmatch: everyone in one free-for-all list; otherwise team against team
  const solo = mode === "practice", ffa = mode === "deathmatch", teams = !solo && !ffa;
  const left = solo ? [] : ffa ? [...us, ...them] : us, right = solo || ffa ? [] : them;
  const enemySide = side === "atk" ? "def" : "atk";
  const swap = MODES[mode].swapAfter;
  const goal = mode === "elim" ? `No respawn: the last team standing takes the round · first to ${MODES.elim.winRounds}` : mode === "teamdm" ? `Team against team: first to ${MODES.teamdm.winKills} kills` : !teams || !side ? null : side === "atk"
    ? `Attack first: plant the Charge at A or B · sides swap after round ${swap}`
    : `Defend first: stop the plant or defuse the Charge · sides swap after round ${swap}`;
  return (
    <div className="versus">
      <div className="vs-team">
        {teams && <div className="vs-head us">Your team{side && mode !== "teamdm" && mode !== "elim" && ` · ${word[side]}`}</div>}
        {left.map((s, i) => <Card key={i} s={s} i={i} side="us" />)}
      </div>
      <div className="vs-mid">
        <div className="eyebrow">{solo ? "Practice range" : ffa ? "Deathmatch · free-for-all" : mode === "teamdm" || mode === "elim" ? MODES[mode].name : "Map"}</div>
        <div className="vs-map">{map.name.toUpperCase()}</div>
        <MapPreview map={map} className="vs-preview" labels={teams ? { side } : true} />
        {!solo && <div className="vs-x">{ffa ? "FFA" : "VS"}</div>}
        {goal && <p className={`vs-goal ${side}`}>{goal}</p>}
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <div className="vs-actions">
              {onRetry && <button type="button" className="btn primary" onClick={onRetry}>Try again</button>}
              <Link className="btn" href="/">Back to menu</Link>
            </div>
          </div>
        ) : (
          <div role="status">
            <div className="eyebrow">{loadLabel(load) ?? (load.phase === "done" ? "Preparing the map" : "Loading heroes")}</div>
            <div className="vs-bar"><i style={{ transform: `scaleX(${loadFraction(load)})` }} /></div>
            {loadLabel(load) && <p className="vs-sub">{load.update ? "A new version of the game files." : "Only this once: the files are kept on this device."}</p>}
          </div>
        )}
      </div>
      <div className="vs-team">
        {teams && <div className="vs-head them">Enemy team{side && ` · ${word[enemySide]}`}</div>}
        {right.map((s, i) => <Card key={i} s={s} i={i} side="them" />)}
      </div>
    </div>
  );
}
