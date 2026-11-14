"use client";
// Online with friends, peer to peer (client/p2p.ts): one player creates a party and hosts it in their tab; up to five
// friends join with the 6-letter code. Pick a team and a hero, ready up; the host starts and everyone goes to the
// match. No game server: the host's browser runs the match.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HEROES, heroById } from "@breachline/game";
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
    try { const p = await f(); setParty(p); history.replaceState(null, "", `/online?code=${p.code}`); }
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

  if (party?.phase === "select") return <PartySelect party={party} />;
  return (
    <main className="online">
      <header className="online-head">
        <Link href="/" className="online-back">← Menu</Link>
        <h1>Play online</h1>
        <p className="muted">Up to six friends, three a side; empty seats are bots. The player who creates the party hosts the match in their browser, so keep that tab open and in front while you play.</p>
      </header>

      {shown && <p className="online-error" role="alert">{shown}</p>}

      {!party || !members.length ? (
        <section className="panel online-card">
          <label className="field">Your name
            <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="button" className="online-btn" disabled={busy || !named} onClick={() => run(() => Party.create(name.trim()))}>Create a party</button>
          <div className="online-or">or join one</div>
          <div className="online-join">
            <input aria-label="Party code" placeholder="CODE" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} onKeyDown={(e) => e.key === "Enter" && code.length === 6 && named && run(() => Party.join(code, name.trim()))} />
            <button type="button" className="online-btn" disabled={busy || code.length !== 6 || !named} onClick={() => run(() => Party.join(code, name.trim()))}>Join</button>
          </div>
          {busy && <p className="muted">Connecting to the {code.length === 6 ? "host" : "relays"}…</p>}
        </section>
      ) : (
        <section className="online-lobby">
          <div className="panel online-card">
            <div className="online-code">Party <b>{party.code}</b> <button type="button" className="online-link" onClick={() => navigator.clipboard?.writeText(link).catch(() => {})}>Copy invite link</button> <button type="button" className="online-link" onClick={leave}>Leave party</button></div>
            <div className="online-teams">
              {([0, 1] as const).map((team) => (
                <div key={team} className="online-team">
                  <h2>{team === 0 ? "Team A" : "Team B"} <small>{members.filter((m) => m.team === team).length}/3</small></h2>
                  {members.filter((m) => m.team === team).map((m) => (
                    <div key={m.pid} className={`online-member ${m.pid === party.me ? "me" : ""}`}>
                      <Portrait hero={m.hero} size={34} />
                      <span>{m.name}{m.host ? " · host" : ""}<small>{heroById(m.hero).name}</small></span>
                      <i className={m.ready ? "ready" : ""}>{m.ready ? "Ready" : "…"}</i>
                    </div>
                  ))}
                  {mine && mine.team !== team && members.filter((m) => m.team === team).length < 3 && <button type="button" className="online-link" onClick={() => party.change({ t: "team", team })}>Switch here</button>}
                </div>
              ))}
            </div>
          </div>
          {mine && (
            <div className="panel online-card">
              <h2>Ready up</h2>
              <p className="muted" style={{ margin: 0 }}>When everyone is ready, the host starts hero select: 40 seconds to pick and lock in, then the match loads.</p>
              <div className="online-actions">
                <button type="button" className="online-btn alt" onClick={() => party.change({ t: "ready", ready: !mine.ready })}>{mine.ready ? "Not ready" : "Ready"}</button>
                {party.host && <button type="button" className="online-btn" disabled={!members.every((m) => m.ready)} onClick={start}>Start hero select</button>}
                {!party.host && <span className="muted">The host starts when everyone is ready.</span>}
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

export default function OnlinePage() {
  return <Suspense><Online /></Suspense>;
}
