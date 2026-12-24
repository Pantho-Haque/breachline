"use client";
// /duel: a friend's challenge ("beat 1,225 in Mirpur"), or a fresh duel when the link carries none.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MAPS } from "@breachline/game";
import { PLACE, duelQuery, newDuel, type Duel } from "@/lib/duel";
import { load, save } from "@/lib/storage";
import "./panels.css";
import "./duel.css";

export function DuelInvite({ duel }: { duel: Duel | null }) {
  const router = useRouter(), r = duel?.rival;
  const [me, setMe] = useState<{ name: string; hero: string } | null>(null); // this browser's profile: after mount
  const [touch, setTouch] = useState(false);
  const [copied, setCopied] = useState("");
  useEffect(() => { const p = load("profile"); setMe({ name: p.name, hero: p.hero }); setTouch(matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches); }, []);
  const play = () => {
    const profile = load("profile");
    save("profile", { ...profile, name: me!.name });
    router.push(`/play?duel=1&hero=${profile.hero}&${duelQuery(duel ?? newDuel(profile.difficulty))}`);
  };
  return (
    <main className="duel">
      <div className="duel-card">
        {r && <img src={`/portraits/${r.hero}-card.webp`} alt="" />}
        <h1 lang="bn">{r ? "পারলে হারাও!" : "পাড়ার লড়াই"}</h1>
        {r ? <p><b>{r.name}</b> scored <span className="big">{r.score.toLocaleString("en")}</span> in {MAPS[duel.map].name} (<span lang="bn">{PLACE[duel.map][0]}</span>).</p>
          : <p>Fight for {duel ? `${MAPS[duel.map].name}` : "a corner of Dhaka"}, get your own cinema poster, and dare a friend to beat your score.</p>}
        <p className="pn-sub">75 seconds, everyone against everyone. Kills and headshots score, dying costs you.{r && " You get the same map and the same bots."}</p>
        {touch ? <>
          <p className="notice">This needs a keyboard and mouse. Send the link to your computer and open it there.</p>
          <button type="button" className="pn-btn primary" onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied("Link copied."), () => setCopied(location.href))}>Copy link</button>
          <p role="status">{copied}</p>
        </> : <>
          <label className="field">Your name on the poster
            <input value={me?.name ?? ""} maxLength={16} disabled={!me} onChange={(e) => setMe({ ...me!, name: e.target.value })} />
          </label>
          <button type="button" className="pn-btn primary" disabled={!me} onClick={play}>{r ? `Beat ${r.name}` : "Start"}</button>
        </>}
        <Link className="pn-sub" href="/">Breachline menu</Link>
      </div>
    </main>
  );
}
