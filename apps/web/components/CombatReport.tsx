"use client";
import type { HudState } from "@/client/game";
import { Portrait } from "./Portrait";
import "./panels.css";

const FULL = 150; // a full bar: 100 HP + heavy armor
const bar = (n: number) => ({ transform: `scaleX(${Math.min(1, n / FULL)})` });

/** Per enemy this round: damage you dealt and took, with hit counts. Death recap on top. */
export function CombatReport({ r, top }: { r: NonNullable<HudState["report"]>; top: number }) {
  const k = r.killedBy;
  return (
    <div className="pn pn-cr" style={{ top }}>
      {k && (
        <div className="pn-cr-kill">
          <Portrait hero={k.hero} size={44} team="enemy" />
          <div>
            <span className="pn-eyebrow">Killed by</span>
            <b>{k.name}</b>
            <em>{k.weapon}</em>
          </div>
          <div className="pn-cr-hp" title="Their health when you died"><b>{k.hp}</b><small>HP LEFT</small></div>
        </div>
      )}
      <div className="pn-cr-head"><span>Combat report</span><span>Dealt</span><span>Taken</span></div>
      <div className="pn-cr-rows">
        {r.rows.map((row) => (
          <div key={row.name} className={`pn-cr-row${row.dealt || row.taken ? "" : " idle"}${row.alive ? "" : " dead"}`}>
            <span className="pn-who">
              <Portrait hero={row.hero} size={22} team="enemy" dead={!row.alive} />
              <b>{row.name}</b>
              {row.killed && <span className="pn-tag accent" title="You killed them">Kill</span>}
              {row.killedMe && <span className="pn-tag bad" title="They killed you">Killer</span>}
            </span>
            <span className="pn-cr-n">{Math.round(row.dealt)} <small>{row.hitsDealt} hit{row.hitsDealt === 1 ? "" : "s"}</small><i><b style={bar(row.dealt)} /></i></span>
            <span className={`pn-cr-n taken${row.taken ? " some" : ""}`}>{Math.round(row.taken)} <small>{row.hitsTaken} hit{row.hitsTaken === 1 ? "" : "s"}</small><i><b style={bar(row.taken)} /></i></span>
          </div>
        ))}
      </div>
    </div>
  );
}
