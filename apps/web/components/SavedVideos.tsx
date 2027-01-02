"use client";
// Your saved duel videos, in Career: watch, send again, download, delete, and how much room they take.
import { useEffect, useRef, useState } from "react";
import { KEEP, clipFile, dropClip, keptClips, saveFile, shareSheet, type Kept } from "@/lib/clips";
import { useLang } from "@/lib/lang";

const I = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const SEND = "M22 2 11 13M22 2l-7 20-4-9-9-4z", SAVE = "M12 3v12m-5-5 5 5 5-5M4 21h16", DEL = "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6", OK = "m5 13 4 4L19 7";
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
const intoView = (e: HTMLElement | null) => e?.scrollIntoView({ block: "nearest", inline: "nearest" }); // a phone on its side shows less than a card

export function SavedVideos() {
  const { t } = useLang();
  const [clips, setClips] = useState<(Kept & { url: string })[] | null>(null);
  const [asking, setAsking] = useState(""), [open, setOpen] = useState(""), [copied, setCopied] = useState("");
  const [done, setDone] = useState<Record<string, boolean>>({}), urls = useRef<string[]>([]);
  useEffect(() => {
    let gone = false;
    void keptClips().then((k) => { if (!gone) setClips(k.map((c) => { const url = URL.createObjectURL(c.blob); urls.current.push(url); return { ...c, url }; })); });
    return () => { gone = true; for (const u of urls.current) URL.revokeObjectURL(u); urls.current = []; };
  }, []);
  if (!clips) return null;

  const tick = (what: string, c: Kept) => setDone((d) => ({ ...d, [what + c.key]: true }));
  const download = (c: Kept) => { saveFile(clipFile(c.blob, c.player)); tick("save", c); };
  const send = async (c: Kept) => {
    const text = c.text || location.origin, how = await shareSheet(text, clipFile(c.blob, c.player)); // one from before the words were kept: the game's own link
    if (how === "sent") tick("send", c);
    if (how !== "none") return;
    download(c); // no share sheet here: the file and the words, to paste together
    try { await navigator.clipboard.writeText(text); tick("send", c); setCopied(c.key); setTimeout(() => setCopied(""), 4000); } catch { /* the file is saved, and its tick shows */ }
  };
  const drop = async (c: Kept & { url: string }) => {
    if (await dropClip(c.key)) { setClips((l) => l!.filter((x) => x.key !== c.key)); URL.revokeObjectURL(c.url); }
    setAsking("");
  };

  return (
    <section className="sv">
      <div className="sv-head"><span>{t("তোমার ভিডিও", "Your videos")}</span>{clips.length > 0 && <span><b>{clips.length}</b>/{KEEP} · <b>{mb(clips.reduce((n, c) => n + c.blob.size, 0))}</b></span>}</div>
      {clips.length === 0 ? <p className="muted">{t("এখনো কোনো ভিডিও নেই", "No videos yet")}</p> : (
        <div className="sv-list">{clips.map((c) => (
          <figure key={c.key}>
            <div className="sv-film">
              <video src={`${c.url}#t=0.1`} controls={open === c.key} playsInline preload="metadata" />
              {open !== c.key && <button type="button" className="sv-play" aria-label={t("ভিডিও চালাও", "Play video")} onClick={(e) => { setOpen(c.key); void (e.currentTarget.previousElementSibling as HTMLVideoElement).play().catch(() => {}); }}><i><I d="M8 5v14l11-7z" /></i></button>}
              {asking === c.key && (
                <div className="sv-ask" ref={intoView} role="alertdialog" aria-label={t("ভিডিওটা মুছে ফেলবে?", "Delete this video?")}>
                  <p>{t("ভিডিওটা মুছে ফেলবে?", "Delete this video?")}</p>
                  <button type="button" className="yes" onClick={() => void drop(c)}>{t("মুছে ফেলো", "Delete")}</button>
                  <button type="button" ref={(e) => e?.focus({ preventScroll: true })} onClick={() => setAsking("")}>{t("থাক", "Keep")}</button>
                </div>
              )}
            </div>
            <figcaption><b>{c.score.toLocaleString("en")}</b><span role="status">{copied === c.key ? t("লিংক কপি হয়েছে", "Link copied") : mb(c.blob.size)}</span></figcaption>
            <div className="sv-acts">
              {([["send", t("বন্ধুকে পাঠাও", "Send to a friend"), SEND, () => void send(c)], ["save", t("ডাউনলোড", "Download"), SAVE, () => download(c)],
                ["del", t("মুছে ফেলো", "Delete"), DEL, () => { document.querySelectorAll<HTMLVideoElement>(".sv video").forEach((v) => v.pause()); setOpen(""); setAsking(c.key); }]] as const).map(([id, label, d, run]) => (
                <button key={id} type="button" className={id} title={label} aria-label={label} onClick={run}><I d={done[id + c.key] ? OK : d} /></button>
              ))}
            </div>
          </figure>
        ))}</div>
      )}
    </section>
  );
}
