"use client";
// Dev-only: the proposed end of a duel (docs/result-page.md). It lies over the shipping one (components/DuelResult.tsx),
// which keeps running underneath and still films the video and draws the posters: its props say who scored what, and its
// buttons are pressed for it. When this ships it replaces that component and this bridge goes.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { CAST, FACE } from "@/client/khocha";
import type { HudState } from "@/client/game";
import { useParty } from "@/components/PartyRoom";
import { PLACE, duelQuery, type Duel } from "@/lib/duel";
import { pub } from "@/lib/pub";
import { load } from "@/lib/storage";
import { clipFile, fileName, keepClip, saveFile } from "./clips";
import { getLang } from "./layer";

interface Props { s: HudState; duel: Duel; name: string; hero: string; onAgain: () => void }
const n = (x: number) => x.toLocaleString("en");
const I = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" aria-hidden="true" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const ICON = {
  again: "M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5", send: "M21 3L10 14M21 3l-7 18-4-7-7-4z", save: "M12 4v11M7 11l5 5 5-5M5 20h14", done: "M5 13l4 4L19 7", play: "M7 4l13 8-13 8z", pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1", game: "M7 8h10a4 4 0 0 1 4 4.500l-.6 3.500a2 2 0 0 1-3.600.700L15.500 15h-7l-1.300 1.700a2 2 0 0 1-3.600-.700L3 12.500A4 4 0 0 1 7 8zM8 10.500v3M6.500 12h3M16 12h.01", friends: "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500a6.500 6.500 0 0 1 3.500 5.500", home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", pin: "M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  sound: "M4 9h4l5-4v14l-5-4H4zM17 8.500a5 5 0 0 1 0 7", mute: "M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6",
};

/** What the running component is doing, read off its page. */
interface Shop { part: number | null; src: string | null; filmed: boolean; ready: boolean }
function look(o: Element): Shop {
  const bar = o.querySelector<HTMLElement>(".duel-making i"), main = o.querySelector<HTMLButtonElement>(".duel-dare .pn-btn.primary");
  return { part: bar ? Number(/scaleX\(([\d.]+)/.exec(bar.style.transform)?.[1] ?? 0) : null, src: o.querySelector<HTMLVideoElement>(".duel-media video")?.src ?? null, filmed: !!o.querySelector(".duel-film"), ready: !!main && !main.disabled };
}

function Result({ old, p }: { old: Element; p: Props }) {
  const { duel, name, hero } = p, o = p.s.over!, score = o.duel ?? 0, rival = duel.rival, bn = getLang() === "bn", t = (b: string, e: string) => (bn ? b : e);
  const won = !!rival && score > rival.score, lost = !!rival && score < rival.score;
  const [shop, setShop] = useState<Shop>(() => look(old));
  const [who, setWho] = useState<string>(() => CAST[Math.max(0, [...old.querySelectorAll(".duel-cast button")].findIndex((b) => b.getAttribute("aria-checked") === "true"))]!.id);
  const [made, setMade] = useState<Record<string, { url: string; blob: Blob }>>({}); // finished ones: going back to a character is instant
  const [kept, setKept] = useState(false), [saved, setSaved] = useState<Record<string, boolean>>({}), [copied, setCopied] = useState(false), [sent, setSent] = useState(false);
  const [tab, setTab] = useState<"video" | "poster">("video"), [poster, setPoster] = useState(0), [pics, setPics] = useState<string[]>([]);
  const [left, setLeft] = useState<number | null>(null); // seconds until the video is done
  const [go, setGo] = useState<{ run: () => void } | null>(null); // wants to leave while the video is being made
  const [playing, setPlaying] = useState(false), [muted, setMuted] = useState(() => !load("settings").menuSound);
  const vid = useRef<HTMLVideoElement>(null), began = useRef(0), busy = useRef<string | null>(null), had = useRef<string | null>(null);
  const friends = useParty()?.members.length ?? 0; // a party may be waiting: go back to it, never open a second one
  const clip = made[who], making = !clip && (shop.part !== null || !shop.ready);
  const noFilm = shop.ready && !shop.filmed; // no kill, or a browser that can't film: posters only

  useEffect(() => {
    const id = setInterval(() => {
      const now = look(old);
      setShop((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now));
      if (now.part !== null) {
        if (!began.current) began.current = performance.now();
        const gone = (performance.now() - began.current) / 1000;
        if (now.part > 0.04) setLeft(Math.max(1, Math.ceil(gone / now.part - gone)));
      } else { began.current = 0; setLeft(null); }
      const cast = [...old.querySelectorAll<HTMLButtonElement>(".duel-cast button")], on = cast.findIndex((b) => b.getAttribute("aria-checked") === "true");
      const v = old.querySelector<HTMLVideoElement>(".duel-media video");
      if (v) { v.muted = true; if (!v.paused) v.pause(); } // only the one you see may talk
      if (on >= 0 && busy.current === null) setWho(CAST[on]!.id); // the character it drew by lot
      if (now.src && now.src !== had.current && on >= 0) {
        had.current = now.src;
        const id = CAST[on]!.id;
        void fetch(now.src).then((r) => r.blob()).then(async (blob) => { setMade((m) => ({ ...m, [id]: { url: URL.createObjectURL(blob), blob } })); if (await keepClip(blob, name, score)) setKept(true); });
      }
    }, 150);
    return () => clearInterval(id);
  }, [old, score, name]);
  useEffect(() => { // small pictures of the posters, once they are drawn
    const id = setTimeout(() => setPics([...old.querySelectorAll<HTMLCanvasElement>(".duel-pick canvas")].map((c) => c.toDataURL("image/jpeg", 0.8))), 1800);
    return () => clearTimeout(id);
  }, [old]);
  useEffect(() => { if (noFilm) setTab("poster"); }, [noFilm]);
  useEffect(() => { if (clip && go) go.run(); }, [clip, go]); // it is done and kept: off you go

  const choose = (id: string) => {
    busy.current = id; setWho(id); setTab("video");
    if (!made[id]) { began.current = 0; setLeft(null); had.current = old.querySelector<HTMLVideoElement>(".duel-media video")?.src ?? had.current; old.querySelectorAll<HTMLButtonElement>(".duel-cast button")[CAST.findIndex((c) => c.id === id)]?.click(); }
  };
  const [big, setBig] = useState<string | null>(null);
  const showPoster = (i: number) => {
    setPoster(i); setTab("poster"); setBig(null);
    old.querySelectorAll<HTMLButtonElement>(".duel-pick button:not(.duel-film)")[i]?.click();
    setTimeout(() => setBig(old.querySelector<HTMLCanvasElement>(".duel-poster")?.toDataURL("image/jpeg", 0.9) ?? null), 700);
  };
  useEffect(() => { if (tab === "poster" && !big) showPoster(poster); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = `${location.origin}/duel?${duelQuery({ ...duel, foe: undefined, test: undefined, rival: { name, hero, score } })}`;
  const words = `${PLACE[duel.map][2]} আমার স্কোর ${n(score)}। পারলে হারাও!`;
  const file = async () => (tab === "video" ? clip && clipFile(clip.blob, name) : big && new File([await (await fetch(big)).blob()], `${fileName(name)}.jpg`, { type: "image/jpeg" })) || null;
  const thing = tab === "video" ? who : `poster-${poster}`;
  const save = async () => { const f = await file(); if (f) { saveFile(f); setSaved((x) => ({ ...x, [thing]: true })); } };
  const copy = async () => { try { await navigator.clipboard.writeText(`${words} ${link}`); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* the link is on the page to select */ } };
  const send = async () => {
    const f = await file(), data = { text: `${words} ${link}`, ...(f ? { files: [f] } : {}) };
    if (navigator.canShare?.(data)) { try { await navigator.share(data); setSent(true); } catch { /* closed the share sheet */ } return; }
    await save(); await copy(); setSent(true); // no share sheet here: both halves, and both show their tick
  };
  const again = () => p.onAgain(), away = (to: string) => () => (window as unknown as { next: { router: { push(u: string): void } } }).next.router.push(to);
  const leave = (run: () => void) => () => (making && tab === "video" && !noFilm ? setGo({ run }) : run());
  const play = () => { const v = vid.current; if (v) { if (v.paused) void v.play(); else v.pause(); } };
  useEffect(() => { const v = vid.current; if (v && clip && tab === "video") { v.muted = muted; v.play().catch(() => { v.muted = true; setMuted(true); void v.play().catch(() => {}); }); } }, [clip, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const best = load("best")[duel.difficulty] ?? 0, top = Math.max(score, rival?.score ?? 0, 1);
  const rows = [{ who: name, hero, score, me: true }, ...(rival ? [{ who: rival.name, hero: rival.hero, score: rival.score, me: false }] : [])].sort((a, b) => b.score - a.score || (a.me ? -1 : 1));
  const canSend = tab === "poster" ? !!big : !!clip, sendTo = rival ? t(`${rival.name}-কে পাঠাও`, `Send to ${rival.name}`) : t("বন্ধুকে পাঠাও", "Send to a friend");
  const Send = (
    <button type="button" className={`rs-btn rs-send${lost ? "" : " main"}`} disabled={!canSend} onClick={send}>
      {!canSend && <i className="rs-fill" style={{ transform: `scaleX(${shop.part ?? 0})` }} />}
      <I d={sent ? ICON.done : ICON.send} /><span>{sendTo}</span>
      <em aria-hidden="true">{tab === "video" ? <I d={ICON.play} fill /> : <I d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4" />}<b>+</b><I d={ICON.game} /></em>
    </button>
  );
  const Again = <button type="button" className={`rs-btn${lost ? " main" : ""}`} onClick={leave(again)}><I d={ICON.again} /><span>{lost ? t("আবার চেষ্টা", "Try again") : t("আবার খেলো", "Play again")}</span></button>;
  return (
    <main className="rs" data-end={won ? "won" : lost ? "lost" : rival ? "level" : "solo"}>
      <div className="rs-bg" style={{ backgroundImage: `url(${pub(`/ui/scenes/${duel.map}.webp`)})` }} aria-hidden="true" />
      <section className="rs-score" aria-label={t("ফল", "Result")}>
        <h1>{won ? t("জিতেছ!", "You won!") : lost ? t("হেরে গেছ", "You lost") : rival ? t("সমান সমান", "Level") : t(`${n(score)} পয়েন্ট`, `${n(score)} points`)}
          {rival && score !== rival.score && <small>{won ? "+" : "−"}{n(Math.abs(score - rival.score))}</small>}{!rival && score > 0 && score >= best && <small>{t("নতুন সেরা", "New best")}</small>}</h1>
        <ol>
          {rows.map((r, i) => (
            <li key={r.me ? "me" : "foe"} className={`${r.me ? "me" : ""}${i === 0 && rival && score !== rival.score ? " first" : ""}`}>
              <img src={pub(`/portraits/${r.hero}-bust.webp`)} alt="" />
              <span><b>{r.who}</b>{r.me && <small>{t("তুমি", "You")}</small>}</span>
              <strong>{n(r.score)}</strong>
              <i style={{ ["--w" as string]: r.score / top }} />
            </li>
          ))}
          {!rival && <li className="empty"><img src={pub("/portraits/mama-bust.webp")} alt="" /><span><b>{t("তোমার বন্ধু", "Your friend")}</b></span><strong>?</strong><i style={{ ["--w" as string]: 0 }} /></li>}
        </ol>
        <p className="rs-why"><span><b>{o.kills}</b> {t("কিল", o.kills === 1 ? "kill" : "kills")}</span><span><b>{o.headshots}</b> {t("হেডশট", o.headshots === 1 ? "headshot" : "headshots")}</span><span><b>{o.deaths}</b> {t("মৃত্যু", o.deaths === 1 ? "death" : "deaths")}</span></p>
      </section>

      <section className="rs-media" aria-label={t("ভিডিও", "Video")}>
        <div className="rs-shot"><div className="rs-frame">
          {tab === "poster" ? big ? <img className="rs-poster" src={big} alt="" /> : pics[poster] && <img className="rs-poster soft" src={pics[poster]} alt="" />
            : clip ? <video ref={vid} key={clip.url} src={clip.url} playsInline loop onClick={play} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
            : (
              <div className="rs-making" role="progressbar" aria-label={t("ভিডিও তৈরি হচ্ছে", "Making your video")} aria-valuenow={Math.round((shop.part ?? 0) * 100)} style={{ background: CAST.find((c) => c.id === who)!.look[0] }}>
                <img src={pub(`/portraits/${FACE[who]}-card.webp`)} alt="" />
                <div style={{ ["--p" as string]: shop.part ?? 0 }}><b>{left ?? "…"}</b>{left !== null && <small>{t("সেকেন্ড", "sec")}</small>}</div>
              </div>
            )}
          {tab === "video" && clip && <>
            {!playing && <button type="button" className="rs-play" aria-label={t("চালাও", "Play")} onClick={play}><I d={ICON.play} fill /></button>}
            {kept && <span className="rs-kept" key={who} role="status"><I d={ICON.done} />{t("রেকর্ডে রাখা হলো", "Kept in Career")}</span>}
          </>}
        </div>
        <div className="rs-tools">
          {tab === "video" && <button type="button" className="rs-sound" disabled={!clip} aria-label={muted ? t("শব্দ চালু", "Sound on") : t("শব্দ বন্ধ", "Sound off")} onClick={() => { if (vid.current) vid.current.muted = !muted; setMuted(!muted); }}><I d={muted ? ICON.mute : ICON.sound} /></button>}
          <button type="button" className={`rs-save${saved[thing] ? " ok" : ""}`} disabled={!canSend} onClick={save}><I d={saved[thing] ? ICON.done : ICON.save} /><span>{saved[thing] ? t("সেভ", "Saved") : t("সেভ", "Save")}</span></button>
        </div></div>
        <div className="rs-pick">
          {!noFilm && <div className="rs-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "video"} onClick={() => setTab("video")}>{t("ভিডিও", "Video")}</button>
            <button type="button" role="tab" aria-selected={tab === "poster"} onClick={() => setTab("poster")}>{t("ছবি", "Picture")}</button>
          </div>}
          <div className="rs-strip" role="radiogroup">
            {tab === "video" ? CAST.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={c.id === who} aria-label={c.name} title={c.name} disabled={!shop.filmed} onClick={() => choose(c.id)}>
                <img src={pub(`/portraits/${FACE[c.id]}-bust.webp`)} alt="" />
                {made[c.id] ? <i className="ok"><I d={ICON.play} fill /></i> : c.id === who && shop.part !== null ? <i className="ring" style={{ ["--p" as string]: shop.part }} /> : null}
              </button>
            )) : pics.map((x, i) => <button key={i} type="button" role="radio" className="tall" aria-checked={i === poster} aria-label={`${t("ছবি", "Picture")} ${i + 1}`} onClick={() => showPoster(i)}><img src={x} alt="" /></button>)}
          </div>
        </div>
      </section>

      <section className="rs-do" aria-label={t("এরপর", "Next")}>
        {lost ? <>{Again}{Send}</> : <>{Send}{Again}</>}
        <button type="button" className={`rs-link${copied ? " ok" : ""}`} onClick={copy}>
          <I d={ICON.game} /><span><b>{copied ? t("কপি হয়েছে", "Copied") : t("শুধু খেলার লিংক", "Just the game link")}</b><small dir="ltr">{link.replace(/^https?:\/\//, "")}</small></span><I d={copied ? ICON.done : ICON.copy} />
        </button>
        <nav>
          <button type="button" onClick={leave(away(friends ? "/online" : "/online?create=1"))}><I d={ICON.friends} />{t("একসাথে", "Together")}{friends > 0 && <b>{friends}</b>}</button>
          <button type="button" onClick={leave(away("/dev/ui"))}><I d={ICON.pin} />{t("অন্য এলাকা", "Other place")}</button>
          <button type="button" onClick={leave(away("/dev/ui"))}><I d={ICON.home} />{t("মেনু", "Menu")}</button>
        </nav>
      </section>

      {go && (
        <div className="rs-wait" role="dialog" aria-modal="true" aria-label={t("ভিডিও শেষ হচ্ছে", "Finishing your video")}>
          <div>
            <div className="rs-dial" style={{ ["--p" as string]: shop.part ?? 0 }}><img src={pub(`/portraits/${FACE[who]}-bust.webp`)} alt="" /></div>
            <h2>{t("ভিডিও শেষ হচ্ছে", "Finishing your video")}{left !== null && <b> {left}</b>}</h2>
            <button type="button" className="rs-btn" onClick={() => setGo(null)}>{t("এখানেই থাকি", "Stay here")}</button>
            <button type="button" className="rs-skip" onClick={go.run}>{t("ভিডিও ছাড়াই যাও", "Go without the video")}</button>
          </div>
        </div>
      )}
    </main>
  ) as ReactNode;
}

/** The props React gave the shipping component: the numbers come from the game, never from its words on the page. */
function propsOf(el: Element): Props | null {
  type Fiber = { memoizedProps?: Partial<Props>; return?: Fiber };
  let f = (el as unknown as Record<string, Fiber | undefined>)[Object.keys(el).find((k) => k.startsWith("__reactFiber$")) ?? ""];
  while (f && !(f.memoizedProps?.duel && f.memoizedProps.onAgain)) f = f.return;
  return (f?.memoizedProps as Props | undefined) ?? null;
}

let shown: { old: Element; off: () => void } | null = null;
/** Called all the time by layer.ts: puts the page up when a duel ends, takes it away with the one below. */
export function watchResult() {
  const old = document.querySelector(".duel-over");
  if (shown && shown.old !== old) { shown.off(); shown = null; }
  if (!old || shown) return;
  const p = propsOf(old);
  if (!p) return;
  const at = document.body.appendChild(document.createElement("div")), root = createRoot(at);
  old.parentElement!.classList.add("rs-under");
  root.render(<Result old={old} p={p} />);
  shown = { old, off: () => { root.unmount(); at.remove(); } };
}
