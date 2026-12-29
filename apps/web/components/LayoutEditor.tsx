"use client";
// Settings on a phone: drag the match's buttons where your thumbs are, and make them bigger or smaller. What you see is
// what you play with: the same classes, sizes and places as TouchControls.tsx.
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_TOUCH, type TouchSettings } from "@/lib/storage";
import { ICONS, place } from "./TouchControls";

const NAMES: Record<string, string> = { fire: "Shoot", fire2: "Shoot, left hand", aim: "Aim", jump: "Jump", crouch: "Crouch", reload: "Reload", swap: "Change weapon", inspect: "Look over your gun",
  abC: "Ability 1", abQ: "Ability 2", abE: "Ability 3", abX: "Ultimate", use: "Plant, defuse, pick up", buy: "Shop" };
const HOME = { x: 0, y: 0, s: 1 };

export function LayoutEditor({ value, onChange, onClose }: { value: TouchSettings; onChange: (t: TouchSettings) => void; onClose: () => void }) {
  const [t, setT] = useState(value), [sel, setSel] = useState("fire");
  const from = useRef<{ x: number; y: number; p: typeof HOME; r: DOMRect } | null>(null);
  const put = (k: string, p: Partial<typeof HOME>) => setT((o) => ({ ...o, layout: { ...o.layout, [k]: { ...HOME, ...o.layout[k], ...p } } }));
  const size = t.layout[sel]?.s ?? 1;
  return createPortal(
    <div className="tc-edit" role="dialog" aria-label="Move the buttons" onClick={(e) => e.stopPropagation()}>
      <div className="tc">
        <div className="tc-stick"><i /></div>
        {Object.keys(NAMES).filter((k) => k !== "fire2" || t.leftFire).map((k) => (
          <button key={k} type="button" className={`tc-key tc-${k}${k === sel ? " sel" : ""}`} style={place(k, t)} aria-label={NAMES[k]} aria-pressed={k === sel}
            onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setSel(k); from.current = { x: e.clientX, y: e.clientY, p: { ...HOME, ...t.layout[k] }, r: e.currentTarget.getBoundingClientRect() }; }}
            onPointerMove={(e) => {
              const f = from.current;
              if (!f || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const dx = Math.max(-f.r.left, Math.min(innerWidth - f.r.right, e.clientX - f.x)), dy = Math.max(-f.r.top, Math.min(innerHeight - f.r.bottom, e.clientY - f.y)); // never off the screen
              put(k, { x: f.p.x + dx / innerWidth, y: f.p.y + dy / innerHeight });
            }}>
            {ICONS[k] ?? (k === "fire2" ? ICONS.fire : k !== "swap" ? <b>{({ abC: "1", abQ: "2", abE: "3", abX: "★", use: "Plant", buy: "Shop" } as Record<string, string>)[k]}</b> : <img src="/ui/guns/lancer.webp" alt="" draggable={false} />)}
          </button>
        ))}
      </div>
      <div className="tc-bar panel">
        <b>{NAMES[sel]}</b>
        <label>Size<input type="range" min={0.6} max={1.8} step={0.05} value={size} onChange={(e) => put(sel, { s: +e.target.value })} /></label>
        <label>See-through<input type="range" min={0} max={0.7} step={0.05} value={1 - t.opacity} onChange={(e) => setT({ ...t, opacity: 1 - +e.target.value })} /></label>
        <div>
          <button type="button" className="btn" onClick={() => setT({ ...t, layout: {}, opacity: DEFAULT_TOUCH.opacity })}>Reset</button>
          <button type="button" className="btn primary" onClick={() => { onChange(t); onClose(); }}>Save</button>
        </div>
      </div>
    </div>, document.body);
}
