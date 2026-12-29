"use client";
// Dev-only: a friend's challenge, in the proposed look. Who, how much, and the button come first and always fit the screen,
// even inside Facebook's or Messenger's browser; the hero and the name are already filled in and sit under it.
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES } from "@tokkor/game";
import type { LoadState } from "@/components/HeroStage";
import { PLACE, duelQuery, parseDuel, type Duel } from "@/lib/duel";
import { goFull } from "@/lib/fullscreen";
import { pub } from "@/lib/pub";
import { DEFAULTS, load, save } from "@/lib/storage";
import "@/app/home.css";
import { getLang, placeName, setLang, startLayer, type Lang } from "../layer";

export default function Challenge() {
  const router = useRouter();
  const [got, setGot] = useState<{ duel: Duel; lang: Lang } | null>(null);
  const [me, setMe] = useState({ name: DEFAULTS.profile.name, hero: DEFAULTS.profile.hero });
  const [files, setFiles] = useState<LoadState | null>(null);
  useEffect(() => {
    startLayer();
    const duel = parseDuel(new URLSearchParams(location.search)), p = load("profile");
    if (!duel?.rival) return router.replace("/dev/ui");
    setGot({ duel, lang: getLang() }); setMe({ name: p.name, hero: p.hero });
    router.prefetch("/play");
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    let off = () => {}, gone = false;
    void import("@/components/HeroStage").then((m) => { if (gone) return; const j = m.sharedAssets(setFiles); off = j.off; j.assets.catch(() => {}); }, () => {});
    return () => { gone = true; off(); };
  }, [router]);
  if (!got) return <main className="nx nx-dare" />;
  const { duel, lang } = got, r = duel.rival!, t = (bn: string, en: string) => (lang === "bn" ? bn : en), score = r.score.toLocaleString("en");
  const play = () => { goFull(); save("profile", { ...load("profile"), ...me }); router.push(`/play?duel=1&hero=${me.hero}&${duelQuery(duel)}`); };
  return (
    <main className="nx nx-dare">
      <div className="home-scene" style={{ backgroundImage: `url(${pub(`/ui/scenes/${duel.map}.webp`)})` }} aria-hidden="true" />
      <img className="nx-rival" src={pub(`/portraits/${r.hero}-card.webp`)} alt="" />
      <button type="button" className="nx-other" lang={lang === "bn" ? "en" : "bn"} onClick={() => setLang(lang === "bn" ? "en" : "bn")}>{lang === "bn" ? "English" : "বাংলা"}</button>
      <section>
        <p>{t(`${PLACE[duel.map][2]} ${r.name} করেছে`, `${r.name} scored in ${placeName(duel.map, "en")}`)}</p>
        <strong>{score}</strong>
        <h1>{t("পারলে হারাও", "Beat it if you can")}</h1>
        <button type="button" className="home-play" onClick={play}><span>{t("খেলো", "Play")}</span></button>
        <p className="nx-data" role="status">{t("75 সেকেন্ড। একই ম্যাপ, একই শত্রু। ইনস্টল লাগে না। ", "75 seconds. Same map, same enemies. Nothing to install. ")}{files?.phase === "done" ? t("গেম রেডি।", "Ready.")
          : files?.total ? t(`নামছে ${(files.total / 1048576).toFixed(0)} MB: ${Math.min(99, Math.floor(100 * files.loaded / files.total))}%`, `Getting ${(files.total / 1048576).toFixed(0)} MB: ${Math.min(99, Math.floor(100 * files.loaded / files.total))}%`) : ""}</p>
        <div className="nx-you">
          <div role="radiogroup" aria-label={t("তোমার হিরো", "Your hero")}>
            {HEROES.map((h) => <button key={h.id} type="button" role="radio" aria-checked={h.id === me.hero} aria-label={t(h.bn, h.name)} onClick={() => setMe({ ...me, hero: h.id })}><img src={pub(`/portraits/${h.id}-bust.webp`)} alt="" /></button>)}
          </div>
          <label>{t("তোমার নাম", "Your name")} <input value={me.name} maxLength={16} onChange={(e) => setMe({ ...me, name: e.target.value })} /></label>
        </div>
      </section>
    </main>
  );
}
