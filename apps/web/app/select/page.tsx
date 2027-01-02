"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DHAKA_CALLOUTS, HEROES, MAPS, heroById, type Ability, type AbilityKey, type GameMap } from "@tokkor/game";
import { botNames } from "@/client/game";
import { AbilityIcon } from "@/components/AbilityIcon";
import { AbilityPreview } from "@/components/AbilityPreview";
import { MapPreview } from "@/components/MapPreview";
import { Countdown } from "@/components/Countdown";
import { Portrait } from "@/components/Portrait";
import { MasteryBadge } from "@/components/Mastery";
import { callsign, load, pickMap, save, type Profile } from "@/lib/storage";
import { music, uiHandlers, uiSound } from "@/client/music";
import "@/components/onboarding.css";
import "@/components/select-fixes.css";
import { goFull } from "@/lib/fullscreen";

const HeroStage = dynamic(() => import("@/components/HeroStage").then((m) => m.HeroStage), { ssr: false });

const PICK_SECONDS = 30;
const KEYS: AbilityKey[] = ["C", "Q", "E", "X"];
const SLOT: Record<AbilityKey, string> = { C: "Ability", Q: "Ability", E: "Signature", X: "Ultimate" };
const ROLE: Record<(typeof HEROES)[number]["role"], string> = {
  Entry: "goes in first", Control: "blocks enemy vision", Intel: "finds enemies", Anchor: "holds a site, keeps the team alive",
};

function cost(a: Ability) {
  if (a.cost) return `${a.cost} ult points`;
  if (a.cooldown) return `Free · ${a.cooldown} s cooldown`;
  return `${a.price ?? 0} credits${a.max ? ` · up to ${a.max}` : ""}`;
}
const pickFrom = (ids: string[]) => ids[Math.floor(Math.random() * ids.length)]!;
const shuffle = <T,>(xs: T[]) => xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

interface Setup { map: GameMap; enemies: string[]; botAt: [number, number]; profile: Profile }

export default function Select() {
  const router = useRouter();
  // Random choices happen on the client only, so the server render and hydration agree.
  const [setup, setSetup] = useState<Setup | null>(null);
  const [pick, setPick] = useState("rider");
  const [locked, setLocked] = useState(false);
  const [mastery, setMastery] = useState<Record<string, number>>({}); // this browser's hero mastery XP (after mount: it's local storage)
  useEffect(() => setMastery(load("mastery")), []);
  const [bots, setBots] = useState<(string | null)[]>([null, null]);
  const [left, setLeft] = useState(PICK_SECONDS);
  const [demo, setDemo] = useState<{ hero: string; k: AbilityKey } | null>(null); // ability shown on the stage
  const [peek, setPeek] = useState<string | null>(null); // a teammate's agent opened to look at (never locked)
  const started = useRef(0);

  useEffect(() => {
    const profile = load("profile");
    setSetup({
      map: MAPS[pickMap(profile) as keyof typeof MAPS],
      enemies: shuffle(HEROES.map((h) => h.id)).slice(0, 3),
      botAt: [2.5 + Math.random() * 4, 7 + Math.random() * 7],
      profile,
    });
    setPick(heroById(profile.hero).id);
    started.current = performance.now();
  }, []);

  // Clock: ticks the timer, lets each bot lock in at its moment, and locks your pick at zero.
  const practice = setup?.profile.mode === "practice"; // no clock, no bot teammates: pick anyone and explore
  useEffect(() => {
    if (!setup || practice) return;
    const id = setInterval(() => {
      const t = (performance.now() - started.current) / 1000;
      setLeft(Math.max(0, Math.ceil(PICK_SECONDS - t)));
      setBots((b) => {
        const next = [...b];
        next.forEach((h, i) => {
          if (h || (t < setup.botAt[i]! && !locked)) return;
          const taken = [pick, ...next].filter(Boolean);
          next[i] = pickFrom(HEROES.map((x) => x.id).filter((x) => !taken.includes(x)));
        });
        return next.every((h, i) => h === b[i]) ? b : next;
      });
      if (t >= PICK_SECONDS) setLocked(true);
    }, 200);
    return () => clearInterval(id);
  }, [setup, pick, locked, practice]);

  // Everyone in: on to the match.
  useEffect(() => {
    if (!setup || !locked || (!practice && bots.some((b) => !b))) return;
    save("profile", { ...load("profile"), hero: pick });
    const q = new URLSearchParams({ map: setup.map.id, hero: pick, allies: bots.join(","), enemies: setup.enemies.join(","), difficulty: setup.profile.difficulty, mode: setup.profile.mode });
    music.fadeOut(1.4); // gone by the time the match loads
    const t = setTimeout(() => router.push(`/play?${q}`), 1400);
    return () => clearTimeout(t);
  }, [setup, locked, bots, pick, router, practice]);

  // Sound: music keeps playing from the menu (or starts on the first key/click), ducks and ticks through the last 5 s.
  useEffect(() => {
    const s = load("settings");
    music.want(s.musicVolume, s.menuSound);
    uiSound.volume = s.menuSound ? s.volume : 0;
    uiSound.voice = s.voice;
  }, []);
  useEffect(() => {
    if (!setup) return;
    music.duck(left <= 5 && !locked);
    if (left <= 5 && left > 3 && !locked) uiSound.uiTick(left === 1);
  }, [setup, left, locked]);
  useEffect(() => { if (locked) { uiSound.uiLockIn(); void uiSound.say(pick, "pick", 1.5); } }, [locked]); // eslint-disable-line react-hooks/exhaustive-deps

  const takenByBot = (id: string) => bots.includes(id);
  const takenBy = (id: string) => botNames(name)[bots.indexOf(id)] ?? "a teammate";
  // a taken agent still opens (its abilities and demos), it just can't be locked in
  const choose = (id: string) => {
    if (locked) return;
    if (takenByBot(id)) { setPeek(id); uiSound.uiSelect(); return; }
    setPeek(null);
    if (id !== pick) { setPick(id); uiSound.uiSelect(); }
  };
  const view = peek && takenByBot(peek) ? peek : pick; // the agent on the stage and in the detail panel
  const shown = demo?.hero === view ? demo.k : null;
  const preview = (k: AbilityKey) => setDemo(shown === k ? null : { hero: view, k });

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= HEROES.length) choose(HEROES[n - 1]!.id);
      if (e.key === "Enter" && view === pick) { goFull(); setLocked(true); }
      const k = e.key.toUpperCase() as AbilityKey;
      if (KEYS.includes(k) && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) preview(k); // not Cmd/Ctrl+C
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  const hero = heroById(view);
  const name = callsign(setup?.profile.name);
  return (
    <main className="select" style={{ ["--hero" as string]: hero.color }} onPointerOver={uiHandlers.onPointerOver}>
      {!practice && !locked && <Countdown n={left} label="Heroes lock in" />}
      <div className="sel-bg" aria-hidden="true" />
      <div className="sel-turn" role="status"><b lang="bn">ফোনটা আড়াআড়ি ধরো</b><span>Turn your phone sideways to pick your hero.</span></div>
      <header className="sel-top">
        <div>
          <Link href="/" className="sel-back">← Menu</Link>
          <div className="eyebrow">Choose your hero</div>
        </div>
        {practice ? (
          <div className="sel-timer" aria-live="polite">
            <b>{locked ? "LOCKED" : "PRACTICE"}</b>
            {!locked && <small className="sel-how">No clock · every agent free · switch any time in the range with P</small>}
          </div>
        ) : (
        <div className={`sel-timer${left <= 5 && !locked ? " low" : ""}`} aria-live="polite">
          <b>{locked ? "LOCKED" : left}</b>
          <i style={{ transform: `scaleX(${left / PICK_SECONDS})` }} />
          {!locked && <small className="sel-how">Pick a hero · locks in automatically at 0</small>}
        </div>
        )}
        {setup && (
          <div className="sel-map">
            <div><div className="eyebrow">Map</div><b>{setup.map.name}</b>
              {/* you are team 0, and team 0 attacks first (sideOf): pick a hero for the job */}
              {(setup.profile.mode === "standard" || setup.profile.mode === "fast") && <small className="sel-side">You attack first: plant the Charge</small>}
              {/* the Dhaka maps are built from OpenStreetMap / Overture data (ODbL): attribution wherever the map is shown */}
              {setup.map.id in DHAKA_CALLOUTS && <small className="sel-side">Map data © OpenStreetMap contributors, Overture Maps</small>}
            </div>
            <MapPreview map={setup.map} className="sel-mapimg" />
          </div>
        )}
      </header>

      <aside className="sel-team" aria-label="Your team">
        <div className="eyebrow">Your team</div>
        {[{ who: name, id: pick, done: locked, me: true }, ...(practice ? [] : bots).map((b, i) => ({ who: botNames(name)[i]!, id: b, done: !!b, me: false }))].map((s, i) => {
          const h = s.id ? heroById(s.id) : null;
          return (
            <div key={i} className={`sel-mate${s.done ? " done" : ""}${s.me ? " me" : ""}`} style={{ ["--hero" as string]: h?.color ?? "#56606e" }}>
              <Portrait hero={s.me || s.done ? h?.id : null} size={40} team={s.me ? "me" : undefined} />
              <span><b>{s.who}</b><small>{s.done && h ? h.name : s.me ? `${h?.name} · picking` : "Choosing…"}</small></span>
            </div>
          );
        })}
      </aside>

      <section className={`sel-stage${shown ? " ap-on" : ""}`}>
        <div className="sel-name" key={hero.id} style={{ ["--n" as string]: hero.name.length }}>{hero.name.toUpperCase()}</div>
        <HeroStage hero={view} ability={shown} className="sel-canvas" />
        {shown ? <AbilityPreview ability={hero.abilities[shown]} k={shown} /> : <div className="ap-hint">Click an ability (or press C Q E X) to see it in action</div>}
      </section>

      <section className="sel-detail" key={hero.id}>
        <div className="eyebrow" style={{ color: hero.color }}>{hero.role} <span className="sel-role-why">· {ROLE[hero.role]}</span>
          {view !== pick && <b className="sel-taken-badge">Taken by {takenBy(view)}</b>}</div>
        <h2 className="sel-h2"><Portrait hero={hero.id} size={48} /><span>{hero.name}<small className="sel-bn" lang="bn">{hero.bn}</small></span></h2>
        <div className="sel-mastery"><MasteryBadge xp={mastery[hero.id] ?? 0} long /></div>
        <p className="muted">{hero.blurb}</p>
        <ul className="sel-abilities">
          {KEYS.map((k) => {
            const a = hero.abilities[k];
            return (
              <li key={k} className={k === "X" ? "ult" : ""}>
                <button type="button" className="ap-row" aria-pressed={shown === k} onClick={() => preview(k)} title={`See ${a.name} in action`}>
                <span className="sel-ab-icon"><AbilityIcon kind={a.kind} size={22} /><kbd>{k}</kbd></span>
                <span>
                  <b>{a.name}</b> <small>{SLOT[k]}</small>
                  <span className="muted">{a.desc}</span>
                  <small className="sel-cost">{cost(a)}</small>
                </span>
                <span className="ap-play">{shown === k ? "■ Stop" : "▶ Show"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <footer className="sel-bottom">
        <div className="sel-pick">
        <div className="sel-roles" aria-label="Roles">
          {(Object.keys(ROLE) as (keyof typeof ROLE)[]).map((r) => <span key={r}><b className="sel-chip">{r}</b>{ROLE[r]}</span>)}
        </div>
        <div className="sel-roster" role="group" aria-label="Heroes">
          {HEROES.map((h, i) => (
            <button key={h.id} type="button" className="sel-tile" style={{ ["--hero" as string]: h.color }}
              aria-pressed={h.id === view} data-taken={takenByBot(h.id) || undefined} disabled={locked} onClick={() => choose(h.id)}
              title={takenByBot(h.id) ? `${h.name} is taken by ${takenBy(h.id)}: open it to see the abilities` : `${h.name} (${i + 1}) · ${h.role}: ${ROLE[h.role]}`}>
              <Portrait hero={h.id} variant="card" size={60} />
              <small>{h.name}</small>
              <b className="sel-chip">{takenByBot(h.id) ? `${takenBy(h.id)}` : h.role}</b>
              {mastery[h.id] ? <MasteryBadge xp={mastery[h.id]!} /> : null}
            </button>
          ))}
        </div>
        </div>
        <button type="button" className={`sel-lock${view !== pick && !locked ? " taken" : ""}`} disabled={locked || !setup || view !== pick} onClick={() => { goFull(); setLocked(true); }}>
          {locked ? (practice || bots.every(Boolean) ? "Starting…" : "Waiting for team…") : view !== pick ? `Taken by ${takenBy(view)}` : practice ? "Enter range" : "Lock in"}
        </button>
      </footer>
    </main>
  );
}
