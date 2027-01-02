"use client";
import { MODES, hasCharge, isFree, WEAPONS, heroById } from "@tokkor/game";
import type { HudState, RoundResult } from "@/client/game";
import type { ResultRow } from "@/client/results";
import { ReasonGlyph, REASON_TEXT } from "./AbilityIcon";
import { Portrait } from "./Portrait";
import "./panels.css";

type Row = HudState["board"][number];
const tip = (r: RoundResult, n: number) => `Round ${n} · ${r.reason === "outlasted" ? "" : r.atk ? "attack · " : "defense · "}${r.won ? "won" : "lost"} · ${REASON_TEXT[r.reason] ?? r.reason}`;

/** One chip per finished round: your colour if you won it, theirs if not; the number is the round. `big` adds how it ended. */
export function RoundChips({ rounds, first = 1, big = false }: { rounds: RoundResult[]; first?: number; big?: boolean }) {
  return (
    <span className="pn-rounds">
      {rounds.map((r, i) => (
        <span key={i} className={`pn-round ${r.won ? "won" : "lost"}${big ? " big" : ""}`} title={tip(r, first + i)}>
          {big ? <><ReasonGlyph reason={r.reason} size={18} weight={2.4} /><span>{first + i}</span></> : first + i}
        </span>
      ))}
    </span>
  );
}

/** Ult points as pips in the hero's colour, glowing when the ultimate is ready. */
function Ult({ ult, cost, color }: { ult: number; cost: number; color: string }) {
  return <span className={`pn-ult${ult >= cost ? " full" : ""}`} style={{ ["--hero" as string]: color }} title={`Ultimate ${ult}/${cost}${ult >= cost ? " · ready" : ""}`}>{Array.from({ length: cost }, (_, i) => <i key={i} className={i < ult ? "on" : ""} />)}</span>;
}

const Dash = () => <span className="pn-dash">—</span>;
const gunId = (name: string | null) => (name ? Object.values(WEAPONS).find((w) => w.name === name)?.id : undefined);

function Who({ p, team, dead = false }: { p: Pick<Row, "hero" | "name" | "me"> & { charge?: boolean }; team: "ally" | "enemy"; dead?: boolean }) {
  return (
    <span className="pn-who">
      <Portrait hero={p.hero} size={28} team={p.me ? "me" : team} dead={dead} />
      <span className="nm">
        <b>{p.name}{p.me && <span className="pn-tag accent" style={{ marginLeft: 6 }}>You</span>}{p.charge && <span className="carrier" title="Carries the Charge">◆</span>}</b>
        <small>{heroById(p.hero).name}</small>
      </span>
    </span>
  );
}

/** After the match: everyone in one list, best first, whichever team they were on; the colour bar and the label say which. */
export function AllPlayers({ rows, mode }: { rows: ResultRow[]; mode: HudState["mode"] }) {
  const charge = hasCharge(mode), solo = mode === "deathmatch";
  return (
    <table className="pn-table pn-all">
      <thead><tr>
        <th>#</th><th>Player</th>{!solo && <th>Team</th>}<th className="pn-num">{isFree(mode) ? "Score" : "Avg. score"}</th><th className="pn-num">K</th><th className="pn-num">D</th><th className="pn-num">A</th>
        <th className="pn-num">Damage</th>{!isFree(mode) && <th className="pn-num">First bloods</th>}{charge && <><th className="pn-num">Plants</th><th className="pn-num">Defuses</th></>}
      </tr></thead>
      <tbody>
        {rows.map((p) => {
          const t = p.ally ? "ally" : "enemy";
          return (
            <tr key={p.id} className={`${t}${p.me ? " me" : ""}`} style={{ ["--i" as string]: p.rank }}>
              <td className="pn-num rank">{p.rank}</td>
              <td><span className="pn-row"><Who p={p} team={t} />{p.mvp && <span className={`pn-tag mvp ${p.mvp}`}>{p.mvp === "match" ? "Match MVP" : "Team MVP"}</span>}</span></td>
              {!solo && <td><span className={`pn-side ${t}`}>{p.ally ? "Your team" : "Enemy"}</span></td>}
              <td className="pn-num k">{p.score.toLocaleString("en")}</td><td className="pn-num k">{p.kills}</td><td className="pn-num">{p.deaths}</td><td className="pn-num">{p.assists}</td>
              <td className="pn-num">{p.damage.toLocaleString("en")}</td>{!isFree(mode) && <td className="pn-num">{p.fb}</td>}{charge && <><td className="pn-num">{p.plants}</td><td className="pn-num">{p.defuses}</td></>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function Scoreboard({ s }: { s: HudState }) {
  const myTeam = s.board.find((p) => p.me)?.team ?? 0;
  const free = isFree(s.mode), teams = !free || s.mode === "teamdm";
  const mode = MODES[s.mode];
  const dead = (p: Row) => !p.alive && !s.over;
  const kda = (p: Row) => <><td className="pn-num k">{p.kills}</td><td className="pn-num">{p.deaths}</td><td className="pn-num">{p.assists}</td><td className="pn-num">{Math.round(p.damage)}</td></>;
  const table = !teams ? (
    <table className="pn-table">
      <thead><tr><th>#</th><th>Player</th><th className="pn-num">K</th><th className="pn-num">D</th><th className="pn-num">A</th><th className="pn-num">Dmg</th></tr></thead>
      <tbody>
        {[...s.board].sort((a, b) => b.kills - a.kills).map((p, i) => ( // free modes: one list by kills, no funds
          <tr key={p.id} className={`${p.me ? "me ally" : "enemy"}${dead(p) ? " dead" : ""}`}>
            <td className="pn-num" style={{ width: 28 }}>{i + 1}</td>
            <td><Who p={p} team={p.me ? "ally" : "enemy"} dead={dead(p)} /></td>
            {kda(p)}
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <table className="pn-table">
      <thead><tr><th>Player</th><th>Ult</th><th>Loadout</th><th className="pn-num">K</th><th className="pn-num">D</th><th className="pn-num">A</th><th className="pn-num">Dmg</th><th className="pn-num">Funds</th></tr></thead>
      {[myTeam, 1 - myTeam].map((team) => {
        const mine = team === myTeam, t = mine ? "ally" : "enemy";
        const atk = mine === (s.side === "atk");
        return (
          <tbody key={team}>
            <tr className={`pn-team ${t}`}><td colSpan={8}>
              <span className="pn-team-h">{mine ? "Your team" : "Enemy team"}{!free && <span className={`pn-tag${atk ? " atk" : ""}`}>{atk ? "Attack" : "Defense"}</span>}<b>{mine ? s.us : s.them}</b></span>
            </td></tr>
            {s.board.filter((p) => p.team === team).sort((a, b) => b.kills - a.kills).map((p) => (
              <tr key={p.id} className={`${t}${p.me ? " me" : ""}${dead(p) ? " dead" : ""}`}>
                <td><Who p={p} team={t} dead={dead(p)} /></td>
                <td><Ult ult={p.ult} cost={p.ultCost} color={p.color} /></td>
                <td>{mine ? <span className="pn-kit">{gunId(p.weapon) ? <img className="pn-gun" src={`/ui/guns/${gunId(p.weapon)}.webp`} alt={p.weapon!} title={p.weapon!} /> : <span className="pn-sub" title="No primary bought">Sidearm</span>}{p.armor > 0 && <img className="pn-armor" src={`/ui/armor/${p.armor >= 50 ? "heavy" : "light"}.svg`} alt={p.armor >= 50 ? "Heavy armor" : "Light armor"} title={`${p.armor} armor`} />}</span> : <Dash />}</td>
                {kda(p)}
                <td className="pn-num funds">{mine ? p.funds.toLocaleString("en-US") : <Dash />}</td>
              </tr>
            ))}
          </tbody>
        );
      })}
    </table>
  );
  return (
    <div className="pn-sb-layer">
      <div className="pn pn-sb pn-fadein">
        <header className="pn-head">
          <div>
            <div className="pn-eyebrow">{mode.name}{!free && ` · Round ${s.round}`}</div>
            <h3 className="pn-title">{s.mapName}</h3>
          </div>
          {s.mode !== "practice" && <span className="pn-score"><b className="ally-c">{s.us}</b><span>:</span><b className="enemy-c">{s.them}</b></span>}
        </header>
        {table}
        {!free && (
          <div className="pn-foot">
            <RoundChips rounds={s.history} />
            <span>{`First to ${mode.winRounds} · sides swap after round ${mode.swapAfter}`}</span>
          </div>
        )}
      </div>
    </div>
  );
}
