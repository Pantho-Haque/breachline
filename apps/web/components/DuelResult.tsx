"use client";
// The end of a "beat me" duel (docs/result-page.md): who scored what, one button for what comes next, the video of the best
// kill or one of five posters, and the link that dares a friend. The page shows all this; no sentence explains it.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { makeVideo, videoType } from "@/client/clip";
import type { HudState } from "@/client/game";
import { CAST, FACE } from "@/client/khocha";
import { POSTERS, drawPoster, type PosterId } from "@/client/poster";
import { clipFile, fileName, keepClip, saveFile } from "@/lib/clips";
import { PLACE, duelQuery, type Duel } from "@/lib/duel";
import { useLang } from "@/lib/lang";
import { pub } from "@/lib/pub";
import { load, save } from "@/lib/storage";
import { useParty } from "./PartyRoom";

const n = (x: number) => x.toLocaleString("en");
const I = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" aria-hidden="true" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const ICON = {
  again: "M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5", send: "M21 3L10 14M21 3l-7 18-4-7-7-4z", save: "M12 4v11M7 11l5 5 5-5M5 20h14", done: "M5 13l4 4L19 7", play: "M7 4l13 8-13 8z", pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1", game: "M7 8h10a4 4 0 0 1 4 4.500l-.6 3.500a2 2 0 0 1-3.600.700L15.500 15h-7l-1.300 1.700a2 2 0 0 1-3.600-.700L3 12.500A4 4 0 0 1 7 8zM8 10.500v3M6.500 12h3M16 12h.01", friends: "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500a6.500 6.500 0 0 1 3.500 5.500", home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", pin: "M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  sound: "M4 9h4l5-4v14l-5-4H4zM17 8.500a5 5 0 0 1 0 7", mute: "M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6",
};

export function DuelResult({ s, duel, name, hero, onAgain }: { s: HudState; duel: Duel; name: string; hero: string; onAgain: () => void }) {
  const router = useRouter(), { t } = useLang();
  const o = s.over!, score = o.duel ?? 0, rival = duel.rival, won = !!rival && score > rival.score, lost = !!rival && score < rival.score;
  const [best] = useState(() => load("best")[duel.difficulty] ?? 0); // before this match
  useEffect(() => { if (score > best) save("best", { ...load("best"), [duel.difficulty]: score }); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once
  const friends = useParty()?.members.length ?? 0; // a party may be waiting: go back to it, never open a second one
  const link = `${location.origin}/duel?${duelQuery({ ...duel, foe: undefined, test: undefined, rival: { name, hero, score } })}`; // same map and bots, now your score to beat
  const words = `${PLACE[duel.map][2]} আমি ${n(score)} করেছি। পারলে হারাও!`;

  // The posters: the one on show, and a small one of each to pick from, drawn one at a time so the video isn't held up.
  const [tab, setTab] = useState<"video" | "poster">("video"), [style, setStyle] = useState<PosterId>("news"), [drawn, setDrawn] = useState<PosterId | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null), thumbs = useRef<Partial<Record<PosterId, HTMLCanvasElement | null>>>({});
  const played = { duel, stats: { ...o, score }, name, hero, site: `টক্কর · ${location.host}/duel` };
  useEffect(() => {
    let live = true;
    void drawPoster(canvas.current!, style, played).then(() => { if (live) setDrawn(style); });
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

  // The video: made in real time, once for each character you pick; a finished one is kept on this device and comes back at
  // once. No kill, or a browser that can't: posters only.
  const [who, setWho] = useState(() => CAST[Math.floor(Math.random() * CAST.length)]!);
  const [made, setMade] = useState<Record<string, { blob: Blob; url: string }>>({}), done = useRef(made);
  const [looking, setLooking] = useState(true), [noFilm, setNoFilm] = useState(false); // is there a kill to show?
  const [part, setPart] = useState<number | null>(null), [left, setLeft] = useState<number | null>(null); // how much of it is made, and the seconds to go
  const [kept, setKept] = useState(false), [facts, setFacts] = useState("");
  useEffect(() => {
    if (done.current[who.id]) return;
    let stop = false, t0 = performance.now();
    const none = () => { setNoFilm(true); setTab("poster"); };
    void (async () => {
      const film = await Promise.race([o.film?.finish(), new Promise<null>((end) => setTimeout(end, 5000, null))]); // a stuck encoder: the poster
      if (stop) return;
      setLooking(false);
      if (!film || !videoType()) return none();
      setPart(0); t0 = performance.now();
      const b = await makeVideo(film, { name, score, who, site: `টক্কর · ${location.host}` }, (p) => { if (!stop) { setPart(p); if (p > 0.04) setLeft(Math.max(1, Math.ceil(((performance.now() - t0) / 1000) * (1 / p - 1)))); } }, () => stop).catch(() => null);
      if (stop) return;
      setPart(null); setLeft(null);
      if (!b) return none();
      done.current = { ...done.current, [who.id]: { blob: b, url: URL.createObjectURL(b) } };
      setMade(done.current);
      if (duel.test && o.film) { // test mode: what this phone can do
        const { on, off } = o.film.stats, fps = (x: typeof on) => (x.secs ? (x.frames / x.secs).toFixed(0) : "?");
        setFacts(`TEST · filming ${fps(on)} fps, not filming ${fps(off)} fps · ${b.type}, ${(b.size / 1e6).toFixed(1)} MB, made in ${((performance.now() - t0) / 1000).toFixed(0)} s · share sheet takes it: ${navigator.canShare?.({ files: [clipFile(b, name)] }) ? "yes" : "no"} · ${navigator.userAgent}`);
      }
      if (await keepClip(b, name, score)) setKept(true);
    })();
    return () => { stop = true; setPart(null); setLeft(null); };
  }, [who]); // eslint-disable-line react-hooks/exhaustive-deps -- as above
  useEffect(() => () => { for (const v of Object.values(done.current)) URL.revokeObjectURL(v.url); done.current = {}; }, []);
  const clip = made[who.id], making = !noFilm && !clip && (looking || part !== null);

  const vid = useRef<HTMLVideoElement>(null), [playing, setPlaying] = useState(false), [muted, setMuted] = useState(() => !load("settings").menuSound);
  const play = () => { const v = vid.current; if (v) { if (v.paused) void v.play().catch(() => {}); else v.pause(); } };
  useEffect(() => { // at once, with sound: you have been tapping, so browsers allow it; one that still says no gets it muted
    const v = vid.current;
    if (!v || !clip || tab !== "video") return;
    v.muted = muted;
    v.play().catch(() => { v.muted = true; setMuted(true); v.play().catch(() => { /* the play button is there */ }); });
  }, [clip, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keeping, sending and copying. Each button shows its own tick; `stuck` is only for a browser that refuses.
  const [saved, setSaved] = useState<Record<string, boolean>>({}), [copied, setCopied] = useState(false), [sent, setSent] = useState(false), [stuck, setStuck] = useState<"link" | "file" | null>(null);
  const thing = tab === "video" ? who.id : style, canSend = tab === "video" ? !!clip : drawn === style;
  const file = async () => tab === "video" ? (clip ? clipFile(clip.blob, name) : null)
    : new Promise<File | null>((done) => canvas.current!.toBlob((b) => done(b && new File([b], `${fileName(name)}.jpg`, { type: "image/jpeg" })), "image/jpeg", 0.9));
  const saveIt = async () => {
    const f = await file();
    if (!f) return;
    saveFile(f); setSaved((x) => ({ ...x, [thing]: true }));
    if (/FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|; wv\)/i.test(navigator.userAgent)) setStuck("file"); // these apps' own browsers may block it
  };
  const copy = async () => { try { await navigator.clipboard.writeText(`${words} ${link}`); setCopied(true); setTimeout(() => setCopied(false), 4000); } catch { setStuck("link"); } };
  const send = async () => {
    const f = await file(), data = { text: `${words} ${link}`, ...(f ? { files: [f] } : {}) };
    if (navigator.canShare?.(data)) {
      try { await navigator.share(data); setSent(true); return; } catch (e) { if ((e as Error).name === "AbortError") return; } // closed the share sheet
    }
    await saveIt(); await copy(); setSent(true); // no share sheet here: both halves, and both show their tick
  };

  // Leaving while the video is being made waits for it, then goes on by itself.
  const [go, setGo] = useState<{ run: () => void } | null>(null);
  const leave = (run: () => void) => () => (making ? setGo({ run }) : run());
  const away = (to: string) => () => router.push(to);
  useEffect(() => { if (go && (clip || noFilm)) go.run(); }, [go, clip, noFilm]);

  const top = Math.max(score, rival?.score ?? 0, 1);
  const rows = [{ who: name, hero, score, me: true }, ...(rival ? [{ who: rival.name, hero: rival.hero, score: rival.score, me: false }] : [])].sort((a, b) => b.score - a.score || (a.me ? -1 : 1));
  const sendTo = rival ? t(`${rival.name}-কে পাঠাও`, `Send to ${rival.name}`) : t("বন্ধুকে পাঠাও", "Send to a friend");
  const Send = (
    <button type="button" className={`rs-btn rs-send${lost ? "" : " main"}`} disabled={!canSend} onClick={send}>
      {!canSend && <i className="rs-fill" style={{ transform: `scaleX(${part ?? 0})` }} />}
      <I d={sent ? ICON.done : ICON.send} /><span>{sendTo}</span>
      <em aria-hidden="true">{tab === "video" ? <I d={ICON.play} fill /> : <I d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4" />}<b>+</b><I d={ICON.game} /></em>
    </button>
  );
  const Again = <button type="button" className={`rs-btn${lost ? " main" : ""}`} onClick={leave(onAgain)}><I d={ICON.again} /><span>{lost ? t("আবার চেষ্টা করো", "Try again") : t("আবার খেলো", "Play again")}</span></button>;
  return createPortal(
    <main className="rs" onClick={(e) => e.stopPropagation()} data-end={won ? "won" : lost ? "lost" : rival ? "level" : "solo"}>
      <div className="rs-bg" style={{ backgroundImage: `url(${pub(`/ui/scenes/${duel.map}.webp`)})` }} aria-hidden="true" />
      <section className="rs-score" aria-label={t("ফল", "Result")}>
        <h1>{won ? t("জিতেছ!", "You won!") : lost ? t("হেরে গেছ", "You lost") : rival ? t("সমান সমান", "Level") : t(`${n(score)} পয়েন্ট`, `${n(score)} points`)}
          {rival && score !== rival.score && <small>{won ? "+" : "−"}{n(Math.abs(score - rival.score))}</small>}{!rival && score > 0 && score > best && best > 0 && <small>{t("নতুন সেরা", "New best")}</small>}</h1>
        <ol>
          {rows.map((r, i) => (
            <li key={r.me ? "me" : "foe"} className={`${r.me ? "me" : ""}${i === 0 && rival && score !== rival.score ? " first" : ""}`}>
              <img src={pub(`/portraits/${r.hero}-bust.webp`)} alt="" />
              <span><b translate="no">{r.who}</b>{r.me && <small>{t("তুমি", "You")}</small>}</span>
              <strong>{n(r.score)}</strong>
              <i style={{ ["--w" as string]: r.score / top }} />
            </li>
          ))}
          {!rival && <li className="empty"><img src={pub("/portraits/mama-bust.webp")} alt="" /><span><b>{t("তোমার বন্ধু", "Your friend")}</b></span><strong>?</strong><i style={{ ["--w" as string]: 0 }} /></li>}
        </ol>
        <p className="rs-why"><span><b>{o.kills}</b> {t("কিল", o.kills === 1 ? "kill" : "kills")}</span><span><b>{o.headshots}</b> {t("হেডশট", o.headshots === 1 ? "headshot" : "headshots")}</span><span><b>{o.deaths}</b> {t("ডেথ", o.deaths === 1 ? "death" : "deaths")}</span></p>
      </section>

      <section className="rs-media" aria-label={t("ভিডিও", "Video")}>
        <div className="rs-shot"><div className="rs-frame">
          <canvas ref={canvas} className={`rs-poster${drawn === style ? " on" : ""}`} hidden={tab !== "poster"} width={1080} height={1350} role="img" aria-label={`Poster: ${POSTERS.find((p) => p.id === style)!.name}`} />
          {tab === "poster" ? null
            : clip ? <video ref={vid} key={clip.url} src={clip.url} playsInline loop onClick={play} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
            : (
              <div className="rs-making" role="progressbar" aria-label={t("ভিডিও তৈরি হচ্ছে", "Making your video")} aria-valuenow={Math.round((part ?? 0) * 100)} style={{ background: who.look[0] }}>
                <img src={pub(`/portraits/${FACE[who.id]}-card.webp`)} alt="" />
                <div style={{ ["--p" as string]: part ?? 0 }}><b>{left ?? "…"}</b>{left !== null && <small>{t("সেকেন্ড", "sec")}</small>}</div>
              </div>
            )}
          {tab === "video" && clip && <>
            {!playing && <button type="button" className="rs-play" aria-label={t("চালাও", "Play")} onClick={play}><I d={ICON.play} fill /></button>}
            {kept && <span className="rs-kept" key={who.id} role="status"><I d={ICON.done} />{t("রেকর্ডে রেখে দিলাম", "Kept in Career")}</span>}
          </>}
        </div>
        <div className="rs-tools">
          {tab === "video" && <button type="button" className="rs-sound" disabled={!clip} aria-label={muted ? t("সাউন্ড চালু", "Sound on") : t("সাউন্ড বন্ধ", "Sound off")} onClick={() => { if (vid.current) vid.current.muted = !muted; setMuted(!muted); }}><I d={muted ? ICON.mute : ICON.sound} /></button>}
          <button type="button" className={`rs-save${saved[thing] ? " ok" : ""}`} disabled={!canSend} onClick={saveIt}><I d={saved[thing] ? ICON.done : ICON.save} /><span>{saved[thing] ? t("সেভ হয়েছে", "Saved") : t("সেভ করো", "Save")}</span></button>
        </div></div>
        <div className="rs-pick">
          {!noFilm && <div className="rs-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "video"} onClick={() => setTab("video")}>{t("ভিডিও", "Video")}</button>
            <button type="button" role="tab" aria-selected={tab === "poster"} onClick={() => setTab("poster")}>{t("ছবি", "Picture")}</button>
          </div>}
          <div className="rs-strip" role="radiogroup">
            {tab === "video" ? CAST.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={c === who} aria-label={c.name} title={c.name} onClick={() => { setWho(c); setTab("video"); }}>
                <img src={pub(`/portraits/${FACE[c.id]}-bust.webp`)} alt="" />
                {made[c.id] ? <i className="ok"><I d={ICON.play} fill /></i> : c === who && part !== null ? <i className="ring" style={{ ["--p" as string]: part }} /> : null}
              </button>
            )) : null}
            {POSTERS.map((p) => (
              <button key={p.id} type="button" role="radio" className="tall" hidden={tab !== "poster"} aria-checked={style === p.id} aria-label={p.name} title={p.name} onClick={() => setStyle(p.id)}>
                <canvas ref={(c) => { thumbs.current[p.id] = c; }} width={160} height={200} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="rs-do" aria-label={t("এবার কী", "Next")}>
        {lost ? <>{Again}{Send}</> : <>{Send}{Again}</>}
        <button type="button" className={`rs-link${copied ? " ok" : ""}`} onClick={copy}>
          <I d={ICON.game} /><span><b>{copied ? t("কপি হয়েছে", "Copied") : t("শুধু খেলার লিংক", "Just the game link")}</b><small dir="ltr" translate="no">{link.replace(/^https?:\/\//, "")}</small></span><I d={copied ? ICON.done : ICON.copy} />
        </button>
        {stuck && <p className="rs-note" role="alert">{stuck === "link" ? <span translate="no">{link}</span> : t("সেভ হয়নি? লিংকটা Chrome বা Safari-তে খুলে দেখো।", "Nothing saved? Open the link in Chrome or Safari.")}</p>}
        {facts && <p className="rs-note duel-facts" translate="no">{facts}</p>}
        <nav>
          <button type="button" onClick={leave(away(friends ? "/online" : "/online?create=1"))}><I d={ICON.friends} />{t("একসাথে খেলো", "Together")}{friends > 0 && <b>{friends}</b>}</button>
          <button type="button" onClick={leave(away("/duel"))}><I d={ICON.pin} />{t("অন্য এলাকা", "Other place")}</button>
          <button type="button" onClick={leave(away("/"))}><I d={ICON.home} />{t("মেনু", "Menu")}</button>
        </nav>
      </section>

      {go && (
        <div className="rs-wait" role="dialog" aria-modal="true" aria-label={t("ভিডিও প্রায় রেডি", "Finishing your video")}>
          <div>
            <div className="rs-dial" style={{ ["--p" as string]: part ?? 0 }}><img src={pub(`/portraits/${FACE[who.id]}-bust.webp`)} alt="" /></div>
            <h2>{t("ভিডিও প্রায় রেডি", "Finishing your video")}{left !== null && <b> {left}</b>}</h2>
            <button type="button" className="rs-btn" onClick={() => setGo(null)}>{t("এখানেই থাকি", "Stay here")}</button>
            <button type="button" className="rs-skip" onClick={go.run}>{t("ভিডিও ছাড়াই যাও", "Go without the video")}</button>
          </div>
        </div>
      )}
    </main>
  , document.body);
}
