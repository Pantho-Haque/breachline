"use client";
import { ECONOMY, WEAPONS, heroById, isFree } from "@tokkor/game";
import type { HudState } from "@/client/game";
import { AbilityIcon, ChargeGlyph, HeadshotGlyph, REASON_TEXT, ReasonGlyph } from "./AbilityIcon";
import { Act } from "./Act";
import { Countdown } from "./Countdown";
import { CombatReport } from "./CombatReport";
import { Compass } from "./Compass";
import { Minimap, mapLocBottom } from "./Minimap";
import { CallFeed, CommWheelView, PracticePanel } from "./Comms";
import { DamageArcs } from "./DamageArcs";
import { Objective } from "./Objective";
import { Portrait } from "./Portrait";
import "./panels.css"; // round-end card (RoundEnd below)
import "./hud-fixes.css";
import "./flair.css";

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "∞");
const RING = 2 * Math.PI * 28; // progress ring circumference (r = 28 in a 64 px box)
const bar = (v: number) => ({ transform: `scaleX(${Math.max(0, Math.min(1, v))})` });
const STREAK = ["", "Eliminated", "Double kill", "Triple kill", "Quad kill", "Rampage"];

/** The kill badge under the crosshair (one pip per kill this round, the latest one lit), the ultimate-ready toast and,
 *  last one standing, the 1-v-N tag. Keys are the flair ids, so each new one restarts its CSS animation. */
function Flair({ f, ult }: { f: HudState["flair"]; ult: string }) {
  const k = f.kill, pips = k ? Math.max(3, Math.min(5, k.n)) : 0;
  return (
    <>
      {k && (
        <div key={k.id} className={`kb${k.head ? " head" : ""}${k.ace ? " ace" : ""}${k.n > 1 ? " multi" : ""}`} role="status">
          <svg className="kb-mark" viewBox="0 0 48 48" aria-hidden>
            <path className="kb-ring" d="M24 3 45 24 24 45 3 24Z" />
            <path className="kb-core" d="M24 13 35 24 24 35 13 24Z" />
            <path className="kb-cut" d="M14 34 34 14" />
          </svg>
          <b>{k.ace ? "Ace" : STREAK[Math.min(k.n, 5)]}</b>
          <span className="kb-pips">{Array.from({ length: pips }, (_, i) => <i key={i} className={i < k.n ? (i === k.n - 1 ? "new" : "on") : ""} />)}</span>
          {k.head && <em>Headshot</em>}
        </div>
      )}
      {f.ult !== null && <div key={f.ult} className="ult-toast" role="status"><i />Ultimate ready<kbd>{ult}</kbd></div>}
      {f.clutch !== null && <div className="clutch" title="Last one standing on your team">Last alive<b>1<small>v</small>{f.clutch}</b></div>}
    </>
  );
}

/** A "beat me" duel: your score and the friend's, in the match clock's place (the big timer shows the clock). */
function DuelChip({ d: { score, rival } }: { d: NonNullable<HudState["duel"]> }) {
  const ahead = !!rival && score > rival.score;
  return (
    <div className={`clock panel duel-chip${ahead ? " ahead" : ""}`}>
      <b>{score.toLocaleString("en")}</b> {rival ? `${ahead ? "ahead of" : "beat"} ${rival.name}: ${rival.score.toLocaleString("en")}` : "points"}
    </div>
  );
}

export function Hud({ s }: { s: HudState }) {
  const planted = s.phase === "planted";
  // practice and both deathmatches: no rounds or money (teams only in team deathmatch, no abilities alone)
  const free = isFree(s.mode), practice = s.mode === "practice";
  const teams = !free || s.mode === "teamdm";
  const mine = s.board.find((p) => p.me);
  const out = !free && !s.me.alive; // out for the round: nothing on screen may look like your own health, gun or abilities
  const killedBy = s.feed.find((k) => k.died)?.killer;
  const myTeam = mine?.team ?? 0;
  const low = (s.phase === "buy" || s.phase === "combat") && s.phaseT <= 10;
  const caption = free ? null : s.phase === "buy" ? "BUY" : planted ? "CHARGE" : s.phase === "over" ? null : `ROUND ${s.round}`;
  const p = s.progress;
  const knife = s.me.slot === "knife", magLow = !knife && s.me.magSize > 0 && s.me.mag <= s.me.magSize * 0.25;
  return (
    <div className={`hud ${s.paused ? "paused" : ""}`}>
      <div className="lowhp" style={{ opacity: s.me.alive && s.me.hp < 30 ? 0.5 * (1 - s.me.hp / 30) : 0 }} />
      {s.scope > 0 && <div className="scope"><i /><span>{s.scope}×</span></div>}
      <Minimap s={s} />
      <Compass s={s} />
      {s.report && !s.over && !s.boardOpen && <CombatReport r={s.report} top={mapLocBottom(s.map) + 6} />}
      <DamageArcs hurt={s.hurt} />
      <Flair f={s.flair} ult={s.keys.ult} />
      <Objective s={s} />
      <CommWheelView w={s.wheel} />
      <CallFeed calls={s.calls} />
      {s.practice && <PracticePanel rows={s.practice} reset={s.keys.reset} top={mapLocBottom(s.map) + 8} />}
      <div className="top">
        {teams && <div className="avs">{s.team.map((t, i) => (
          <span key={i} className="mate">
            <Portrait hero={t.hero} size={30} team="ally" dead={!t.alive} />
            <i className="mhp"><i style={bar(t.alive ? t.hp / 100 : 0)} /></i>
            {t.alive && t.ult >= t.ultCost && <i className="mult" title="Ultimate ready" />}
            {t.charge && <i className="mchg" title="Carries the Charge" />}
          </span>
        ))}</div>}
        {!practice && <span className="score" style={{ color: "var(--ally)" }} title={s.mode === "teamdm" ? "your team's kills" : free ? "your kills" : undefined}>{s.us}</span>}
        <div style={{ position: "relative" }}>
          <div className={`timer panel ${planted ? "planted" : ""} ${low ? "low" : ""}`}>
            <span className="tnum">{planted && <ChargeGlyph size={16} />}{s.phase === "over" ? "—" : fmt(s.duel || (free && !practice) ? s.clock : s.phaseT)}</span>
            {caption && <small className="cap">{caption}</small>}
          </div>
          <div className="under">
            {!free && s.history.length > 0 && <div className="chips">{s.history.map((r, i) => (
              <i key={i} className={`chip ${r.won ? "w" : "l"} ${i + 1 === s.objective.swapAfter && i + 1 < s.history.length ? "half" : ""}`}
                title={`Round ${i + 1}: ${r.won ? "won" : "lost"} · ${REASON_TEXT[r.reason] ?? r.reason}`}>
                <ReasonGlyph reason={r.reason} size={9} weight={4} />
              </i>
            ))}</div>}
            {s.duel ? <DuelChip d={s.duel} /> : <div className={`clock panel ${s.clock < 60 ? "low" : ""}`}>MATCH {fmt(s.clock)}</div>}
          </div>
        </div>
        {!practice && <span className="score" style={{ color: "var(--enemy)" }} title={s.mode === "teamdm" ? "their kills" : free ? "the leader's kills" : undefined}>{s.them}</span>}
        {teams && <div className="avs">{s.enemies.map((e, i) => <Portrait key={i} hero={e.hero} size={30} team="enemy" dead={!e.alive} />)}</div>}
      </div>
      {s.banner && !s.roundEnd && <div className={`banner ${s.banner.tone}`}>{s.banner.text}</div>}
      {s.roundEnd && <RoundEnd r={s.roundEnd} money={s.mode !== "fast"}
        next={Math.max(s.us, s.them) >= s.objective.winRounds ? null // match point reached: no next round
          : s.roundEnd.round === s.objective.swapAfter ? `Sides swap · everyone restarts on ${ECONOMY.start.toLocaleString("en-US")}`
          : `If you lose next round: +${s.roundEnd.nextLoss.toLocaleString("en-US")}`} />}
      <div className="feed">
        {s.feed.map((k) => {
          const ffa = s.mode === "deathmatch"; // everyone but you is an enemy
          const kt = (ffa ? k.mine : k.killerTeam === myTeam) ? "ally" : "enemy", vt = (ffa ? k.died : k.victimTeam === myTeam) ? "ally" : "enemy";
          return (
            <div key={k.id} className={`kf panel ${kt} ${k.mine ? "mine" : ""} ${k.died ? "died" : ""}`} style={{ animationDelay: `${k.fade ?? 5.6}s` }}>
              {k.killerHero && <Portrait hero={k.killerHero} size={22} team={kt} />}<b className={kt}>{k.killer}</b>
              <span className="w">{k.weapon}{k.head && <HeadshotGlyph size={14} />}</span>
              <b className={vt}>{k.victim}</b><Portrait hero={k.victimHero} size={22} team={vt} dead />
            </div>
          );
        })}
      </div>
      {p && (
        <div className="ring">
          <svg width={64} height={64} viewBox="0 0 64 64" aria-hidden>
            <circle cx={32} cy={32} r={28} className="track" />
            <circle cx={32} cy={32} r={28} className="fill" strokeDasharray={RING} strokeDashoffset={RING * (1 - Math.min(1, p.value))} />
            {p.tick !== undefined && <line className={`tick ${p.saved ? "on" : ""}`} x1={54} y1={32} x2={64} y2={32} transform={`rotate(${p.tick * 360} 32 32)`} />}
          </svg>
          <div className="rlabel">{p.label} {p.left.toFixed(1)} s{p.saved && <b> · HALF SAVED</b>}</div>
        </div>
      )}
      {s.pickup && s.take && !p && !s.aiming && !s.objective.prompt && (
        <Act k={s.keys.use} hold={false} button="Take" text={s.pickup.name} sub={s.pickup.swap ? `Swap for your ${s.pickup.swap}` : `Pick up · ${s.pickup.cls}`}><img src={`/ui/guns/${s.pickup.id}.webp`} alt="" /></Act>
      )}
      {s.cell && !p && !s.aiming && !s.objective.prompt && <Act k={s.keys.use} hold button="Take" text="Take the Cell" sub="+1 ultimate point" />}
      {s.phase === "buy" && !s.buyOpen && s.locked && <Countdown n={Math.ceil(s.phaseT)} label="Round starts" />}
      {s.aiming ? <div className="hint panel aim-hint"><b>{s.aiming.name}</b> · Click to place · {s.aiming.turn ? <>Right-click to rotate · {s.aiming.key} or Esc to cancel</> : <>Right-click or {s.aiming.key} to cancel</>}</div>
        : s.hint && <div className="hint panel">{s.hint}</div>}
      {s.chargeCam && <div className="hint panel charge-cam">Watching the Charge · move the mouse to look around · scroll to zoom</div>}
      {out && s.phase === "combat" && <div className="out-card" role="status"><b>You are out</b>{killedBy && <span>{`Killed by ${killedBy}`}</span>}<span>Back next round</span></div>}
      {s.spectating && <div className="spec panel">
        <small>Watching</small>
        <Portrait hero={s.spectating.hero} size={40} team="ally" />
        <div><b translate="no">{s.spectating.name}</b><span>{heroById(s.spectating.hero).name}</span></div>
        <div className="spec-hp"><b>{s.me.hp}</b><i><i style={bar(s.me.hp / 100)} /></i></div>
        <p><strong>You are out until the next round</strong>{s.team.filter((t) => t.alive).length > 1 && <><span className="by-mouse">Click: next teammate</span><span className="by-touch">Tap: next teammate</span></>}</p>
      </div>}
      {s.net && <div className={`net-ping ${s.net.lost ? "lost" : s.net.ping > 180 ? "bad" : s.net.ping > 110 ? "ok" : "good"}`} title="How long the host's computer takes to answer you"><i>{[260, 140, 80].map((most, i) => <u key={i} className={!s.net!.lost && s.net!.ping <= most ? "on" : ""} />)}</i>{s.net.lost ? "Disconnected" : s.net.host ? "Host" : `${s.net.ping} ms`}</div>}
      {s.status.length > 0 && <div className="status-pills" aria-label="Effects on you">
        {s.status.map((x) => <div key={x.id} className={`spill ${x.good ? "good" : "bad"} ${x.id}`}>{x.label}{x.left !== null && <b>{x.left.toFixed(1)}</b>}</div>)}
      </div>}
      {!out && <div className="vitals">
        <div>
          <div className="big" style={{ color: s.me.hp < 30 ? "var(--bad)" : undefined }}>{s.me.hp}<small>HEALTH</small></div>
          <i className="vbar hp"><i className={s.me.hp < 30 ? "low" : ""} style={bar(s.me.hp / 100)} /></i>
          <i className="vbar ar"><i style={bar(s.me.armor / 50)} /></i>
          {s.me.shield > 0 && <i className="vbar sh"><i style={bar(s.me.shield / 50)} /></i>}
        </div>
        <div className="big" style={{ fontSize: "1.5rem", color: "var(--def)" }}>{s.me.armor}{s.me.shield ? ` +${s.me.shield}` : ""}<small>ARMOR</small></div>
      </div>}
      {s.mode !== "deathmatch" && !out && <div className="abar">
        {s.abilities.map((a) => {
          const have = a.key === "C" || a.key === "Q" ? s.owned.charges[a.key] : a.key === "E" ? (a.ready ? 1 : 0) : mine?.ult ?? 0;
          return (
            <div key={a.key === "X" && s.flair.ult !== null ? `X${s.flair.ult}` : a.key} className={`ab panel ${a.ready ? "ready" : "off"} ${a.key === "X" ? "x" : ""}${a.key === "X" && s.flair.ult !== null ? " fresh" : ""}`} title={a.desc}>
              {a.cd > 0 && <i className="sweep" style={{ ["--cd" as string]: `${a.cd * 360}deg` }} />}
              <AbilityIcon kind={a.kind} size={24} />
              <b>{a.key}</b><span>{a.name}</span>
              <span className={a.key === "X" ? "segs" : "pips"}>
                {Array.from({ length: a.max }, (_, i) => <i key={i} className={i < have ? "on" : ""} />)}
                {a.key === "E" && !a.ready && <em>{a.count}</em>}
              </span>
            </div>
          );
        })}
      </div>}
      {!out && <div className="ammo">
        {!free && <div className="funds">◆ {s.me.funds.toLocaleString("en-US")}{s.flair.gain && <span key={s.flair.gain.id} className="gain">+{s.flair.gain.amount.toLocaleString("en-US")}</span>}</div>}
        {/* the weapon stack, in mouse-wheel order */}
        <div className="stack">
          {([["primary", s.owned.primary, s.keys.primary], ["sidearm", s.owned.sidearm, s.keys.sidearm], ["knife", "knife", s.keys.knife]] as const).map(([slot, id, key]) =>
            id && <div key={slot} className={`gun panel ${s.me.slot === slot ? "on" : ""}`}><kbd>{key}</kbd><img className="gun-ic" src={`/ui/guns/${id}.webp`} alt="" />{WEAPONS[id]?.name ?? "Knife"}</div>)}
          {s.objective.carrierMe && <div className="gun panel chg"><ChargeGlyph size={26} /><b>Charge</b><kbd>{s.keys.drop}</kbd><small>drop</small></div>}
        </div>
        {s.me.special ? <div className="big special-ammo">
          <span className="pips">{Array.from({ length: s.me.special.max }, (_, i) => <i key={i} className={i < s.me.special!.left ? "on" : ""} />)}</span>
          <span>{s.me.special.left}</span><span className="muted" style={{ fontSize: "1rem" }}> / {s.me.special.max}</span>
          <small>{s.me.special.name.toUpperCase()} · {s.me.special.secs}s</small>
        </div> : <div className="big"><span style={{ color: magLow ? "var(--atk)" : undefined }}>{knife ? "—" : s.me.mag}</span><span className="muted" style={{ fontSize: "1rem" }}>{knife ? "" : ` / ${free ? "∞" : s.me.reserve}`}</span>
          <small>{s.me.reloading ? "RELOADING" : !knife && s.me.mag === 0 && s.me.magSize > 0 ? <b className="reload">[{s.keys.reload}] RELOAD</b> : s.me.weapon.toUpperCase()}</small>
        </div>}
      </div>}
    </div>
  );
}

/** End of a round: who won and how, the round's MVP, and your money line. */
function RoundEnd({ r, money, next }: { r: NonNullable<HudState["roundEnd"]>; money: boolean; next: string | null }) {
  const e = r.earned, part = (n: number, what: string) => <span><small>{what}</small>{n >= 0 ? "+" : "−"}{Math.abs(n).toLocaleString("en-US")}</span>;
  return (
    <div className={`pn pn-rend ${r.won ? "won" : "lost"}`}>
      <div className="pn-rend-band">
        <div className="pn-eyebrow">Round {r.round}</div>
        <strong>{r.won ? "Round won" : "Round lost"}</strong>
        <span className="pn-rend-why"><ReasonGlyph reason={r.reason} size={14} />{REASON_TEXT[r.reason] ?? r.reason}</span>
      </div>
      {r.mvp && (
        <div className="pn-rend-mvp">
          <Portrait hero={r.mvp.hero} size={36} team={r.mvp.ally ? "ally" : "enemy"} />
          <span className="nm"><b className={r.mvp.ally ? "ally-c" : "enemy-c"}>{r.mvp.name}</b><em>{r.mvp.kills} {r.mvp.kills === 1 ? "kill" : "kills"} · {r.mvp.damage} damage</em></span>
          <span className="pn-tag atk">Round MVP</span>
        </div>
      )}
      {money && <>
        <div className="pn-money">{part(e.round, "Round")}{part(e.kills, "Kills")}{part(e.objective, e.objectiveFor)}<span className="total"><small>Total</small>+{e.total.toLocaleString("en-US")}</span></div>
        {next && <div className="pn-rend-next">{next}</div>}
      </>}
    </div>
  );
}
