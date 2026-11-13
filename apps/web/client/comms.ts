// Comm wheel: hold the key, move the mouse toward a call, let go to send it. The mouse stops turning while it's open.
import { CALLS } from "@breachline/game";
import type { Controls } from "./input";

export class CommWheel {
  open = false;
  sel = -1; // index into CALLS, or -1 for none
  private dx = 0;
  private dy = 0;
  private off: (() => void)[] = [];

  constructor(code: string, controls: Controls, onChange: () => void, onPick: (call: number) => void) {
    const on = <K extends keyof DocumentEventMap>(t: K, f: (e: DocumentEventMap[K]) => void) => {
      document.addEventListener(t, f as EventListener);
      this.off.push(() => document.removeEventListener(t, f as EventListener));
    };
    const close = (send: boolean) => {
      if (!this.open) return;
      this.open = false; controls.frozen = false;
      if (send && this.sel >= 0) onPick(this.sel);
      onChange();
    };
    on("keydown", (e) => {
      if (!code || e.code !== code || e.repeat || !controls.locked || controls.frozen) return; // unbound (""): never open on a key with no code; not over the map
      this.open = true; this.sel = -1; this.dx = this.dy = 0; controls.frozen = true;
      onChange();
    });
    on("keyup", (e) => { if (e.code === code) close(true); });
    on("pointerlockchange", () => close(false));
    on("mousemove", (e) => {
      if (!this.open) return;
      this.dx += e.movementX; this.dy += e.movementY;
      const len = Math.hypot(this.dx, this.dy);
      if (len > 120) { this.dx *= 120 / len; this.dy *= 120 / len; } // keep it easy to swing to another slice
      const slice = (Math.PI * 2) / CALLS.length;
      const sel = len < 25 ? -1 : Math.round(((Math.atan2(this.dx, -this.dy) + Math.PI * 2) % (Math.PI * 2)) / slice) % CALLS.length;
      if (sel !== this.sel) { this.sel = sel; onChange(); }
    });
  }

  dispose() { this.off.forEach((f) => f()); }
}

/** Tactical map: hold the key to open it; the mouse moves a cursor over it instead of turning, a click pings that spot.
 *  The cursor (world metres) starts on you; one mouse count moves it one CSS px of the map (`px` wide). */
export class MapPing {
  open = false;
  x = 0;
  z = 0;
  private off: (() => void)[] = [];

  constructor(code: string, controls: Controls, size: { x: number; z: number }, px: number, at: () => { x: number; z: number }, onChange: () => void, onPick: (x: number, z: number) => void) {
    const on = <K extends keyof DocumentEventMap>(t: K, f: (e: DocumentEventMap[K]) => void) => {
      document.addEventListener(t, f as EventListener);
      this.off.push(() => document.removeEventListener(t, f as EventListener));
    };
    const close = () => { if (this.open) { this.open = false; controls.frozen = false; onChange(); } };
    const k = size.x / px;
    on("keydown", (e) => {
      if (!code || e.code !== code || e.repeat || !controls.locked || controls.frozen) return; // not over the comm wheel
      const p = at();
      this.open = true; this.x = p.x; this.z = p.z; controls.frozen = true;
      onChange();
    });
    on("keyup", (e) => { if (e.code === code) close(); });
    on("pointerlockchange", close);
    on("mousemove", (e) => {
      if (!this.open) return;
      this.x = Math.max(0, Math.min(size.x, this.x + e.movementX * k));
      this.z = Math.max(0, Math.min(size.z, this.z + e.movementY * k));
    });
    on("mousedown", (e) => { if (this.open && e.button === 0) onPick(this.x, this.z); });
  }

  dispose() { this.off.forEach((f) => f()); }
}
