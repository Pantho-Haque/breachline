"use client";
// /duel: a friend's challenge ("beat 1,225 in Mirpur"), or a fresh duel when the link carries none.
import { pub } from "../lib/pub";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES, MAPS, type Difficulty } from "@tokkor/game";
import { DUEL_MAPS, PLACE, duelQuery, newDuel, type Duel } from "@/lib/duel";
import { load, save } from "@/lib/storage";
import { goFull } from "@/lib/fullscreen";
import { isTouch } from "@/lib/touch";
import type { LoadState } from "./HeroStage";
import "./panels.css";
import "./duel.css";

export function DuelInvite({ duel }: { duel: Duel | null }) {
  const router = useRouter(), r = duel?.rival;
  const [me, setMe] = useState<{ name: string; hero: string; difficulty: Difficulty; map: string } | null>(null); // this browser's profile: after mount
  const [touch, setTouch] = useState(false);
  const [foe, setFoe] = useState("");
  const [best, setBest] = useState<Record<string, number>>({});
  useEffect(() => { const p = load("profile"); setMe({ name: p.name, hero: p.hero, difficulty: p.difficulty, map: p.map }); setBest(load("best")); setTouch(isTouch()); }, []);
  // most people come here from a friend's link: the game files arrive while they choose, not after Start
  const [files, setFiles] = useState<LoadState | null>(null);
  useEffect(() => {
    router.prefetch("/play");
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return; // asked the browser to spare data
    let off = () => {}, gone = false;
    void import("./HeroStage").then((m) => { if (gone) return; const j = m.sharedAssets(setFiles); off = j.off; j.assets.catch(() => {}); }, () => {});
    return () => { gone = true; off(); };
  }, [router]);
  const play = () => {
    goFull();
    const profile = load("profile");
    save("profile", { ...profile, ...me! });
    router.push(`/play?duel=1&hero=${me!.hero}&${duelQuery({ ...(duel ?? newDuel(me!.difficulty, Math.random, me!.map)), foe: r ? undefined : foe.trim(), test: new URLSearchParams(location.search).has("test") })}`);
  };
  return (
    <main className="duel-page">
      <div className="duel-card">
        {r && <img src={pub(`/portraits/${r.hero}-card.webp`)} alt="" />}
        <h1 lang="bn">{r ? "পারলে হারাও!" : "পাড়ার লড়াই"}</h1>
        {r ? <p><b>{r.name}</b> scored <span className="big">{r.score.toLocaleString("en")}</span> in {MAPS[duel.map].name} (<span lang="bn">{PLACE[duel.map][0]}</span>).</p>
          : <p>Fight for {duel ? `${MAPS[duel.map].name}` : "a corner of Dhaka"}, get a video of your best kill, and dare a friend to take revenge.</p>}
        <p className="pn-sub">75 seconds, everyone against everyone. Kills and headshots score, dying costs you.{!r && best[me?.difficulty ?? ""] ? <b> Your best: {best[me!.difficulty]!.toLocaleString("en")}</b> : null}{r && " You get the same map and the same bots."}</p>
        <div className="duel-heroes" role="radiogroup" aria-label="Your hero">
          {HEROES.map((h) => (
            <button key={h.id} type="button" role="radio" aria-checked={me?.hero === h.id} aria-label={h.name} title={h.name} disabled={!me} style={{ ["--hero" as string]: h.color }} onClick={() => setMe({ ...me!, hero: h.id })}>
              <img src={pub(`/portraits/${h.id}-bust.webp`)} alt="" />
            </button>
          ))}
          <b lang="bn" aria-live="polite">{HEROES.find((h) => h.id === me?.hero)?.bn}</b>
        </div>
        <label className="field">Your name
          <input value={me?.name ?? ""} maxLength={16} disabled={!me} onChange={(e) => setMe({ ...me!, name: e.target.value })} />
        </label>
        {!r && <label className="field"><span>Friend to beat <span lang="bn">(বন্ধুর নাম)</span></span>
          <input value={foe} maxLength={16} placeholder="An enemy gets this name" onChange={(e) => setFoe(e.target.value)} />
        </label>}
        {!r && <div className="duel-set">
          <label className="field">Place
            <select value={(DUEL_MAPS as readonly string[]).includes(me?.map ?? "") ? me!.map : "random"} disabled={!me} onChange={(e) => setMe({ ...me!, map: e.target.value })}>
              <option value="random">Surprise me</option>{DUEL_MAPS.map((m) => <option key={m} value={m}>{MAPS[m].name}</option>)}
            </select>
          </label>
          <label className="field">Enemies
            <select value={me?.difficulty ?? "easy"} disabled={!me} onChange={(e) => setMe({ ...me!, difficulty: e.target.value as Difficulty })}>
              <option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option>
            </select>
          </label>
        </div>}
        <button type="button" className="pn-btn primary" disabled={!me} onClick={play}>{r ? `Beat ${r.name}` : "Start"}</button>
        {touch && <p className="pn-sub"><span className="duel-turn">Hold your phone sideways. </span>{files?.phase === "done" ? "Ready to play." : files?.phase === "download" && files.total ? `Getting the game: ${Math.min(99, Math.floor(100 * files.loaded / files.total))}%. You can press ${r ? "Beat" : "Start"} now.` : "The first time downloads about 10 MB."}</p>}
        <Link className="pn-sub" href="/"><span lang="bn">টক্কর</span> menu</Link>
      </div>
    </main>
  );
}
