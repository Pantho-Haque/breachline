"use client";
// Online hero select (the party's "select" phase, client/p2p.ts): the same screen as the bot match's hero select, with
// your real teammates' picks live, the host's clock, and Lock In. A hero a teammate has locked can't be taken; one
// they only hover can. It ends when everyone has locked, or at zero (your hovered hero locks in).
import { goFull } from "@/lib/fullscreen";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { HEROES, heroById, type Ability, type AbilityKey } from "@tokkor/game";
import { AbilityIcon } from "./AbilityIcon";
import { AbilityPreview } from "./AbilityPreview";
import { Portrait } from "./Portrait";
import { MasteryBadge } from "./Mastery";
import { load } from "@/lib/storage";
import { SELECT_MS, type Party } from "@/client/p2p";
import { Countdown } from "./Countdown";
import { uiHandlers, uiSound } from "@/client/music";
import "./onboarding.css";
import "./select-fixes.css";

const HeroStage = dynamic(() => import("./HeroStage").then((m) => m.HeroStage), { ssr: false });
const KEYS: AbilityKey[] = ["C", "Q", "E", "X"];
const SLOT: Record<AbilityKey, string> = { C: "Ability", Q: "Ability", E: "Signature", X: "Ultimate" };
const cost = (a: Ability) => a.cost ? `${a.cost} ult points` : a.cooldown ? `Free · ${a.cooldown} s cooldown` : `${a.price ?? 0} credits${a.max ? ` · up to ${a.max}` : ""}`;

export function PartySelect({ party }: { party: Party }) {
  const me = party.members.find((m) => m.pid === party.me);
  const [left, setLeft] = useState(SELECT_MS / 1000);
  const [peek, setPeek] = useState<string | null>(null); // a teammate's locked hero, opened to look at
  const [demo, setDemo] = useState<AbilityKey | null>(null);
  const [mastery, setMastery] = useState<Record<string, number>>({}); // your own hero mastery (this browser)
  useEffect(() => setMastery(load("mastery")), []);
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, Math.ceil((party.selectEnds - performance.now()) / 1000))), 200);
    return () => clearInterval(id);
  }, [party]);
  const locked = !!me?.locked;
  useEffect(() => { if (left <= 5 && left > 3 && !locked) uiSound.uiTick(left === 1); }, [left, locked]);
  useEffect(() => { if (locked) uiSound.uiLockIn(); }, [locked]);
  if (!me) return null;

  const mates = party.members.filter((m) => m.team === me.team);
  const lockedBy = (id: string) => mates.find((m) => m.pid !== me.pid && m.locked && m.hero === id);
  const view = peek ?? me.hero, hero = heroById(view), shown = demo;
  const choose = (id: string) => {
    if (locked) return;
    setDemo(null);
    if (lockedBy(id)) { setPeek(id); uiSound.uiSelect(); return; }
    setPeek(null);
    if (id !== me.hero) { party.change({ t: "hero", hero: id }); uiSound.uiSelect(); }
  };
  const allIn = party.members.every((m) => m.locked);

  return (
    <main className="select" style={{ ["--hero" as string]: hero.color }} onPointerOver={uiHandlers.onPointerOver}>
      <div className="sel-bg" aria-hidden="true" />
      <div className="sel-turn" role="status"><b lang="bn">ফোনটা আড়াআড়ি ধরো</b><span>Turn your phone sideways to pick your hero.</span></div>
      {party.lost && <p className="online-error sel-lost" role="alert">{party.hostAway ? "The host's page closed. Waiting for them to come back…" : "Connection lost. Getting you back into the party…"}</p>}
      <Countdown n={party.lost ? 0 : left} label={allIn ? "Match starts in" : "Heroes lock in"} sub={allIn ? "Everyone is ready" : undefined} />
      <header className="sel-top">
        <div><div className="eyebrow">Party {party.code} · choose your hero</div></div>
        <div className={`sel-timer${left <= 5 && !allIn ? " low" : ""}`} aria-live="polite">
          <b>{allIn ? "LOCKED" : left}</b>
          <i style={{ transform: `scaleX(${left / (SELECT_MS / 1000)})` }} />
          {!allIn && <small className="sel-how">{locked ? "Locked in · waiting for the others" : "Pick a hero · your pick locks in at 0"}</small>}
          {allIn && <small className="sel-how">Team locked · loading the match</small>}
        </div>
        <div />
      </header>

      <aside className="sel-team" aria-label="Your team">
        <div className="eyebrow">Your team</div>
        {mates.map((m) => {
          const h = heroById(m.hero), mine = m.pid === me.pid;
          return (
            <div key={m.pid} className={`sel-mate${m.locked ? " done" : ""}${mine ? " me" : ""}`} style={{ ["--hero" as string]: h.color }}>
              <Portrait hero={h.id} size={40} team={mine ? "me" : undefined} />
              <span><b>{m.name}{m.host ? " · host" : ""}</b><small>{h.name} · {m.locked ? "locked" : "picking"}</small></span>
            </div>
          );
        })}
        {mates.length < 3 && <div className="sel-mate"><Portrait hero={null} size={40} /><span><b>Bot</b><small>fills the empty seat</small></span></div>}
      </aside>

      <section className={`sel-stage${shown ? " ap-on" : ""}`}>
        <div className="sel-name" key={hero.id}>{hero.name.toUpperCase()}</div>
        <HeroStage hero={view} ability={shown} className="sel-canvas" />
        {shown ? <AbilityPreview ability={hero.abilities[shown]} k={shown} /> : <div className="ap-hint">Click an ability to see it in action</div>}
      </section>

      <section className="sel-detail" key={hero.id}>
        <div className="eyebrow" style={{ color: hero.color }}>{hero.role}{peek && <b className="sel-taken-badge">Locked by {lockedBy(peek)?.name}</b>}</div>
        <h2 className="sel-h2"><Portrait hero={hero.id} size={48} />{hero.name}</h2>
        <div className="sel-mastery"><MasteryBadge xp={mastery[hero.id] ?? 0} long /></div>
        <p className="muted">{hero.blurb}</p>
        <ul className="sel-abilities">
          {KEYS.map((k) => {
            const a = hero.abilities[k];
            return (
              <li key={k} className={k === "X" ? "ult" : ""}>
                <button type="button" className="ap-row" aria-pressed={shown === k} onClick={() => setDemo(shown === k ? null : k)}>
                  <span className="sel-ab-icon"><AbilityIcon kind={a.kind} size={22} /><kbd>{k}</kbd></span>
                  <span><b>{a.name}</b> <small>{SLOT[k]}</small><span className="muted">{a.desc}</span><small className="sel-cost">{cost(a)}</small></span>
                  <span className="ap-play">{shown === k ? "■ Stop" : "▶ Show"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <footer className="sel-bottom">
        <div className="sel-pick">
          <div className="sel-roster" role="group" aria-label="Heroes">
            {HEROES.map((h) => {
              const by = lockedBy(h.id);
              return (
                <button key={h.id} type="button" className="sel-tile" style={{ ["--hero" as string]: h.color }} aria-pressed={h.id === view}
                  data-taken={by ? true : undefined} disabled={locked} onClick={() => choose(h.id)} title={by ? `Locked by ${by.name}` : `${h.name} · ${h.role}`}>
                  <Portrait hero={h.id} variant="card" size={60} />
                  <small>{h.name}</small>
                  <b className="sel-chip">{by ? by.name : h.role}</b>
                  {mastery[h.id] ? <MasteryBadge xp={mastery[h.id]!} /> : null}
                </button>
              );
            })}
          </div>
        </div>
        <button type="button" className={`sel-lock${peek && !locked ? " taken" : ""}`} disabled={locked || !!peek} onClick={() => { goFull(); party.change({ t: "lock" }); }}>
          {locked ? (allIn ? "Starting…" : "Waiting for team…") : peek ? `Locked by ${lockedBy(peek)?.name}` : "Lock in"}
        </button>
      </footer>
    </main>
  );
}
