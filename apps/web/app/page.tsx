"use client";
import { pub } from "@/lib/pub";
import { canInstall, install, onInstall } from "@/lib/install";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HEROES, MAPS, MODES, heroById, type Difficulty, type Mode } from "@tokkor/game";
import { Portrait } from "@/components/Portrait";
import { SettingsPanel } from "@/components/SettingsPanel";
import { MapTiles, mapLabel } from "@/components/MapTiles";
import { Logo } from "@/components/Logo";
import { DEFAULTS, load, pickMap, save, type MatchRecord, type Profile, type Settings, type Stats } from "@/lib/storage";
import { music, uiHandlers, uiSound } from "@/client/music";
import { setMuted } from "@/client/audio";
import { levelOf, today } from "@/lib/progress";
import { STEPS } from "@/client/tutorial";
import { MasteryList } from "@/components/Mastery";
import "./home.css";
import { goFull } from "@/lib/fullscreen";

// Three.js stays out of the first paint; the hero fades in once the models are loaded (and cached for the match).
const HeroStage = dynamic(() => import("@/components/HeroStage").then((m) => m.HeroStage), { ssr: false });

type Tab = "play" | "career" | "settings";
const TABS: [Tab, string][] = [["play", "Play"], ["career", "Career"], ["settings", "Settings"]];
const mapName = (id: string) => (MAPS as Record<string, { name: string }>)[id]?.name ?? id;

/** The heroes standing at the edge of a card. */
const Art = ({ heroes }: { heroes: string[] }) => <span className="home-art" aria-hidden="true">{heroes.map((h) => <img key={h} src={pub(`/portraits/${h}-card.webp`)} alt="" />)}</span>;

export default function Menu() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("play");
  const [profile, setProfile] = useState<Profile>(DEFAULTS.profile);
  const [settings, setSettings] = useState<Settings>(DEFAULTS.settings);
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [stats, setStats] = useState<Stats>(DEFAULTS.stats);
  const [mastery, setMastery] = useState<Record<string, number>>({});
  const [touch, setTouch] = useState(false);
  const [app, setApp] = useState<ReturnType<typeof canInstall>>(null);
  useEffect(() => { const on = () => setApp(canInstall()); on(); return onInstall(on); }, []);
  const [showcase, setShowcase] = useState(0);
  const [setup, setSetup] = useState(false); // choosing the mode, the bots and the map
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

  const mode = MODES[profile.mode] ?? MODES.standard;
  const scene = !touch && Object.hasOwn(MAPS, profile.map) ? profile.map : "mirpur"; // Random and the duel: Dhaka
  const kd = stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : stats.kills;
  const play = () => {
    const pick = profile.mode !== "deathmatch"; // the others go through hero select; deathmatch goes straight in with the last hero
    if (!pick) { music.fadeOut(); goFull(); }
    router.push(pick ? "/select" : `/play?${new URLSearchParams({ mode: profile.mode, hero: profile.hero, difficulty: profile.difficulty, map: pickMap(profile) })}`);
  };
  const join = () => router.push(`/online?code=${code}&join=1`);

  return (
    <main className="home" data-tab={tab} style={{ ["--hero" as string]: hero.color }} {...uiHandlers}>
      <div className="home-scene" key={scene} style={{ backgroundImage: `url(${pub(`/ui/scenes/${scene}.webp`)})` }} aria-hidden="true" />
      <HeroStage hero={hero.id} className="home-hero" />
      <div className="home-tag" key={hero.id} aria-hidden="true"><b>{hero.name}</b><span>{hero.role}</span></div>

      <header className="home-top">
        <h1 className="home-logo" aria-label="টক্কর, Tokkor"><Logo /></h1>
        <nav className="home-nav" aria-label="Menu">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" className="home-tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
          ))}
          <button type="button" className="home-tab" onClick={() => router.push("/how-to-play")}>How to Play</button>
        </nav>
        <button type="button" className="home-sound" role="switch" aria-checked={settings.menuSound} title="All game sound: menu music, blips and matches (volumes in Settings)"
          onClick={() => updateSettings({ ...settings, menuSound: !settings.menuSound })}>{settings.menuSound ? "Sound on" : "Sound off"}</button>
        {/* who you are: callsign, account level and today's first-win bonus */}
        <aside className="home-card-me" aria-label="You">
          <b className="home-ring" style={{ ["--xp" as string]: lvl.into / lvl.need }} role="img" aria-label={`Level ${lvl.level}`} title={`Level ${lvl.level}: ${lvl.into.toLocaleString("en")} / ${lvl.need.toLocaleString("en")} XP to level ${lvl.level + 1}`}>{lvl.level}</b>
          <input aria-label="Callsign" title="Your name in matches: click to change it" value={profile.name} maxLength={16} onChange={(e) => updateProfile({ ...profile, name: e.target.value })} />
          <div className="home-record">
            {stats.matches > 0 && <><span><b>{stats.matches}</b> matches</span><span><b>{stats.wins}</b> wins</span><span><b>{kd}</b> K/D</span></>}
            {stats.winDay !== today() && <em title="Your first win today gives double XP">{stats.matches ? "2× XP" : "First win today: double XP"}</em>}
          </div>
        </aside>
      </header>

      <section className="home-main" key={tab}>
        {tab === "play" && (
          <>
            {touch && !setup ? (
              // a phone starts with the duel: it is quick, and one thumb does it all
              <section className="home-next home-in" aria-label="Duel">
                <p className="home-kicker">75-second duel in Dhaka</p>
                <h2 className="home-title" lang="bn">পাড়ার লড়াই</h2>
                <p className="home-blurb">Get a funny video of your best kill and dare a friend to beat you.</p>
                <Link className="home-play" href="/duel"><span>Play</span></Link>
                <button type="button" className="home-btn home-3v3" onClick={() => { if (profile.mode === "practice") updateProfile({ ...profile, mode: "standard" }); setSetup(true); }}>3v3 against bots</button>
                <Link className="home-btn home-3v3" href="/online">Play with friends</Link>
                {app === "ask" && <button type="button" className="home-btn home-app" onClick={install}>Put it on your home screen</button>}
                {app === "safari" && <p className="home-note">For full screen: press Share, then <b>Add to Home Screen</b>.</p>}
              </section>
            ) : (
              <section className="home-next home-in" aria-label="Play against bots">
                {setup ? (
                  <div className="home-setup">
                    <div className="home-sec"><h2>Your match</h2><div className="seg" role="radiogroup" aria-label="Bot difficulty">
                      {(["easy", "normal", "hard"] as Difficulty[]).map((d) => (
                        <button key={d} type="button" role="radio" aria-checked={profile.difficulty === d} onClick={() => updateProfile({ ...profile, difficulty: d })}>{d}</button>
                      ))}
                    </div></div>
                    <div className="home-tiles" role="radiogroup" aria-label="Mode">
                      {(Object.keys(MODES) as Mode[]).filter((m) => !touch || m !== "practice").map((m) => (
                        <button key={m} type="button" role="radio" className="home-tile" aria-checked={profile.mode === m} onClick={() => updateProfile({ ...profile, mode: m })}>
                          <b>{MODES[m].name}</b><small>{MODES[m].blurb}</small>
                        </button>
                      ))}
                    </div>
                    <MapTiles value={profile.map} onPick={(id) => updateProfile({ ...profile, map: id })} />
                  </div>
                ) : (
                  <>
                    <p className="home-kicker">{mode.name}{profile.mode !== "practice" && ` · ${profile.difficulty} bots`}</p>
                    <h2 className="home-title">{mapLabel(profile.map)}</h2>
                    <p className="home-blurb">{mode.blurb}</p>
                  </>
                )}
                <div className="home-go">
                  <button type="button" className="home-play" onClick={play}><span>Play</span></button>
                  <button type="button" className="home-change" aria-expanded={setup} onClick={() => setSetup(!setup)}>{touch ? "Back" : setup ? "Done" : "Change match"}</button>
                </div>
              </section>
            )}

            {/* the other ways to play, one card each; the training comes first until it's finished */}
            {!touch && !setup && (
              <div className="home-cards">
                <Link className="home-pick home-duel home-in" href="/duel">
                  <Art heroes={["mama"]} />
                  <b>Beat me <span lang="bn">পাড়ার লড়াই</span></b>
                  <small>75 seconds in Dhaka, a funny video of your best kill, and a link that dares a friend</small>
                </Link>
                {/* online: a party with friends, peer to peer (one of you hosts) */}
                <section className="home-pick home-in" aria-label="Play online with friends">
                  <Art heroes={["news", "guard"]} />
                  <b>With friends</b>
                  <small>Three a side online, bots fill in</small>
                  <div className="home-online-row">
                    <button type="button" className="home-btn" onClick={() => router.push("/online?create=1")}>Create a party</button>
                    <input aria-label="Party code" placeholder="CODE" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} onKeyDown={(e) => e.key === "Enter" && code.length === 6 && join()} />
                    <button type="button" className="home-btn alt" disabled={code.length !== 6} onClick={join}>Join</button>
                  </div>
                </section>
                <button type="button" className={`home-pick home-train home-in${profile.trained ? " done" : ""}`}
                  onClick={() => { music.fadeOut(); goFull(); router.push(`/play?${new URLSearchParams({ mode: "practice", tutorial: "1", hero: profile.hero, map: "kiln" })}`); }}>
                  <Art heroes={["ammu"]} />
                  <b>{profile.trained ? "Training" : "New here? Start the training"}</b>
                  <small>{profile.trained ? "Replay the basics on the range" : `${STEPS.length} short steps: move, shoot, aim, abilities. About 3 minutes`}</small>
                </button>
              </div>
            )}
          </>
        )}

        {tab === "career" && (
          <div className="home-card home-in">
            <h2>Career</h2>
            <div className="home-stats">
              <span><b>{stats.matches}</b><small>matches</small></span>
              <span><b>{stats.wins}</b><small>wins</small></span>
              <span><b>{stats.losses}</b><small>losses</small></span>
              <span><b>{kd}</b><small>K/D</small></span>
              <span><b>{stats.kills ? Math.round((stats.headshots / stats.kills) * 100) : 0}%</b><small>HS kills</small></span>
              <span><b>{stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0}%</b><small>accuracy</small></span>
            </div>
            <div className="eyebrow" style={{ margin: "18px 0 6px" }}>Hero mastery</div>
            <MasteryList mastery={mastery} />
            <div className="eyebrow" style={{ margin: "18px 0 4px" }}>Recent matches</div>
            {history.length === 0 ? <p className="muted">None yet. 3v3 matches show here, saved in this browser; duels are not counted.</p> : (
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
