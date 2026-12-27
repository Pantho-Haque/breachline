// Online with friends, peer to peer: no game server. The host's tab runs the lobby (PartyCore) and, in a Web Worker,
// the match (host.worker.ts). Guests connect to the host over WebRTC data channels. Trystero finds the peers through
// public Nostr relays: they only pass the connection offers (encrypted); game data goes browser to browser.
// The session outlives page changes (lobby → match) as a module singleton; a reload leaves the party.
import { MAPS, PROTOCOL, PartyCore, type MapId, type PartyView } from "@tokkor/game";
import type { HostIn, HostOut } from "./host.worker";

/** A message pipe to the match: what OnlineLink reads and writes (JSON strings). */
export interface Pipe { send(s: string): void; onmessage: ((s: string) => void) | null; onclose: ((why: string) => void) | null; host?: boolean; }

/**
 * Lobby traffic. Guest → host: hello, team, ready (lobby); hero, lock (hero select); connect (my match view is up).
 * Host → guest: lobby (members, the phase, and the ms left in hero select), start, error, over.
 */
type Ctl =
  | { t: "hello"; name: string } | { t: "hero"; hero: string } | { t: "lock" } | { t: "team"; team: 0 | 1 } | { t: "ready"; ready: boolean } | { t: "connect" }
  | { t: "lobby"; members: PartyView; phase: Phase; ms: number; pick?: MapPick } | { t: "start"; mid: string; map: MapId } | { t: "error"; reason: string } | { t: "over" };
/** lobby: teams and ready · select: hero select on the clock · match: playing */
export type MapPick = MapId | "random";
export type Phase = "lobby" | "select" | "match";

type Room = ReturnType<(typeof import("trystero"))["joinRoom"]>;
type Action = { send(data: unknown, opts?: { target?: string | string[] }): Promise<unknown>; onMessage: ((data: unknown, meta: { peerId: string }) => void) | null };

const APP = `tokkor-p${PROTOCOL}`; // pages on another protocol never meet
const CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
const JOIN_MS = 12_000; // per try (two tries); a normal join takes about 3 s
const MEET_MS = 10_000; // once the host has answered, this much longer to get a connection through
/**
 * The public relays both sides meet on: any one that works is enough. Named here because the library's own list is
 * nearly half dead (27 December 2026: 12 of 29 were gone or refused our messages; these carried every one). To check them again
 * or find others: https://nostr.watch
 */
const RELAYS = ["relay-dev.gulugulu.moe", "nostr.red5d.dev", "relay.grigic.org", "relay.hackshed.dev", "relay.flashapp.me", "relay.degmods.com", "nostr.rblb.it", "nos.lol"].map((h) => `wss://${h}`);
export const NO_PARTY = "No open party with that code. Check the code, and ask your friend to keep the party open.";
export const BLOCKED = "We found the party, but your networks won't connect to each other. Get on the same Wi-Fi, or try a phone's hotspot, and join again.";

/** Relay logins for networks that block direct connections (app/api/ice); none set up, or no answer: direct only. */
const turn = async (): Promise<{ urls: string | string[]; username?: string; credential?: string }[]> => {
  try { const r = await fetch("/api/ice", { signal: AbortSignal.timeout(2500) }), v: unknown = r.ok ? await r.json() : []; return Array.isArray(v) ? v : []; } catch { return []; }
};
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
  /** joining: the host's side has answered through the relays, so the party is there */
  met = false;
  private ctl!: Action;
  private net!: Action;
  private core: PartyCore | null = null;
  private worker: Worker | null = null;
  private pipe: Pipe | null = null;
  private subs = new Set<() => void>();
  private sim: number[] = []; // testing: ?netsim=75,15 on the host's lobby page delays each message 75 ± 15 ms each way
  private lagLast = new Map<string, number>();

  private constructor(readonly code: string, readonly host: boolean, readonly me: string, private room: Room, private name: string) {}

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
   * Joins a friend's party by its code; resolves once the host has let us in. Two tries: the library calls out for
   * about 8 s and then only once a minute, so when the relays drop those first calls, only a fresh start gets through.
   */
  static async join(code: string, name: string, stop?: AbortSignal) {
    for (let i = 0; i < 2; i++) {
      const p = await Party.knock(code, name, stop);
      if (p.members.length) return p;
      if (p.met) throw new Error(BLOCKED); // they answered: calling again won't open their network
    }
    throw new Error(NO_PARTY);
  }

  /** One try at joining: the party, without members if we didn't get in in time. Rejects when the host says no, or on `stop`. */
  private static async knock(code: string, name: string, stop?: AbortSignal) {
    const p = await Party.open(code, false, name);
    return new Promise<Party>((ok, fail) => {
      const quit = async () => { clearTimeout(timer); stop?.removeEventListener("abort", halt); off(); await p.leave(); };
      const halt = () => void quit().then(() => fail(new DOMException("Stopped", "AbortError")));
      const late = () => { if (p.met && !more) { more = true; timer = setTimeout(late, MEET_MS); } else void quit().then(() => ok(p)); };
      let more = false, timer = setTimeout(late, JOIN_MS);
      if (stop?.aborted) return halt();
      stop?.addEventListener("abort", halt);
      const off = p.subscribe(() => {
        if (p.members.some((m) => m.pid === p.me)) { clearTimeout(timer); stop?.removeEventListener("abort", halt); off(); ok(p); } // the host lists us: we're in
        else if (p.error) { const why = p.error; void quit().then(() => fail(new Error(why))); }
      });
    });
  }

  private static async open(code: string, host: boolean, name: string) {
    await Party.current?.leave();
    const [{ joinRoom, selfId }, turnConfig] = await Promise.all([import("trystero"), turn()]); // client only, and only when someone plays online
    let p: Party | null = null;
    const Rtc = globalThis.RTCPeerConnection && class extends RTCPeerConnection {
      // an answer or an offer from the other side: they are there, whether or not a direct connection comes of it
      setRemoteDescription(d?: RTCSessionDescriptionInit) { if (p && !p.met) { p.met = true; p.emit(); } return super.setRemoteDescription(d!); }
    };
    const room = joinRoom({ appId: APP, relayConfig: { urls: RELAYS }, turnConfig: turnConfig as never, rtcPolyfill: Rtc }, code, {
      onJoinError: () => { if (p && !p.host && !p.members.length) { p.error = BLOCKED; p.emit(); } },
    });
    p = new Party(code, host, selfId, room, name);
    p.ctl = room.makeAction("ctl") as unknown as Action;
    p.net = room.makeAction("net") as unknown as Action;
    p.ctl.onMessage = (data, { peerId }) => p!.onCtl(data as Ctl, peerId);
    p.net.onMessage = (data, { peerId }) => p!.onNet(data, peerId);
    room.onPeerJoin = (peer) => { if (!host) void p!.ctl.send({ t: "hello", name } satisfies Ctl, { target: peer }); };
    room.onPeerLeave = (peer) => p!.onLeave(peer);
    Party.current = p;
    Party.changed();
    return p;
  }

  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private emit() { this.version++; for (const f of [...this.subs]) f(); if (Party.current === this) Party.changed(); }

  /** Your own change: team or ready in the lobby; hero or lock in hero select. */
  change(o: Extract<Ctl, { t: "hero" | "lock" | "team" | "ready" }>) {
    if (this.core) { this.core.apply(this.me, o, this.phase === "select"); this.broadcast(); }
    else if (this.hostId) void this.ctl.send(o, { target: this.hostId });
  }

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
    const guests = seats.map((s) => s.pid).filter((pid) => pid !== this.me);
    if (guests.length) void this.ctl.send({ t: "start", mid, map } satisfies Ctl, { target: guests });
    this.broadcast();
  }

  /** The match connection for this tab's game: to the worker for the host, over WebRTC to the host for a guest. */
  matchPipe(): Pipe {
    const pipe: Pipe = {
      send: (s) => {
        if (this.worker) this.worker.postMessage({ t: "in", pid: this.me, data: s } satisfies HostIn);
        else if (this.hostId) void this.net.send(s, { target: this.hostId });
      },
      onmessage: null, onclose: null, host: this.host,
    };
    this.pipe = pipe;
    if (this.worker) this.worker.postMessage({ t: "connect", pid: this.me } satisfies HostIn);
    else if (this.hostId) void this.ctl.send({ t: "connect" } satisfies Ctl, { target: this.hostId });
    return pipe;
  }

  /** Leaves; await it before joining the same code again (the library hands back a room it is still closing). */
  async leave() {
    if (this.selectTimer) clearInterval(this.selectTimer);
    this.worker?.terminate();
    this.worker = null;
    if (Party.current === this) { Party.current = null; Party.changed(); }
    this.subs.clear();
    try { await this.room.leave(); } catch { /* already gone */ }
  }

  // ---- host ----

  private broadcast() {
    if (!this.core) return;
    this.members = this.core.view();
    const ms = this.phase === "select" ? Math.max(0, Math.round(this.selectEnds - performance.now())) : 0;
    void this.ctl.send({ t: "lobby", members: this.members, phase: this.phase, ms, pick: this.pick } satisfies Ctl);
    this.emit();
  }

  private fromHost(o: HostOut) {
    if (o.t === "over") {
      this.worker?.terminate(); this.worker = null;
      this.match = null; this.phase = "lobby"; // back to the lobby: ready up for another
      const here = this.room.getPeers(); // whoever left during the match leaves the lobby now
      for (const m of [...(this.core?.members ?? [])]) if (m.pid !== this.me && !(m.pid in here)) this.core!.leave(m.pid);
      this.broadcast();
      void this.ctl.send({ t: "over" } satisfies Ctl);
      this.pipe?.onclose?.("Match over");
      return;
    }
    for (const [pid, data] of o.msgs) {
      if (pid === this.me) this.pipe?.onmessage?.(data);
      else this.lagged(`out:${pid}`, () => void this.net.send(data, { target: pid }));
    }
  }

  // ---- both ----

  private onCtl(o: Ctl, from: string) {
    if (!o || typeof o !== "object") return;
    const core = this.core;
    if (core) { // host: a guest's request
      if (o.t === "hello") {
        const why = this.phase !== "lobby" ? "That party is already picking heroes or playing. Join when they're back in the lobby." : core.join(from, typeof o.name === "string" ? o.name : "", Date.now());
        if (why) void this.ctl.send({ t: "error", reason: why } satisfies Ctl, { target: from });
        else this.broadcast();
      } else if (o.t === "connect") {
        if (this.worker && core.members.some((m) => m.pid === from)) this.worker.postMessage({ t: "connect", pid: from } satisfies HostIn);
      } else { core.apply(from, o, this.phase === "select"); this.broadcast(); }
      return;
    }
    // guest: only the host speaks (the first peer to send a lobby is it; the code is the host's)
    if (o.t === "lobby" && Array.isArray(o.members) && (!this.hostId || this.hostId === from) && o.members[0]?.pid === from) {
      this.hostId = from; this.members = o.members; this.error = null; this.pick = asPick(o.pick);
      this.phase = o.phase === "select" || o.phase === "match" ? o.phase : "lobby";
      if (this.phase === "select") this.selectEnds = performance.now() + (Number(o.ms) || 0); // their clock, our time base
    } else if (from !== this.hostId && o.t !== "error") return;
    else if (o.t === "start" && typeof o.mid === "string") { this.match = o.mid; this.map = Object.hasOwn(MAPS, o.map) ? o.map : "kiln"; this.phase = "match"; }
    else if (o.t === "error" && typeof o.reason === "string") this.error = o.reason;
    else if (o.t === "over") { this.match = null; this.phase = "lobby"; this.pipe?.onclose?.("Match over"); }
    this.emit();
  }

  private onNet(data: unknown, from: string) {
    if (typeof data !== "string") return;
    if (this.worker) this.lagged(`in:${from}`, () => this.worker?.postMessage({ t: "in", pid: from, data } satisfies HostIn));
    else if (from === this.hostId) this.pipe?.onmessage?.(data);
  }

  private onLeave(peer: string) {
    if (this.core) {
      if (!this.core.members.some((m) => m.pid === peer)) return;
      this.worker?.postMessage({ t: "disconnect", pid: peer } satisfies HostIn); // a bot takes the seat
      if (!this.match) this.core.leave(peer);
      this.broadcast();
    } else if (peer === this.hostId) {
      this.error = "The host left, so this party is closed.";
      this.members = []; this.phase = "lobby"; this.match = null; // nobody's screen waits for a host who is gone
      this.pipe?.onclose?.("The host left");
      this.emit();
    }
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
