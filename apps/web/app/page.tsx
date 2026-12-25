"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES, MAPS, MODES, heroById, type Difficulty, type Mode } from "@breachline/game";
import { Portrait } from "@/components/Portrait";
import { SettingsPanel } from "@/components/SettingsPanel";
import { MapTiles } from "@/components/MapTiles";
import { DEFAULTS, load, pickMap, save, type MatchRecord, type Profile, type Settings, type Stats } from "@/lib/storage";
import { music, uiHandlers, uiSound } from "@/client/music";
import { setMuted } from "@/client/audio";
import { levelOf, today } from "@/lib/progress";
import { STEPS } from "@/client/tutorial";
import { MasteryList } from "@/components/Mastery";

// Three.js stays out of the first paint; the hero fades in once the models are loaded (and cached for the match).
const HeroStage = dynamic(() => import("@/components/HeroStage").then((m) => m.HeroStage), { ssr: false });

type Tab = "play" | "career" | "settings";
const TABS: [Tab, string][] = [["play", "Play"], ["career", "Career"], ["settings", "Settings"]];
const mapName = (id: string) => (MAPS as Record<string, { name: string }>)[id]?.name ?? id;

export default function Menu() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("play");
  const [profile, setProfile] = useState<Profile>(DEFAULTS.profile);
  const [settings, setSettings] = useState<Settings>(DEFAULTS.settings);
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [stats, setStats] = useState<Stats>(DEFAULTS.stats);
  const [mastery, setMastery] = useState<Record<string, number>>({});
  const [touch, setTouch] = useState(false);
  const [showcase, setShowcase] = useState(0);
  const [code, setCode] = useState(""); // a friend's party code, joined straight from here
  useEffect(() => {
    const p = load("profile");
    setProfile(p); setSettings(load("settings")); setHistory(load("history")); setStats(load("stats")); setMastery(load("mastery"));
    setShowcase(Math.max(0, HEROES.findIndex((h) => h.id === p.hero)));
    setTouch(matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches);
    router.prefetch("/select");
  }, [router]);
  // The backdrop hero changes every few seconds.
  useEffect(() => {
    const id = setInterval(() => setShowcase((i) => (i + 1) % HEROES.length), 7000);
    return () => clearInterval(id);
  }, []);
  const updateProfile = (p: Profile) => { setProfile(p); save("profile", p); };
  const updateSettings = (s: Settings) => { setSettings(s); save("settings", s); };
  // Music and UI blips follow the settings; music starts on the first click or key (the browser's autoplay rule).
  useEffect(() => {
    music.want(settings.musicVolume, settings.menuSound);
    uiSound.volume = settings.menuSound ? settings.volume : 0;
    setMuted(!settings.menuSound); // the master mute: matches too
  }, [settings.musicVolume, settings.menuSound, settings.volume]);
  const hero = HEROES[showcase]!;
  const lvl = levelOf(stats.xp);

  return (
    <main className="home" style={{ ["--hero" as string]: hero.color }} {...uiHandlers}>
      <div className="home-bg" aria-hidden="true"><i /><i /></div>
      <HeroStage hero={hero.id} className="home-hero" />
      <div className="home-tag" key={hero.id} aria-hidden="true"><Portrait hero={hero.id} size={44} /><b>{hero.name}</b><span>{hero.role}</span></div>

      <nav className="home-nav" aria-label="Menu">
        <div className="home-mark">B<span>L</span></div>
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className="home-tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
        <button type="button" className="home-tab" onClick={() => router.push("/how-to-play")}>How to Play</button>
        <button type="button" className="home-tab" role="switch" aria-checked={settings.menuSound} style={{ marginTop: "auto" }} title="All game sound: menu music, blips and matches (volumes in Settings)"
          onClick={() => updateSettings({ ...settings, menuSound: !settings.menuSound })}>{settings.menuSound ? "Sound on" : "Sound off"}</button>
      </nav>

      <section className="home-main" key={tab}>
        {tab === "play" && (
          <>
            {/* who you are: callsign, account level and today's first-win bonus */}
            <aside className="home-card-me home-in" style={{ animationDelay: "300ms" }} aria-label="You">
              <label className="field">Callsign
                <input value={profile.name} maxLength={16} onChange={(e) => updateProfile({ ...profile, name: e.target.value })} />
              </label>
              <div className="home-level" title={`${lvl.into.toLocaleString("en")} / ${lvl.need.toLocaleString("en")} XP to level ${lvl.level + 1}`}>
                <b>{lvl.level}</b>
                <div><span>Level {lvl.level}</span><i><em style={{ width: `${(lvl.into / lvl.need) * 100}%` }} /></i></div>
                {stats.winDay !== today() && <small className="home-bonus">First win today: double XP</small>}
              </div>
              <div className="home-record">
                <span><b>{stats.matches}</b> matches</span>
                <span><b>{stats.wins}</b> wins</span>
                <span><b>{stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : stats.kills}</b> K/D</span>
              </div>
            </aside>
            <div className="eyebrow home-in" style={{ animationDelay: "0ms" }}>3v3 · tactical · heroes</div>
            <h1 className="home-logo" aria-label="Breachline">
              <span>{[..."BREACH"].map((c, i) => <span key={i} style={{ animationDelay: `${60 + i * 45}ms` }}>{c}</span>)}</span>
              <span className="accent">{[..."LINE"].map((c, i) => <span key={i} style={{ animationDelay: `${330 + i * 45}ms` }}>{c}</span>)}</span>
            </h1>

            <div className="home-starts">
              {/* the guided training: offered first until you've finished it, then a small replay link */}
              <button type="button" className={`home-train home-in${profile.trained ? " done" : ""}`} style={{ animationDelay: "340ms" }}
                onClick={() => { music.fadeOut(); router.push(`/play?${new URLSearchParams({ mode: "practice", tutorial: "1", hero: profile.hero, map: "kiln" })}`); }}>
                <b>{profile.trained ? "Training" : "New here? Start the training"}</b>
                <small>{profile.trained ? "Replay the basics on the range" : `${STEPS.length} short steps on the range: move, shoot, aim, abilities · about 3 minutes`}</small>
              </button>
              {/* the duel: the one thing a phone plays, so there it is the big button */}
              <Link className={touch ? "home-play" : "home-train"} href="/duel">
                {touch ? <span>Play</span> : <b>Beat me <span lang="bn">· পাড়ার লড়াই</span></b>}
                <small>{touch ? <><span lang="bn">পাড়ার লড়াই</span> · 75-second duel in Dhaka</> : "75 seconds in Dhaka, a funny video of your best kill, and a link that dares a friend"}</small>
              </Link>
            </div>

            {touch && <p className="home-note">Get a funny video of your best kill and dare a friend. Full 3v3 matches need a laptop or desktop.</p>}

            {/* vs bots: pick a mode tile, then Play (hero select, loading, the match) */}
            <section className="home-modes home-in" style={{ animationDelay: "380ms" }} aria-label="Play against bots">
              <div className="home-sec"><span>Vs bots</span><div className="seg" role="radiogroup" aria-label="Bot difficulty">
                {(["easy", "normal", "hard"] as Difficulty[]).map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={profile.difficulty === d} onClick={() => updateProfile({ ...profile, difficulty: d })}>{d}</button>
                ))}
              </div></div>
              <div className="home-tiles" role="radiogroup" aria-label="Mode">
                {(Object.keys(MODES) as Mode[]).map((m) => (
                  <button key={m} type="button" role="radio" className="home-tile" aria-checked={profile.mode === m} onClick={() => updateProfile({ ...profile, mode: m })}>
                    <b>{MODES[m].name}</b><small>{MODES[m].blurb}</small>
                  </button>
                ))}
              </div>
              {/* Standard, fast and practice (pick any agent to explore) go through hero select; deathmatch goes straight in with the last hero. */}
              <MapTiles value={profile.map} onPick={(id) => updateProfile({ ...profile, map: id })} />
              <button type="button" className="home-play" onClick={() => { const pick = profile.mode !== "deathmatch"; if (!pick) music.fadeOut(); router.push(pick ? "/select" : `/play?${new URLSearchParams({ mode: profile.mode, hero: profile.hero, difficulty: profile.difficulty, map: pickMap(profile) })}`); }}>
                <span>Play</span><small>{MODES[profile.mode]?.name} vs {profile.difficulty} bots · {profile.map === "random" ? "random map" : mapName(profile.map)}</small>
              </button>
            </section>

            {/* online: a party with friends, peer to peer (one of you hosts) */}
            <section className="home-online-box home-in" style={{ animationDelay: "460ms" }} aria-label="Play online with friends">
              <div className="home-sec"><span>Online with friends</span><small>up to six · three a side · bots fill in</small></div>
              <div className="home-online-row">
                <button type="button" className="home-btn" onClick={() => router.push("/online?create=1")}>Create a party</button>
                <span className="muted">or</span>
                <input aria-label="Party code" placeholder="CODE" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} onKeyDown={(e) => e.key === "Enter" && code.length === 6 && router.push(`/online?code=${code}&join=1`)} />
                <button type="button" className="home-btn alt" disabled={code.length !== 6} onClick={() => router.push(`/online?code=${code}&join=1`)}>Join</button>
              </div>
            </section>

          </>
        )}

        {tab === "career" && (
          <div className="home-card home-in">
            <h2>Career</h2>
            <div className="home-stats">
              <span><b>{stats.matches}</b><small>matches</small></span>
              <span><b>{stats.wins}</b><small>wins</small></span>
              <span><b>{stats.losses}</b><small>losses</small></span>
              <span><b>{stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : stats.kills}</b><small>K/D</small></span>
              <span><b>{stats.kills ? Math.round((stats.headshots / stats.kills) * 100) : 0}%</b><small>HS kills</small></span>
              <span><b>{stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0}%</b><small>accuracy</small></span>
            </div>
            <div className="eyebrow" style={{ margin: "18px 0 6px" }}>Hero mastery</div>
            <MasteryList mastery={mastery} />
            <div className="eyebrow" style={{ margin: "18px 0 4px" }}>Recent matches</div>
            {history.length === 0 ? <p className="muted">None yet. They are saved in this browser.</p> : (
              <table className="list">
                <thead><tr><th>Result</th><th>Score</th><th>Map</th><th>Hero</th><th>K/D/A</th></tr></thead>
                <tbody>
                  {history.slice(0, 10).map((h) => (
                    <tr key={h.at}><td className={h.result}>{h.result}</td><td>{h.score[0]}–{h.score[1]}</td><td>{mapName(h.map)}</td><td style={{ color: heroById(h.hero).color }}><Portrait hero={h.hero} size={22} /> {heroById(h.hero).name}</td><td>{h.kills}/{h.deaths}/{h.assists}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === "settings" && (
          <div className="home-card home-in home-settings">
            <h2>Settings</h2>
            <SettingsPanel value={settings} onChange={updateSettings} />
          </div>
        )}
      </section>

    </main>
  );
}
