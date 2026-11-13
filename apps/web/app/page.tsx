"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES, MAPS, MODES, heroById, type Difficulty, type Mode } from "@breachline/game";
import { Portrait } from "@/components/Portrait";
import { SettingsPanel } from "@/components/SettingsPanel";
import { DEFAULTS, load, save, type MatchRecord, type Profile, type Settings, type Stats } from "@/lib/storage";
import { music, uiHandlers, uiSound } from "@/client/music";
import { setMuted } from "@/client/audio";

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
  const [touch, setTouch] = useState(false);
  const [showcase, setShowcase] = useState(0);
  useEffect(() => {
    const p = load("profile");
    setProfile(p); setSettings(load("settings")); setHistory(load("history")); setStats(load("stats"));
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
            <div className="eyebrow home-in" style={{ animationDelay: "0ms" }}>3v3 · tactical · heroes</div>
            <h1 className="home-logo" aria-label="Breachline">
              <span>{[..."BREACH"].map((c, i) => <span key={i} style={{ animationDelay: `${60 + i * 45}ms` }}>{c}</span>)}</span>
              <span className="accent">{[..."LINE"].map((c, i) => <span key={i} style={{ animationDelay: `${330 + i * 45}ms` }}>{c}</span>)}</span>
            </h1>
            <p className="muted home-in" style={{ animationDelay: "300ms", maxWidth: 460 }}>First to 5 rounds inside a 15-minute clock. Plant the Charge, or hold the sites and defuse it. Everyone else in the match is a bot.</p>
            {touch && <p className="notice">Breachline needs a keyboard and mouse. Open it on a laptop or desktop.</p>}

            <div className="home-form home-in" style={{ animationDelay: "380ms" }}>
              <label className="field">Callsign
                <input value={profile.name} maxLength={16} onChange={(e) => updateProfile({ ...profile, name: e.target.value })} />
              </label>
              <div className="field" role="radiogroup" aria-label="Bot difficulty">Bots
                <div className="seg">
                  {(["easy", "normal", "hard"] as Difficulty[]).map((d) => (
                    <button key={d} type="button" role="radio" aria-checked={profile.difficulty === d} onClick={() => updateProfile({ ...profile, difficulty: d })}>{d}</button>
                  ))}
                </div>
              </div>
              <div className="field" role="radiogroup" aria-label="Mode">Mode
                <div className="seg">
                  {(Object.keys(MODES) as Mode[]).map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={profile.mode === m} title={MODES[m].blurb} onClick={() => updateProfile({ ...profile, mode: m })}>{MODES[m].name}</button>
                  ))}
                </div>
              </div>
            </div>

            {/* Standard, fast and practice (pick any agent to explore) go through hero select; deathmatch goes straight in with the last hero. */}
            <button type="button" className="home-play home-in" style={{ animationDelay: "460ms" }} onClick={() => { const pick = profile.mode !== "deathmatch"; if (!pick) music.fadeOut(); router.push(pick ? "/select" : `/play?${new URLSearchParams({ mode: profile.mode, hero: profile.hero, difficulty: profile.difficulty })}`); }}>
              <span>Play</span><small>{MODES[profile.mode]?.blurb ?? "vs bots"} · {Object.keys(MAPS).length} map{Object.keys(MAPS).length > 1 ? "s" : ""}</small>
            </button>
            <button type="button" className="home-online home-in" style={{ animationDelay: "500ms" }} onClick={() => router.push("/online")}>Play online with friends →</button>
            <div className="home-record home-in" style={{ animationDelay: "540ms" }}>
              <span><b>{stats.matches}</b> matches</span>
              <span><b>{stats.wins}</b> wins</span>
              <span><b>{stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : stats.kills}</b> K/D</span>
            </div>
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

      <footer className="home-foot muted">New here? <Link href="/how-to-play">How to Play</Link></footer>
    </main>
  );
}
