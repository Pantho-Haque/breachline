"use client";
// /duel: a friend's challenge ("beat 1,225 in Mirpur"), or a fresh duel when the link carries none.
import { pub } from "../lib/pub";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES, MAPS } from "@tokkor/game";
import { PLACE, duelQuery, newDuel, type Duel } from "@/lib/duel";
import { load, save } from "@/lib/storage";
import { goFull } from "@/lib/fullscreen";
import { isTouch } from "@/lib/touch";
import "./panels.css";
import "./duel.css";

export function DuelInvite({ duel }: { duel: Duel | null }) {
  const router = useRouter(), r = duel?.rival;
  const [me, setMe] = useState<{ name: string; hero: string } | null>(null); // this browser's profile: after mount
  const [touch, setTouch] = useState(false);
  const [foe, setFoe] = useState("");
  useEffect(() => { const p = load("profile"); setMe({ name: p.name, hero: p.hero }); setTouch(isTouch()); }, []);
  const play = () => {
    goFull();
    const profile = load("profile");
    save("profile", { ...profile, ...me! });
    router.push(`/play?duel=1&hero=${me!.hero}&${duelQuery({ ...(duel ?? newDuel(profile.difficulty)), foe: r ? undefined : foe.trim(), test: new URLSearchParams(location.search).has("test") })}`);
  };
  return (
    <main className="duel-page">
      <div className="duel-card">
        {r && <img src={pub(`/portraits/${r.hero}-card.webp`)} alt="" />}
        <h1 lang="bn">{r ? "পারলে হারাও!" : "পাড়ার লড়াই"}</h1>
        {r ? <p><b>{r.name}</b> scored <span className="big">{r.score.toLocaleString("en")}</span> in {MAPS[duel.map].name} (<span lang="bn">{PLACE[duel.map][0]}</span>).</p>
          : <p>Fight for {duel ? `${MAPS[duel.map].name}` : "a corner of Dhaka"}, get a video of your best kill, and dare a friend to take revenge.</p>}
        <p className="pn-sub">75 seconds, everyone against everyone. Kills and headshots score, dying costs you.{r && " You get the same map and the same bots."}</p>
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
        <button type="button" className="pn-btn primary" disabled={!me} onClick={play}>{r ? `Beat ${r.name}` : "Start"}</button>
        {touch && <p className="pn-sub"><span className="duel-turn">Hold your phone sideways. </span>The first time downloads about 16 MB.</p>}
        <Link className="pn-sub" href="/"><span lang="bn">টক্কর</span> menu</Link>
      </div>
    </main>
  );
}
