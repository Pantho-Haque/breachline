// Online with friends, peer to peer: no game server. The host's tab runs the lobby (PartyCore) and, in a Web Worker,
// the match (host.worker.ts). Guests connect to the host over WebRTC data channels. Trystero finds the peers through
// public Nostr relays: they only pass the connection offers (encrypted); game data goes browser to browser.
// The session outlives page changes (lobby → match) as a module singleton; a reload leaves the party.
import { PROTOCOL, PartyCore, type PartyView } from "@breachline/game";
import type { HostIn, HostOut } from "./host.worker";

/** A message pipe to the match: what OnlineLink reads and writes (JSON strings). */
export interface Pipe { send(s: string): void; onmessage: ((s: string) => void) | null; onclose: ((why: string) => void) | null; host?: boolean; }

/** Lobby traffic. Guest → host: hello, hero, team, ready, connect (my match view is up). Host → guest: lobby, start, error, over. */
type Ctl =
  | { t: "hello"; name: string } | { t: "hero"; hero: string } | { t: "team"; team: 0 | 1 } | { t: "ready"; ready: boolean } | { t: "connect" }
  | { t: "lobby"; members: PartyView } | { t: "start"; mid: string } | { t: "error"; reason: string } | { t: "over" };

type Room = ReturnType<(typeof import("trystero"))["joinRoom"]>;
type Action = { send(data: unknown, opts?: { target?: string | string[] }): Promise<unknown>; onMessage: ((data: unknown, meta: { peerId: string }) => void) | null };

const APP = `breachline-p${PROTOCOL}`; // pages on another protocol never meet
const CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
const JOIN_MS = 20_000;

export class Party {
  static current: Party | null = null;
  members: PartyView = [];
  error: string | null = null;
  /** the match id once the host has started */
  match: string | null = null;
  /** bumps on every change (React reads it with useSyncExternalStore) */
  version = 0;
  private hostId: string | null = null;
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

  /** Joins a friend's party by its code; resolves once the host has let us in. */
  static async join(code: string, name: string) {
    const p = await Party.open(code, false, name);
    return new Promise<Party>((ok, fail) => {
      const timer = setTimeout(() => { p.leave(); fail(new Error("No open party with that code. Check it, and that the host still has the lobby open.")); }, JOIN_MS);
      const off = p.subscribe(() => {
        if (p.members.length) { clearTimeout(timer); off(); ok(p); }
        else if (p.error) { clearTimeout(timer); off(); p.leave(); fail(new Error(p.error)); }
      });
    });
  }

  private static async open(code: string, host: boolean, name: string) {
    Party.current?.leave();
    const { joinRoom, selfId } = await import("trystero"); // client only, and only when someone plays online
    let p: Party | null = null;
    const room = joinRoom({ appId: APP }, code, {
      onJoinError: () => { if (p && !p.members.length) { p.error = "Couldn't connect to the host directly. Your network (or theirs) may block peer-to-peer play."; p.emit(); } },
    });
    p = new Party(code, host, selfId, room, name);
    p.ctl = room.makeAction("ctl") as unknown as Action;
    p.net = room.makeAction("net") as unknown as Action;
    p.ctl.onMessage = (data, { peerId }) => p!.onCtl(data as Ctl, peerId);
    p.net.onMessage = (data, { peerId }) => p!.onNet(data, peerId);
    room.onPeerJoin = (peer) => { if (!host) void p!.ctl.send({ t: "hello", name } satisfies Ctl, { target: peer }); };
    room.onPeerLeave = (peer) => p!.onLeave(peer);
    Party.current = p;
    return p;
  }

  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private emit() { this.version++; for (const f of [...this.subs]) f(); }

  /** Your own lobby change: hero, team or ready. */
  change(o: Extract<Ctl, { t: "hero" | "team" | "ready" }>) {
    if (this.core) { this.core.apply(this.me, o); this.broadcast(); }
    else if (this.hostId) void this.ctl.send(o, { target: this.hostId });
  }

  /** Host: seat everyone and start the match in a worker thread. Returns why not, or null. */
  start(): string | null {
    const core = this.core;
    if (!core || this.match) return null;
    const why = core.cantStart(this.me);
    if (why) return why;
    const seats = core.seat(), mid = crypto.randomUUID(), seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const w = new Worker(new URL("./host.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<HostOut>) => this.fromHost(e.data);
    w.onerror = (e) => console.error("match worker", e.message);
    w.postMessage({ t: "init", mid, seats, seed } satisfies HostIn);
    this.worker = w;
    this.match = mid;
    const guests = seats.map((s) => s.pid).filter((pid) => pid !== this.me);
    if (guests.length) void this.ctl.send({ t: "start", mid } satisfies Ctl, { target: guests });
    this.broadcast();
    return null;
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

  leave() {
    this.worker?.terminate();
    this.worker = null;
    try { this.room.leave(); } catch { /* already gone */ }
    if (Party.current === this) Party.current = null;
    this.subs.clear();
  }

  // ---- host ----

  private broadcast() {
    if (!this.core) return;
    this.members = this.core.view();
    void this.ctl.send({ t: "lobby", members: this.members } satisfies Ctl);
    this.emit();
  }

  private fromHost(o: HostOut) {
    if (o.t === "over") {
      this.worker?.terminate(); this.worker = null;
      this.match = null; // back to the lobby: ready up for another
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
        const why = this.match ? "That party's match has already started." : core.join(from, typeof o.name === "string" ? o.name : "", Date.now());
        if (why) void this.ctl.send({ t: "error", reason: why } satisfies Ctl, { target: from });
        else this.broadcast();
      } else if (o.t === "connect") {
        if (this.worker && core.members.some((m) => m.pid === from)) this.worker.postMessage({ t: "connect", pid: from } satisfies HostIn);
      } else { core.apply(from, o); this.broadcast(); }
      return;
    }
    // guest: only the host speaks (the first peer to send a lobby is it; the code is the host's)
    if (o.t === "lobby" && Array.isArray(o.members) && (!this.hostId || this.hostId === from) && o.members[0]?.pid === from) {
      this.hostId = from; this.members = o.members; this.error = null;
    } else if (from !== this.hostId && o.t !== "error") return;
    else if (o.t === "start" && typeof o.mid === "string") this.match = o.mid;
    else if (o.t === "error" && typeof o.reason === "string") this.error = o.reason;
    else if (o.t === "over") { this.match = null; this.pipe?.onclose?.("Match over"); }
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
      this.error = "The host left the party.";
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
