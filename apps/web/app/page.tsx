"use client";
// The menu. Play starts a duel at once; the hero, the place and the language are one tap each (docs/ux-research.md says why).
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES, MAPS, MODES, heroById, type Difficulty, type Mode } from "@tokkor/game";
import { Logo } from "@/components/Logo";
import { MapTiles } from "@/components/MapTiles";
import { MasteryList } from "@/components/Mastery";
import { Portrait } from "@/components/Portrait";
import { SettingsPanel } from "@/components/SettingsPanel";
import type { LoadState } from "@/components/HeroStage";
import { DUEL_MAPS, PLACE, duelQuery, newDuel, type DuelMap } from "@/lib/duel";
import { goFull } from "@/lib/fullscreen";
import { canInstall, install, onInstall } from "@/lib/install";
import { clipFile, keptClips, saveFile, type Kept } from "@/lib/clips";
import { placeName, setLang, useLang } from "@/lib/lang";
import { levelOf, today } from "@/lib/progress";
import { pub } from "@/lib/pub";
import { DEFAULTS, load, pickMap, save, type MatchRecord, type Profile, type Settings, type Stats } from "@/lib/storage";
import { isTouch } from "@/lib/touch";
import { music, uiHandlers, uiSound } from "@/client/music";
import { setMuted } from "@/client/audio";
import "./home.css";

const HeroStage = dynamic(() => import("@/components/HeroStage").then((m) => m.HeroStage), { ssr: false });
type Tab = "play" | "career" | "settings";
const mapName = (id: string) => (MAPS as Record<string, { name: string }>)[id]?.name ?? id;
const BIG = ["fire", "aim", "jump", "crouch", "reload", "swap"]; // the thumb buttons "large" grows, as far as they go without touching

export default function Menu() {
  const router = useRouter();
  const { lang, t } = useLang();
  const [tab, setTab] = useState<Tab>("play");
  const [setup, setSetup] = useState(false);
  const [touch, setTouch] = useState(false);
  const [profile, setProfile] = useState<Profile>(DEFAULTS.profile);
  const [settings, setSettings] = useState<Settings>(DEFAULTS.settings);
  const [stats, setStats] = useState<Stats>(DEFAULTS.stats);
  const [mastery, setMastery] = useState<Record<string, number>>({});
  const [best, setBest] = useState(0);
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [clips, setClips] = useState<(Kept & { url: string })[]>([]);
  useEffect(() => {
    if (tab !== "career") return;
    let urls: string[] = [], gone = false;
    void keptClips().then((k) => { if (gone) return; const list = k.map((c) => ({ ...c, url: URL.createObjectURL(c.blob) })); urls = list.map((c) => c.url); setClips(list); });
    return () => { gone = true; setClips([]); for (const u of urls) URL.revokeObjectURL(u); };
  }, [tab]);
  const [app, setApp] = useState<ReturnType<typeof canInstall>>(null);
  useEffect(() => { const on = () => setApp(canInstall()); on(); return onInstall(on); }, []);
  const [files, setFiles] = useState<LoadState | null>(null);
  useEffect(() => {
    const p = load("profile");
    setProfile(p); setSettings(load("settings")); setStats(load("stats")); setHistory(load("history")); setMastery(load("mastery")); setTouch(isTouch());
    setBest(Math.max(0, ...Object.values(load("best"))));
    router.prefetch("/play"); router.prefetch("/select");
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return; // asked the browser to spare data
    let off = () => {}, gone = false;
    void import("@/components/HeroStage").then((m) => { if (gone) return; const j = m.sharedAssets(setFiles); off = j.off; j.assets.catch(() => {}); }, () => {});
    return () => { gone = true; off(); };
  }, [router]);
  useEffect(() => { music.want(settings.musicVolume, settings.menuSound); uiSound.volume = settings.menuSound ? settings.volume : 0; setMuted(!settings.menuSound); }, [settings.musicVolume, settings.menuSound, settings.volume]);

  const me = (p: Partial<Profile>) => { const next = { ...profile, ...p }; setProfile(next); save("profile", next); };
  const set = (s: Settings) => { setSettings(s); save("settings", s); };
  const hero = heroById(profile.hero), place = DUEL_MAPS.find((m) => m === profile.map) ?? "mirpur", lvl = levelOf(stats.xp);
  const duel = () => { music.fadeOut(); goFull(); router.push(`/play?duel=1&hero=${hero.id}&${duelQuery(newDuel(profile.difficulty, Math.random, place))}`); };
  const bots = () => {
    if (profile.mode !== "deathmatch") return router.push("/select");
    music.fadeOut(); goFull(); router.push(`/play?${new URLSearchParams({ mode: profile.mode, hero: profile.hero, difficulty: profile.difficulty, map: pickMap(profile) })}`);
  };
  const thumbs = settings.touch, large = BIG.every((k) => thumbs.layout[k]?.s === 1.15);
  const grow = (big: boolean) => set({ ...settings, touch: { ...thumbs, layout: { ...thumbs.layout, ...Object.fromEntries(BIG.map((k) => [k, { ...(thumbs.layout[k] ?? { x: 0, y: 0 }), s: big ? 1.15 : 1 }])) } } });
  const loaded = files?.phase === "done", mb = files?.total ? (files.total / 1048576).toFixed(0) : null;

  return (
    <main className="home nx" data-tab={tab} data-setup={setup || undefined} style={{ ["--hero" as string]: hero.color }} {...uiHandlers}>
      <div className="home-scene" key={place} style={{ backgroundImage: `url(${pub(`/ui/scenes/${place}.webp`)})` }} aria-hidden="true" />
      <HeroStage hero={hero.id} className="home-hero" />
      <header className="home-top">
        <h1 className="home-logo" aria-label="টক্কর, Tokkor"><Logo /></h1>
        <nav className="home-nav" aria-label={t("মেনু", "Menu")}>
          {([["play", t("খেলা", "Play")], ["career", t("রেকর্ড", "Career")], ["settings", t("সেটিংস", "Settings")]] as [Tab, string][]).map(([id, label]) => (
            <button key={id} type="button" className="home-tab" aria-pressed={tab === id} onClick={() => { setTab(id); setSetup(false); }}>{label}</button>
          ))}
          <Link className="home-tab nx-rules" href="/how-to-play">{t("কীভাবে খেলবে", "How to Play")}</Link>
        </nav>
        <button type="button" className="nx-sound" role="switch" aria-checked={settings.menuSound} aria-label={t("সাউন্ড", "Sound")} title={settings.menuSound ? t("সাউন্ড চালু", "Sound on") : t("সাউন্ড বন্ধ", "Sound off")}
          onClick={() => set({ ...settings, menuSound: !settings.menuSound })}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={settings.menuSound ? "M4 9h4l5-4v14l-5-4H4zM17 8.500a5 5 0 0 1 0 7" : "M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6"} /></svg></button>
        <div className="nx-lang" role="radiogroup" aria-label="Language, ভাষা">
          <button type="button" role="radio" aria-checked={lang === "bn"} lang="bn" onClick={() => setLang("bn")}>বাংলা</button>
          <button type="button" role="radio" aria-checked={lang === "en"} lang="en" onClick={() => setLang("en")}>English</button>
        </div>
        <label className="nx-me">
          <input aria-label={t("তোমার নাম", "Your name")} value={profile.name} maxLength={16} onChange={(e) => me({ name: e.target.value })} />
          <small>{t(`লেভেল ${lvl.level}`, `Level ${lvl.level}`)}</small>
        </label>
      </header>

      <section className="home-main">
        {tab === "play" && !setup && (
          <div className="nx-play">
            <h2>{t(`${PLACE[place][2]} লড়াই`, `Fight in ${placeName(place, "en")}`)}</h2>
            <p>{t("75 সেকেন্ড খেলো, তারপর বন্ধুকে বলো: পারলে হারাও।", "75 seconds. Then dare a friend to beat you.")}{best > 0 && <b> {t(`তোমার সেরা স্কোর ${best.toLocaleString("en")}`, `Your best: ${best.toLocaleString("en")}`)}</b>}</p>
            <div className="nx-places" role="radiogroup" aria-label={t("কোথায়", "Where")}>
              {DUEL_MAPS.map((m: DuelMap) => <button key={m} type="button" role="radio" aria-checked={place === m} onClick={() => me({ map: m })}>{t(PLACE[m][0], placeName(m, "en"))}</button>)}
            </div>
            <button type="button" className="home-play" onClick={duel}><span>{t("খেলো", "Play")}</span></button>
            <p className="nx-data" role="status">{files?.phase === "failed" ? t("গেম নামানো গেল না। নেট দেখে আবার চেষ্টা করো।", "The game did not download. Check your connection and reload.")
              : loaded ? t("গেম রেডি", "Ready to play")
              : mb ? t(`গেম নামছে, ${mb} MB (শুধু প্রথমবার): ${Math.min(99, Math.floor(100 * files!.loaded / files!.total))}%`, `Getting the game, ${mb} MB (first time only): ${Math.min(99, Math.floor(100 * files!.loaded / files!.total))}%`) : " "}</p>
            <div className="nx-more">
              <Link className="home-btn" href="/online">{t("বন্ধুদের সাথে", "With friends")}</Link>
              <button type="button" className="home-btn" onClick={() => { me({ mode: profile.mode === "practice" ? "standard" : profile.mode, map: profile.map === "random" ? place : profile.map }); setSetup(true); }}>{t("3v3, বটের সাথে", "3v3 against bots")}</button>
              {!touch && <button type="button" className={`home-btn nx-train${profile.trained ? "" : " new"}`} onClick={() => { music.fadeOut(); goFull(); router.push(`/play?${new URLSearchParams({ mode: "practice", tutorial: "1", hero: profile.hero, map: "kiln" })}`); }}>{t("শেখো", "Training")}</button>}
            </div>
            {app === "ask" && <button type="button" className="nx-app" onClick={install}>{t("ফোনের হোম স্ক্রিনে রাখো", "Put it on your home screen")}</button>}
            {app === "safari" && <p className="nx-app">{t("ফুল স্ক্রিনে খেলতে চাইলে Share চাপো, তারপর Add to Home Screen", "For full screen: press Share, then Add to Home Screen")}</p>}
          </div>
        )}
        {tab === "play" && setup && (
          <div className="home-next">
            <div className="home-setup">
              <div className="home-sec"><h2>Your match</h2><div className="seg" role="radiogroup" aria-label="Bot difficulty">
                {(["easy", "normal", "hard"] as Difficulty[]).map((d) => <button key={d} type="button" role="radio" aria-checked={profile.difficulty === d} onClick={() => me({ difficulty: d })}>{d}</button>)}
              </div></div>
              <div className="home-tiles" role="radiogroup" aria-label="Mode">
                {(Object.keys(MODES) as Mode[]).filter((m) => !touch || m !== "practice").map((m) => (
                  <button key={m} type="button" role="radio" className="home-tile" aria-checked={profile.mode === m} onClick={() => me({ mode: m })}><b>{MODES[m].name}</b><small>{MODES[m].blurb}</small></button>
                ))}
              </div>
              <MapTiles value={profile.map} onPick={(id) => me({ map: id })} />
            </div>
            <div className="home-go">
              <button type="button" className="home-play" onClick={bots}><span>{t("খেলো", "Play")}</span></button>
              <button type="button" className="home-change" onClick={() => setSetup(false)}>Back</button>
            </div>
          </div>
        )}
        {tab === "play" && !setup && (
          <div className="nx-hero">
            <b>{t(hero.bn, hero.name)}</b>
            <div role="radiogroup" aria-label={t("তোমার হিরো", "Your hero")}>
              {HEROES.map((h) => (
                <button key={h.id} type="button" role="radio" aria-checked={h.id === hero.id} aria-label={t(h.bn, h.name)} title={t(h.bn, h.name)} onClick={() => me({ hero: h.id })}><img src={pub(`/portraits/${h.id}-bust.webp`)} alt="" /></button>
              ))}
            </div>
          </div>
        )}
        {tab === "career" && (
          <div className="home-card">
            <h2>Career</h2>
            <div className="home-stats">
              <span><b>{best.toLocaleString("en")}</b><small>{t("ডুয়েলে সেরা", "best duel")}</small></span>
              <span><b>{stats.matches}</b><small>matches</small></span><span><b>{stats.wins}</b><small>wins</small></span>
              <span><b>{stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : stats.kills}</b><small>K/D</small></span>
              <span><b>{stats.kills ? Math.round((stats.headshots / stats.kills) * 100) : 0}%</b><small>HS kills</small></span>
              <span><b>{stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0}%</b><small>accuracy</small></span>
            </div>
            {clips.length > 0 && <>
              <div className="eyebrow" style={{ margin: "18px 0 6px" }}>{t("তোমার ভিডিও", "Your videos")}</div>
              <div className="nx-clips">{clips.map((c) => <figure key={c.key}><video src={c.url} controls playsInline preload="metadata" /><figcaption><b>{c.score.toLocaleString("en")}</b><button type="button" onClick={() => saveFile(clipFile(c.blob, c.player))}>{t("সেভ", "Save")}</button></figcaption></figure>)}</div>
            </>}
            {stats.winDay !== today() && <p className="nx-win">{t("আজ প্রথম ম্যাচ জিতলে ডাবল XP", "First win today: double XP")}</p>}
            <div className="eyebrow" style={{ margin: "18px 0 6px" }}>Hero mastery</div>
            <MasteryList mastery={mastery} />
            <div className="eyebrow" style={{ margin: "18px 0 4px" }}>Recent matches</div>
            {history.length === 0 ? <p className="muted">None yet. 3v3 matches show here, saved in this browser; duels are not counted.</p> : (
              <table className="list">
                <thead><tr><th>Result</th><th>Score</th><th>Map</th><th>Hero</th><th>K/D/A</th></tr></thead>
                <tbody>
                  {history.slice(0, 10).map((h) => (
                    <tr key={h.at}><td className={h.result}>{h.result}</td><td>{h.score[0]}–{h.score[1]}</td><td>{mapName(h.map)}</td><td><Portrait hero={h.hero} size={22} /> {t(heroById(h.hero).bn, heroById(h.hero).name)}</td><td>{h.kills}/{h.deaths}/{h.assists}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {tab === "settings" && (
          <div className="home-card home-settings">
            <h2>Settings</h2>
            {touch && (
              <div className="nx-thumbs">
                <div role="radiogroup" aria-label={t("কয় আঙুলে খেলবে", "How you hold it")}>
                  <button type="button" role="radio" aria-checked={!thumbs.leftFire} onClick={() => set({ ...settings, touch: { ...thumbs, leftFire: false } })}><b>{t("2 আঙুল", "Two thumbs")}</b><small>{t("ডান বুড়ো আঙুলে গুলি", "Shoot with your right thumb")}</small></button>
                  <button type="button" role="radio" aria-checked={thumbs.leftFire} onClick={() => set({ ...settings, touch: { ...thumbs, leftFire: true } })}><b>{t("3 আঙুল", "Three fingers")}</b><small>{t("বাঁ তর্জনীতেও গুলি", "Shoot with your left index finger too")}</small></button>
                </div>
                <div role="radiogroup" aria-label={t("বাটন কত বড়", "Button size")}>
                  <button type="button" role="radio" aria-checked={!large} onClick={() => grow(false)}><b>{t("নরমাল বাটন", "Normal buttons")}</b></button>
                  <button type="button" role="radio" aria-checked={large} onClick={() => grow(true)}><b>{t("বড় বাটন", "Large buttons")}</b></button>
                </div>
              </div>
            )}
            <SettingsPanel value={settings} onChange={set} />
            <Link className="nx-how" href="/how-to-play">{t("কীভাবে খেলবে", "How to play")}</Link>
          </div>
        )}
      </section>
    </main>
  );
}
