"use client";
// The party, before and in its lobby: open one, or join with a code; then the invite, the seats filling up, teams, the
// map, Ready and Start. On the party page (app/online).
// When the host starts, whoever holds it goes to hero select (app/online, components/Game.tsx).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MODES, PARTY_MODES, heroById } from "@tokkor/game";
import { Party, type Hosted } from "@/client/p2p";
import { uiSound } from "@/client/music";
import { useAwake } from "@/lib/awake";
import { load, save } from "@/lib/storage";
import { isTouch } from "@/lib/touch";
import { MapTiles, mapLabel, mapPicture } from "./MapTiles";
import { Portrait } from "./Portrait";
import "./party.css";

const NOBODY = "Player"; // the name in a browser nobody has named yet (lib/storage.ts)

/** The party this page is in (or joining), kept current. */
export function useParty() {
  useSyncExternalStore(Party.watch, () => Party.tick, () => 0);
  return typeof window === "undefined" ? null : Party.current;
}

export function PartyRoom({ map, open, invited, from }: {
  /** the map a party opened here starts on */
  map?: string;
  /** open a party at once (the menu's button) */
  open?: boolean;
  /** the code in the address, and whether to go straight in */
  invited?: { code: string; go: boolean };
  /** who sent the link */
  from?: string;
}) {
  const party = useParty();
  const [name, setName] = useState(""), [touch, setTouch] = useState(false);
  const [code, setCode] = useState(invited?.code ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"open" | "join" | null>(null);
  const [said, setSaid] = useState("");
  const [own, setOwn] = useState<Hosted | null>(null); // the link is to a party this browser hosts, open in another tab
  const stop = useRef<AbortController | null>(null);
  const members = party?.members ?? [], inside = members.length > 0;
  useAwake(inside); // a phone that locks drops out of the party

  const run = async (what: "open" | "join", f: (name: string, stop: AbortSignal) => Promise<Party>, as = name, again = false) => {
    const n = as.trim();
    if (!n || busy) return;
    save("profile", { ...load("profile"), name: n });
    setBusy(what); setError(null);
    stop.current = new AbortController();
    try { const p = await f(n, stop.current.signal); if (p.host && !again) { p.setMap(map ?? load("profile").map); p.setMode(load("profile").mode); } }
    catch (e) { if ((e as Error).name !== "AbortError") setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };
  const create = (as?: string) => run("open", (n) => Party.create(n), as);
  const join = (as?: string) => { if (code.length === 6) void run("join", (n, s) => Party.join(code, n, s), as); };
  /** Our own party: its host again, with everyone still in it. */
  const resume = (h: Hosted) => run("open", () => Party.resume(h), h.name, true);
  const began = useRef(false); // once: two joins at the same time would trip over each other
  useEffect(() => {
    const n = load("profile").name;
    setTouch(isTouch());
    setName(n === NOBODY && invited ? "" : n); // a friend's first visit: ask who they are
    if (Party.current || began.current) return;
    began.current = true;
    const h = invited && !Party.seated(invited.code) ? Party.hosted(invited.code) : null;
    if (h) void Party.isOpen(h.code).then((elsewhere) => { if (elsewhere) setOwn(h); else void resume(h); });
    else if (open) void create(n);
    else if (invited && n !== NOBODY && (invited.go || Party.seated(invited.code))) join(n); // a link, or a reload of this page
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once

  // someone came or went: a sound (the host may be in another window) and a line that says who
  const were = useRef<{ pid: string; name: string }[]>([]);
  const ids = members.map((m) => m.pid).join();
  useEffect(() => {
    const old = were.current, now = members.map(({ pid, name }) => ({ pid, name }));
    were.current = now;
    if (!old.length || !now.length) return;
    const came = now.find((m) => !old.some((o) => o.pid === m.pid)), left = old.find((o) => !now.some((m) => m.pid === o.pid));
    if (!came && !left) return;
    uiSound[came ? "uiLockIn" : "uiSelect"]();
    setSaid(came ? `${came.name} is in` : `${left!.name} left`);
    const t = setTimeout(() => setSaid(""), 3500);
    return () => clearTimeout(t);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!party || !inside) {
    const named = name.trim().length > 0, fault = error ?? (busy ? null : party?.error);
    if (busy) return (
      <div className="party">
        <div className="party-wait" role="status">
          <i className="party-spin" aria-hidden="true" />
          <b>{busy === "open" ? "Opening your party…" : party?.met ? "Found them. Connecting…" : "Looking for the party…"}</b>
          {busy === "join" && <><small>Code {code}. This takes a few seconds.</small><button type="button" className="online-link" onClick={() => stop.current?.abort()}>Cancel</button></>}
        </div>
      </div>
    );
    if (own) return (
      <div className="party">
        <section className="online-card party-own">
          <h2>This is your own party</h2>
          <p>{own.phase === "match" ? "You are hosting its match in another tab. Go back to that tab to keep playing." : "You are hosting it in another tab of this browser."}</p>
          <div>
            <button type="button" className="online-btn" onClick={() => { setOwn(null); void resume(own); }}>{own.phase === "match" ? "End the match and host here" : "Host it here"}</button>
            <button type="button" className="online-btn alt" onClick={() => { setOwn(null); join(own.name); }}>Join as another player</button>
          </div>
        </section>
      </div>
    );
    const codeBox = (
      <div className="online-join">
        <input aria-label="Party code" placeholder="CODE" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} onKeyDown={(e) => e.key === "Enter" && join()} />
        <button type="button" className={`online-btn${invited ? "" : " alt"}`} disabled={code.length !== 6 || !named} onClick={() => join()}>Join</button>
      </div>
    );
    return (
      <div className="party">
        {fault && <p className="online-error" role="alert">{fault}</p>}
        {invited && !fault && <p className="party-hello"><b>{from ? `${from} invited you` : "You're invited"}</b> Say who you are, then join. Nothing to install.</p>}
        <label className="field online-name">Your name
          <input value={name} maxLength={16} placeholder="What friends call you" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className={`online-ways${invited ? " asked" : ""}`}>
          <section className="online-card">
            <h2>Start a party</h2>
            <p className="muted">You get a link to send. Up to six friends, three a side.</p>
            <button type="button" className={`online-btn${invited ? " alt" : ""}`} disabled={!named} onClick={() => create()}>Create a party</button>
          </section>
          <section className="online-card">
            <h2>Join a friend</h2>
            <p className="muted">Type the 6-letter code they sent you.</p>
            {codeBox}
          </section>
        </div>
      </div>
    );
  }

  const mine = members.find((m) => m.pid === party.me), alone = members.length === 1;
  const waiting = members.filter((m) => !m.ready), all = !waiting.length;
  const link = `${location.origin}/online?${new URLSearchParams({ code: party.code, join: "1", from: members[0]!.name })}`;
  const tell = (what: string) => { setSaid(what); setTimeout(() => setSaid(""), 3500); };
  const copy = async (what: string, done: string) => { try { await navigator.clipboard.writeText(what); tell(done); } catch { tell(`Couldn't copy. The code is ${party.code}`); } };
  const send = async () => {
    if (!touch || !navigator.share) return copy(link, "Link copied. Paste it to your friends.");
    try { await navigator.share({ text: `টক্কর খেলবি? পার্টির কোড ${party.code}`, url: link }); } catch (e) { if ((e as Error).name !== "AbortError") await copy(link, "Link copied. Paste it to your friends."); }
  };
  const status = said || (all ? (party.host ? (alone ? "Ready. Start now with bots, or wait for friends." : "Everyone's ready. Start when you like.") : "Everyone's ready. Waiting for the host to start.")
    : alone ? "Send the invite. Friends show up here as they join."
    : `${members.length - waiting.length} of ${members.length} ready · waiting for ${[...waiting].sort((a, b) => Number(b.pid === party.me) - Number(a.pid === party.me)).map((m) => (m.pid === party.me ? "you" : m.name)).join(", ")}`);
  return (
    <div className="party">
      {(error ?? party.error) && <p className="online-error" role="alert">{error ?? party.error}</p>}
      {party.lost && <p className="online-error" role="status">{party.hostAway ? "The host's page closed. Waiting for them to come back…" : "Connection lost. Getting you back into the party…"}</p>}
      <section className="online-invite">
        <button type="button" className="online-code" title="Copy the code" onClick={() => copy(party.code, "Code copied")}><small>Party code</small><b>{party.code}</b></button>
        <button type="button" className={`online-btn${alone ? "" : " alt"}`} onClick={send}>{touch ? "Send invite" : "Copy invite link"}</button>
        {location.hostname === "localhost" && <p className="muted">Test copy: only this computer can open the link.</p>}
      </section>
      <div className="online-teams">
        {([0, 1] as const).map((team) => {
          const seated = members.filter((m) => m.team === team);
          return (
            <section key={team} className={`online-team t${team}`}>
              <h2>{team === 0 ? "Team A" : "Team B"} <small>{party.mode === "standard" ? (team === 0 ? "attacks first · " : "defends first · ") : ""}{seated.length}/3</small></h2>
              {seated.map((m) => (
                <div key={m.pid} className={`online-member${m.pid === party.me ? " me" : ""}`}>
                  <Portrait hero={m.hero} size={38} />
                  <span>{m.name}<small>{[m.host && "Host", m.pid === party.me && "You"].filter(Boolean).join(" · ") || heroById(m.hero).name}</small></span>
                  <i className={m.ready ? "ready" : ""} aria-label={m.ready ? "Ready" : "Not ready"}>{m.away ? "Coming back…" : m.ready ? "✓ Ready" : "…"}</i>
                </div>
              ))}
              {Array.from({ length: 3 - seated.length }, (_, i) => (
                <div key={i} className="online-slot">
                  <span>Open seat<small>A bot plays if nobody joins</small></span>
                  {i === 0 && mine && mine.team !== team && <button type="button" className="online-link" onClick={() => party.change({ t: "team", team })}>Switch here</button>}
                </div>
              ))}
            </section>
          );
        })}
      </div>
      <section className="online-card">
        <h2>Match type <small>{party.host ? "you choose" : "the host chooses"}</small></h2>
        <div className="party-modes" role="radiogroup" aria-label="Match type">
          {PARTY_MODES.filter((id) => party.host || id === party.mode).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={party.mode === id} disabled={!party.host} onClick={() => party.setMode(id)}><b>{MODES[id].name}</b><span>{MODES[id].blurb}</span></button>
          ))}
        </div>
      </section>
      <section className="online-card">
        <h2>Map <small>{party.host ? "you choose" : "the host chooses"}</small></h2>
        {party.host ? <MapTiles value={party.pick} onPick={(id) => party.setMap(id)} />
          : <div className="online-map" style={mapPicture(party.pick)}>{mapLabel(party.pick)}</div>}
      </section>
      {mine && (
        <div className="online-bar">
          <p role="status">{status}</p>
          <button type="button" className="online-link" onClick={() => void party.leave()}>Leave party</button>
          <button type="button" className={`online-btn${mine.ready ? " alt" : ""}`} onClick={() => party.change({ t: "ready", ready: !mine.ready })}>{mine.ready ? "Not ready" : "Ready"}</button>
          {party.host && <button type="button" className={`online-btn${all ? "" : " alt"}`} disabled={!all} onClick={() => setError(party.start())}>Start hero select</button>}
        </div>
      )}
    </div>
  );
}
