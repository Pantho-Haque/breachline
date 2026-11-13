"use client";
// Online with friends: a guest name (a signed cookie from the Worker), then a party lobby by 6-letter code. Up to six
// players pick a team and a hero and ready up; the host starts and everyone is sent to the match with a ticket.
// The lobby is a WebSocket to the Lobby Durable Object (apps/worker lobby.ts); /api goes through Vercel's proxy.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { HEROES, heroById } from "@breachline/game";
import { Portrait } from "@/components/Portrait";
import { load } from "@/lib/storage";
import { wsBase } from "@/client/online";
import "./online.css";

interface Member { pid: string; name: string; hero: string; team: 0 | 1; ready: boolean; host: boolean }

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api${path}`, { credentials: "same-origin", headers: { "content-type": "application/json" }, ...init });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Server error ${r.status}`);
  return body as T;
}

function Online() {
  const router = useRouter();
  const q = useSearchParams();
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState(q.get("code")?.toUpperCase() ?? "");
  const [joined, setJoined] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ws = useRef<WebSocket | null>(null);

  // who you are online (a guest profile on the server); your offline callsign is the suggestion
  useEffect(() => {
    setName(load("profile").name);
    api<{ id: string; name: string }>("/me").then(setMe, () => setMe(null));
  }, []);
  useEffect(() => () => ws.current?.close(), []);

  const run = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };

  const signIn = () => run(async () => { setMe(await api("/players", { method: "POST", body: JSON.stringify({ name: name.trim() }) })); });

  const join = (c: string) => run(async () => {
    const { ticket, url } = await api<{ ticket: string; url: string }>(`/lobbies/${encodeURIComponent(c)}/ticket`, { method: "POST" });
    ws.current?.close();
    const s = new WebSocket(`${wsBase()}${url}?ticket=${encodeURIComponent(ticket)}`);
    ws.current = s;
    s.onmessage = (e) => {
      const msg = JSON.parse(e.data as string) as { t: string; members?: Member[]; mid?: string; ticket?: string; reason?: string };
      if (msg.t === "lobby") setMembers(msg.members ?? []);
      if (msg.t === "error") setError(msg.reason ?? "Something went wrong.");
      if (msg.t === "start" && msg.mid && msg.ticket) { s.onclose = null; s.close(); router.push(`/play?${new URLSearchParams({ online: msg.mid, t: msg.ticket })}`); }
    };
    s.onclose = (e) => { if (ws.current === s) { setJoined(null); setMembers([]); if (e.code !== 1000) setError(e.reason || "The lobby connection dropped."); } };
    await new Promise<void>((ok, fail) => { s.onopen = () => ok(); s.onerror = () => fail(new Error("Couldn't reach the lobby server.")); });
    setJoined(c);
    history.replaceState(null, "", `/online?code=${c}`);
  });

  const create = () => run(async () => { const { code } = await api<{ code: string }>("/lobbies", { method: "POST" }); setCode(code); await join(code); });
  const send = (o: object) => ws.current?.send(JSON.stringify(o));

  const mine = members.find((m) => m.pid === me?.id);
  const host = members[0]?.pid === me?.id;
  const link = joined && typeof location !== "undefined" ? `${location.origin}/online?code=${joined}` : "";

  return (
    <main className="online">
      <header className="online-head">
        <Link href="/" className="online-back">← Menu</Link>
        <h1>Play online</h1>
        <p className="muted">Up to six friends, three a side. Empty seats are bots. You play on the server: it decides every hit, so everyone sees the same match.</p>
      </header>

      {error && <p className="online-error" role="alert">{error}</p>}

      {!me ? (
        <section className="panel online-card">
          <label className="field">Your name
            <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && signIn()} />
          </label>
          <button type="button" className="online-btn" disabled={busy || !name.trim()} onClick={signIn}>Continue</button>
        </section>
      ) : !joined ? (
        <section className="panel online-card">
          <p>Playing as <b>{me.name}</b></p>
          <button type="button" className="online-btn" disabled={busy} onClick={create}>Create a party</button>
          <div className="online-or">or join one</div>
          <div className="online-join">
            <input aria-label="Party code" placeholder="CODE" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} onKeyDown={(e) => e.key === "Enter" && code.length === 6 && join(code)} />
            <button type="button" className="online-btn" disabled={busy || code.length !== 6} onClick={() => join(code)}>Join</button>
          </div>
        </section>
      ) : (
        <section className="online-lobby">
          <div className="panel online-card">
            <div className="online-code">Party <b>{joined}</b> <button type="button" className="online-link" onClick={() => navigator.clipboard?.writeText(link)}>Copy invite link</button></div>
            <div className="online-teams">
              {([0, 1] as const).map((team) => (
                <div key={team} className="online-team">
                  <h2>{team === 0 ? "Team A" : "Team B"} <small>{members.filter((m) => m.team === team).length}/3</small></h2>
                  {members.filter((m) => m.team === team).map((m) => (
                    <div key={m.pid} className={`online-member ${m.pid === me.id ? "me" : ""}`}>
                      <Portrait hero={m.hero} size={34} />
                      <span>{m.name}{m.host ? " · host" : ""}<small>{heroById(m.hero).name}</small></span>
                      <i className={m.ready ? "ready" : ""}>{m.ready ? "Ready" : "…"}</i>
                    </div>
                  ))}
                  {mine && mine.team !== team && members.filter((m) => m.team === team).length < 3 && <button type="button" className="online-link" onClick={() => send({ t: "team", team })}>Switch here</button>}
                </div>
              ))}
            </div>
          </div>
          {mine && (
            <div className="panel online-card">
              <h2>Your hero</h2>
              <div className="online-heroes">
                {HEROES.map((h) => {
                  const taken = members.some((m) => m.pid !== me.id && m.team === mine.team && m.hero === h.id);
                  return (
                    <button key={h.id} type="button" className="online-hero" aria-pressed={mine.hero === h.id} disabled={taken} title={taken ? "A teammate has this hero" : h.blurb} onClick={() => send({ t: "hero", hero: h.id })}>
                      <Portrait hero={h.id} size={44} /><span>{h.name}</span>
                    </button>
                  );
                })}
              </div>
              <div className="online-actions">
                <button type="button" className="online-btn alt" onClick={() => send({ t: "ready", ready: !mine.ready })}>{mine.ready ? "Not ready" : "Ready"}</button>
                {host && <button type="button" className="online-btn" disabled={!members.every((m) => m.ready)} onClick={() => send({ t: "start" })}>Start match</button>}
                {!host && <span className="muted">The host starts when everyone is ready.</span>}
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
