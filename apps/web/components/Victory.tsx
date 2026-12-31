"use client";
// The first screen after a match: your heroes in a row before the word (client/lineup.ts draws them), a card under each,
// the score on either side, and two of them talking. Continue opens the scoreboard (MatchSummary).
import { useEffect, useRef, useState } from "react";
import { MODES, isFree, heroById } from "@tokkor/game";
import type { HudState } from "@/client/game";
import { WORD } from "@/client/lineup";
import { lineOf } from "@/client/results";
import { useLang } from "@/lib/lang";
import { END_LINES } from "@/lib/lines";
import "./victory.css";

type Say = (id: string, hero: string, line: "win" | "loss") => Promise<{ wait: number; secs: number } | undefined>;
const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

export function Victory({ s, say, ready, onDone }: { s: HudState; say: Say; ready: Promise<void>; onDone: () => void }) {
  const { t, lang } = useLang();
  const o = s.over!, ffa = s.mode === "deathmatch", free = isFree(s.mode);
  const [line] = useState(() => lineOf(o.rows, ffa));
  const [talk, setTalk] = useState<{ id: string; text: string } | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const best = line.find((r) => r.mvp);

  // dark until the row is loaded and drawn (a second on a slow phone), then everything starts together
  const [up, setUp] = useState(false);
  useEffect(() => { let on = true; void Promise.race([ready, pause(6)]).then(() => pause(0.05)).then(() => { if (on) setUp(true); }); return () => { on = false; }; }, [ready]);

  // the best speaks once everyone stands, then you (or a teammate) answer
  useEffect(() => {
    if (!up) return;
    let on = true;
    void (async () => {
      if (o.result === "draw" && !ffa) return;
      const second = line.find((r) => r !== best && r.me) ?? line.find((r) => r !== best);
      await pause(1.9);
      for (const r of [best, second]) {
        if (!on || !r) continue;
        const how = ffa ? (r === best ? "win" : "loss") : o.result === "win" ? "win" : "loss";
        const text = END_LINES[r.hero]?.[how][lang === "bn" ? 0 : 1];
        if (!text) continue;
        const heard = await say(r.id, r.hero, how);
        if (heard) await pause(heard.wait);
        if (!on) return;
        setTalk({ id: r.id, text });
        await pause(Math.max(heard?.secs ?? 0, 2) + 0.4);
        if (on) setTalk(null);
        await pause(0.25);
      }
    })();
    return () => { on = false; };
  }, [up]); // eslint-disable-line react-hooks/exhaustive-deps
  // Not at once: a key still held from the fight (jump is Space) would press it
  useEffect(() => { if (!up) return; const id = setTimeout(() => next.current?.focus({ preventScroll: true }), 2200); return () => clearTimeout(id); }, [up]);

  return (
    <div className={`lu ${o.result}${up ? " up" : ""}`} style={{ ["--n" as string]: line.length }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={WORD[o.result][lang === "bn" ? 0 : 1]}>
      <div className="lu-flash" aria-hidden="true" />
      <header className="lu-top">
        <span>{s.mapName} · {MODES[s.mode].name} · {Math.floor(o.seconds / 60)}:{String(o.seconds % 60).padStart(2, "0")}</span>
      </header>
      {up && !ffa && <>
        <div className="lu-score us"><b>{o.us}</b><span>{t("তোমার দল", "Your team")}</span></div>
        <div className="lu-score them"><b>{o.them}</b><span>{t("শত্রু", "Enemy")}</span></div>
      </>}
      {up && <div className="lu-row">
        {line.map((r, i) => (
          <article key={r.id} className={`lu-card${r === best ? " best" : ""}${r.me ? " me" : ""}${talk?.id === r.id ? " talks" : ""}`} style={{ ["--i" as string]: r === best ? line.length - 1 : i > line.length / 2 ? i - 1 : i, ["--hero" as string]: heroById(r.hero).color }}>
            {talk?.id === r.id && <p className="lu-say" role="status" lang={lang} translate="no">{talk.text}</p>}
            {r.mvp && <span className="lu-mvp">{r.mvp === "match" ? t("ম্যাচের সেরা", "Match MVP") : t("দলের সেরা", "Team MVP")}</span>}
            <small className="lu-hero">{heroById(r.hero).name}</small>
            <b className="lu-name">{r.name}</b>
            <div className="lu-nums">
              <span><b>{r.kills} / {r.deaths} / {r.assists}</b><small>{t("কিল / মৃত্যু / অ্যাসিস্ট", "K / D / A")}</small></span>
              <span><b>{r.score.toLocaleString("en")}</b><small>{free ? t("স্কোর", "Score") : t("গড় স্কোর", "Avg. score")}</small></span>
            </div>
          </article>
        ))}
      </div>}
      {up && <button ref={next} type="button" className="btn primary lu-next" onClick={onDone}>{t("এগিয়ে যাও", "Continue")}</button>}
    </div>
  );
}
