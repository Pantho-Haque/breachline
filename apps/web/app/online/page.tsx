"use client";
// Online with friends, peer to peer (client/p2p.ts): one player creates a party and hosts it in their tab; up to five
// friends join with the 6-letter code. Pick a team and a hero, ready up; the host starts and everyone goes to the
// match. No game server: the host's browser runs the match.
import { NeedsComputer } from "@/components/NeedsComputer";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { heroById } from "@tokkor/game";
import { MapTiles, mapLabel, mapPicture } from "@/components/MapTiles";
import { Portrait } from "@/components/Portrait";
import { load, save } from "@/lib/storage";
import { Party } from "@/client/p2p";
import { PartySelect } from "@/components/PartySelect";
import "./online.css";

const noop = () => () => {};

function Online() {
  const router = useRouter();
  const q = useSearchParams();
  const [party, setParty] = useState<Party | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState(q.get("code")?.toUpperCase() ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<"" | "Copied" | "Couldn't copy: share the code">("");
  useSyncExternalStore(party ? (f) => party.subscribe(f) : noop, () => party?.version ?? 0, () => 0);

  useEffect(() => { setName(load("profile").name); setParty(Party.current); }, []); // back from a match: the same party
  // from the menu: ?create=1 makes a party at once, ?code=XXXXXX&join=1 joins one (with your saved callsign)
  const auto = useRef(false);
  useEffect(() => {
    if (auto.current || !name || Party.current) return;
    auto.current = true;
    if (q.get("create") === "1") void run(() => Party.create(name.trim()));
    else if (q.get("join") === "1" && code.length === 6) void run(() => Party.join(code, name.trim()));
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  // the host started: everyone to the match
  useEffect(() => { if (party?.match) router.push(`/play?${new URLSearchParams({ online: party.match, map: party.map })}`); }, [party, party?.match, router]);

  const run = async (f: () => Promise<Party>) => {
    const n = name.trim();
    if (!n) return;
    setBusy(true); setError(null);
    save("profile", { ...load("profile"), name: n });
    try { const p = await f(); if (p.host) p.setMap(load("profile").map); setParty(p); history.replaceState(null, "", `/online?code=${p.code}`); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const leave = () => { party?.leave(); setParty(null); history.replaceState(null, "", "/online"); };
  const start = () => setError(party?.start() ?? null);

  const members = party?.members ?? [];
  const mine = members.find((m) => m.pid === party?.me);
  const shown = error ?? party?.error ?? null;
  const link = party && typeof location !== "undefined" ? `${location.origin}/online?code=${party.code}` : "";
  const named = name.trim().length > 0;
  const copy = () => {
    const done = (what: typeof copied) => { setCopied(what); setTimeout(() => setCopied(""), 2500); };
    if (!navigator.clipboard) return done("Couldn't copy: share the code"); // only on https and localhost
    navigator.clipboard.writeText(link).then(() => done("Copied"), () => done("Couldn't copy: share the code"));
  };
  const waiting = members.filter((m) => !m.ready), all = members.length > 0 && !waiting.length;
  const status = all ? (party?.host ? "Everyone's ready. Start when you like." : "Everyone's ready. Waiting for the host to start.")
    : `${members.length - waiting.length} of ${members.length} ready · waiting for ${waiting.map((m) => (m.pid === party?.me ? "you" : m.name)).join(", ")}`;
  const join = () => { if (!busy && named && code.length === 6) void run(() => Party.join(code, name.trim())); };

  if (party?.phase === "select") return <PartySelect party={party} />;
  return (
    <main className="online">
      <div className="online-bg" style={{ backgroundImage: mapPicture(party && party.pick !== "random" ? party.pick : "gulshan2").backgroundImage }} aria-hidden="true" />
      <header className="online-head">
        <Link href="/" className="online-back">← Menu</Link>
        <h1>{party && members.length ? "Your party" : "Play online"}</h1>
        {!members.length && <p className="muted">Up to six friends, three a side. Bots fill the empty seats.</p>}
      </header>

      {shown && <p className="online-error" role="alert">{shown}</p>}

      {!party || !members.length ? (
        <>
          <label className="field online-name">Your name
            <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="online-ways">
            <section className="panel online-card">
              <h2>Play with friends</h2>
              <p className="muted">Open a party, then send your friends the code or the invite link.</p>
              <button type="button" className="online-btn" disabled={busy || !named} onClick={() => run(() => Party.create(name.trim()))}>Create a party</button>
            </section>
            <section className="panel online-card">
              <h2>Join a friend</h2>
              <p className="muted">Type the 6-letter code your friend sent you.</p>
              <div className="online-join">
                <input aria-label="Party code" placeholder="CODE" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} onKeyDown={(e) => e.key === "Enter" && join()} />
                <button type="button" className="online-btn" disabled={busy || code.length !== 6 || !named} onClick={join}>Join</button>
              </div>
            </section>
          </div>
          {busy && <p className="online-busy" role="status">Connecting… this can take up to 25 seconds.</p>}
          {!named && <p className="muted">Enter your name to start.</p>}
          <ol className="online-steps">
            <li><b>Share the code</b>Friends join from any computer, nothing to install.</li>
            <li><b>Ready up</b>Pick sides and a map. The host starts.</li>
            <li><b>Pick heroes and play</b>The match runs in the host&apos;s browser, so they keep their tab open.</li>
          </ol>
        </>
      ) : (
        <>
          <section className="panel online-card online-invite">
            <div className="online-code"><small>Party code</small><b>{party.code}</b></div>
            <button type="button" className="online-btn alt" onClick={copy} aria-live="polite">{copied || "Copy invite link"}</button>
            <button type="button" className="online-link" onClick={leave}>Leave party</button>
          </section>
          <div className="online-teams">
            {([0, 1] as const).map((team) => {
              const seated = members.filter((m) => m.team === team);
              return (
                <section key={team} className={`panel online-team t${team}`}>
                  <h2>{team === 0 ? "Team A" : "Team B"} <small>{team === 0 ? "attacks first" : "defends first"} · {seated.length}/3</small></h2>
                  {seated.map((m) => (
                    <div key={m.pid} className={`online-member ${m.pid === party.me ? "me" : ""}`}>
                      <Portrait hero={m.hero} size={38} />
                      <span>{m.name}<small>{m.host ? "Host" : heroById(m.hero).name}{m.pid === party.me ? " · you" : ""}</small></span>
                      <i className={m.ready ? "ready" : ""}>{m.ready ? "✓ Ready" : "Not ready"}</i>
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
          <section className="panel online-card">
            <h2>Map <small>{party.host ? "you choose" : "the host chooses"}</small></h2>
            {party.host ? <MapTiles value={party.pick} onPick={(id) => party.setMap(id)} />
              : <div className="online-map" style={mapPicture(party.pick)}>{mapLabel(party.pick)}</div>}
          </section>
          {mine && (
            <div className="online-bar">
              <p role="status">{status}</p>
              <button type="button" className={`online-btn ${mine.ready || (party.host && all) ? "alt" : ""}`} onClick={() => party.change({ t: "ready", ready: !mine.ready })}>{mine.ready ? "Not ready" : "Ready"}</button>
              {party.host && <button type="button" className={`online-btn${all ? "" : " alt"}`} disabled={!all} onClick={start}>Start hero select</button>}
            </div>
          )}
        </>
      )}
    </main>
  );
}

export default function OnlinePage() {
  return <NeedsComputer><Suspense><Online /></Suspense></NeedsComputer>;
}
