"use client";
// The end-of-match screen: result, MVP, the round timeline by half, the scoreboard, your highlights and stats.
import Link from "next/link";
import { MODES, heroById } from "@breachline/game";
import type { HudState } from "@/client/game";
import { Portrait } from "./Portrait";
import { RoundChips, Scoreboard } from "./Scoreboard";
import "./panels.css";

export function MatchSummary({ s, onAgain }: { s: HudState; onAgain: () => void }) {
  const o = s.over!;
  const free = s.mode === "deathmatch" || s.mode === "practice";
  const history = o.history.length ? o.history : s.history;
  const swap = MODES[s.mode].swapAfter;
  const halves = [history.slice(0, swap), history.slice(swap)].filter((h) => h.length);
  const mvp = o.mvp, row = mvp && s.board.find((p) => p.name === mvp.name && p.hero === mvp.hero);
  const hl: [number, string][] = ([
    [o.highlights.firstBloods, o.highlights.firstBloods === 1 ? "first blood" : "first bloods"],
    [o.highlights.multiKills, `multi-kill${o.highlights.multiKills === 1 ? "" : "s"} (2+ in a round)`],
    [o.highlights.clutches, `clutch${o.highlights.clutches === 1 ? "" : "es"} (last one standing, won)`],
  ] as [number, string][]).filter(([n]) => n > 0);
  return (
    <div className="pn-ms-layer" onClick={(e) => e.stopPropagation()}>
      <div className="pn pn-ms pn-fadein">
        <div className="pn-ms-top">
          <div>
            <div className="pn-eyebrow">{s.mapName} · {MODES[s.mode].name} · {Math.floor(o.seconds / 60)}:{String(o.seconds % 60).padStart(2, "0")}</div>
            <div className="pn-ms-res">
              <h2 className={o.result}>{o.result === "win" ? "VICTORY" : o.result === "loss" ? "DEFEAT" : "DRAW"}</h2>
              <span className="pn-score"><b className="ally-c">{o.us}</b><span>–</span><b className="enemy-c">{o.them}</b></span>
            </div>
          </div>
          {mvp && (
            <div className="pn-ms-mvp">
              <Portrait hero={mvp.hero} size={56} team={mvp.ally ? "ally" : "enemy"} />
              <div>
                <div className="pn-eyebrow">Match MVP</div>
                <span><b className={`name ${mvp.ally ? "ally-c" : "enemy-c"}`}>{mvp.name}</b> <span className="pn-sub">{heroById(mvp.hero).name}</span></span>
                <span className="pn-sub"><b style={{ color: "var(--text)" }}>{mvp.kills}/{row?.deaths ?? 0}/{row?.assists ?? 0}</b> K/D/A · <b style={{ color: "var(--text)" }}>{Math.round(mvp.damage)}</b> damage</span>
              </div>
            </div>
          )}
        </div>
        {!free && halves.length > 0 && (
          <div className="pn-ms-line" aria-label="Round timeline">
            {halves.map((h, i) => (
              <div className="pn-ms-half" key={i}>
                <div className="pn-eyebrow">{h[0]!.atk ? "Attack" : "Defense"} · won {h.filter((r) => r.won).length}/{h.length}</div>
                <RoundChips rounds={h} first={i * swap + 1} big />
              </div>
            ))}
          </div>
        )}
        <div className="pn-ms-cols">
          <div><Scoreboard s={{ ...s, us: o.us, them: o.them }} inline /></div>
          <div className="pn-ms-side">
            <div className="pn-eyebrow">Your stats</div>
            <div className="pn-stats">
              <span className="pn-stat"><b>{o.kills}/{o.deaths}/{o.assists}</b><small>K/D/A</small></span>
              <span className="pn-stat"><b>{o.headshots}</b><small>Headshots</small></span>
              <span className="pn-stat"><b>{o.accuracy}%</b><small>Accuracy</small></span>
            </div>
            <div className="pn-eyebrow" style={{ marginTop: 4 }}>Your highlights</div>
            {hl.length ? <ul className="pn-hl">{hl.map(([n, t]) => <li key={t}><b>{n}</b>{t}</li>)}</ul> : <p className="pn-sub" style={{ margin: 0 }}>No highlights this time.</p>}
          </div>
        </div>
        <div className="pn-ms-actions">
          <span className="pn-sub">Saved to this browser&apos;s match history.</span>
          <Link className="pn-btn inline" href="/">Menu</Link>
          {s.net ? <Link className="pn-btn inline primary" autoFocus href="/online">Back to the party</Link> : <>
            <Link className="pn-btn inline" href="/select">Change hero</Link>
            <button type="button" className="pn-btn inline primary" autoFocus onClick={onAgain}>Play again</button>
          </>}
        </div>
      </div>
    </div>
  );
}
