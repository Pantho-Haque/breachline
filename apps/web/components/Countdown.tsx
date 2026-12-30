// 3, 2, 1 in the middle of the screen, the same everywhere: hero select, the match about to load, a round about to start.
import { useEffect } from "react";
import { uiSound } from "../client/music";
import "./countdown.css";

export function Countdown({ n, label, sub }: { n: number; label: string; sub?: string }) {
  const on = n >= 1 && n <= 3;
  useEffect(() => { if (on) uiSound.uiTick(n === 1); }, [on, n]);
  if (!on) return null;
  return (
    <div className="count" role="timer" aria-label={`${label} ${n}`}>
      <b>{label}</b>
      <div key={n}>
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" /><circle className="run" cx="50" cy="50" r="46" pathLength="1" /></svg>
        <strong>{n}</strong>
      </div>
      {sub && <span>{sub}</span>}
    </div>
  );
}
