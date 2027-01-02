"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MAPS, MODES, hasCharge, isFree, seatPlayers, sideOf, type Difficulty, type Mode, type Side } from "@tokkor/game";
import { LocalGame, botNames, type HudState } from "@/client/game";
import { OnlineLink } from "@/client/online";
import { HOST_LEFT, Party } from "@/client/p2p";
import { music } from "@/client/music";
import { gather, mapFiles } from "@/client/store";
import { keyLabel } from "@/client/objective";
import { callsign, load, save, type Settings } from "@/lib/storage";
import type { Duel } from "@/lib/duel";
import { goFull, leaveFull } from "@/lib/fullscreen";
import { useAwake } from "@/lib/awake";
import { isTouch } from "@/lib/touch";
import { teamVars } from "@/lib/team";
import { BuyMenu } from "./BuyMenu";
import { HowToPlay } from "./HowToPlay";
import { SettingsPanel } from "./SettingsPanel";
import { PracticePanel } from "./PracticePanel";
import { FirstSteps } from "./FirstSteps";
import { TouchControls } from "./TouchControls";
import { TutorialCard } from "./TutorialCard";
import { CrosshairMarks } from "./CrosshairMarks";
import { Hud } from "./Hud";
import { DuelResult } from "./DuelResult";
import { MatchSummary } from "./MatchSummary";
import { Victory } from "./Victory";
import { useParty } from "./PartyRoom";
import { Scoreboard } from "./Scoreboard";
import { DOWNLOAD_FAILED, detailedMaps, sharedAssets, type LoadState } from "./HeroStage";
import { Versus, type Slot } from "./Versus";

/** Online: the loading screen's line-ups from the party's real seats, bots in the empty ones as the host seats them. */
function partyLineup(): { us: Slot[]; them: Slot[]; side: Side } | null {
  const p = Party.current, me = p?.members.find((m) => m.pid === p.me);
  if (!p || !me) return null;
  const all = seatPlayers(p.members), slot = (x: (typeof all)[number]): Slot => ({ name: x.name, hero: x.hero, me: x.id === p.me });
  const us = all.filter((x) => x.team === me.team).sort((a, b) => Number(b.id === p.me) - Number(a.id === p.me));
  return { us: us.map(slot), them: all.filter((x) => x.team !== me.team).map(slot), side: me.team === 0 ? "atk" : "def" }; // team 0 attacks first
}

const INTRO_MS = 4000; // the versus screen stays at least this long: the two teams. A duel has none and starts when it can.
const QUICK_MS = 8000; // loaded this soon after START, a phone player is still looking: no second tap

export interface MatchSetup {
  hero: string; difficulty: Difficulty; map: keyof typeof MAPS; allies: string[]; enemies: string[]; mode?: Mode;
  /** An online match (the party lobby started it): the host's match decides the map, heroes and teams. */
  online?: { mid: string };
  /** Practice only: the guided training. */
  tutorial?: boolean;
  /** A "beat me" duel (lib/duel.ts). Keep the object stable: a new one starts a new match. */
  duel?: Duel;
}

export default function Game({ hero, difficulty, map, allies, enemies, mode, online, tutorial, duel }: MatchSetup) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const blind = useRef<HTMLDivElement>(null);
  const stoke = useRef<HTMLDivElement>(null);
  const crosshair = useRef<HTMLDivElement>(null);
  const perf = useRef<HTMLDivElement>(null);
  const game = useRef<LocalGame | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [files, setFiles] = useState<LoadState>({ phase: "download", loaded: 0, total: 0, update: false });
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("Player");
  const [cross, setCross] = useState(() => load("settings").crosshair);
  const liveSettings = useRef<Settings | null>(null); // the object the running match reads (pause menu edits it in place)
  const [keys] = useState(() => load("settings").keys);
  const [side, setSide] = useState<Side>();
  const [seen, setSeen] = useState<HudState["over"]>(); // the finished match whose line-up was clicked away: its scoreboard is next
  const [run, setRun] = useState(0); // bumped by "Play again": a fresh match with the same setup
  const [teamStyle] = useState(() => teamVars(load("settings"))); // --ally / --enemy for the HUD
  const router = useRouter();
  const lineup = `${allies.join()}|${enemies.join()}`;
  const room = useParty(), session = online ? room?.session ?? 0 : 0; // session: how often a broken connection to the host was mended
  const party = online ? partyLineup() : null;
  const [askLeave, setAskLeave] = useState(false); // the browser's Back during a match: the pause menu's leave confirm
  const leaving = useRef(false); // Quit while it loads: a match that starts now would undo it (its history entry cancels the way to the menu)
  const hudNow = useRef(hud);
  hudNow.current = hud;
  const [gpuLost, setGpuLost] = useState(false);
  const [touch] = useState(isTouch); // thumbs: on-screen controls, light graphics, played sideways

  // The browser can drop the WebGL context (GPU reset, driver update, too many tabs): the picture freezes with no word
  // why. Pause and say so; three.js rebuilds itself when the context comes back, and we re-bake the static shadows.
  useEffect(() => {
    const c = canvas.current!;
    const lost = () => { setGpuLost(true); game.current?.unlock(); };
    const back = () => { game.current?.gpuRestored(); setGpuLost(false); };
    c.addEventListener("webglcontextlost", lost);
    c.addEventListener("webglcontextrestored", back);
    return () => { c.removeEventListener("webglcontextlost", lost); c.removeEventListener("webglcontextrestored", back); };
  }, []);

  // Back / Alt+Left is a client-side navigation (popstate), not an unload, so the beforeunload guard never runs and the
  // match would just end. A same-URL history entry absorbs it; Back then opens the pause menu (online: "Leave now?"),
  // and Back again leaves. Before the first click, after the match and in practice it goes back as usual.
  useEffect(() => {
    if (!ready || leaving.current || mode === "practice") return;
    history.pushState(null, "", location.href);
    const onPop = () => {
      const h = hudNow.current;
      if (!h || h.over || (!h.locked && !(h.paused && online))) { history.back(); return; }
      history.pushState(null, "", location.href);
      if (h.locked) game.current?.unlock(); // pauses
      if (online) setAskLeave(true); // the pause menu opens on the confirm
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [ready, mode, online?.mid]);

  // Esc before the match starts quits; on the result it leaves full screen (while playing it opens the pause menu, client/input.ts).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const h = hudNow.current;
      if (e.code !== "Escape" || e.repeat || e.defaultPrevented) return;
      if (h?.over) leaveFull();
      else if (!h || (!h.locked && !h.paused && !h.buyOpen && !h.practiceOpts?.open)) { leaving.current = true; Party.current?.leave(); router.replace("/"); }
    };
    window.addEventListener("keydown", on);
    // out of the match: the menus are ordinary pages again (checked a moment later: another match may be taking over)
    return () => { window.removeEventListener("keydown", on); setTimeout(() => { if (!document.querySelector(".stage")) leaveFull(); }); };
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    if (session) { setHud(null); setError(null); } // back after a lost connection: the match is drawn afresh
    music.fadeOut(1.4); // every way into a match (hero select, the online lobby, a reload): the menu music goes
    const profile = load("profile"), settings = { ...load("settings"), ...(touch ? { preset: "low" as const } : {}) };
    liveSettings.current = settings;
    setName(callsign(profile.name));
    const asked = performance.now(), intro = new Promise((r) => setTimeout(r, duel || session ? 0 : INTRO_MS));
    // Every hero can appear, so load them all once (shared with the menu and agent select).
    const { assets: models, off } = sharedAssets(setFiles, map);
    const assets = models.then(async (a) => { // the map last: another one than the menu waited for may still be on its way
      await gather(mapFiles(map, detailedMaps()), (d) => setFiles({ ...d, phase: "download" })).catch(() => { throw new Error(DOWNLOAD_FAILED); });
      setFiles((f) => ({ ...f, phase: "done" }));
      return a;
    });
    // online: the match connection opens while the assets load (the host is already running the match)
    const link = !online ? Promise.resolve(undefined) : (async () => {
      const party = Party.current?.members.length ? Party.current : await Party.back().catch(() => null); // a reload: take the seat back
      if (cancelled) return;
      if (!party) throw new Error("Couldn't get back into this match. It has ended, the host closed the game, or your internet is down.");
      if (party.match === online.mid) return OnlineLink.connect(party.matchPipe());
      router.replace("/online"); // that match is over: the party is in its lobby
      return new Promise<never>(() => {});
    })();
    Promise.all([assets, link])
      .then(([assets, link]) => {
        if (cancelled || !canvas.current) { link?.close(); return; }
        const g = new LocalGame(canvas.current, assets, { hero, difficulty, name: profile.name, settings, map, allies, enemies, mode, online: link, tutorial, duel, touch }, setHud, { blind: blind.current!, stoke: stoke.current!, crosshair: crosshair.current!, perf: perf.current! });
        game.current = g;
        setSide(sideOf(g.m, g.me.team)); // offline you are team 0; online, wherever the lobby put you
        if (process.env.NODE_ENV === "development" || process.env.NEXT_PUBLIC_PERF) (window as unknown as { __bl: LocalGame }).__bl = g; // NEXT_PUBLIC_PERF: a production build for e2e/profile.mjs
        return Promise.all([g.warm(), intro]).then(() => { if (cancelled || leaving.current) return;
          g.start(); setReady(true);
          if (online) { Party.current?.loaded(); router.prefetch("/online"); }
          // (the first time, the "Tap to play" card says what to do; sound needs a tap somewhere on the site before)
          if (touch && duel && load("profile").thumbs && navigator.userActivation?.hasBeenActive && performance.now() - asked < QUICK_MS
            && document.visibilityState === "visible" && matchMedia("(orientation: landscape)").matches) g.lock();
        });
      })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    const onResize = () => game.current?.resize();
    // fixed shortcuts give way to a key you bound to an action in Settings (one press must not do both)
    const bound = new Set(Object.values(settings.keys));
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Backquote" && !bound.has("Backquote")) game.current?.togglePerf();
      if (e.code === "KeyP" && !e.repeat && !bound.has("KeyP")) game.current?.togglePractice(); // practice range: agents and options (no-op elsewhere)
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => { cancelled = true; off(); window.removeEventListener("resize", onResize); window.removeEventListener("keydown", onKey); game.current?.stop(); game.current = null; }; // stop() also silences queued lines and the beep
  }, [hero, difficulty, map, lineup, mode, run, online?.mid, tutorial, duel, session]); // `lineup` stands in for the two arrays

  // Loading, or waiting to come back, with no touch for a while: a phone would dim and lock. (Let go by itself when hidden.)
  const playing = !hud?.over;
  useAwake(playing);

  // A duel or bot match played while the party gathers: when the host starts, everyone goes to hero select.
  useEffect(() => { if (!online) return Party.watch(() => { if (Party.current?.phase === "select") router.push("/online"); }); }, [online, router]);

  // Turned upright mid-match: pause (the "turn your phone" card covers it).
  useEffect(() => {
    if (!touch) return;
    const q = matchMedia("(orientation: portrait)"), on = () => { if (q.matches) game.current?.unlock(); };
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, [touch]);

  const again = () => { goFull(); setHud(null); setRun((r) => r + 1); };
  const g = game.current;
  const clickStage = () => {
    if (!g || !hud || hud.over || hud.buyOpen) return;
    if (!hud.locked) g.lock();
    else if (!hud.me.alive) g.nextSpectate();
  };

  return (
    <div className={`stage${touch ? " touch" : ""}${hud && !hud.me.alive && !hud.over ? " out" : ""}`} style={teamStyle} onClick={clickStage}>
      <canvas ref={canvas} />
      <div className="blind" ref={blind} />
      <div className="stoke" ref={stoke} />
      <div className="perf panel" ref={perf} hidden />
      <div className="crosshair" ref={crosshair} hidden={!hud || !!hud.over}><CrosshairMarks c={cross} /></div>
      {hud && <Hud s={hud} />}
      {touch && g && duel && hud?.locked && !hud.over && <FirstSteps g={g} />}
      {touch && g && hud && hud.locked && !hud.over && <TouchControls c={g.controls} s={hud} t={liveSettings.current!.touch} onPause={() => g.unlock()} onBuy={() => g.toggleBuy(true)} />}
      {hud?.tutorial && !hud.paused && !hud.buyOpen && <TutorialCard t={hud.tutorial} />}
      {hud && hud.boardOpen && !hud.over && !hud.paused && !hud.buyOpen && <Scoreboard s={hud} />}
      {hud?.practiceOpts && g && <PracticePanel s={hud} keys={keys} act={{ hero: (id) => g.practiceHero(id), toggle: (k) => g.practiceToggle(k), reset: () => g.practiceReset(), close: () => g.togglePractice(false), open: () => g.togglePractice(true) }} />}
      {hud && hud.buyOpen && !hud.over && g && <BuyMenu s={hud} onBuy={(i) => g.buy(i)} onSell={(i) => g.sell(i)} onRequest={(i) => g.request(i)} onClose={() => g.toggleBuy(false)} />}

      {hud && hud.paused && !hud.over && !hud.buyOpen && !gpuLost && (
        <PauseMenu s={hud} ask={askLeave} onAsked={() => setAskLeave(false)} onResume={() => g?.lock()} onSettings={(s) => {
          save("settings", s);
          const cur = liveSettings.current;
          // live now: sensitivity, FOV, aim mode, flash, volume, voice, crosshair. Keys, graphics, highlight, minimap: next match.
          if (cur) Object.assign(cur, s, { keys: cur.keys, preset: cur.preset, highlight: cur.highlight, minimapRotate: cur.minimapRotate });
          const snd = g && (g as unknown as { sound: { volume: number; voice: boolean } }).sound; // LocalGame keeps it private
          if (snd) { snd.volume = s.volume; snd.voice = s.voice; }
          setCross(s.crosshair);
        }} />
      )}

      {touch && !hud?.over && <div className="tc-turn" role="status"><b lang="bn">ফোনটা আড়াআড়ি ধরো</b><span>Turn your phone sideways to play.</span></div>}

      {gpuLost && (
        <div className="overlay gpu-lost" role="alert" onClick={(e) => e.stopPropagation()}>
          <div className="panel sheet" style={{ width: 400, textAlign: "center" }}>
            <b>Graphics paused</b>
            <p className="muted">The browser reset the graphics. The match is paused and the picture should come back in a moment. If it doesn&apos;t, reload (this match won&apos;t be saved).</p>
            <button type="button" className="btn" onClick={() => location.reload()}>Reload</button>
          </div>
        </div>
      )}

      {online && ready && room?.waiting && !room.lost && (
        <p className="net-wait" role="status">Waiting for {room.members.filter((m) => !m.loaded && !m.away && m.pid !== room.me).map((m) => m.name).join(", ") || "the others"} to load. The clock starts when everyone is in.</p>
      )}

      {online && ready && room?.lost && !hud?.over && (
        <div className="overlay gpu-lost" role="alert" onClick={(e) => e.stopPropagation()}>
          <div className="panel sheet" style={{ width: 400, textAlign: "center" }}>
            <b>{room.hostAway ? "The host is away" : "Connection lost"}</b>
            <p className="muted">{room.hostAway ? "The host's page closed, so this match has stopped. Waiting for them to come back…" : "Getting you back into the match… A bot plays for you until then."}</p>
          </div>
        </div>
      )}

      {hud?.net?.lost && !hud.over && (
        <div className="overlay gpu-lost" role="alert" onClick={(e) => e.stopPropagation()}>
          <div className="panel sheet" style={{ width: 400, textAlign: "center" }}>
            <b>{room?.members.length ? "The match was stopped" : room?.error === HOST_LEFT ? "The host left" : "Connection lost"}</b>
            <p className="muted">{room?.members.length ? "The host ended it or reloaded their page. The party is still open." : room?.error === HOST_LEFT ? "The match ran in their browser, so it has ended for everyone." : room?.error} It isn&apos;t saved to your match history.</p>
            <Link className="btn" href="/online">{room?.members.length ? "Back to the party" : "Play online"}</Link>
          </div>
        </div>
      )}

      {hud?.over && (duel ? <DuelResult s={hud} duel={duel} name={name} hero={hero} onAgain={again} /> : seen !== hud.over ? <Victory s={hud} say={(...a) => game.current!.lineupSay(...a)} ready={game.current!.lineupReady} onDone={() => setSeen(hud.over)} /> : <MatchSummary s={hud} onAgain={again} />)}

      {!ready && (
        <Versus
          map={MAPS[map]} load={files} error={error} onRetry={error === DOWNLOAD_FAILED ? () => { setError(null); setRun((r) => r + 1); } : undefined} mode={mode} side={side ?? party?.side}
          {...(online && party ? party : {
            us: [{ name, hero, me: true }, ...[0, 1].map((i) => ({ name: botNames(name)[i]!, hero: allies[i] }))],
            them: [2, 3, 4].map((i, k) => ({ name: botNames(name)[i]!, hero: enemies[k] })),
          })}
        />
      )}
      {!touch && hud?.locked && !hud.over && <span className="esc-tip"><kbd>Esc</kbd> Menu</span>}
      {(!ready || gpuLost || ((hud?.net?.lost || room?.lost) && !hud?.over) || (hud && !hud.locked && !hud.buyOpen && !hud.over && !hud.practiceOpts?.open && (touch || !hud.paused))) && (
        <span className={`quit-x${hud?.paused && !gpuLost && !hud.net?.lost ? " paused" : ""}`} onClick={(e) => { e.stopPropagation(); if (!e.ctrlKey && !e.metaKey && !e.shiftKey) leaving.current = true; }}><Quit online={!!online} className="btn">Quit{!touch && <kbd>Esc</kbd>}</Quit></span>
      )}
      {hud && !hud.locked && !hud.paused && !hud.buyOpen && !hud.over && !hud.practiceOpts?.open && (
        <div className="overlay" style={{ background: "rgba(5,7,10,0.35)" }}>
          <div className="panel sheet go">
            <b>{touch ? "Tap to play" : "Click to play"}</b>
            {duel && <p style={{ margin: "4px 0 0" }}>75 seconds, everyone against everyone. {duel.rival ? <>Beat <b>{duel.rival.name}</b>: {duel.rival.score.toLocaleString("en")} points.</> : "Score as high as you can."}</p>}
            {touch ? <p className="muted" style={{ margin: "8px 0 0" }}>Push the left stick to walk: let go and you keep going, tap it to stop. Slide anywhere else to turn. Hold the red button to shoot, and slide it to aim.</p> : <dl>
              <dt><kbd>{[keys.forward, keys.left, keys.back, keys.right].map(keyLabel).join(" ")}</kbd></dt><dd>Move</dd>
              <dt>Mouse</dt><dd>Aim · left click shoots, right click scopes</dd>
              <dt><kbd>{keyLabel(keys.aim)}</kbd><kbd>{keyLabel(keys.fire)}</kbd></dt><dd>Scope · shoot, handy on a touchpad</dd>
              <dt><kbd>{keyLabel(keys.buy)}</kbd></dt><dd>Buy guns and armor</dd>
              {hasCharge(hud.mode) && <><dt><kbd>{keyLabel(keys.use)}</kbd></dt><dd>Plant, defuse, pick up</dd></>}
              {!duel && <><dt>{(["abilityC", "abilityQ", "abilityE", "abilityX"] as const).map((k) => <kbd key={k}>{keyLabel(keys[k])}</kbd>)}</dt><dd>Abilities</dd></>}
              <dt><kbd>{keyLabel(keys.scoreboard)}</kbd></dt><dd>Scores · <kbd>Esc</kbd> menu</dd>
            </dl>}
            {hud.practiceOpts && <p className="muted" style={{ margin: "8px 0 0" }}><kbd>P</kbd> or the <b>Change agent</b> button on the right switches agent and shows every ability in action</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/** The way out, from anywhere in a match: one press to the menu. Online it also gives up the seat in the party. */
function Quit({ online, className, children }: { online: boolean; className: string; children: ReactNode }) {
  return <Link className={className} href="/" replace onClick={() => { if (online) Party.current?.leave(); }}>{children}</Link>;
}

/** Pause menu: resume, settings (applied live where the match can), how to play, and quitting (online it asks first: others are playing). */
function PauseMenu({ s, ask, onAsked, onResume, onSettings }: { s: HudState; ask: boolean; onAsked: () => void; onResume: () => void; onSettings: (v: Settings) => void }) {
  const [view, setView] = useState<"menu" | "settings" | "help" | "leave">("menu");
  useEffect(() => { if (ask) { setView("leave"); onAsked(); } }, [ask, onAsked]);
  // Esc steps back out of a sub-view, and resumes from the menu. (Chrome may refuse that lock: Esc grants no user
  // activation. The menu then just stays up; Resume, or Enter on it, works.) While SettingsPanel waits for a key its
  // capture-phase listener takes Esc first.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.code !== "Escape" || e.defaultPrevented || e.repeat) return;
      e.preventDefault();
      if (view === "menu") onResume(); else setView("menu");
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [view, onResume]);
  const [value, setValue] = useState(() => load("settings"));
  const free = isFree(s.mode);
  const back = <button type="button" className="pn-back" onClick={() => setView("menu")}>‹ Back</button>;
  return (
    <div className="pn-layer" onClick={(e) => e.stopPropagation()}>
      {view === "menu" && (
        <div className="pn pn-pause pn-fadein">
          <header className="pn-head">
            <div><div className="pn-eyebrow">{s.mapName} · {MODES[s.mode].name}{free ? "" : ` · Round ${s.round}`}</div><h2 className="pn-title">Paused</h2></div>
            {s.mode !== "practice" && <span className="pn-score"><b className="ally-c">{s.us}</b><span>:</span><b className="enemy-c">{s.them}</b></span>}
          </header>
          <div className="pn-menu">
            <button type="button" className="pn-btn primary" autoFocus onClick={onResume}>Resume</button>
            <button type="button" className="pn-btn" onClick={() => setView("settings")}>Settings<small>{isTouch() ? "Look speed, sound, crosshair" : "Mouse, audio, crosshair, keys"}</small></button>
            <button type="button" className="pn-btn" onClick={() => setView("help")}>How to Play<small>Rules and controls</small></button>
            {s.net ? <button type="button" className="pn-btn danger" onClick={() => setView("leave")}>Quit match</button>
              : <Quit online={false} className="pn-btn danger">Quit match<small>{s.mode === "practice" ? "Back to the menu" : "This match won't be saved"}</small></Quit>}
          </div>
          <p className="pn-sub" style={{ margin: "12px 0 0" }}>{s.net ? "Online, the match keeps going while this menu is open." : isTouch() ? "The clock has stopped." : "The match is paused while the mouse is free."}</p>
        </div>
      )}
      {view === "leave" && (
        <div className="pn pn-pause pn-confirm pn-fadein" role="alertdialog" aria-label="Quit match">
          <header className="pn-head"><div><div className="pn-eyebrow">Quit match</div><h2 className="pn-title">Leave now?</h2></div></header>
          <p>{s.net?.host ? "You're the host, so the match ends for everyone. Keep the party to start another one." : "A bot takes your seat, and the match won't be saved to your match history."}</p>
          <div className="pn-row2">
            <button type="button" className="pn-btn inline" autoFocus onClick={() => setView("menu")}>Stay</button>
            {s.net?.host && <Link className="pn-btn inline" href="/online" replace onClick={() => Party.current?.endMatch()}>End match, keep the party</Link>}
            <Quit online className="pn-btn inline danger solid">{s.net?.host ? "Close the party" : "Quit match"}</Quit>
          </div>
        </div>
      )}
      {(view === "settings" || view === "help") && (
        <div className="pn pn-wide pn-fadein">
          <header className="pn-head">
            <div>{back}<h2 className="pn-title">{view === "settings" ? "Settings" : "How to Play"}</h2></div>
            <button type="button" className="pn-btn inline primary" onClick={onResume}>Resume</button>
          </header>
          <div className="pn-body">
            {view === "settings" ? <SettingsPanel live value={value} onChange={(v) => { setValue(v); onSettings(v); }} /> : <HowToPlay />}
          </div>
        </div>
      )}
    </div>
  );
}
