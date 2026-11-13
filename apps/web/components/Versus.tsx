"use client";
// The match-loading screen: both line-ups, the map, and the load bar.
import Link from "next/link";
import { MODES, heroById, type GameMap, type Mode, type Side } from "@breachline/game";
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

export function Versus({ map, us, them, progress, error, mode = "standard", side }: { map: GameMap; us: Slot[]; them: Slot[]; progress: number; error: string | null; mode?: Mode; side?: Side }) {
  // practice: just the map; deathmatch: everyone in one free-for-all list; otherwise team against team
  const solo = mode === "practice", ffa = mode === "deathmatch", teams = !solo && !ffa;
  const left = solo ? [] : ffa ? [...us, ...them] : us, right = solo || ffa ? [] : them;
  const enemySide = side === "atk" ? "def" : "atk";
  const swap = MODES[mode].swapAfter;
  const goal = !teams || !side ? null : side === "atk"
    ? `Attack first: plant the Charge at A or B · sides swap after round ${swap}`
    : `Defend first: stop the plant or defuse the Charge · sides swap after round ${swap}`;
  return (
    <div className="versus">
      <div className="vs-team">
        {teams && <div className="vs-head us">Your team{side && ` · ${word[side]}`}</div>}
        {left.map((s, i) => <Card key={i} s={s} i={i} side="us" />)}
      </div>
      <div className="vs-mid">
        <div className="eyebrow">{solo ? "Practice range" : ffa ? "Deathmatch · free-for-all" : "Map"}</div>
        <div className="vs-map">{map.name.toUpperCase()}</div>
        <MapPreview map={map} className="vs-preview" labels={teams ? { side } : true} />
        {!solo && <div className="vs-x">{ffa ? "FFA" : "VS"}</div>}
        {goal && <p className={`vs-goal ${side}`}>{goal}</p>}
        {error ? (
          <>
            <p>Couldn&apos;t load the game files: {error}</p>
            <p className="muted">Run <kbd>pnpm assets</kbd> (or <kbd>pnpm dev</kbd>, which runs it) so the heroes and animations are copied into the app.</p>
            <Link className="btn" href="/">Back</Link>
          </>
        ) : (
          <>
            <div className="eyebrow">{progress < 1 ? "Loading heroes" : "Preparing the map"}</div>
            <div className="vs-bar"><i style={{ transform: `scaleX(${progress})` }} /></div>
          </>
        )}
      </div>
      <div className="vs-team">
        {teams && <div className="vs-head them">Enemy team{side && ` · ${word[enemySide]}`}</div>}
        {right.map((s, i) => <Card key={i} s={s} i={i} side="them" />)}
      </div>
    </div>
  );
}
