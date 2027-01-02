"use client";
// Settings, grouped in tabs (menu and pause menu). `live`: in a match, where a few settings only take effect next match.
import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_CROSSHAIR, DEFAULT_KEYS, rebind, type Action, type Crosshair, type Settings, type TouchSettings } from "@/lib/storage";
import { askMotion } from "@/client/input";
import { isTouch } from "../lib/touch";
import { ALLY, HIGHLIGHTS } from "@/lib/team";
import { CrosshairMarks } from "./CrosshairMarks";
import { LayoutEditor } from "./LayoutEditor";
import "./panels.css";

const LABELS: Record<Action, string> = {
  forward: "Forward", back: "Backward", left: "Left", right: "Right", jump: "Jump", crouch: "Crouch", walk: "Walk (silent)",
  reload: "Reload", use: "Plant / defuse / pick up", buy: "Buy menu", scoreboard: "Scoreboard", primary: "Primary", sidearm: "Sidearm",
  knife: "Knife", abilityC: "Ability C", abilityQ: "Ability Q", abilityE: "Signature (E)", abilityX: "Ultimate (X)", ping: "Ping (or middle mouse)", drop: "Drop the Charge / your gun", comms: "Comm wheel (hold)", reset: "Reset targets (practice)",
  dropCharge: "Drop the Charge", tacmap: "Tactical map (hold)", inspect: "Look over your gun", aim: "Scope in / out (or right click)", fire: "Shoot (or left click)",
};
const pretty = (code: string) => !code ? "not set" : code.replace(/^Key/, "").replace(/^Digit/, "").replace("Left", " (left)").replace("Right", " (right)");
const TABS = [["controls", "Controls"], ["audio", "Audio"], ["video", "Video"], ["crosshair", "Crosshair"], ["keys", "Keys"]] as const;
type Tab = (typeof TABS)[number][0];

function Row({ label, hint, next, children }: { label: string; hint?: string; next?: boolean; children: ReactNode }) {
  return (
    <div className="pn-srow">
      <div>{label}{hint && <small>{hint}</small>}{next && <span className="pn-tag">Next match</span>}</div>
      {children}
    </div>
  );
}
function Slider({ value, min, max, step, show, onChange, label }: { value: number; min: number; max: number; step: number; show: string; label: string; onChange: (v: number) => void }) {
  return <div className="pn-slider"><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} /><output>{show}</output></div>;
}
function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: readonly { value: T; label: string; color?: string }[]; label: string; onChange: (v: T) => void }) {
  return (
    <div className="pn-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.color && <i className="dot" style={{ ["--c" as string]: o.color }} />}{o.label}
        </button>
      ))}
    </div>
  );
}
const Switch = ({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) => (
  <label className="pn-switch"><input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} /><i /></label>
);

export function SettingsPanel({ value, onChange, live = false }: { value: Settings; onChange: (s: Settings) => void; live?: boolean }) {
  const [tab, setTab] = useState<Tab>("controls");
  const [touch, setTouch] = useState(false); // after mount: the menu page is made on the server
  useEffect(() => setTouch(isTouch()), []);
  const [waiting, setWaiting] = useState<Action | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const on = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation(); // capture phase: in a paused match the key must not also open the buy menu
      if (e.code !== "Escape") onChange({ ...value, keys: rebind(value.keys, waiting, e.code) });
      setWaiting(null);
    };
    window.addEventListener("keydown", on, { once: true, capture: true });
    return () => window.removeEventListener("keydown", on, { capture: true });
  }, [waiting, value, onChange]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...value, [k]: v });
  const thumb = (t: Partial<TouchSettings>) => set("touch", { ...value.touch, ...t });
  const [moving, setMoving] = useState(false);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="pn-set">
      {moving && <LayoutEditor value={value.touch} onChange={(t) => set("touch", t)} onClose={() => setMoving(false)} />}
      <div className="pn-tabs" role="tablist">
        {TABS.filter(([id]) => !touch || id !== "keys").map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setWaiting(null); }}>{label}</button>)}
      </div>
      {tab === "controls" && (
        <div className="pn-group" role="tabpanel">
          {touch && <Row label="Shooting" hint={value.touch.autoFire ? "Shoots when your crosshair is on an enemy" : "Hold the red button"}>
            <Seg label="Shooting" value={value.touch.autoFire ? "auto" : "button"} options={[{ value: "button", label: "Button" }, { value: "auto", label: "Automatic" }]} onChange={(v) => thumb({ autoFire: v === "auto" })} />
          </Row>}
          <Row label={touch ? "Look speed" : "Mouse sensitivity"} hint={touch ? "How fast your thumb turns the view" : "Turn speed per pixel of mouse"}><Slider label={touch ? "Look speed" : "Mouse sensitivity"} value={value.sensitivity} min={0.2} max={3} step={0.05} show={value.sensitivity.toFixed(2)} onChange={(v) => set("sensitivity", v)} /></Row>
          <Row label="Speed while zoomed" hint="Compared with the speed above"><Slider label="Speed while zoomed" value={value.aimSensitivity} min={0.2} max={2} step={0.05} show={value.aimSensitivity.toFixed(2)} onChange={(v) => set("aimSensitivity", v)} /></Row>
          {touch && <>
            <Row label="Aim help" hint="Slows your aim on an enemy and pulls it a little"><Seg label="Aim help" value={value.touch.help} options={[{ value: "off", label: "Off" }, { value: "normal", label: "Normal" }, { value: "strong", label: "Strong" }]} onChange={(v) => thumb({ help: v })} /></Row>
            <Row label="Tilt to aim" hint="Turn the phone itself for the last bit of aim"><Seg label="Tilt to aim" value={value.touch.gyro} options={[{ value: "off", label: "Off" }, { value: "aim", label: "Zoomed" }, { value: "always", label: "Always" }]} onChange={(v) => { if (v !== "off") askMotion(); thumb({ gyro: v }); }} /></Row>
            {value.touch.gyro !== "off" && <Row label="Tilt speed"><Slider label="Tilt speed" value={value.touch.gyroSpeed} min={0.2} max={3} step={0.05} show={value.touch.gyroSpeed.toFixed(2)} onChange={(v) => thumb({ gyroSpeed: v })} /></Row>}
            <Row label="Second fire button" hint="On the left, for your other hand"><Switch label="Second fire button" on={value.touch.leftFire} onChange={(v) => thumb({ leftFire: v })} /></Row>
            <Row label="Vibration" hint="When you hit, and when you are hit"><Switch label="Vibration" on={value.touch.buzz} onChange={(v) => thumb({ buzz: v })} /></Row>
            <Row label="Buttons" hint="Move and resize them"><button type="button" className="pn-btn" onClick={() => setMoving(true)}>Move buttons</button></Row>
          </>}
          <Row label="Field of view" hint="Wider sees more, aims smaller"><Slider label="Field of view" value={value.fov} min={70} max={110} step={1} show={`${value.fov}°`} onChange={(v) => set("fov", v)} /></Row>
          {!touch && <Row label="Aim down sights" hint="Right mouse button">
            <Seg label="Aim mode" value={value.aimToggle ? "toggle" : "hold"} options={[{ value: "hold", label: "Hold" }, { value: "toggle", label: "Toggle" }]} onChange={(v) => set("aimToggle", v === "toggle")} />
          </Row>}
        </div>
      )}
      {tab === "audio" && (
        <div className="pn-group" role="tabpanel">
          <Row label="Game volume" hint="Guns, abilities, footsteps"><Slider label="Game volume" value={value.volume} min={0} max={1} step={0.05} show={pct(value.volume)} onChange={(v) => set("volume", v)} /></Row>
          <Row label="Menu music"><Slider label="Menu music" value={value.musicVolume} min={0} max={1} step={0.05} show={pct(value.musicVolume)} onChange={(v) => set("musicVolume", v)} /></Row>
          <Row label="Voices" hint="Heroes and round calls, in Bangla"><Switch label="Voices" on={value.voice} onChange={(v) => set("voice", v)} /></Row>
        </div>
      )}
      {tab === "video" && (
        <div className="pn-group" role="tabpanel">
          {!touch && <Row label="Graphics" hint={value.preset === "low" ? "Simple map, no shadows: for a slow computer" : value.preset === "high" ? "Everything, and sharp on good screens" : "Detailed map with shadows"} next={live}>
            <Seg label="Graphics" value={value.preset} options={[{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }]} onChange={(v) => set("preset", v)} />
          </Row>}
          <Row label="Reduced flash" hint="Softer blinds from flashes"><Switch label="Reduced flash" on={value.reducedFlash} onChange={(v) => set("reducedFlash", v)} /></Row>
          <Row label="Enemy highlight" hint="Allies are always azure" next={live}>
            <Seg label="Enemy highlight" value={value.highlight} options={HIGHLIGHTS.map((h) => ({ value: h.value as string, label: h.label.replace(" (colour-blind safe)", ""), color: h.value }))} onChange={(v) => set("highlight", v)} />
          </Row>
          <div className="pn-preview" aria-label="Team colour preview">
            <span style={{ ["--c" as string]: ALLY }}>Ally</span><span style={{ ["--c" as string]: value.highlight }}>Enemy</span>
            <small className="pn-sub" style={{ marginLeft: "auto", color: "#d6dde6" }}>{HIGHLIGHTS.find((h) => h.value === value.highlight)?.label.includes("safe") ? "Colour-blind safe pair" : "Name tags and outlines"}</small>
          </div>
          <Row label="Minimap" next={live}>
            <Seg label="Minimap" value={value.minimapRotate ? "rotate" : "fixed"} options={[{ value: "fixed", label: "North up" }, { value: "rotate", label: "Rotate" }]} onChange={(v) => set("minimapRotate", v === "rotate")} />
          </Row>
        </div>
      )}
      {tab === "crosshair" && <CrosshairEditor value={value.crosshair} onChange={(c) => set("crosshair", c)} />}
      {tab === "keys" && (
        <div className="pn-group" role="tabpanel">
          {live && <small className="pn-sub">New bindings take effect next match.</small>}
          <div className="pn-keys">
            {(Object.keys(LABELS) as Action[]).map((a) => (
              <div key={a}>
                <span>{LABELS[a]}</span>
                <button type="button" className={`pn-key${waiting === a ? " wait" : ""}${value.keys[a] ? "" : " unset"}`} onClick={() => setWaiting(a)}>{waiting === a ? "press a key" : pretty(value.keys[a])}</button>
              </div>
            ))}
          </div>
          <div className="pn-set-foot" style={{ marginTop: 10 }}><button type="button" className="pn-btn inline" onClick={() => set("keys", DEFAULT_KEYS)}>Reset keys</button></div>
        </div>
      )}
    </div>
  );
}

function CrosshairEditor({ value: c, onChange }: { value: Crosshair; onChange: (c: Crosshair) => void }) {
  const set = <K extends keyof Crosshair>(k: K, v: Crosshair[K]) => onChange({ ...c, [k]: v });
  const slider = (k: "length" | "gap" | "thickness", label: string, min: number, max: number) => (
    <Row label={label}><Slider label={label} value={c[k]} min={min} max={max} step={1} show={String(c[k])} onChange={(v) => set(k, v)} /></Row>
  );
  return (
    <div className="pn-xh" role="tabpanel">
      <div className="pn-xh-view" aria-label="Crosshair preview"><div className="crosshair"><CrosshairMarks c={c} /></div></div>
      <div className="pn-group">
        <Row label="Colour"><input type="color" aria-label="Crosshair colour" value={c.color} onChange={(e) => set("color", e.target.value)} style={{ width: "100%", height: 28, border: 0, background: "none", padding: 0 }} /></Row>
        {slider("length", "Length", 0, 20)}{slider("gap", "Gap", 0, 20)}{slider("thickness", "Thickness", 1, 6)}
        <Row label="Centre dot"><Switch label="Centre dot" on={c.dot} onChange={(v) => set("dot", v)} /></Row>
        <Row label="Outline"><Switch label="Outline" on={c.outline} onChange={(v) => set("outline", v)} /></Row>
        <div className="pn-set-foot" style={{ marginTop: 8 }}><button type="button" className="pn-btn inline" onClick={() => onChange(DEFAULT_CROSSHAIR)}>Reset crosshair</button></div>
      </div>
    </div>
  );
}
