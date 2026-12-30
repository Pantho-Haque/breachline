"use client";
// The armory: a full-screen buy menu. Guns are cards with a lit colour render (public/ui/guns/<id>-3q.webp, rendered
// from the models by tools/portraits.mjs; flat silhouettes stay for the small loadout slots) in columns by class, armor and the detail pane on the right, this hero's
// buyable abilities and the team along the bottom. Styles in buy.css.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { isFree, ARMOR, ECONOMY, KNIFE, PENETRATION, WEAPONS, heroById, type Weapon } from "@tokkor/game";
import type { HudState } from "@/client/game";
import { uiSound } from "@/client/music";
import { isTouch } from "../lib/touch";
import { AbilityIcon } from "./AbilityIcon";
import { Portrait } from "./Portrait";
import "./menus.css"; // also carries the scoreboard and match summary styles: keep it loaded from here
import "./buy.css";
import "./buy-fixes.css";

const GUNS = Object.values(WEAPONS);
const COLUMNS: [Weapon["cls"], string][][] = [[["Sidearm", "Sidearms"]], [["SMG", "SMGs"], ["Shotgun", "Shotguns"]], [["Rifle", "Rifles"]], [["Sniper", "Snipers"], ["Heavy", "Heavy"]]];
const TOP = { rate: Math.max(...GUNS.map((w) => w.rate)), mag: Math.max(...GUNS.map((w) => w.mag)), move: Math.max(...GUNS.map((w) => w.moveSpread)) };
const ABOUT: Record<string, string> = {
  pip: "Free sidearm. Quick, light and accurate when you tap it.",
  needle: "Heavy-hitting pistol with a strong head tap.",
  hornet: "Cheap, fast-firing SMG for eco rounds and close corners.",
  wasp: "Steadier SMG with a deeper mag; good on the move.",
  brute: "Pump shotgun. Brutal up close, useless past a few metres.",
  ranger: "Three-round burst rifle. Cheaper than the full-autos.",
  lancer: "Hard-hitting full-auto rifle. One head shot kills.",
  halberd: "Fastest-firing rifle with the deepest rifle mag.",
  kite: "Budget bolt rifle with a scope. Body shots don't kill.",
  longbow: "One-shot sniper: any hit above the legs kills.",
  gale: "Light machine gun with a 40 round drum.",
  mauler: "Heavy machine gun with a 60 round belt.",
};
const art = (id: string) => `/ui/guns/${id}.webp`; // flat silhouette: header slots, team rows
const render = (id: string) => `/ui/guns/${id}-3q.webp`; // lit colour render: cards, detail pane, buy toast
const gunByName = (name: string | null) => (name ? GUNS.find((g) => g.name === name) : undefined);
const fmt = (n: number) => n.toLocaleString("en-US");
const penLabel = (p: number) => (p >= 0.7 ? "High" : p >= 0.5 ? "Medium" : p >= 0.3 ? "Low" : "Very low");
const moveLabel = (w: Weapon) => (w.moveSpread <= 0.015 ? "High" : w.moveSpread <= 0.04 ? "Medium" : "Low");

/** Credits: a cut hexagon (original glyph). */
const Cr = () => <svg className="bx-cr" viewBox="0 0 12 12" aria-hidden><path d="M6 .8 10.6 3.4v5.2L6 11.2 1.4 8.6V3.4Z" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M4 6h4" stroke="currentColor" strokeWidth="1.4" /></svg>;

/** Click to buy, right-click (or Delete) to sell back anything bought this phase. A primary you can't afford (with none in hand) is requested from the team. Arrows move between cards, Esc closes. */
export function BuyMenu({ s, onBuy, onSell, onRequest, onClose }: { s: HudState; onBuy: (item: string) => void; onSell: (item: string) => void; onRequest?: (item: string) => void; onClose: () => void }) {
  const hero = heroById(s.hero);
  const free = isFree(s.mode); // everything costs nothing, no team economy
  const abilities = s.mode !== "deathmatch" && s.mode !== "teamdm"; // team deathmatch: full again with every life
  const owned = (id: string) => s.owned.primary === id || s.owned.sidearm === id;
  // What a buy really costs, as match.ts buy() charges it: heavy over this phase's light costs the difference, and a
  // gun bought this phase is refunded when another gun replaces it in the same slot.
  const net = (id: string) => {
    if (free) return 0;
    if (id === "light" || id === "heavy") return ARMOR[id].price - (id === "heavy" ? s.bought.light ?? 0 : 0);
    const w = WEAPONS[id];
    if (!w) return hero.abilities[id as "C" | "Q"].price ?? 0;
    const cur = w.slot === "primary" ? s.owned.primary : s.owned.sidearm;
    return w.price - (cur && cur !== id ? s.bought[cur] ?? 0 : 0);
  };
  const cant = (id: string) => !free && net(id) > s.me.funds;
  // A swap can refund more than the new gun costs (a Kite over this phase's Hornet): show that as money back.
  // Cards show the list price (a 3,100 rifle reading "200" after a swap misleads); the detail pane spells out the net.
  const price = (id: string): ReactNode => {
    const n = free ? 0 : id === "light" || id === "heavy" ? ARMOR[id].price : WEAPONS[id]?.price ?? hero.abilities[id as "C" | "Q"].price ?? 0;
    return n ? <><Cr />{fmt(n)}</> : "Free";
  };
  // What a bot with your money would buy. ponytail: mirrors BotController.shop's full-buy thresholds (bot.ts); share
  // them from there if they start changing often.
  const suggestion: { gun: string | null; items: { id: string; name: string }[] } = { gun: null, items: [] };
  if (!free) {
    let f = s.me.funds;
    const take = (id: string, name: string) => { const n = net(id); if (n > f) return false; f -= n; suggestion.items.push({ id, name }); return true; };
    if (!s.owned.primary) {
      const gun = f >= 2900 ? "lancer" : f >= 2500 ? "ranger" : f >= 1900 ? "wasp" : f >= 1300 ? "hornet" : null;
      if (gun && take(gun, WEAPONS[gun]!.name)) suggestion.gun = gun;
    }
    if (s.owned.armor < ARMOR.light.value) { if (f >= ARMOR.heavy.price + 400) take("heavy", ARMOR.heavy.name); else take("light", ARMOR.light.name); }
    if (abilities) for (const k of ["Q", "C"] as const) {
      const a = hero.abilities[k];
      if (s.owned.charges[k] < (a.max ?? 1) && f >= (a.price ?? 0) + 200) take(k, a.name);
    }
  }
  // The detail pane shows what's under the mouse while you browse, and otherwise holds on what you clicked last (at
  // first: your gun, the suggested one, or your sidearm; never a red "can't afford"), so it's clear what you chose.
  const [pinned, setPinned] = useState(s.owned.primary ?? suggestion.gun ?? s.owned.sidearm);
  const [hover, setHover] = useState<string | null>(null);
  const focus = hover ?? pinned;
  const [toast, setToast] = useState<{ id: string; n: number } | null>(null); // "Bought LANCER" beside the credits
  // Opened with B the page focus is still on <body>: focus the dialog once on mount so Esc / arrows / Delete reach its
  // onKeyDown (React's autoFocus only works on form controls). Not a callback ref: that re-runs on every 10 Hz render.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const richest = [...s.mates].sort((a, b) => b.funds - a.funds)[0];
  // Only worth asking when a mate can pay for it (match.ts buyFor charges the buyer full price).
  const askable = (id: string) => !free && !!onRequest && !s.owned.primary && WEAPONS[id]?.slot === "primary" && cant(id) && (richest?.funds ?? 0) >= WEAPONS[id]!.price;
  /** Nothing more to buy: the gun is yours, the armor (or better) is on, the charges are full. */
  const full = (id: string) => id === "light" || id === "heavy" ? s.owned.armor >= ARMOR[id].value
    : id === "C" || id === "Q" ? s.owned.charges[id] >= (hero.abilities[id].max ?? 1) : owned(id);
  const sellable = (id: string) => !free && s.bought[id] !== undefined;
  const click = (id: string) => {
    setPinned(id);
    if (full(id)) { if (isTouch()) onSell(id); return; } // already yours: no buy, no deny buzz; a thumb has no right click, so a second tap sells it back
    if (askable(id)) onRequest!(id);
    else if (cant(id)) uiSound.uiDeny?.();
    else { onBuy(id); uiSound.uiBuy?.(); setToast((t) => ({ id, n: (t?.n ?? 0) + 1 })); }
  };
  const hooks = (id: string) => ({
    "data-buy": id, onClick: () => click(id), onContextMenu: (e: MouseEvent) => { e.preventDefault(); onSell(id); },
    onMouseEnter: () => setHover(id), onMouseLeave: () => setHover(null), onFocus: () => setPinned(id),
  });
  // Keyboard: arrows move to the nearest card that way, Delete/Backspace sells the focused one, Esc closes.
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
    const cur = document.activeElement as HTMLElement | null;
    const id = cur?.dataset.buy;
    if ((e.key === "Delete" || e.key === "Backspace") && id) { e.preventDefault(); onSell(id); return; }
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!dir) return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-buy]")];
    if (!id) { all[0]?.focus(); return; }
    const a = cur!.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best: HTMLElement | null = null, bestD = Infinity;
    for (const el of all) {
      const b = el.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
      const along = dx * dir[0] + dy * dir[1], across = Math.abs(dx * dir[1] + dy * dir[0]);
      if (along <= 1) continue;
      const d = along + across * 2;
      if (d < bestD) { bestD = d; best = el; }
    }
    best?.focus();
  };

  const gunCard = (g: Weapon) => {
    const own = owned(g.id), equipped = own && s.me.weapon === g.name, ask = askable(g.id), no = cant(g.id) && !own;
    const tag = equipped ? "Equipped" : own ? "Owned" : s.request === g.id ? "Requested" : ask ? "Ask team ↗" : suggestion.gun === g.id ? "Suggested" : null;
    const cls = `bx-card bx-gun${own ? " own" : ""}${equipped ? " eq" : ""}${no ? " no" : ""}${ask ? " ask" : ""}${focus === g.id ? " sel" : ""}`;
    return (
      <button key={g.id} type="button" className={cls} aria-pressed={own || s.request === g.id}
        aria-label={`${g.name}, ${g.cls}, ${own ? "owned" : free ? "free" : `${net(g.id)} credits`}`} {...hooks(g.id)}>
        {tag && <span className="bx-tag">{tag}</span>}
        <img src={render(g.id)} alt="" draggable={false} decoding="async" />
        <span className="bx-row"><b className="bx-name">{g.name}</b><span className="bx-price">{own ? (sellable(g.id) ? "Sell ↺" : "✓") : price(g.id)}</span></span>
      </button>
    );
  };
  const armorCard = (id: "light" | "heavy") => {
    const a = ARMOR[id], on = id === "heavy" ? s.owned.armor >= ARMOR.heavy.value : s.owned.armor >= ARMOR.light.value && s.owned.armor < ARMOR.heavy.value;
    const done = full(id), no = cant(id) && !done, covered = done && !on; // light under heavy: not yours to wear twice
    return (
      <button key={id} type="button" className={`bx-card bx-armor${on ? " own eq" : ""}${covered ? " covered" : ""}${no ? " no" : ""}${focus === id ? " sel" : ""}`} aria-pressed={on} {...hooks(id)}>
        {on && <span className="bx-tag">Equipped</span>}
        <img src={`/ui/armor/${id}.svg`} alt="" draggable={false} />
        <span className="bx-armor-text"><b className="bx-name">{id === "light" ? "Light" : "Heavy"}</b><small>+{a.value} armor</small></span>
        <span className="bx-price">{covered ? <small>Heavy on</small> : done ? (sellable(id) ? "Sell ↺" : "✓") : price(id)}</span>
      </button>
    );
  };
  // charges as "1 / 2" with a buy chip that goes away at the cap
  const abilityCard = (k: "C" | "Q") => {
    const a = hero.abilities[k], have = s.owned.charges[k], max = a.max ?? 1, done = have >= max, no = cant(k) && !done;
    return (
      <button key={k} type="button" className={`bx-card bx-ab${have ? " own" : ""}${no ? " no" : ""}${focus === k ? " sel" : ""}`} aria-pressed={have > 0} {...hooks(k)}>
        <span className="bx-ab-icon"><AbilityIcon kind={a.kind} size={24} /></span>
        <span className="bx-ab-text"><span><kbd>{k}</kbd> <b className="bx-name">{a.name}</b></span>
          <span className="bx-ab-line"><small className="bx-count"><b>{have}</b> / {max}</small>
            {done ? <span className="bx-badge ok">Full</span> : <span className="bx-buychip">{free ? "Take" : <>Buy <Cr />{fmt(a.price ?? 0)}</>}</span>}</span></span>
      </button>
    );
  };
  const me = s.board.find((b) => b.me);
  const infoCard = (k: "E" | "X") => {
    const a = hero.abilities[k], ult = me?.ult ?? 0, cost = a.cost ?? 1;
    return (
      <div key={k} className={`bx-card bx-ab info${focus === k ? " sel" : ""}`} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)} onClick={() => setPinned(k)}>
        <span className="bx-ab-icon"><AbilityIcon kind={a.kind} size={24} /></span>
        <span className="bx-ab-text"><span><kbd>{k}</kbd> <b className="bx-name">{a.name}</b></span>
          <span className="bx-ab-line">{k === "E" ? <><span className="bx-badge free">Free</span><small>{a.cooldown} s recharge</small></>
            : <><span className="bx-badge">Ult</span><span className="bx-ult" aria-label={`${ult} of ${cost} ult points`}>{Array.from({ length: cost }, (_, i) => <i key={i} className={i < ult ? "on" : ""} />)}<small>{ult} / {cost}</small></span></>}</span></span>
      </div>
    );
  };

  // ---- detail pane: the focused gun, armor or ability ----
  const stateLine = (id: string) => full(id) ? <span className="bx-state ok">{sellable(id) ? "Bought this round · right-click to sell" : WEAPONS[id] ? "Owned" : id === "C" || id === "Q" ? "Charges full" : "Equipped"}</span>
    : askable(id) ? <span className="bx-state no">{`Can't afford · click to ask ${richest?.name ?? "a teammate"}`}</span>
    : cant(id) ? <span className="bx-state no">{`Can't afford · ${fmt(net(id) - s.me.funds)} short`}</span>
    : <span className="bx-state go">{free ? "Free · click to take" : net(id) < 0 ? <>Swap and get +{fmt(-net(id))} back</> : <>Click to buy · <Cr />{fmt(net(id))}</>}</span>;
  const stat = (label: string, text: ReactNode, v?: number) => (
    <div className="bx-stat" key={label}><span>{label}</span>{v !== undefined ? <i><b style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, v))})` }} /></i> : <i className="none" />}<span>{text}</span></div>
  );
  let detail: ReactNode;
  const w = WEAPONS[focus];
  if (w) {
    const [near, far] = w.falloff, pen = PENETRATION[w.cls];
    const dmg = (v: number, k: number) => { const d = Math.round(v * k); return <td className={w.pellets ? "" : d >= 150 ? "k2" : d >= 100 ? "k1" : ""}>{d}{w.pellets ? <small>×{w.pellets}</small> : null}</td>; };
    const mine = owned(w.id);
    detail = <>
      <div className="eyebrow">{w.cls}{w.burst ? ` · ${w.burst}-round burst` : w.auto ? " · full auto" : " · semi-auto"}{w.scoped ? " · scope" : ""}</div>
      <div className={`bx-hero${mine ? " mine" : ""}`}>
        {mine ? <span className="bx-banner">Your {w.slot === "primary" ? "primary" : "sidearm"}</span> : hover === w.id ? <span className="bx-banner view">Viewing</span> : null}
        <img key={`${w.id}:${mine}`} className="bx-big" src={render(w.id)} alt="" draggable={false} />
      </div>
      <div className="bx-dhead"><h3>{w.name}</h3>{stateLine(w.id)}</div>
      <table className="bx-dmg">
        <thead><tr><th>Damage</th><th>0–{near} m</th><th>{near} m +</th></tr></thead>
        <tbody>{(["Head", "Body", "Legs"] as const).map((p, i) => <tr key={p}><th>{p}</th>{dmg(w.damage[i]!, 1)}{dmg(w.damage[i]!, far)}</tr>)}</tbody>
      </table>
      <div className="bx-stats">
        {stat("Fire rate", `${w.rate}/s`, w.rate / TOP.rate)}
        {stat("Magazine", <>{w.mag}<small> / {w.reserve}</small></>, w.mag / TOP.mag)}
        {stat("Reload", `${w.reload} s`, 1 - w.reload / 5)}
        {stat("Wall pen", penLabel(pen), pen / 0.7)}
        {stat("On the move", moveLabel(w), 1 - w.moveSpread / TOP.move)}
      </div>
      <p className="bx-about">{ABOUT[w.id] ?? ""} {!w.pellets && <span className="muted">Green: one hit kills through heavy armor.</span>}</p>
    </>;
  } else if (focus === "knife") {
    detail = <>
      <div className="eyebrow">Melee · always carried · {s.keys.knife}</div>
      <div className="bx-hero mine"><span className="bx-banner">Always carried</span><img className="bx-big" src={render("knife")} alt="" draggable={false} /></div>
      <div className="bx-dhead"><h3>Knife</h3><span className="bx-state ok">Free, never dropped</span></div>
      <table className="bx-dmg">
        <thead><tr><th>Damage</th><th>0–{KNIFE.range} m</th><th /></tr></thead>
        <tbody>{(["Head", "Body", "Legs"] as const).map((p, i) => <tr key={p}><th>{p}</th><td className="k1">{KNIFE.damage[i]}</td><td /></tr>)}</tbody>
      </table>
      <div className="bx-stats">{stat("Swings", `${KNIFE.rate}/s`, KNIFE.rate / TOP.rate)}{stat("Run speed", "+10%")}</div>
      <p className="bx-about">Out of ammo or on the run: you move faster with the knife out.</p>
    </>;
  } else if (focus === "light" || focus === "heavy") {
    const a = ARMOR[focus];
    detail = <>
      <div className="eyebrow">Armor</div>
      <img className="bx-big armor" src={`/ui/armor/${focus}.svg`} alt="" draggable={false} />
      <div className="bx-dhead"><h3>{a.name}</h3>{stateLine(focus)}</div>
      <div className="bx-stats">{stat("Armor", `+${a.value}`, a.value / ARMOR.heavy.value)}{stat("Absorbs", "half of each hit", 0.5)}</div>
      <p className="bx-about">Soaks half of every hit until it is used up: you take {100 + a.value} damage to drop instead of 100.</p>
    </>;
  } else {
    const k = (["C", "Q", "E", "X"] as const).find((x) => x === focus) ?? "C", a = hero.abilities[k];
    detail = <>
      <div className="eyebrow">{hero.name} · {k === "X" ? "ultimate" : k === "E" ? "signature" : "bought ability"} · {k}</div>
      <span className="bx-big ab" style={{ ["--hero" as string]: hero.color }}><AbilityIcon kind={a.kind} size={64} /></span>
      <div className="bx-dhead"><h3>{a.name}</h3>{k === "C" || k === "Q" ? stateLine(k) : <span className="bx-state ok">{k === "E" ? "Free every round" : `Ready at ${a.cost} ult points`}</span>}</div>
      <p className="bx-about">{a.desc}</p>
      <div className="bx-stats">
        {(k === "C" || k === "Q") && stat("Charges", <>{s.owned.charges[k]} / {a.max ?? 1}</>, s.owned.charges[k] / (a.max ?? 1))}
        {a.duration !== undefined && stat("Lasts", `${a.duration} s`)}
        {!!a.radius && a.radius < 900 && stat("Radius", `${a.radius} m`)}
        {!!a.range && stat("Range", `${a.range} m`)}
        {a.cooldown !== undefined && stat("Recharge", `${a.cooldown} s`)}
      </div>
    </>;
  }

  const primary = WEAPONS[s.owned.primary ?? ""], sidearm = WEAPONS[s.owned.sidearm];
  return (
    <div className="bx" role="dialog" aria-label="Armory" tabIndex={-1} ref={box} onKeyDown={keys}
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <header className="bx-head">
        <div className="bx-title">
          <div className="eyebrow">{free ? "Any gun, any time" : `Round ${s.round} · buy phase`}</div>
          <h2>Armory</h2>
        </div>
        {!free && <div className={`bx-timer${s.phaseT <= 5 ? " hot" : ""}`} aria-label={`${Math.ceil(s.phaseT)} seconds left`}>{Math.ceil(s.phaseT)}<small>s</small></div>}
        <div className="bx-kit" aria-label="Your loadout">
          <span className="bx-kit-item">{primary ? <img src={art(primary.id)} alt="" /> : <i />}<small>{primary?.name ?? "No primary"}</small></span>
          <span className="bx-kit-item side">{sidearm && <img src={art(sidearm.id)} alt="" />}<small>{sidearm?.name}</small></span>
          <span className="bx-kit-item armor">{s.owned.armor ? <img src={`/ui/armor/${s.owned.armor > ARMOR.light.value ? "heavy" : "light"}.svg`} alt="" /> : <i />}<small>{s.owned.armor ? `${s.owned.armor} armor` : "No armor"}</small></span>
        </div>
        {!free && <div className="bx-funds">
          <span className="eyebrow">Credits</span>
          <b><Cr />{fmt(s.me.funds)}</b>
          {toast && <span key={toast.n} className="bx-toast" role="status">{WEAPONS[toast.id] ? <img src={render(toast.id)} alt="" /> : toast.id === "light" || toast.id === "heavy" ? <img src={`/ui/armor/${toast.id}.svg`} alt="" /> : <AbilityIcon kind={hero.abilities[toast.id as "C"].kind} size={28} />}Bought <b>{WEAPONS[toast.id]?.name ?? ARMOR[toast.id as "light"]?.name ?? hero.abilities[toast.id as "C"]?.name}</b></span>}
          <small>{s.mode === "fast" ? "Same credits every round"
            : s.round === s.objective.swapAfter ? <>Sides swap next round · everyone restarts on <b><Cr />{fmt(ECONOMY.start)}</b></>
            : <>Next round at least <b><Cr />{fmt(Math.min(ECONOMY.cap, s.me.funds + s.lossBonus))}</b></>}</small>
        </div>}
        <button type="button" className="btn primary bx-done" onClick={onClose}>Done{isTouch() ? "" : " · B"}</button>
      </header>
      <div className={`bx-strip${suggestion.items.length ? " has" : ""}`}>
        {suggestion.items.length > 0 && <>
          <span className="eyebrow">Suggested</span>
          <b>{suggestion.items.map((x) => x.name).join(" + ")}</b>
          <button type="button" className="btn" onClick={() => { for (const x of suggestion.items) onBuy(x.id); uiSound.uiBuy?.(); }}>Buy all</button>
        </>}
        <span className="bx-help touch">Tap to buy, tap again to sell</span>
        <span className="bx-help"><kbd>Click</kbd> buy · <kbd>Right-click</kbd>/<kbd>Del</kbd> sell · <kbd>Arrows</kbd> move · <kbd>G</kbd> drop gun for a mate · <kbd>Esc</kbd> close</span>
      </div>
      <main className="bx-body">
        <section className="bx-guns" aria-label="Weapons">
          {COLUMNS.map((col, i) => (
            <div className="bx-col" key={i}>
              {col.map(([cls, label]) => (
                <div className="bx-group" key={cls}>
                  <h4>{label}</h4>
                  {GUNS.filter((g) => g.cls === cls).map(gunCard)}
                </div>
              ))}
              {i === 0 && <div className="bx-group">
                <h4>Melee</h4>
                <div className={`bx-card bx-gun info${focus === "knife" ? " sel" : ""}`} onMouseEnter={() => setHover("knife")} onMouseLeave={() => setHover(null)} onClick={() => setPinned("knife")}>
                  <span className="bx-tag">Always carried</span>
                  <img src={render("knife")} alt="" draggable={false} decoding="async" />
                  <span className="bx-row"><b className="bx-name">Knife</b><span className="bx-price"><kbd>{s.keys.knife}</kbd></span></span>
                </div>
              </div>}
            </div>
          ))}
        </section>
        <aside className="bx-side">
          <div className="bx-group"><h4>Armor</h4><div className="bx-armors">{armorCard("light")}{armorCard("heavy")}</div></div>
          <div className="bx-detail" aria-live="polite">{detail}</div>
        </aside>
      </main>
      <footer className="bx-bottom">
        <div className="bx-group bx-abs">{abilities && <>
          <h4>{hero.name} · abilities</h4>
          <div className="bx-ab-row">{abilityCard("C")}{abilityCard("Q")}{infoCard("E")}{infoCard("X")}</div>
        </>}</div>
        <div className="bx-side-foot">
        {!free && s.mates.length > 0 && <div className="bx-group bx-team">
          <h4>Team{s.request ? <span className="muted"> · asked for a {WEAPONS[s.request]?.name}</span> : null}</h4>
          {s.mates.map((t) => { const g = gunByName(t.weapon); return (
            <div key={t.name} className="bx-mate">
              <Portrait hero={t.hero} size={28} team="ally" />
              <b>{t.name}</b>
              <span className="bx-mate-gun">{g && <img src={art(g.id)} alt="" />}<small>{t.weapon ?? "No primary"}</small></span>
              {t.armor ? <img className="bx-mate-armor" src={`/ui/armor/${t.armor > ARMOR.light.value ? "heavy" : "light"}.svg`} alt={`${t.armor} armor`} title={`${t.armor} armor`} /> : <i className="bx-mate-armor" />}
              <span className="bx-price"><Cr />{fmt(t.funds)}</span>
            </div>
          ); })}
        </div>}
        </div>
      </footer>
    </div>
  );
}
