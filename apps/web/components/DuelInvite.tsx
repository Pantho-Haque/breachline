"use client";
// /duel. A friend's challenge ("beat 1,225 in Mirpur"): who, how much and the button come first and always fit the screen,
// even inside Facebook's or Messenger's browser; the hero and the name are filled in already and sit under it.
// A link with no score, or none at all: a fresh duel, where one enemy can carry a friend's name.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES, heroById, type Difficulty } from "@tokkor/game";
import { DUEL_MAPS, PLACE, duelQuery, newDuel, type Duel } from "@/lib/duel";
import { goFull } from "@/lib/fullscreen";
import { placeName, setLang, useLang } from "@/lib/lang";
import { pub } from "@/lib/pub";
import { DEFAULTS, load, save } from "@/lib/storage";
import type { LoadState } from "./HeroStage";
import "@/app/home.css";

export function DuelInvite({ duel }: { duel: Duel | null }) {
  const router = useRouter(), r = duel?.rival, { lang, t } = useLang();
  const [me, setMe] = useState<{ name: string; hero: string; difficulty: Difficulty; map: string }>(DEFAULTS.profile), [live, setLive] = useState(false); // this browser's profile: after mount
  const [foe, setFoe] = useState(""), [best, setBest] = useState<Record<string, number>>({});
  useEffect(() => { const p = load("profile"); setMe({ name: p.name, hero: p.hero, difficulty: p.difficulty, map: p.map }); setBest(load("best")); setLive(true); }, []);
  // most people come here from a friend's link: the game files arrive while they read, not after Play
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
    save("profile", { ...load("profile"), ...me });
    router.push(`/play?duel=1&hero=${me.hero}&${duelQuery({ ...(duel ?? newDuel(me.difficulty, Math.random, me.map)), foe: r ? undefined : foe.trim(), test: new URLSearchParams(location.search).has("test") })}`);
  };
  const mb = files?.total ? (files.total / 1048576).toFixed(0) : null, pct = files?.total ? Math.min(99, Math.floor((100 * files.loaded) / files.total)) : 0;
  const map = duel?.map ?? DUEL_MAPS.find((m) => m === me.map) ?? "mirpur", top = best[me.difficulty];
  return (
    <main className={`nx nx-dare${r ? "" : " fresh"}`}>
      <div className="home-scene" style={{ backgroundImage: `url(${pub(`/ui/scenes/${map}.webp`)})` }} aria-hidden="true" />
      <img className="nx-rival" src={pub(`/portraits/${r?.hero ?? heroById(me.hero).id}-card.webp`)} alt="" />
      <button type="button" className="nx-other" lang={lang === "bn" ? "en" : "bn"} onClick={() => setLang(lang === "bn" ? "en" : "bn")}>{lang === "bn" ? "English" : "বাংলা"}</button>
      <section>
        {r ? <>
          <p translate="no">{t(`${PLACE[map][2]} ${r.name} তুলেছে`, `${r.name} scored in ${placeName(map, "en")}`)}</p>
          <strong>{r.score.toLocaleString("en")}</strong>
          <h1>{t("পারলে হারাও", "Beat it if you can")}</h1>
        </> : <>
          <h1 className="big">{t("পাড়ার লড়াই", "Street duel")}</h1>
          <div className="nx-set">
            {!duel && <div className="nx-places" role="radiogroup" aria-label={t("কোথায়", "Place")}>
              {DUEL_MAPS.map((m) => <button key={m} type="button" role="radio" aria-checked={map === m} disabled={!live} onClick={() => setMe({ ...me, map: m })}>{t(PLACE[m][0], placeName(m, "en"))}</button>)}
            </div>}
            {!duel && <div className="nx-places" role="radiogroup" aria-label={t("শত্রু", "Enemies")}>
              {([["easy", t("সহজ", "Easy")], ["normal", t("মাঝারি", "Normal")], ["hard", t("কঠিন", "Hard")]] as [Difficulty, string][]).map(([d, label]) => <button key={d} type="button" role="radio" aria-checked={me.difficulty === d} disabled={!live} onClick={() => setMe({ ...me, difficulty: d })}>{label}</button>)}
            </div>}
          </div>
        </>}
        <button type="button" className="home-play" disabled={!live} onClick={play}><span>{t("খেলো", "Play")}</span></button>
        <p className="nx-data" role="status">{t("75 সেকেন্ড। ", "75 seconds. ")}{r && t("একই ম্যাপ, একই শত্রু। কিছু ইনস্টল করতে হয় না। ", "Same map, same enemies. Nothing to install. ")}{!r && top ? t(`তোমার সেরা স্কোর ${top.toLocaleString("en")}। `, `Your best: ${top.toLocaleString("en")}. `) : ""}{files?.phase === "done" ? t("গেম রেডি।", "Ready to play.")
          : files?.phase === "failed" ? t("গেম নামানো গেল না। নেট দেখো।", "The game did not download. Check your connection.")
          : mb ? t(`গেম নামছে, ${mb} MB: ${pct}%`, `Getting ${mb} MB: ${pct}%`) : ""}</p>
        <div className="nx-you">
          <div role="radiogroup" aria-label={t("তোমার হিরো", "Your hero")}>
            {HEROES.map((h) => <button key={h.id} type="button" role="radio" aria-checked={h.id === me.hero} aria-label={t(h.bn, h.name)} title={t(h.bn, h.name)} disabled={!live} onClick={() => setMe({ ...me, hero: h.id })}><img src={pub(`/portraits/${h.id}-bust.webp`)} alt="" /></button>)}
          </div>
          <label>{t("তোমার নাম", "Your name")} <input value={me.name} maxLength={16} disabled={!live} onChange={(e) => setMe({ ...me, name: e.target.value })} /></label>
          {!r && <label>{t("শত্রুর নাম", "Enemy's name")} <input value={foe} maxLength={16} placeholder={t("কোনো বন্ধুর নাম", "A friend's name")} onChange={(e) => setFoe(e.target.value)} /></label>}
        </div>
        <Link className="nx-how" href="/">{t("মেনু", "Menu")}</Link>
      </section>
    </main>
  );
}
