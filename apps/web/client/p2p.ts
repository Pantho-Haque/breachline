// Online with friends, peer to peer: no game server. The host's tab runs the lobby (PartyCore) and, in a Web Worker,
// the match (host.worker.ts). Guests connect to the host over WebRTC data channels. Trystero finds the peers through
// public Nostr relays: they only pass the connection offers (encrypted); game data goes browser to browser.
// The session outlives page changes (lobby → match) as a module singleton. A guest whose connection breaks, or who
// reloads the page, gets their seat back: the host gave them a key for it. The host's own reload ends the party.
// Players are known by `pid`, the id they first came with; the peer that is them can change (`peers`).
import { MAPS, PROTOCOL, PartyCore, type MapId, type PartyView } from "@tokkor/game";
import type { HostIn, HostOut } from "./host.worker";

/** A message pipe to the match: what OnlineLink reads and writes (JSON strings). */
export interface Pipe { send(s: string): void; onmessage: ((s: string) => void) | null; onclose: ((why: string) => void) | null; host?: boolean; }

/**
 * Lobby traffic. Guest → host: hello (with the key of a seat they had), team, ready (lobby); hero, lock (hero select);
 * connect (send me the match), loaded (I stand in it).
 * Host → guest: lobby (members, the phase, the ms left in hero select, whether the match waits for someone to load),
 * seat (who you are here, and its key), start, error, over, bye (the host leaves on purpose).
 */
type Ctl =
  | { t: "hello"; name: string; key?: string } | { t: "hero"; hero: string } | { t: "lock" } | { t: "team"; team: 0 | 1 } | { t: "ready"; ready: boolean } | { t: "connect" } | { t: "loaded" }
  | { t: "lobby"; members: PartyView; phase: Phase; ms: number; pick?: MapPick; waiting?: boolean } | { t: "seat"; pid: string; key: string } | { t: "start"; mid: string; map: MapId } | { t: "error"; reason: string } | { t: "over" } | { t: "bye" };
/** lobby: teams and ready · select: hero select on the clock · match: playing */
export type MapPick = MapId | "random";
export type Phase = "lobby" | "select" | "match";

type JoinRoom = (typeof import("trystero"))["joinRoom"];
type Room = ReturnType<JoinRoom>;
type Action = { send(data: unknown, opts?: { target?: string | string[] }): Promise<unknown>; onMessage: ((data: unknown, meta: { peerId: string }) => void) | null };

const APP = `tokkor-p${PROTOCOL}`; // pages on another protocol never meet
const CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
const JOIN_MS = 4_500; // per try (three tries), from the moment a relay is reached; a normal join takes 2 to 3 s
const REACH_MS = 12_000; // this long to reach any relay at all: longer means no internet
const MEET_MS = 10_000; // once the host has answered, this much longer to get a connection through
/**
 * The public relays both sides meet on: any one that works is enough. Named here because the library's own list is
 * nearly half dead (27 December 2026: 12 of 29 were gone or refused our messages; these carried every one). To check them again
 * or find others: https://nostr.watch
 */
const RELAYS = ["relay-dev.gulugulu.moe", "nostr.red5d.dev", "relay.grigic.org", "relay.hackshed.dev", "relay.flashapp.me", "relay.degmods.com", "nostr.rblb.it", "nos.lol"].map((h) => `wss://${h}`);
const LOAD_MS = 60_000; // the match waits this long for everyone to load
const MEND_MS = 60_000; // a broken connection is tried again for this long
export const HOST_LEFT = "The host left, so this party is closed.";
export const LOST = "We couldn't reach the host again. Your connection or theirs is down, or they closed the game.";
export const NO_NET = "Couldn't get online. Check your internet connection and try again.";
export const NO_PARTY = "No open party with that code. Check the code, and ask your friend to keep the party open.";
export const BLOCKED = "We found the party, but your networks won't connect to each other. Get on the same Wi-Fi, or try a phone's hotspot, and join again.";

/** Relay logins for networks that block direct connections (app/api/ice); none set up, or no answer: direct only. */
const turn = async (): Promise<{ urls: string | string[]; username?: string; credential?: string }[]> => {
  try { const r = await fetch("/api/ice", { signal: AbortSignal.timeout(2500) }), v: unknown = r.ok ? await r.json() : []; return Array.isArray(v) ? v : []; } catch { return []; }
};
type Turn = Awaited<ReturnType<typeof turn>>;

/** A guest's seat, kept for this tab so a reload can take it back. */
interface Saved { code: string; host: string; key: string; name: string }
const SEAT = "tokkor:seat";
const saved = (): Saved | null => { try { return JSON.parse(sessionStorage.getItem(SEAT) ?? "null") as Saved | null; } catch { return null; } };
const keep = (s: Saved | null) => { try { if (s) sessionStorage.setItem(SEAT, JSON.stringify(s)); else sessionStorage.removeItem(SEAT); } catch { /* private window: a reload leaves the party */ } };

/** Hero select: 40 s on the clock (ends early when everyone has locked), then a moment to see the team before loading. */
export const SELECT_MS = 40_000;
const REVEAL_MS = 2_000;

const asPick = (id: unknown): MapPick => (typeof id === "string" && Object.hasOwn(MAPS, id) ? id as MapId : "random");

export class Party {
  static current: Party | null = null;
  /** For screens: called when the party on this page, or anything in it, changes; `tick` counts those changes. */
  static tick = 0;
  private static watchers = new Set<() => void>();
  static watch = (fn: () => void) => { Party.watchers.add(fn); return () => { Party.watchers.delete(fn); }; };
  private static changed() { Party.tick++; for (const f of [...Party.watchers]) f(); }
  members: PartyView = [];
  error: string | null = null;
  /** the match id once the host has started, and its map (the loading screen shows it) */
  match: string | null = null;
  map: MapId = "kiln";
  phase: Phase = "lobby";
  /** the map the host chose for the next match */
  pick: MapPick = "random";
  /** hero select's end on this page's clock (performance.now() ms) */
  selectEnds = 0;
  private selectTimer: ReturnType<typeof setInterval> | 0 = 0;
  /** bumps on every change (React reads it with useSyncExternalStore) */
  version = 0;
  private hostId: string | null = null;
  /** guest: the connection to the host broke, and we're trying to get back */
  lost = false;
  /** guest: how often we got back; the match view starts afresh each time */
  session = 0;
  /** the match is up but someone is still loading (`members` says who): its clock stands still */
  waiting = false;
  private waitTimer: ReturnType<typeof setTimeout> | undefined;
  private gone = false;
  /** guest: the seat to ask for when we meet the host */
  private seat: { host: string; key: string } | null = null;
  /** host: which peer is each player now, and the key each was given */
  private peers = new Map<string, string>();
  private keys = new Map<string, string>();
  /** joining: the host's side has answered through the relays, so the party is there */
  met = false;
  private room!: Room;
  private ctl!: Action;
  private net!: Action;
  private core: PartyCore | null = null;
  private worker: Worker | null = null;
  private pipe: Pipe | null = null;
  private subs = new Set<() => void>();
  private sim: number[] = []; // testing: ?netsim=75,15 on the host's lobby page delays each message 75 ± 15 ms each way
  private lagLast = new Map<string, number>();

  private constructor(readonly code: string, readonly host: boolean, public me: string, private name: string, private joinRoom: JoinRoom, private turnConfig: Turn) {}

  /** Opens a new party in this tab, which hosts it. */
  static async create(name: string) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => CODE[b % CODE.length]).join("");
    const p = await Party.open(code, true, name);
    p.core = new PartyCore();
    p.core.join(p.me, name, Date.now());
    p.sim = (new URLSearchParams(location.search).get("netsim") ?? "").split(",").map(Number).filter((n) => n >= 0);
    p.broadcast();
    return p;
  }

  /**
   * Joins a friend's party by its code; resolves once the host has let us in (to the seat we had, if this tab had one).
   * Three short tries: the library calls out four times in its first 2 s and then seldom, so when the relays drop those
   * calls, a fresh start gets through soonest.
   */
  static async join(code: string, name: string, stop?: AbortSignal) {
    if ([...code].some((c) => !CODE.includes(c))) throw new Error(NO_PARTY); // no code has a 0, O, 1 or I
    const s = saved(), seat = s?.code === code ? s : null;
    for (let i = 0; i < 3; i++) {
      if (i && seat && !saved()) break; // they left while we were trying
      const p = await Party.knock(code, name, stop, seat);
      if (p.members.length) return p;
      if (p.met) throw new Error(BLOCKED); // they answered: calling again won't open their network
    }
    throw new Error(NO_PARTY);
  }

  /** This tab had a seat in that party (a reload lost it): join() takes it back. */
  static seated(code: string) { return saved()?.code === code; }
  private static returning: Promise<Party> | null = null;
  /** After a reload in the match: back to the seat this tab had. Rejects when there is none, or the party is over. */
  static back() {
    const s = saved();
    return Party.returning ??= (s ? Party.join(s.code, s.name) : Promise.reject(new Error(NO_PARTY))).finally(() => { Party.returning = null; });
  }

  /** One try at joining: the party, without members if we didn't get in in time. Rejects when the host says no, or on `stop`. */
  private static async knock(code: string, name: string, stop?: AbortSignal, seat: Saved | null = null) {
    const p = await Party.open(code, false, name, seat);
    return new Promise<Party>((ok, fail) => {
      const quit = async () => { clearTimeout(timer); stop?.removeEventListener("abort", halt); off(); await p.drop(); };
      const halt = () => void quit().then(() => fail(new DOMException("Stopped", "AbortError")));
      const late = () => { if (p.met && !more) { more = true; timer = setTimeout(late, MEET_MS); } else void quit().then(() => ok(p)); };
      // the time counts from when we can call out: a slow phone may need a few seconds to reach the first relay
      const t0 = performance.now();
      const reach = () => {
        if (p.met || p.online()) timer = setTimeout(late, JOIN_MS);
        else if (performance.now() - t0 > REACH_MS) void quit().then(() => fail(new Error(NO_NET)));
        else timer = setTimeout(reach, 100);
      };
      let more = false, timer: ReturnType<typeof setTimeout> | undefined;
      if (stop?.aborted) return halt();
      stop?.addEventListener("abort", halt);
      reach();
      const off = p.subscribe(() => {
        if (p.members.some((m) => m.pid === p.me)) { clearTimeout(timer); stop?.removeEventListener("abort", halt); off(); ok(p); } // the host lists us: we're in
        else if (p.error) { const why = p.error; void quit().then(() => fail(new Error(why))); }
      });
    });
  }

  private static async open(code: string, host: boolean, name: string, seat: Saved | null = null) {
    await Party.current?.leave();
    const [{ joinRoom, selfId, getRelaySockets }, turnConfig] = await Promise.all([import("trystero"), turn()]); // client only, and only when someone plays online
    const p = new Party(code, host, selfId, name, joinRoom, turnConfig);
    p.seat = seat;
    p.online = () => Object.values(getRelaySockets()).some((s) => (s as WebSocket).readyState === 1);
    if (host) globalThis.addEventListener?.("beforeunload", p.bye); // before the library's own, which closes the connections
    p.enter();
    Party.current = p;
    Party.changed();
    return p;
  }

  /** Can we call out (is any relay connected)? */
  private online = () => true;
  private bye = () => this.ctl.send({ t: "bye" } satisfies Ctl).catch(() => {});

  /** Into the room where the party meets: once, and again each time a broken connection is tried anew. */
  private enter() {
    const p = this, { code, host, name } = this;
    const Rtc = globalThis.RTCPeerConnection && class extends RTCPeerConnection {
      // an answer or an offer from the other side: they are there, whether or not a direct connection comes of it
      setRemoteDescription(d?: RTCSessionDescriptionInit) { if (!p.met) { p.met = true; p.emit(); } return super.setRemoteDescription(d!); }
    };
    const room = this.room = this.joinRoom({ appId: APP, relayConfig: { urls: RELAYS }, turnConfig: this.turnConfig as never, rtcPolyfill: Rtc }, code, {
      onJoinError: () => { if (!p.host && !p.members.length) { p.error = BLOCKED; p.emit(); } },
    });
    p.ctl = room.makeAction("ctl") as unknown as Action;
    p.net = room.makeAction("net") as unknown as Action;
    p.ctl.onMessage = (data, { peerId }) => p.onCtl(data as Ctl, peerId);
    p.net.onMessage = (data, { peerId }) => p.onNet(data, peerId);
    room.onPeerJoin = (peer) => { if (!host) void p.ctl.send({ t: "hello", name, ...(p.seat?.host === peer ? { key: p.seat.key } : {}) } satisfies Ctl, { target: peer }); }; // the key is for the host's eyes only
    room.onPeerLeave = (peer) => p.onLeave(peer);
  }

  /**
   * Guest: the connection broke and nobody said goodbye. The library calls out again by itself, which is often enough;
   * after that we go into the room afresh, until we're in or it's no use.
   */
  private async mend() {
    for (const end = performance.now() + MEND_MS; performance.now() < end;) {
      for (let t = 0; t < 8_000 && this.lost && !this.gone; t += 100) await new Promise((r) => setTimeout(r, 100));
      if (this.gone || !this.lost) return;
      // deaf first: a connection that comes through while the old room closes would be closed with it
      this.room.onPeerJoin = this.room.onPeerLeave = this.ctl.onMessage = this.net.onMessage = null;
      try { await this.room.leave(); } catch { /* already gone */ }
      if (this.gone) return;
      this.enter();
    }
    this.close(LOST, "Connection lost");
  }

  /** Guest: it's over with this host. Nobody's screen waits for a host who is gone. */
  private close(error: string, why: string) {
    keep(null);
    this.error = error; this.lost = false; this.waiting = false; this.gone = true;
    this.members = []; this.phase = "lobby"; this.match = null; this.hostId = null; this.seat = null;
    this.pipe?.onclose?.(why);
    this.emit();
    void Promise.resolve(this.room.leave()).catch(() => {});
  }

  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private emit() { this.version++; for (const f of [...this.subs]) f(); if (Party.current === this) Party.changed(); }

  /** Your own change: team or ready in the lobby; hero or lock in hero select. */
  change(o: Extract<Ctl, { t: "hero" | "lock" | "team" | "ready" }>) {
    if (this.core) { this.core.apply(this.me, o, this.phase === "select"); this.broadcast(); }
    else this.tell(o);
  }

  /** Guest: a word to the host, unless the connection is down. */
  private tell(o: Ctl) { if (this.hostId && !this.lost) void this.ctl.send(o, { target: this.hostId }); }

  /** Host: the next match's map. */
  setMap(id: string) {
    if (!this.core || this.phase !== "lobby") return;
    this.pick = asPick(id);
    this.broadcast();
  }

  /** Host: everyone's ready, so hero select begins (the match starts when it ends). Returns why not, or null. */
  start(): string | null {
    const core = this.core;
    if (!core || this.phase !== "lobby") return null;
    const why = core.cantStart(this.me);
    if (why) return why;
    core.beginSelect();
    this.phase = "select";
    this.selectEnds = performance.now() + SELECT_MS;
    let revealAt = 0;
    this.selectTimer = setInterval(() => { // time up, or everyone locked: a moment to see the team, then the match
      const now = performance.now();
      if (!revealAt && (now >= this.selectEnds || core.allLocked)) { core.lockAll(); revealAt = now + REVEAL_MS; this.selectEnds = Math.min(this.selectEnds, now); this.broadcast(); }
      if (revealAt && now >= revealAt) { clearInterval(this.selectTimer); this.selectTimer = 0; this.launch(); }
    }, 200);
    this.broadcast();
    return null;
  }

  /** Host: hero select is over; seat everyone and start the match in a worker thread. */
  private launch() {
    const core = this.core;
    if (!core) return;
    const seats = core.seat(), mid = crypto.randomUUID(), seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const maps = Object.keys(MAPS) as MapId[], map = this.pick === "random" ? maps[seed % maps.length]! : this.pick;
    const w = new Worker(new URL("./host.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<HostOut>) => this.fromHost(e.data);
    w.onerror = (e) => console.error("match worker", e.message);
    w.postMessage({ t: "init", mid, seats, seed, map } satisfies HostIn);
    this.worker = w;
    this.match = mid; this.map = map;
    this.phase = "match";
    this.waiting = true;
    this.waitTimer = setTimeout(() => this.go(), LOAD_MS);
    for (const m of core.members) if (m.away) w.postMessage({ t: "disconnect", pid: m.pid } satisfies HostIn); // a bot until they're back
    const guests = core.members.filter((m) => m.pid !== this.me && !m.away).map((m) => this.peerOf(m.pid));
    if (guests.length) void this.ctl.send({ t: "start", mid, map } satisfies Ctl, { target: guests });
    this.broadcast();
  }

  /** This tab's match is on screen and ready to play. */
  loaded() { if (this.core) this.isLoaded(this.me); else this.tell({ t: "loaded" }); }

  /** Host: someone has loaded; the clock runs once nobody is left to wait for. */
  private isLoaded(pid: string) {
    const m = this.core?.members.find((m) => m.pid === pid);
    if (!m || this.phase !== "match") return;
    m.loaded = true;
    this.check();
    this.broadcast();
  }
  private check() { if (this.waiting && this.core!.members.every((m) => m.loaded || m.away)) this.go(); }
  private go() {
    clearTimeout(this.waitTimer);
    if (!this.waiting) return;
    this.waiting = false;
    this.worker?.postMessage({ t: "go" } satisfies HostIn);
    this.broadcast();
  }

  /** The match connection for this tab's game: to the worker for the host, over WebRTC to the host for a guest. */
  matchPipe(): Pipe {
    const pipe: Pipe = {
      send: (s) => {
        if (this.worker) this.worker.postMessage({ t: "in", pid: this.me, data: s } satisfies HostIn);
        else if (this.hostId && !this.lost) void this.net.send(s, { target: this.hostId });
      },
      onmessage: null, onclose: null, host: this.host,
    };
    this.pipe = pipe;
    if (this.worker) this.worker.postMessage({ t: "connect", pid: this.me } satisfies HostIn);
    else this.tell({ t: "connect" });
    return pipe;
  }

  /** Leaves; await it before joining the same code again (the library hands back a room it is still closing). */
  async leave() {
    keep(null);
    const said = this.host && Promise.race([this.bye(), new Promise((r) => setTimeout(r, 200))]);
    if (Party.current === this) { Party.current = null; Party.changed(); } // for this page it's over now
    this.worker?.terminate();
    await said; // the goodbye first: once the room closes, nothing more gets through
    await this.drop();
  }

  /** Closes the connection; the seat this tab may still have in the party is kept. */
  private async drop() {
    this.gone = true;
    clearTimeout(this.waitTimer);
    globalThis.removeEventListener?.("beforeunload", this.bye);
    if (this.selectTimer) clearInterval(this.selectTimer);
    this.worker?.terminate();
    this.worker = null;
    if (Party.current === this) { Party.current = null; Party.changed(); }
    this.subs.clear();
    try { await this.room.leave(); } catch { /* already gone */ }
  }

  // ---- host ----

  /** Which player a peer is: "" for one who has come back as another peer since. */
  private pidOf(peer: string) { for (const [pid, p] of this.peers) if (p === peer) return pid; return this.peers.has(peer) ? "" : peer; }
  private peerOf(pid: string) { return this.peers.get(pid) ?? pid; }
  private remove(pid: string) {
    this.core!.leave(pid);
    this.peers.delete(pid);
    for (const [k, p] of this.keys) if (p === pid) this.keys.delete(k);
  }

  /** Someone is at the door: back to a seat kept for them, or in as a new member while the lobby is open. */
  private onHello(o: { name?: unknown; key?: unknown }, peer: string) {
    const core = this.core!, had = typeof o.key === "string" ? this.keys.get(o.key) : undefined;
    const old = core.members.find((m) => m.pid === (had ?? this.pidOf(peer)));
    let pid = old?.pid ?? peer;
    if (old) { this.peers.set(pid, peer); old.away = false; old.loaded = false; }
    else {
      while (this.peers.has(pid)) pid += "'"; // that id's seat belongs to someone who came back as another peer
      const why = this.phase !== "lobby" ? "That party is already picking heroes or playing. Join when they're back in the lobby." : core.join(pid, typeof o.name === "string" ? o.name : "", Date.now());
      if (why) { void this.ctl.send({ t: "error", reason: why } satisfies Ctl, { target: peer }); return; }
      this.peers.set(pid, peer);
    }
    let key = [...this.keys].find(([, p]) => p === pid)?.[0];
    if (!key) this.keys.set(key = crypto.randomUUID(), pid);
    this.broadcast();
    if (this.match) void this.ctl.send({ t: "start", mid: this.match, map: this.map } satisfies Ctl, { target: peer });
    void this.ctl.send({ t: "seat", pid, key } satisfies Ctl, { target: peer }); // last: with it they're in
  }

  private broadcast() {
    if (!this.core) return;
    this.members = this.core.view();
    const ms = this.phase === "select" ? Math.max(0, Math.round(this.selectEnds - performance.now())) : 0;
    void this.ctl.send({ t: "lobby", members: this.members, phase: this.phase, ms, pick: this.pick, waiting: this.waiting } satisfies Ctl);
    this.emit();
  }

  private fromHost(o: HostOut) {
    if (o.t === "over") {
      this.worker?.terminate(); this.worker = null;
      this.match = null; this.phase = "lobby"; // back to the lobby: ready up for another
      this.waiting = false; clearTimeout(this.waitTimer);
      for (const m of [...(this.core?.members ?? [])]) if (m.away) this.remove(m.pid); // whoever is still away leaves the lobby now
      this.broadcast();
      void this.ctl.send({ t: "over" } satisfies Ctl);
      this.pipe?.onclose?.("Match over");
      return;
    }
    for (const [pid, data] of o.msgs) {
      if (pid === this.me) this.pipe?.onmessage?.(data);
      else this.lagged(`out:${pid}`, () => { if (this.core?.members.some((m) => m.pid === pid && !m.away)) void this.net.send(data, { target: this.peerOf(pid) }); });
    }
  }

  // ---- both ----

  private onCtl(o: Ctl, from: string) {
    if (this.gone || !o || typeof o !== "object") return;
    const core = this.core;
    if (core) { // host: a guest's request
      if (o.t === "hello") return this.onHello(o, from);
      const pid = this.pidOf(from);
      if (o.t === "connect") {
        if (this.worker && core.members.some((m) => m.pid === pid)) this.worker.postMessage({ t: "connect", pid } satisfies HostIn);
      } else if (o.t === "loaded") this.isLoaded(pid);
      else { core.apply(pid, o, this.phase === "select"); this.broadcast(); }
      return;
    }
    // guest: only the host speaks (the first peer to send a lobby is it; the code is the host's)
    if (o.t === "lobby" && Array.isArray(o.members) && (!this.hostId || this.hostId === from) && o.members[0]?.pid === from) {
      this.hostId = from; this.members = o.members; this.error = null; this.pick = asPick(o.pick); this.waiting = o.waiting === true;
      this.phase = o.phase === "select" || o.phase === "match" ? o.phase : "lobby";
      if (this.phase === "select") this.selectEnds = performance.now() + (Number(o.ms) || 0); // their clock, our time base
    } else if (from !== this.hostId && o.t !== "error") return;
    else if (o.t === "start" && typeof o.mid === "string") { this.match = o.mid; this.map = Object.hasOwn(MAPS, o.map) ? o.map : "kiln"; this.phase = "match"; }
    else if (o.t === "seat" && typeof o.pid === "string" && typeof o.key === "string") {
      this.me = o.pid; this.seat = { host: from, key: o.key };
      keep({ code: this.code, host: from, key: o.key, name: this.name });
      if (this.lost) { this.lost = false; this.session++; }
    } else if (o.t === "bye") return this.close(HOST_LEFT, "The host left");
    else if (o.t === "error" && typeof o.reason === "string") { if (this.lost) return this.close(o.reason, "Connection lost"); this.error = o.reason; }
    else if (o.t === "over") { this.match = null; this.phase = "lobby"; this.pipe?.onclose?.("Match over"); }
    this.emit();
  }

  private onNet(data: unknown, from: string) {
    if (typeof data !== "string") return;
    if (this.worker) this.lagged(`in:${from}`, () => this.worker?.postMessage({ t: "in", pid: this.pidOf(from), data } satisfies HostIn));
    else if (from === this.hostId) this.pipe?.onmessage?.(data);
  }

  private onLeave(peer: string) {
    if (this.core) {
      const pid = this.pidOf(peer), m = this.core.members.find((m) => m.pid === pid);
      if (!m) return;
      if (this.phase === "lobby") this.remove(pid);
      else { m.away = true; m.loaded = false; this.worker?.postMessage({ t: "disconnect", pid } satisfies HostIn); this.check(); } // a bot plays until they're back
      this.broadcast();
    } else if (peer === this.hostId && !this.lost && !this.gone) { this.lost = true; this.emit(); void this.mend(); }
  }

  /** Testing only (see `sim`): delays a lane's messages, in order, like a slow connection. */
  private lagged(lane: string, fn: () => void) {
    const [ms = 0, jitter = 0] = this.sim;
    if (!(ms > 0)) return fn();
    const at = Math.max(this.lagLast.get(lane) ?? 0, Date.now() + ms + (Math.random() * 2 - 1) * jitter);
    this.lagLast.set(lane, at);
    setTimeout(fn, at - Date.now());
  }
}
