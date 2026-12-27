"use client";
// The end of a "beat me" duel: the score, the video of its best kill or one of five posters, the link that dares a
// friend, and a live party for right now (PartyRoom.tsx). A wide screen shows it all; a small one has a tab for each way.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { HudState } from "@/client/game";
import { makeVideo, videoType } from "@/client/clip";
import { CAST, FACE } from "@/client/khocha";
import { POSTERS, drawPoster, type PosterId } from "@/client/poster";
import { load, save } from "@/lib/storage";
import { pub } from "@/lib/pub";
import { PLACE, duelQuery, filmTitle, type Duel } from "@/lib/duel";
import { PartyRoom, useParty } from "./PartyRoom";
import "./panels.css";
import "./duel.css";

const n = (x: number) => x.toLocaleString("en");

export function DuelResult({ s, duel, name, hero, onAgain }: { s: HudState; duel: Duel; name: string; hero: string; onAgain: () => void }) {
  const o = s.over!, score = o.duel ?? 0, rival = duel.rival;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [best] = useState(() => load("best")[duel.difficulty] ?? 0); // before this match
  useEffect(() => { if (score > best) save("best", { ...load("best"), [duel.difficulty]: score }); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once
  const [drawn, setDrawn] = useState(false);
  const [note, setNote] = useState("");
  const party = useParty(), friends = party?.members.length ?? 0;
  const [tab, setTab] = useState<"dare" | "live">(friends ? "live" : "dare"); // back from another duel while the party waits
  const link = `${location.origin}/duel?${duelQuery({ ...duel, foe: undefined, test: undefined, rival: { name, hero, score } })}`; // same map and bots, now your score to beat
  const words = `${PLACE[duel.map][2]} আমার স্কোর ${n(score)}। পারলে হারাও!`;
  const film = filmTitle(duel.map, { ...o, score }, rival);
  // The posters: the one on show, and a small one of each to pick from, drawn one at a time so the video isn't held up.
  const [style, setStyle] = useState<PosterId>("news");
  const [wantVideo, setWantVideo] = useState(true);
  const thumbs = useRef<Partial<Record<PosterId, HTMLCanvasElement | null>>>({});
  const played = { duel, stats: { ...o, score }, name, hero, site: `টক্কর · ${location.host}/duel` };
  useEffect(() => {
    let live = true;
    void drawPoster(canvas.current!, style, played).then(() => { if (live) setDrawn(true); });
    return () => { live = false; };
  }, [style]); // eslint-disable-line react-hooks/exhaustive-deps -- the match is over: nothing else here changes any more
  useEffect(() => {
    let live = true;
    void (async () => {
      const big = document.createElement("canvas");
      for (const { id } of POSTERS) {
        await drawPoster(big, id, played);
        if (!live) return;
        const g = thumbs.current[id]?.getContext("2d");
        if (g) { g.imageSmoothingQuality = "high"; g.drawImage(big, 0, 0, 160, 200); }
        await new Promise((done) => setTimeout(done, 60));
      }
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- as above

  // The video: made again for each character you pick, in real time. No kill, or a browser that can't: the poster stays.
  const [who, setWho] = useState(() => CAST[Math.floor(Math.random() * CAST.length)]!);
  const [filmed, setFilmed] = useState(false); // there is a kill to show
  const [looking, setLooking] = useState(true); // not known yet: sharing now would send the poster in place of the video
  const [part, setPart] = useState<number | null>(null); // how much of it is made; null: not making one
  const [video, setVideo] = useState<{ file: File; url: string; secs: number } | null>(null);
  const [facts, setFacts] = useState("");
  useEffect(() => {
    let stop = false, url = "";
    const t0 = performance.now();
    void (async () => {
      const clip = await Promise.race([o.film?.finish(), new Promise<null>((done) => setTimeout(done, 5000, null))]); // a stuck encoder: the poster
      if (!stop) setLooking(false);
      if (stop || !clip || !videoType()) return;
      setFilmed(true);
      setPart(0);
      const b = await makeVideo(clip, { name, score, who, site: `টক্কর · ${location.host}` }, (p) => { if (!stop) setPart(p); }, () => stop).catch(() => null);
      if (stop) return;
      setPart(null);
      if (!b) return;
      url = URL.createObjectURL(b);
      setVideo({ file: new File([b], `tokkor-${who.id}.${b.type.includes("mp4") ? "mp4" : "webm"}`, { type: b.type }), url, secs: (performance.now() - t0) / 1000 });
    })();
    return () => { stop = true; setVideo(null); if (url) URL.revokeObjectURL(url); };
  }, [who]); // eslint-disable-line react-hooks/exhaustive-deps -- as above
  useEffect(() => { // test mode: what this phone can do
    if (!duel.test) return;
    const { on, off } = o.film!.stats, fps = (x: typeof on) => (x.secs ? (x.frames / x.secs).toFixed(0) : "?");
    setFacts(`TEST · filming ${fps(on)} fps, not filming ${fps(off)} fps · ${video ? `${video.file.type}, ${(video.file.size / 1e6).toFixed(1)} MB, made in ${video.secs.toFixed(0)} s · share sheet takes it: ${navigator.canShare?.({ files: [video.file] }) ? "yes" : "no"}` : `no video (type: ${videoType() ?? "none"}, encoder: ${"VideoEncoder" in window ? "yes" : "no"})`} · ${navigator.userAgent}`);
  }, [video]); // eslint-disable-line react-hooks/exhaustive-deps

  const onVideo = wantVideo && filmed, making = onVideo && part !== null, clip = onVideo ? video : null; // what is on show: the video, or the poster (also while the video is made)
  const file = async () => clip?.file ?? poster();
  const poster = () => new Promise<File | null>((r) => canvas.current!.toBlob((b) => r(b && new File([b], "tokkor-poster.jpg", { type: "image/jpeg" })), "image/jpeg", 0.9));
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
    if (!f) return setNote("It couldn't be saved.");
    const a = document.createElement("a"), url = URL.createObjectURL(f);
    a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
    if (/FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|; wv\)/i.test(navigator.userAgent)) setNote("Nothing saved? This app's browser may block it. Open the link in Chrome or Safari and play there.");
  };
  const face = (id: string) => <img src={pub(`/portraits/${FACE[id]}-bust.webp`)} alt="" draggable={false} />;
  return (
    <div className="pn-ms-layer" onClick={(e) => e.stopPropagation()}>
      <div className="pn duel-over pn-fadein">
        <div className="duel-show">
          <div className="duel-pick" role="radiogroup" aria-label="What to share">
            {filmed && <button type="button" role="radio" className="duel-film" aria-checked={onVideo} aria-label="Video" title="Video" style={{ background: who.look[0] }} onClick={() => setWantVideo(true)}>{face(who.id)}<b aria-hidden="true">▶</b></button>}
            {POSTERS.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={!onVideo && style === p.id} aria-label={p.name} title={p.name} onClick={() => { setStyle(p.id); setWantVideo(false); }}>
                <canvas ref={(c) => { thumbs.current[p.id] = c; }} width={160} height={200} aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="duel-media">
            {clip && <Player key={clip.url} src={clip.url} />}
            <canvas ref={canvas} className={`duel-poster${drawn ? " on" : ""}`} hidden={!!clip} width={1080} height={1350} role="img" aria-label={`Poster: ${POSTERS.find((p) => p.id === style)!.name}`} />
          </div>
        </div>
        <div className="duel-side" data-tab={tab}>
          <header className="duel-head">
            <div className="duel-where">{s.mapName} · 75-second duel</div>
            <h2 lang={rival ? "en" : "bn"}>{!rival ? film : score > rival.score ? `You beat ${rival.name}` : score === rival.score ? `Level with ${rival.name}` : `${rival.name} is still ahead`}</h2>
            <div className="duel-score"><b>{n(score)}</b><span>{rival ? `${rival.name}: ${n(rival.score)}` : "points"}</span>{score > best && best > 0 ? <em>New best!</em> : best > 0 && <span>Best: {n(best)}</span>}</div>
            <ul className="duel-sum">
              {([[o.kills, "kill", 100], [o.headshots, "headshot", 25], [o.deaths, "death", -25]] as const).map(([k, what, each]) => (
                <li key={what}><b>{k}</b> {what}{k === 1 ? "" : "s"}<i>{k * each > 0 ? "+" : k * each < 0 ? "−" : ""}{Math.abs(k * each)}</i></li>
              ))}
            </ul>
          </header>
          <div className="duel-tabs" role="tablist" aria-label="Play with a friend">
            <button type="button" role="tab" aria-selected={tab === "dare"} onClick={() => setTab("dare")}>Dare a friend</button>
            <button type="button" role="tab" aria-selected={tab === "live"} onClick={() => setTab("live")}>Play live{friends > 0 && <i>{friends}/6</i>}</button>
          </div>
          <section className="duel-dare" aria-label="Dare a friend">
            {onVideo && <div className="duel-cast" role="radiogroup" aria-label="Who does the talking">
              {CAST.map((c) => <button key={c.id} type="button" role="radio" aria-checked={c === who} style={{ ["--c" as string]: c.look[0] }} onClick={() => setWho(c)}>{face(c.id)}<span lang="bn">{c.name}</span></button>)}
            </div>}
            {onVideo && <p className="duel-making" role="status">{part !== null ? <>Making your video… {Math.floor(part * 100)}%<i style={{ transform: `scaleX(${part})` }} /></> : "Pick who teases your friend. Each has their own voice."}</p>}
            <button type="button" className="pn-btn primary" autoFocus onClick={share} disabled={!drawn || looking || making}>Challenge a friend</button>
            <div className="pn-row2">
              <button type="button" className="pn-btn" onClick={copy}>Copy link</button>
              <button type="button" className="pn-btn" onClick={saveIt} disabled={!drawn || looking || making}>{clip || making ? "Save video" : "Save poster"}</button>
            </div>
            {facts && <p className="duel-facts">{facts}</p>}
            <p className="duel-note" role="status">{note}</p>
          </section>
          <section className="duel-live" aria-label="Play live">
            <h3>{friends ? "Your party" : "Play live together"}</h3>
            <PartyRoom compact map={duel.map} />
          </section>
          <nav className="duel-foot" aria-label="What next">
            <button type="button" className="pn-btn" onClick={onAgain}>Try again</button>
            <Link href="/duel">New duel</Link>
            <Link href="/">Menu</Link>
          </nav>
        </div>
      </div>
    </div>
  );
}

/** The video, with its controls under it: over it they would cover the words. Plays at once, with sound where the browser allows it. */
function Player({ src }: { src: string }) {
  const v = useRef<HTMLVideoElement>(null), bar = useRef<HTMLElement>(null);
  const [going, setGoing] = useState(false), [muted, setMuted] = useState(false);
  useEffect(() => {
    const e = v.current!;
    e.muted = !load("settings").menuSound; // you have been tapping, so browsers allow sound; one that still says no gets it muted
    e.play().catch(() => { e.muted = true; e.play().catch(() => { /* the play button is there */ }); });
  }, []);
  const toggle = () => { const e = v.current!; if (e.paused) void e.play().catch(() => {}); else e.pause(); };
  return (
    <>
      <video ref={v} src={src} playsInline onClick={toggle} onPlay={() => setGoing(true)} onPause={() => setGoing(false)} onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        onTimeUpdate={(e) => { const { currentTime: t, duration: d } = e.currentTarget; if (bar.current) bar.current.style.transform = `scaleX(${d > 0 && d < Infinity ? Math.min(1, t / d) : 0})`; }} />
      <div className="duel-play">
        <button type="button" aria-label={going ? "Pause" : "Play"} onClick={toggle}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={going ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M7 4l13 8-13 8z"} /></svg></button>
        <span><i ref={bar} /></span>
        <button type="button" aria-label={muted ? "Sound on" : "Sound off"} onClick={() => { const e = v.current!; e.muted = !e.muted; }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-5v16l-5-5H3z" /><path d={muted ? "M16 9l5 6M21 9l-5 6" : "M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>
      </div>
    </>
  );
}
