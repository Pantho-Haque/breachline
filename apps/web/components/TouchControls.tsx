"use client";
// Thumbs instead of keyboard and mouse: the left half is a stick that appears where you touch, the right half turns the
// view, and dragging the fire button aims while it shoots. Everything goes straight into the game's Controls.
import { useRef, type PointerEvent as P, type ReactNode } from "react";
import type { HudState } from "@/client/game";
import type { Controls } from "@/client/input";
import "./touch.css";

const REACH = 54; // px from the stick's middle to full speed
const DEAD = 0.16;

const I = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

function Key({ name, label, down, up, children }: { name: string; label: string; down: () => void; up?: () => void; children: ReactNode }) {
  const lift = (e: P) => { e.stopPropagation(); e.currentTarget.classList.remove("on"); up?.(); };
  return (
    <button type="button" className={`tc-key tc-${name}`} aria-label={label} onLostPointerCapture={lift}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add("on"); down(); }}>
      {children}
    </button>
  );
}

export function TouchControls({ c, s, onPause }: { c: Controls; s: HudState; onPause: () => void }) {
  const stick = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 }); // where the stick finger landed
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
  return (
    <div className="tc" onContextMenu={(e) => e.preventDefault()}>
      <div className="tc-half tc-move" aria-label="Move"
        onPointerDown={(e) => {
          e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
          at.current = { x: e.clientX, y: e.clientY };
          const st = stick.current!; st.classList.add("on"); st.style.left = `${e.clientX}px`; st.style.top = `${e.clientY}px`;
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const x = (e.clientX - at.current.x) / REACH, y = (e.clientY - at.current.y) / REACH, d = Math.hypot(x, y), k = d > 1 ? 1 / d : 1;
          nub(x * k * REACH, y * k * REACH);
          if (d < DEAD) c.move(0, 0); else c.move(x * k, -y * k);
        }}
        onLostPointerCapture={() => { c.move(0, 0); nub(0, 0); const st = stick.current; if (st) { st.classList.remove("on"); st.style.left = st.style.top = ""; } }} />
      <div className="tc-half tc-look" aria-label="Look around" onPointerDown={grab} onPointerMove={drag} onLostPointerCapture={drop} />
      <div className="tc-stick" ref={stick}><i /></div>

      <button type="button" className="tc-key tc-fire" aria-label="Shoot"
        onPointerDown={(e) => { grab(e); e.currentTarget.classList.add("on"); c.fire(true); }} onPointerMove={drag}
        onLostPointerCapture={(e) => { drop(e); e.currentTarget.classList.remove("on"); c.fire(false); }}>
        <I d="M12 3v4M12 17v4M3 12h4M17 12h4M12 12h.01" />
      </button>
      <Key name="aim" label="Aim" down={() => c.aim()}><I d="M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 9v6M9 12h6" /></Key>
      <Key name="jump" label="Jump" down={() => c.hold("jump", true)} up={() => c.hold("jump", false)}><I d="M5 13l7-7 7 7M5 19l7-7 7 7" /></Key>
      <Key name="crouch" label="Crouch" down={() => c.hold("crouch", true)} up={() => c.hold("crouch", false)}><I d="M5 8l7 7 7-7M5 19h14" /></Key>
      <Key name="reload" label="Reload" down={() => c.hold("reload", true)} up={() => c.hold("reload", false)}><I d="M19 8a8 8 0 1 0 1 6M20 4v5h-5" /></Key>
      <Key name="swap" label="Change weapon" down={() => c.swap()}>
        <img src={`/ui/guns/${(s.me.slot === "primary" ? s.owned.sidearm : s.owned.primary ?? s.owned.sidearm) ?? "knife"}.webp`} alt="" draggable={false} />
      </Key>
      <Key name="pause" label="Pause" down={onPause}><I d="M9 5v14M15 5v14" /></Key>
    </div>
  );
}
