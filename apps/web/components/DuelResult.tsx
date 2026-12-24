"use client";
// The end of a "beat me" duel: the score, the cinema poster it earned, and the link that sends it to a friend.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { HudState } from "@/client/game";
import { drawPoster } from "@/client/poster";
import { isTouch } from "@/lib/touch";
import { PLACE, duelQuery, filmTitle, type Duel } from "@/lib/duel";
import "./panels.css";
import "./duel.css";

const n = (x: number) => x.toLocaleString("en");

export function DuelResult({ s, duel, name, hero, onAgain }: { s: HudState; duel: Duel; name: string; hero: string; onAgain: () => void }) {
  const o = s.over!, score = o.duel ?? 0, rival = duel.rival;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const [note, setNote] = useState("");
  const link = `${location.origin}/duel?${duelQuery({ ...duel, rival: { name, hero, score } })}`; // same map and bots, now your score to beat
  const words = `${PLACE[duel.map][2]} আমার স্কোর ${n(score)}। পারলে হারাও!`;
  const film = filmTitle(duel.map, { ...o, score }, rival);
  useEffect(() => {
    let live = true;
    void drawPoster(canvas.current!, { duel, stats: { ...o, score }, name, hero, site: location.host }).then(() => { if (live) setDrawn(true); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the match is over: nothing here changes any more

  const file = () => new Promise<File | null>((r) => canvas.current!.toBlob((b) => r(b && new File([b], "breachline-poster.jpg", { type: "image/jpeg" })), "image/jpeg", 0.9));
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${words} ${link}`); setNote("Link copied. Paste it to a friend."); } catch { setNote(link); }
  };
  const share = async () => {
    const f = await file(), data = { text: `${words} ${link}`, ...(f ? { files: [f] } : {}) };
    if (!navigator.canShare?.(data)) return copy();
    try { await navigator.share(data); } catch (e) { if ((e as Error).name !== "AbortError") await copy(); }
  };
  const saveIt = async () => {
    const f = await file();
    if (!f) return setNote("The poster couldn't be saved.");
    const a = document.createElement("a"), url = URL.createObjectURL(f);
    a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <div className="pn-ms-layer" onClick={(e) => e.stopPropagation()}>
      <div className="pn duel-over pn-fadein">
        <canvas ref={canvas} className={drawn ? "on" : ""} width={1080} height={1350} role="img" aria-label={`Cinema poster: ${film}`} />
        <div className="duel-side">
          <div className="pn-eyebrow">{s.mapName} · 75-second duel</div>
          <h2 lang={rival ? "en" : "bn"}>{!rival ? film : score > rival.score ? `You beat ${rival.name}` : score === rival.score ? `Level with ${rival.name}` : `${rival.name} is still ahead`}</h2>
          <div className="duel-score"><b>{n(score)}</b><span>{rival ? `${rival.name}: ${n(rival.score)}` : "points"}</span></div>
          <p className="pn-sub">{o.kills} kills × 100 · {o.headshots} headshots × 25 · {o.deaths} deaths × −25</p>
          <button type="button" className="pn-btn primary" autoFocus onClick={share} disabled={!drawn}>Challenge a friend</button>
          <div className="pn-row2">
            <button type="button" className="pn-btn" onClick={copy}>Copy link</button>
            <button type="button" className="pn-btn" onClick={saveIt} disabled={!drawn}>Save poster</button>
          </div>
          <p className="duel-note" role="status">{note}</p>
          <div className="pn-row2">
            <button type="button" className="pn-btn" onClick={onAgain}>Try again</button>
            <Link className="pn-btn" href="/duel">New duel</Link>
          </div>
          <div className="pn-row2">
            {!isTouch() && <Link className="pn-btn" href="/online">Play together live</Link>}
            <Link className="pn-btn" href="/">Menu</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
