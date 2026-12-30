// What the key does here, big enough to see while fighting: "Press and hold F · Plant the Charge". On a phone the button says
// it (TouchControls.tsx), so the line names the button instead of a key.
import type { ReactNode } from "react";
import { isTouch } from "../lib/touch";
import "./act.css";

export function Act({ k, hold, text, sub, button, children }: { k: string; hold: boolean; text: string; sub?: string; button: string; children?: ReactNode }) {
  const touch = isTouch();
  return (
    <div className={`act${hold ? " hold" : ""}`} role="status">
      {!touch && <kbd>{k}</kbd>}
      {!touch && children}
      <div>
        <b>{touch ? (hold ? `Press and hold ${button}` : `Press ${button}`) : hold ? `Press and hold ${k}` : `Press ${k}`}</b>
        <span>{text}{sub && <small>{sub}</small>}</span>
      </div>
    </div>
  );
}
