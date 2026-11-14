"use client";
import { CALLS } from "@breachline/game";
import type { HudState } from "@/client/game";
import "./panels.css";

/** The comm wheel while its key is held: six calls on a ring around the crosshair, a needle to the one the mouse points at. */
export function CommWheelView({ w }: { w: HudState["wheel"] }) {
  if (!w.open) return null;
  const r = 104;
  return (
    <div className="pn-wheel" aria-label="Comm wheel">
      <div className="pn-wheel-ring" />
      {w.sel >= 0 && <i className="pn-wheel-needle" style={{ transform: `rotate(${(w.sel / CALLS.length) * 360}deg)` }} />}
      <div className="pn-wheel-hub">{w.sel >= 0 ? "Release to send" : "Point to pick"}</div>
      {CALLS.map((c, i) => {
        const a = (i / CALLS.length) * Math.PI * 2;
        return <div key={c} className={`pn-wheel-item${w.sel === i ? " sel" : ""}`} style={{ left: Math.sin(a) * r, top: -Math.cos(a) * r }}>{c}</div>;
      })}
    </div>
  );
}

/** Team calls from the comm wheel, under the kill feed. */
export function CallFeed({ calls }: { calls: HudState["calls"] }) {
  if (!calls.length) return null;
  return (
    <div className="pn-calls">
      {calls.map((c) => <div key={c.id} className="pn-call" style={{ ["--c" as string]: c.color }}><b>{c.name}</b>{c.text}</div>)}
    </div>
  );
}

/** Practice range: what you've done to each target since the last reset. */
export function PracticePanel({ rows, reset, top }: { rows: NonNullable<HudState["practice"]>; reset: string; top: number }) {
  const cell = { padding: "2px 8px", textAlign: "right" as const, fontVariantNumeric: "tabular-nums" };
  return (
    <div className="panel" style={{ left: 12, top, padding: "10px 12px", fontSize: 13 }}>
      <div className="muted" style={{ fontSize: 11, letterSpacing: 1, marginBottom: 4 }}>TARGETS · {reset.toUpperCase()} TO RESET</div>
      <table style={{ borderCollapse: "collapse" }}>
        <thead className="muted" style={{ fontSize: 11 }}><tr><th style={{ ...cell, textAlign: "left" }}>Target</th><th style={cell}>Last</th><th style={cell}>Total</th><th style={cell}>Hits</th><th style={cell}>Heads</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} style={{ opacity: r.alive ? 1 : 0.5 }}>
              <td style={{ ...cell, textAlign: "left" }}>{r.label}</td>
              <td style={{ ...cell, fontWeight: 700 }}>{r.last || "—"}</td><td style={cell}>{r.dealt}</td><td style={cell}>{r.hits}</td><td style={cell}>{r.heads}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
