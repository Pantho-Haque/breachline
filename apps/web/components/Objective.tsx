"use client";
// The objective, always on screen: a side badge under the clock, one tracker line about the Charge, waypoint markers
// with distance (moved every frame by their own rAF loop, not by React), contextual key prompts, the round-start /
// side-swap / match-point banner, and coach tips for the first two matches (one at a time, from the HUD state).
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { REVEAL_LAST, TIMINGS } from "@tokkor/game";
import type { HudState } from "@/client/game";
import { keyLabel, placeWaypoint, type ObjectiveState } from "@/client/objective";
import { ChargeGlyph, SideGlyph } from "./AbilityIcon";
import { Act } from "./Act";
import { isTouch } from "../lib/touch"; // relative: hud-views.test.ts has no @ alias for it
import { load, savedItem, type Settings } from "@/lib/storage";
import "./objective.css";
import "./onboarding.css";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const GOAL = { atk: "Plant the Charge at A or B", def: "Stop the plant or defuse the Charge" } as const;

function tracker(s: HudState, dropKey: string | null): { text: string; time?: string; tone: "atk" | "def" | "warn" } | null {
  const o = s.objective, atk = s.side === "atk";
  if (s.phase === "end" || s.phase === "over") return null;
  if (o.elim) return s.phase === "buy" ? { text: "Buy phase · nobody comes back this round", tone: "def" } : s.phaseT <= REVEAL_LAST ? { text: "Everyone is visible now. Finish it!", time: fmt(s.phaseT), tone: "warn" } : { text: "Take out the other team · no respawn", tone: "atk" };
  if (o.state === "planted") {
    const time = fmt(s.phaseT);
    if (o.defusing > 0) return atk ? { text: "They're defusing the Charge — stop them!", time, tone: "warn" } : { text: `Defusing… ${Math.round(o.defusing * 100)}%`, time, tone: "def" };
    return atk ? { text: `Charge planted at ${o.site} — guard it`, time, tone: "atk" } : { text: `Charge planted at ${o.site} — defuse it!`, time, tone: "warn" };
  }
  if (!atk) return { text: s.phase === "buy" ? "Buy phase · then hold A and B" : "Hold A and B — stop the plant", tone: "def" };
  if (o.carrierMe) {
    const drop = dropKey ? ` · ${dropKey} drops it` : "";
    return { text: (s.phase === "buy" ? "You carry the Charge · buy, then take it to A or B" : "You carry the Charge — plant it at A or B") + drop, tone: "atk" };
  }
  if (o.carrier) return { text: `Charge carried by ${o.carrier}`, tone: "atk" };
  if (o.state === "dropped") return { text: "Charge dropped — go and take it", tone: "warn" };
  return null;
}

/** The round's job in one line, for new players: in the buy phase and the first 8 s of round 1 and of the first round
 * after the side swap. Faded in and out by CSS (opacity). */
function goalLine(s: HudState, use: string): string | null {
  const o = s.objective;
  if (s.round !== 1 && s.round !== o.swapAfter + 1) return null;
  if (!(s.phase === "buy" || (s.phase === "combat" && TIMINGS.combat - s.phaseT < 8))) return null;
  if (o.elim) return "Take out the other team. Nobody comes back until the next round";
  if (s.side === "def") return `DEFEND: hold A or B; if they plant, hold ${use} on the Charge to defuse it`;
  const who = o.carrierMe ? "take the Charge" : o.carrier ? `go with ${o.carrier}` : "pick up the Charge and go";
  return `ATTACK: ${who} to A or B and hold ${use} to plant the Charge`;
}

/** Markers over sites, the dropped Charge and its carrier; positioned every frame straight from the live objects. */
function Waypoints({ o }: { o: ObjectiveState }) {
  const box = useRef<HTMLDivElement>(null);
  const live = useRef(o);
  live.current = o;
  useEffect(() => {
    const el = box.current!;
    const v = new THREE.Vector3();
    let W = el.clientWidth, H = el.clientHeight, raf = 0;
    const ro = new ResizeObserver(() => { W = el.clientWidth; H = el.clientHeight; });
    ro.observe(el);
    // last values written per marker, so unchanged ones skip the DOM; reset when its element is a new one (keyed by
    // id, so a marker keeps its element, and the side memory of one straight behind, through every 10 Hz push)
    const nodes: HTMLElement[] = [];
    const px: number[] = [], py: number[] = [], dist: number[] = [], edge: number[] = [], near: boolean[] = [];
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const { waypoints: list, camera } = live.current;
      if (el.children.length !== list.length) return; // React hasn't caught up with a new list yet
      for (let i = 0; i < list.length; i++) {
        const w = list[i]!, node = el.children[i] as HTMLElement;
        if (nodes[i] !== node) { nodes[i] = node; delete px[i]; delete py[i]; delete dist[i]; delete edge[i]; delete near[i]; }
        v.set(w.src.pos.x, w.src.pos.y + w.lift, w.src.pos.z);
        const d = Math.round(camera.position.distanceTo(v));
        v.project(camera);
        const { sx, sy, side, off } = placeWaypoint(v.x, v.y, v.z, W, H, edge[i] ?? 0);
        if (px[i] !== sx || py[i] !== sy) { node.style.transform = `translate3d(${sx}px,${sy}px,0)`; px[i] = sx; py[i] = sy; }
        if (dist[i] !== d) { (node.lastChild as HTMLElement).textContent = `${d} m`; dist[i] = d; }
        if (edge[i] !== side) { node.classList.toggle("edge", off); node.classList.toggle("l", side < 0); node.classList.toggle("r", side > 0); edge[i] = side; }
        // standing on it: get out of the way; the carrier in plain sight has the ◆ on their own tag instead
        const gone = d < 3 || (!!w.onlyOff && !off);
        if (near[i] !== gone) { node.classList.toggle("near", gone); near[i] = gone; }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);
  return (
    <div className="obj-wps" ref={box}>
      {o.waypoints.map((w) => <div key={w.id} className={`obj-wp ${w.tone}`}><i /><b>{w.label}</b><span /></div>)}
    </div>
  );
}

interface Banner { id: number; kicker: string; title: string; sub: string; tag: string | null; side: "atk" | "def" | null }

function useRoundBanner(s: HudState): Banner | null {
  const [b, setB] = useState<Banner | null>(null);
  const o = s.objective, free = o.free, round = s.round, side = s.side;
  const point = !free && (s.us === o.winRounds - 1 || s.them === o.winRounds - 1)
    ? s.us === s.them ? "Match point · both teams" : s.us > s.them ? "Match point" : "Enemy match point" : null;
  // The HUD mounts behind the loading screen, so round 1's banner waits for the click that starts play; each round's
  // banner plays once, even if the pointer lock drops and comes back.
  const shown = useRef(0), live = s.locked;
  useEffect(() => {
    if (free || !live || shown.current === round) return;
    shown.current = round;
    const swap = round === o.swapAfter + 1;
    if (o.elim) { setB({ id: round, kicker: swap ? "Sides swapped" : `Round ${round}`, title: "Last team standing", sub: "Take out the other team", tag: point, side: null }); return; }
    setB({ id: round, kicker: swap ? "Sides swapped" : `Round ${round}`, title: side === "atk" ? "Attack" : "Defend", sub: swap ? `You now ${side === "atk" ? "attack" : "defend"} · ${GOAL[side]}` : GOAL[side], tag: point, side });
  }, [round, free, live]);
  useEffect(() => {
    if (!b) return;
    const t = setTimeout(() => setB(null), 4600);
    return () => clearTimeout(t);
  }, [b]);
  return b;
}

const TIPS_KEY = "tokkor:v1:tips";
interface TipStore { matches: number; seen: string[] }
export function readTips(): TipStore {
  try {
    const raw = savedItem(TIPS_KEY);
    if (raw === "1") return { matches: 1, seen: [] }; // wave 1 stored "1" after the first match
    const v = raw ? JSON.parse(raw) : null;
    return { matches: Number(v?.matches) || 0, seen: Array.isArray(v?.seen) ? v.seen.filter((x: unknown) => typeof x === "string") : [] };
  } catch { return { matches: 2, seen: [] }; } // storage blocked: no tips rather than the same tips forever
}
function writeTips(t: TipStore) { try { localStorage.setItem(TIPS_KEY, JSON.stringify(t)); } catch { /* private mode */ } }

type Keys = Settings["keys"];
interface Tip { id: string; when: (s: HudState) => boolean; done?: (s: HudState) => boolean; text: (s: HudState, k: Keys) => string; max?: number }
const firstOnSide = (s: HudState) => s.round === 1 || s.round === s.objective.swapAfter + 1;
const fits = (_: Tip, s: HudState) => s.me.alive; // the dead get the HUD's spectate line instead
/** In order: the first tip not yet seen whose `when` holds is shown, until `done` or `max` seconds (default 7). */
const TIPS: Tip[] = [
  { id: "atk-side", when: (s) => !s.objective.elim && s.side === "atk" && s.round === 1, text: () => "You are ATTACKING · teammates have blue tags", max: 4 },
  // any buy completes it: on the pistol round (800) no primary is affordable, a Needle is
  { id: "atk-buy", when: (s) => s.side === "atk" && firstOnSide(s) && s.phase === "buy", done: (s) => s.me.hasPrimary || Object.keys(s.bought).length > 0, text: (_, k) => `Press ${keyLabel(k.buy)} and buy a gun` },
  { id: "atk-barriers", when: (s) => s.side === "atk" && firstOnSide(s) && s.phase === "buy", done: (s) => s.phase !== "buy", text: () => "The barriers open when the timer hits 0" },
  { id: "atk-go", when: (s) => !s.objective.elim && s.side === "atk" && firstOnSide(s) && s.phase === "combat" && !s.objective.carrierMe, done: (s) => !!s.objective.prompt,
    text: (s) => `Follow the gold markers to A or B${s.objective.carrier ? ` · stay with ${s.objective.carrier}` : ""}` }, // the carrier has a card of their own, and the big prompt on the site
  { id: "def-side", when: (s) => !s.objective.elim && s.side === "def" && s.round === 1, text: () => "You are DEFENDING · hold a site", max: 5 },
  { id: "def-planted", when: (s) => s.side === "def" && firstOnSide(s) && s.objective.state === "planted" && s.phaseT > TIMINGS.defuse, done: (s) => s.objective.defusing > 0,
    text: (s, k) => `They planted at ${s.objective.site} · go there and hold ${keyLabel(k.use)} on the Charge` },
];

/** The tip to show now: the first one not yet seen that applies (null: none). */
export const nextTip = (s: HudState, seen: readonly string[]) => TIPS.find((x) => !seen.includes(x.id) && fits(x, s) && x.when(s) && !x.done?.(s)) ?? null;

/** Coach tips for the first two matches in this browser: one at a time, each until it's done or for a few seconds. */
function CoachTips({ s, keys }: { s: HudState; keys: Keys }) {
  const store = useRef<TipStore | null>(null);
  const cur = useRef<{ id: string; shown: number; at: number } | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [off, setOff] = useState(false);
  const counted = useRef(false); // StrictMode re-runs mount effects: count this match once
  useEffect(() => {
    if (s.objective.free || counted.current) return;
    counted.current = true;
    const t = readTips();
    if (t.matches < 2) writeTips({ matches: t.matches + 1, seen: t.seen });
    store.current = t.matches < 2 ? t : null;
  }, []);
  const visible = s.locked && !s.buyOpen && !s.boardOpen && !s.paused && !s.over && s.phase !== "over";
  // runs after every 10 Hz HUD push: advance the sequence, count shown time only while the box is on screen
  useEffect(() => {
    const st = store.current;
    if (!st || off) return;
    const now = performance.now(), c = cur.current;
    if (c) {
      const t = TIPS.find((x) => x.id === c.id)!;
      if (visible) c.shown += Math.min(250, now - c.at); // a hitch or a hidden tab doesn't burn the tip's time
      c.at = now;
      if (!fits(t, s)) cur.current = null; // you died mid-tip: make way for the spectate tip, don't mark this one seen
      else if (t.done?.(s) || c.shown > (t.max ?? 7) * 1000 || !t.when(s)) { st.seen.push(c.id); writeTips({ matches: st.matches + 1, seen: st.seen }); cur.current = null; }
      else return;
    }
    if (!visible) { if (tip) setTip(null); return; }
    const next = nextTip(s, st.seen);
    if (next) cur.current = { id: next.id, shown: 0, at: now };
    if (next !== tip) setTip(next);
  });
  useEffect(() => {
    if (!tip) return;
    const on = (e: KeyboardEvent) => { if (e.code === "Enter" && cur.current) cur.current.shown = Infinity; };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [tip]);
  if (!tip || off || !visible) return null;
  return (
    <div className="coach" key={tip.id}>
      <b>Tip</b>
      <span>{tip.text(s, keys)}</span>
      <small><kbd>Enter</kbd> dismisses</small>
      <button type="button" onClick={() => setOff(true)} aria-label="Hide tips for this match">×</button>
    </div>
  );
}

/** Use key held (DOM key events still fire under pointer lock); the listeners only set the ref, render reads it. */
function useHeld(code: string) {
  const held = useRef(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (code && e.code === code) held.current = true; }; // unbound: never on a key with no code
    const up = (e: KeyboardEvent) => { if (e.code === code) held.current = false; };
    const blur = () => { held.current = false; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [code]);
  return held;
}

export function Objective({ s }: { s: HudState }) {
  const o = s.objective;
  const banner = useRoundBanner(s);
  const [keys] = useState(() => load("settings").keys);
  const held = useHeld(keys.use);
  // 'Plant cancelled': the plant bar fell back to nothing without a plant; shown for 0.6 s (the HUD redraws at 10 Hz)
  // it's yours now (dealt to you, or picked up): said big for a few seconds of play
  const had = useRef(false), haveUntil = useRef(0), mineNow = o.carrierMe && s.me.alive;
  if (mineNow && !had.current) haveUntil.current = performance.now() + 5000;
  had.current = mineNow;
  const wasPlanting = useRef(false), cancelUntil = useRef(0);
  const planting = s.progress?.label === "Planting";
  if (wasPlanting.current && !planting && o.state !== "planted") cancelUntil.current = performance.now() + 600;
  wasPlanting.current = planting;
  if (o.free) return null;
  const touch = isTouch(); // buttons (TouchControls.tsx), not keys
  const line = tracker(s, keys.drop && !touch ? keyLabel(keys.drop) : null);
  const goal = goalLine(s, touch ? (s.side === "atk" ? "PLANT" : "DEFUSE") : keyLabel(keys.use));
  const cancelled = !s.progress && performance.now() < cancelUntil.current; // wins over the prompt it falls back to
  const say = s.progress ? null : cancelled ? "Plant cancelled" : o.notice ?? (held.current ? o.holdHint : null);
  return (
    <>
      <div className="obj-row">
        {!o.elim && <div className={`obj-side ${s.side}`}><SideGlyph side={s.side} size={12} />{s.side === "atk" ? "Attack" : "Defend"}</div>}
        {/* round 1 (and after the swap) the plain-words goal takes the tracker's place: one line, not two saying the same */}
        {goal ? <div className={`obj-line ${s.side}`} aria-live="polite">{goal}</div>
          : line && <div className={`obj-line ${line.tone}`}>{line.text}{line.time && <b>{line.time}</b>}</div>}
      </div>
      <Waypoints o={o} />
      {o.prompt && !s.progress && !cancelled ? <Act k={o.prompt.key} hold={o.prompt.hold} text={o.prompt.text} button={o.prompt.button} />
        : say ? <div className="obj-prompt obj-say">{say}</div>
        : mineNow && !s.progress && !s.paused && !s.buyOpen && performance.now() < haveUntil.current && (
          <div className="have" role="status"><ChargeGlyph size={44} /><div><b>You have the Charge</b><span>Take it to A or B{!touch && keys.drop && <>. <kbd>{keyLabel(keys.drop)}</kbd>drops it</>}</span></div></div>
        )}
      {banner && (
        <div key={banner.id} className={`obj-banner ${banner.side ?? ""}`}>
          <small>{banner.kicker}</small>
          <strong>{banner.side && <SideGlyph side={banner.side} size={34} />}{banner.title}</strong>
          <span>{banner.sub}</span>
          {banner.tag && <em>{banner.tag}</em>}
        </div>
      )}
      <CoachTips s={s} keys={keys} />
    </>
  );
}
