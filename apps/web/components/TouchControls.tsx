"use client";
// Thumbs instead of keyboard and mouse: a stick that never leaves its corner and stays pushed where you leave it (you
// keep moving, the thumb is free; a tap on it stops you). A finger anywhere else, left or right, turns the view, and
// dragging the fire button aims while it shoots. Everything goes straight into the game's Controls.
import { useEffect, useRef, type CSSProperties, type PointerEvent as P, type ReactNode } from "react";
import type { HudState } from "@/client/game";
import type { Controls } from "@/client/input";
import type { TouchSettings } from "@/lib/storage";
import { AbilityIcon, ChargeGlyph } from "./AbilityIcon";
import "./touch.css";

const REACH = 54; // px from the stick's middle to full speed
const DEAD = 0.16;

const I = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

export const ICONS: Record<string, ReactNode> = {
  fire: <I d="M12 3v4M12 17v4M3 12h4M17 12h4M12 12h.01" />, aim: <I d="M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 9v6M9 12h6" />,
  jump: <I d="M5 13l7-7 7 7M5 19l7-7 7 7" />, crouch: <I d="M5 8l7 7 7-7M5 19h14" />, reload: <I d="M19 8a8 8 0 1 0 1 6M20 4v5h-5" />,
  inspect: <I d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6" />,
};
/** Where the player put a button (LayoutEditor.tsx): moved from its place in touch.css by a share of the screen, and resized. */
export const place = (k: string, t: TouchSettings): CSSProperties => { const p = t.layout[k]; return { opacity: t.opacity, ...(p && { translate: `${p.x * 100}vw ${p.y * 100}vh`, scale: `${p.s}` }) }; };

function Key({ name, label, down, up, held, off, style, children }: { name: string; label: string; down: () => void; up?: () => void; held?: boolean; off?: boolean; style?: CSSProperties; children: ReactNode }) {
  const lift = (e: P) => { e.stopPropagation(); e.currentTarget.classList.remove("on"); up?.(); };
  return (
    <button type="button" className={`tc-key tc-${name}${held ? " held" : ""}${off ? " spent" : ""}`} style={style} aria-label={label} onLostPointerCapture={lift}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add("on"); down(); }}>
      {children}
    </button>
  );
}

export function TouchControls({ c, s, t, onPause, onBuy }: { c: Controls; s: HudState; t: TouchSettings; onPause: () => void; onBuy: () => void }) {
  // 3v3: abilities, the shop, and one button for whatever is in reach (plant, defuse, pick up)
  const teams = s.mode === "standard" || s.mode === "fast" || s.mode === "elim" || s.mode === "teamdm", me = s.board.find((p) => p.me);
  const use = s.objective.prompt?.button ? s.objective.prompt.button : s.progress ? (s.progress && !/^(Plant|Defus)/.test(s.progress.label) ? "Take" : s.side === "atk" ? "Plant" : "Defuse") : s.take ? "Take" : null;
  const stick = useRef<HTMLDivElement>(null);
  const tap = useRef({ x: 0, y: 0, at: 0, stops: false }); // how the stick finger landed: a short touch on a held stick lets go of it
  const thumb = useRef<number | null>(null); // the finger on the stick
  const moving = useRef(false); // the stick is off its middle: lifting the thumb leaves it there
  const last = useRef(new Map<number, { x: number; y: number }>()); // look and fire fingers
  const drag = (e: P) => {
    const p = last.current.get(e.pointerId);
    if (!p) return;
    c.look(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX; p.y = e.clientY;
  };
  const grab = (e: P) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); last.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); c.finger(true); };
  const drop = (e: P) => { if (last.current.delete(e.pointerId)) c.finger(false); };
  const nub = (x: number, y: number) => stick.current?.style.setProperty("--nub", `${x}px, ${y}px`);
  const halt = () => {
    moving.current = false; c.move(0, 0); nub(0, 0);
    stick.current?.classList.remove("on", "kept");
  };
  const steer = (e: P) => { // from the stick's own middle, wherever on it the thumb is
    const b = stick.current!.getBoundingClientRect(), x = (e.clientX - b.left - b.width / 2) / REACH, y = (e.clientY - b.top - b.height / 2) / REACH, d = Math.hypot(x, y), k = d > 1 ? 1 / d : 1;
    nub(x * k * REACH, y * k * REACH);
    moving.current = d >= DEAD;
    if (moving.current) c.move(x * k, -y * k); else c.move(0, 0);
  };
  const alive = s.me.alive;
  // a death, a respawn or a new round never starts with you walking off by yourself (a pause unmounts all this)
  useEffect(() => { if (thumb.current === null) halt(); }, [alive, s.round]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`tc${teams && !s.me.alive ? " dead" : ""}`} onContextMenu={(e) => e.preventDefault()}>
      <div className="tc-look" aria-label="Look around" onPointerDown={grab} onPointerMove={drag} onLostPointerCapture={drop} />
      <div className="tc-move" aria-label="Move"
        onPointerDown={(e) => {
          e.preventDefault();
          if (thumb.current !== null) return; // a second finger here doesn't take the stick over
          e.currentTarget.setPointerCapture(e.pointerId); thumb.current = e.pointerId;
          tap.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, stops: moving.current };
          const st = stick.current!; st.classList.add("on"); st.classList.remove("kept");
          steer(e);
        }}
        onPointerMove={(e) => {
          if (thumb.current !== e.pointerId) return;
          if (Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 10) tap.current.stops = false; // a new direction, not a tap
          steer(e);
        }}
        onPointerCancel={halt} // the phone took the finger (a call, a system swipe): that is not leaving the stick there
        onLostPointerCapture={(e) => {
          if (thumb.current !== e.pointerId) return;
          thumb.current = null;
          if (moving.current && alive && !(tap.current.stops && e.timeStamp - tap.current.at < 250)) { stick.current?.classList.remove("on"); stick.current?.classList.add("kept"); } else halt();
        }} />
      <div className="tc-stick" ref={stick}><i /></div>

      {(t.leftFire ? ["fire", "fire2"] : ["fire"]).map((k) => (
        <button key={k} type="button" className={`tc-key tc-${k}`} style={place(k, t)} aria-label={k === "fire" ? "Shoot" : "Shoot, left hand"}
          onPointerDown={(e) => { grab(e); e.currentTarget.classList.add("on"); c.fire(true); }} onPointerMove={drag}
          onLostPointerCapture={(e) => { drop(e); e.currentTarget.classList.remove("on"); c.fire(false); }}>{ICONS.fire}</button>
      ))}
      <Key name="aim" label="Aim" style={place("aim", t)} down={() => c.aim()}>{ICONS.aim}</Key>
      <Key name="jump" label="Jump" style={place("jump", t)} down={() => c.hold("jump", true)} up={() => c.hold("jump", false)}>{ICONS.jump}</Key>
      <Key name="crouch" label="Crouch" style={place("crouch", t)} held={c.low} down={() => c.crouch()}>{ICONS.crouch}</Key>
      <Key name="reload" label="Reload" style={place("reload", t)} down={() => c.hold("reload", true)} up={() => c.hold("reload", false)}>{ICONS.reload}</Key>
      <Key name="swap" label="Change weapon" style={place("swap", t)} down={() => c.swap()}>
        <img src={`/ui/guns/${(s.me.slot === "primary" ? s.owned.sidearm : s.owned.primary ?? s.owned.sidearm) ?? "knife"}.webp`} alt="" draggable={false} />
      </Key>
      <Key name="inspect" label="Look over your gun" style={place("inspect", t)} down={() => { c.inspect = true; }}>{ICONS.inspect}</Key>
      {teams && s.abilities.map((a) => {
        const left = a.key === "C" || a.key === "Q" ? s.owned.charges[a.key] : a.key === "X" ? `${me?.ult ?? 0}/${a.max}` : a.ready ? "" : a.count;
        return (
          <Key key={a.key} name={`ab${a.key}`} label={a.name} style={place(`ab${a.key}`, t)} held={c.aiming === a.key} off={!a.ready} down={() => c.cast(a.key, true)} up={() => c.cast(null, false)}>
            <AbilityIcon kind={a.kind} size={24} />{left !== "" && <small>{left}</small>}
          </Key>
        );
      })}
      {/* always there, only hidden: a button that goes while a thumb holds it would never hear the thumb lift */}
      {teams && <Key name="use" label={use ?? "Use"} style={{ ...place("use", t), visibility: use ? "visible" : "hidden" }} down={() => { if (thumb.current === null) halt(); c.hold("use", true); }} up={() => c.hold("use", false)}><b>{use}</b></Key>}
      {s.objective.carrierMe && s.me.alive && <Key name="chg" label="Drop the Charge" style={place("chg", t)} down={() => c.hold("dropCharge", true)} up={() => c.hold("dropCharge", false)}><ChargeGlyph size={22} /><b>Charge</b><span>drop</span></Key>}
      {teams && s.phase === "buy" && s.me.alive && <Key name="buy" label="Shop" style={place("buy", t)} down={() => {}} up={onBuy}><b>◆ {s.me.funds.toLocaleString("en-US")} Shop</b></Key>}
      <Key name="pause" label="Pause" down={onPause}><I d="M9 5v14M15 5v14" /></Key>
    </div>
  );
}
