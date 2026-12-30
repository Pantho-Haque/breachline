// The peer-to-peer party session (p2p.ts) over a fake Trystero network: each player is its own copy of the module
// (its own Party.current, as in its own tab); messages are JSON round-tripped and delivered on the fake clock. The
// host's match worker is a fake that records what it's told. Covers joining, the lobby, hero select on the clock,
// starting the match, the match pipe, leaving, the host leaving, and peers that aren't the host trying to steer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = ((data: unknown, meta: { peerId: string }) => void) | null;
interface FakeRoom { id: string; code: string; actions: Map<string, { onMessage: Handler }>; onPeerJoin: ((p: string) => void) | null; onPeerLeave: ((p: string) => void) | null; gone: boolean }
const NET = ((globalThis as { __p2pnet?: unknown }).__p2pnet ??= { rooms: [] as FakeRoom[], next: "", fail: new Set<string>() }) as { rooms: FakeRoom[]; next: string; fail: Set<string>; offline?: boolean };
const later = (f: () => void) => setTimeout(f, 1);

vi.mock("trystero", () => ({
  get selfId() { return NET.next; },
  getRelaySockets: () => ({ a: { readyState: NET.offline ? 0 : 1 } }),
  joinRoom: (_cfg: unknown, code: string) => {
    const me: FakeRoom = { id: NET.next, code, actions: new Map(), onPeerJoin: null, onPeerLeave: null, gone: false };
    const others = NET.rooms.filter((r) => r.code === code && !r.gone);
    NET.rooms.push(me);
    later(() => { for (const o of others) { if (o.gone || me.gone) continue; o.onPeerJoin?.(me.id); me.onPeerJoin?.(o.id); } });
    const room = {
      makeAction: (name: string) => {
        const a = { onMessage: null as Handler, send: (data: unknown, opts?: { target?: string | string[] }) => {
          const to = opts?.target === undefined ? null : ([] as string[]).concat(opts.target);
          const wire = JSON.stringify(data);
          if (!me.gone) for (const r of NET.rooms) if (r.code === code && !r.gone && r.id !== me.id && (!to || to.includes(r.id))) later(() => { if (!r.gone) r.actions.get(name)?.onMessage?.(JSON.parse(wire), { peerId: me.id }); });
          return Promise.resolve();
        } };
        me.actions.set(name, a);
        return a;
      },
      getPeers: () => Object.fromEntries(NET.rooms.filter((r) => r.code === code && !r.gone && r.id !== me.id).map((r) => [r.id, {}])),
      leave: () => { me.gone = true; for (const r of NET.rooms) if (r.code === code && !r.gone) later(() => r.onPeerLeave?.(me.id)); },
      set onPeerJoin(f: (p: string) => void) { me.onPeerJoin = f; },
      set onPeerLeave(f: (p: string) => void) { me.onPeerLeave = f; },
    };
    return room;
  },
}));

/** The host's match worker: records what it's sent; `reply` plays what the match would send back. */
class FakeWorker {
  static last: FakeWorker | null = null;
  got: { t: string; [k: string]: unknown }[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  terminated = false;
  constructor() { FakeWorker.last = this; }
  postMessage(m: { t: string }) { this.got.push(m); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.onmessage?.({ data }); }
}

type P2P = typeof import("./p2p");
/** A player in their own tab: a fresh copy of p2p.ts whose Trystero id is `id`. */
async function tab(id: string): Promise<P2P> {
  vi.resetModules();
  NET.next = id;
  return import("./p2p");
}
const tick = (ms = 5) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "performance", "Date"] });
  NET.rooms.length = 0; NET.offline = false;
  delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  (globalThis as { location?: unknown }).location = { search: "" };
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  FakeWorker.last = null;
});
afterEach(() => { vi.useRealTimers(); });

/** A host and `n` guests in one party, all in the lobby. */
async function party(n = 1) {
  const H = await tab("host"), host = await H.Party.create("Hana");
  const guests: import("./p2p").Party[] = [];
  for (let i = 0; i < n; i++) {
    const G = await tab(`g${i}`), joined = G.Party.join(host.code, `Guest${i}`);
    await tick(10);
    guests.push(await joined);
  }
  await tick(10);
  return { host, guests };
}

describe("p2p party session", () => {
  it("a guest joins by code: both see the same lobby, the host first; names and changes go through the host", async () => {
    const { host, guests: [g] } = await party(1);
    expect(host.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(host.members.map((m) => [m.pid, m.name, m.host])).toEqual([["host", "Hana", true], ["g0", "Guest0", false]]);
    expect(g!.members).toEqual(host.members);
    g!.change({ t: "team", team: 1 });
    g!.change({ t: "ready", ready: true });
    await tick();
    expect(host.members[1]).toMatchObject({ team: 1, ready: true });
    expect(g!.members[1]).toMatchObject({ team: 1, ready: true });
  });

  it("only the host starts, and only with everyone ready; hero select runs on the host's clock and ends early when all lock", async () => {
    const { host, guests: [g] } = await party(1);
    expect(g!.start()).toBeNull(); // a guest can't start (no lobby core)
    expect(g!.phase).toBe("lobby");
    host.change({ t: "ready", ready: true });
    expect(host.start()).toMatch(/ready/);
    g!.change({ t: "ready", ready: true });
    await tick();
    expect(host.start()).toBeNull();
    await tick();
    expect([host.phase, g!.phase]).toEqual(["select", "select"]);
    expect(g!.selectEnds - performance.now()).toBeGreaterThan(39_000);
    g!.change({ t: "hero", hero: "ammu" }); g!.change({ t: "lock" });
    host.change({ t: "lock" });
    await tick(300); // the host's 200 ms check: everyone's in, a 2 s reveal
    expect(host.match).toBeNull();
    await tick(3_100);
    expect(host.phase).toBe("match");
    expect(g!.phase).toBe("match");
    expect(g!.match).toBe(host.match);
    expect(g!.map).toBe(host.map);
    const init = FakeWorker.last!.got[0]!;
    expect(init).toMatchObject({ t: "init", mid: host.match, map: host.map });
    expect((init.seats as { pid: string; hero: string }[]).find((s) => s.pid === "g0")!.hero).toBe("ammu");
  });

  it("time up with nobody locked: everyone is locked on what they hover, no two teammates on one hero", async () => {
    const { host, guests } = await party(2); // three on team A
    for (const g of guests) g.change({ t: "ready", ready: true });
    host.change({ t: "ready", ready: true });
    await tick();
    host.start();
    await tick();
    for (const g of guests) g.change({ t: "hero", hero: "guard" }); // both hover the same hero
    await tick();
    await tick(40_500);
    await tick(3_500);
    const seats = FakeWorker.last!.got[0]!.seats as { team: number; hero: string }[];
    const a = seats.filter((s) => s.team === 0).map((s) => s.hero);
    expect(new Set(a).size).toBe(a.length);
  });

  it("joining while they pick heroes or play is refused with a reason; a wrong code gives up after three tries", async () => {
    const { host, guests: [g] } = await party(1);
    g!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick();
    host.start();
    await tick();
    const L = await tab("late"), late = L.Party.join(host.code, "Late").catch((e: Error) => e.message);
    await tick(20);
    expect(await late).toMatch(/already picking heroes or playing/);
    expect(host.members).toHaveLength(2);
    const W = await tab("lost"), lost = W.Party.join("ZZZZZZ", "Lost").catch((e: Error) => e.message);
    await tick(14_500);
    expect(await lost).toMatch(/No open party with that code/);
  });

  it("the host picks the map: guests see it, only the host can, an unknown one is random, and the match is on it", async () => {
    const { host, guests: [g] } = await party(1);
    expect([host.pick, g!.pick]).toEqual(["random", "random"]);
    host.setMap("mirpur"); g!.setMap("uttara");
    await tick();
    expect([host.pick, g!.pick]).toEqual(["mirpur", "mirpur"]);
    host.setMap("constructor");
    expect(host.pick).toBe("random");
    host.setMap("mirpur");
    host.change({ t: "ready", ready: true }); g!.change({ t: "ready", ready: true });
    await tick(); host.start(); await tick();
    host.change({ t: "lock" }); g!.change({ t: "lock" });
    await tick(3_500);
    expect([host.map, g!.map, FakeWorker.last!.got[0]!.map]).toEqual(["mirpur", "mirpur", "mirpur"]);
  });

  it("the match pipe: the host plays through its worker; a guest's traffic reaches the worker under the guest's id, and back", async () => {
    const { host, guests: [g] } = await party(1);
    g!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick(); host.start(); await tick();
    host.change({ t: "lock" }); g!.change({ t: "lock" });
    await tick(3_500);
    const w = FakeWorker.last!;
    const hp = host.matchPipe(), gp = g!.matchPipe();
    await tick();
    expect(w.got.filter((m) => m.t === "connect").map((m) => m.pid).sort()).toEqual(["g0", "host"]);
    hp.send("from-host"); gp.send("from-guest");
    await tick();
    expect(w.got.filter((m) => m.t === "in").map((m) => [m.pid, m.data])).toEqual([["host", "from-host"], ["g0", "from-guest"]]);
    const got: string[] = [], hostGot: string[] = [];
    gp.onmessage = (s: string) => got.push(s); hp.onmessage = (s: string) => hostGot.push(s);
    w.reply({ t: "out", msgs: [["g0", "snap-g"], ["host", "snap-h"]] });
    await tick();
    expect([got, hostGot]).toEqual([["snap-g"], ["snap-h"]]);
    expect(gp.host).toBe(false);
    expect(hp.host).toBe(true);
  });

  it("someone who isn't the host can't steer a guest: a fake lobby, start or over from another peer is ignored", async () => {
    const { host, guests: [g] } = await party(2);
    const rogue = (to: string, data: unknown) => { for (const r of NET.rooms) if (r.id === to) r.actions.get("ctl")!.onMessage?.(JSON.parse(JSON.stringify(data)), { peerId: "g1" }); };
    rogue("g0", { t: "lobby", members: [{ pid: "g1", name: "Boss", host: true, team: 0, hero: "rider", ready: true, locked: false, joined: 0 }], phase: "match", ms: 0 });
    expect([g!.phase, g!.members[0]!.pid]).toEqual(["lobby", "host"]);
    rogue("g0", { t: "start", mid: "fake", map: "kiln" });
    expect([g!.phase, g!.match]).toEqual(["lobby", null]);
    // in a real match, a rogue "over" doesn't end it
    g!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick(); for (const m of host.members) if (m.pid === "g1") rogue("host", { t: "ready", ready: true });
    await tick(); host.start(); await tick();
    expect(host.phase).toBe("select");
    host.change({ t: "lock" }); g!.change({ t: "lock" }); rogue("host", { t: "lock" });
    await tick(3_500);
    expect(g!.phase).toBe("match");
    rogue("g0", { t: "over" });
    expect([g!.phase, g!.match]).toEqual(["match", host.match]);
  });

  it("while joining, a lobby from a peer that doesn't list itself as host is ignored: only the host's own lobby lets you in", async () => {
    const { host } = await party(1); // g0 is in the room too
    const N = await tab("new"), joining = N.Party.join(host.code, "New");
    await tick(0); // the import of trystero settles (no peer has met yet: that's 1 ms away)
    const fresh = N.Party.current!;
    // before the host answers, another peer (g0) sends a lobby naming the host as host: not from the host, so not trusted
    for (const r of NET.rooms) if (r.id === "new") r.actions.get("ctl")!.onMessage?.({ t: "lobby", members: [{ pid: "host", name: "Hana", host: true, team: 0, hero: "rider", ready: false, locked: false, joined: 0 }], phase: "lobby", ms: 0 }, { peerId: "g0" });
    expect(fresh.members).toEqual([]);
    await tick(10);
    await joining;
    expect(fresh.members.map((m) => m.pid)).toEqual(["host", "g0", "new"]);
  });

  it("leaving: a guest who leaves the lobby is gone; one who drops mid-match is botted, then removed when it ends", async () => {
    const { host, guests: [g0, g1] } = await party(2);
    g1!.leave();
    await tick();
    expect(host.members.map((m) => m.pid)).toEqual(["host", "g0"]);
    g0!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick(); host.start(); await tick();
    host.change({ t: "lock" }); g0!.change({ t: "lock" });
    await tick(3_500);
    const w = FakeWorker.last!;
    g0!.leave();
    await tick();
    expect(w.got.at(-1)).toEqual({ t: "disconnect", pid: "g0" });
    expect(host.members.map((m) => m.pid)).toEqual(["host", "g0"]); // the seat stays for the match
    w.reply({ t: "over" });
    await tick();
    expect(w.terminated).toBe(true);
    expect([host.phase, host.match]).toEqual(["lobby", null]);
    expect(host.members.map((m) => m.pid)).toEqual(["host"]);
  });

  it("the host leaving tells the guest, and closes its match pipe", async () => {
    const { host, guests: [g] } = await party(1);
    const pipe = g!.matchPipe(), closed: string[] = [];
    pipe.onclose = (why: string) => closed.push(why);
    void host.leave();
    await tick();
    expect(g!.error).toMatch(/host left/);
    expect([g!.members, g!.phase, g!.match]).toEqual([[], "lobby", null]); // not stuck in hero select or a dead match
    expect(closed).toEqual(["The host left"]);
  });

  it("the match ending sends everyone back to the lobby, where they ready up again", async () => {
    const { host, guests: [g] } = await party(1);
    g!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick(); host.start(); await tick();
    host.change({ t: "lock" }); g!.change({ t: "lock" });
    await tick(3_500);
    const pipe = g!.matchPipe(), closed: string[] = [];
    pipe.onclose = (why: string) => closed.push(why);
    FakeWorker.last!.reply({ t: "over" });
    await tick();
    expect([g!.phase, g!.match]).toEqual(["lobby", null]);
    expect(closed).toEqual(["Match over"]);
    expect(host.members.every((m) => !m.ready && !m.locked)).toBe(true);
    expect(host.start()).toMatch(/ready/);
  });

  /** A host and a guest in a match, both loaded. */
  async function playing() {
    const { host, guests: [g] } = await party(1);
    g!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick(); host.start(); await tick();
    host.change({ t: "lock" }); g!.change({ t: "lock" });
    await tick(3_500);
    return { host, g: g!, w: FakeWorker.last! };
  }
  /** The connection between everyone in the room and `id` breaks, with no goodbye. */
  const cut = (id: string) => { const r = NET.rooms.find((x) => x.id === id && !x.gone)!; r.gone = true; for (const o of NET.rooms) if (!o.gone && o.code === r.code) { o.onPeerLeave?.(id); r.onPeerLeave?.(o.id); } };

  it("the match clock waits until everyone has loaded, or a minute", async () => {
    const { host, g, w } = await playing(), went = () => w.got.some((m) => m.t === "go");
    expect([host.waiting, g.waiting]).toEqual([true, true]);
    host.loaded(); await tick();
    expect(went()).toBe(false);
    expect(g.members.map((m) => m.loaded)).toEqual([true, false]);
    g.loaded(); await tick();
    expect([went(), host.waiting, g.waiting]).toEqual([true, false, false]);
  });
  it("...and does not wait for someone who left, nor for ever", async () => {
    const a = await playing();
    a.host.loaded(); void a.g.leave(); await tick();
    expect(a.w.got.some((m) => m.t === "go")).toBe(true);
    const b = await playing();
    b.host.loaded(); await tick(58_000);
    expect(b.w.got.some((m) => m.t === "go")).toBe(false);
    await tick(3_000);
    expect(b.w.got.some((m) => m.t === "go")).toBe(true);
  });

  it("a broken connection mends itself: the guest gets the same seat back in the running match", async () => {
    const { host, g, w } = await playing(), closed: string[] = [];
    g.matchPipe().onclose = (why: string) => closed.push(why);
    await tick();
    cut("g0");
    expect([g.lost, g.phase, host.members[1]!.away]).toEqual([true, "match", true]);
    expect(w.got.at(-1)).toEqual({ t: "disconnect", pid: "g0" });
    await tick(9_000);
    expect([g.lost, g.session, g.me, closed]).toEqual([false, 1, "g0", []]);
    expect(host.members.map((m) => [m.pid, m.away])).toEqual([["host", false], ["g0", false]]);
    g.matchPipe(); await tick();
    expect(w.got.at(-1)).toEqual({ t: "connect", pid: "g0" });
  });

  it("a reload: a new peer with the seat's key is the same player; without it, the match is closed to them", async () => {
    const kept = new Map<string, string>();
    (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) };
    const { host, w } = await playing();
    cut("g0");
    const N = await tab("g0-reloaded"), back = N.Party.back();
    await tick(20);
    const me = await back;
    expect([me.me, me.match, me.phase]).toEqual(["g0", host.match, "match"]);
    expect(host.members.map((m) => [m.pid, m.away])).toEqual([["host", false], ["g0", false]]);
    const got: string[] = [];
    me.matchPipe().onmessage = (s: string) => got.push(s);
    await tick();
    expect(w.got.at(-1)).toEqual({ t: "connect", pid: "g0" });
    w.reply({ t: "out", msgs: [["g0", "snap"]] }); await tick();
    expect(got).toEqual(["snap"]);
    kept.clear();
    const S = await tab("stranger"), no = S.Party.join(host.code, "Stranger").catch((e: Error) => e.message);
    await tick(20);
    expect(await no).toMatch(/already picking heroes or playing/);
    await expect(S.Party.back()).rejects.toThrow(/No open party/);
  });

  it("the host vanishing without a goodbye: the guest tries for a minute, then says it can't reach them", async () => {
    const { g } = await playing(), closed: string[] = [];
    g.matchPipe().onclose = (why: string) => closed.push(why);
    cut("host");
    expect([g.lost, g.error]).toEqual([true, null]);
    await tick(75_000);
    expect([g.lost, g.match, closed]).toEqual([false, null, ["Connection lost"]]);
    expect(g.error).toMatch(/couldn't reach the host/i);
  });

  it("no internet says so, and a code that can't exist is refused at once", async () => {
    NET.offline = true;
    const A = await tab("a"), off = A.Party.join("ABCDEF", "Ana").catch((e: Error) => e.message);
    await tick(12_500);
    expect(await off).toMatch(/internet/);
    expect(await A.Party.join("ABCDE0", "Ana").catch((e: Error) => e.message)).toMatch(/No open party/);
  });

  /** This browser's shared storage (every tab of one person). */
  const browser = () => { const kv = new Map<string, string>(); return { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) }; };
  const store = (s: unknown) => { (globalThis as { localStorage?: unknown }).localStorage = s; };

  it("the host reloads and opens their own link: the host again, same code and seats, and the guests never leave", async () => {
    const mine = browser(); store(mine);
    const { host, guests: [g] } = await party(1);
    host.setMode("teamdm"); host.setMap("mirpur");
    store(browser()); g!.change({ t: "team", team: 1 }); await tick(); store(mine); host.setMap("mirpur");
    for (const r of NET.rooms) if (r.id === "host") { r.gone = true; for (const o of NET.rooms) if (!o.gone) later(() => o.onPeerLeave?.("host")); } // the page is gone
    await tick();
    expect(g!.lost).toBe(true);
    const H2 = await tab("host-again"), kept = H2.Party.hosted(host.code)!;
    expect(H2.Party.hosted("ZZZZZZ")).toBeNull();
    const back = H2.Party.resume(kept);
    await tick(20);
    const h2 = await back;
    await tick(20);
    expect([h2.host, h2.code, h2.me, h2.mode, h2.pick]).toEqual([true, host.code, "host", "teamdm", "mirpur"]);
    expect(h2.members.map((m) => [m.pid, m.host, m.team, m.away])).toEqual([["host", true, 0, false], ["g0", false, 1, false]]);
    expect([g!.lost, g!.members.length, g!.me, g!.mode]).toEqual([false, 2, "g0", "teamdm"]);
    // and it works: ready, start, play
    h2.change({ t: "ready", ready: true }); g!.change({ t: "ready", ready: true }); await tick();
    expect(h2.start()).toBeNull();
    await h2.leave();
    expect(H2.Party.hosted()).toBeNull(); // left on purpose: nothing to come back to
    store(undefined);
  });

  it("the host's page goes away in a match: the match is over, the party is in its lobby when they're back; who doesn't return loses the seat", async () => {
    const mine = browser(); store(mine);
    const { host, guests: [g, gone] } = await party(2);
    for (const p of [host, g!, gone!]) p.change({ t: "ready", ready: true });
    await tick(); host.start(); await tick();
    for (const p of [host, g!, gone!]) p.change({ t: "lock" });
    await tick(3_500);
    const pipe = g!.matchPipe(); let why = ""; pipe.onclose = (w) => { why = w; };
    await gone!.leave(); await tick(); // only one of the two will be there
    for (const r of NET.rooms) if (r.id === "host") { r.gone = true; for (const o of NET.rooms) if (!o.gone) later(() => o.onPeerLeave?.(r.id)); }
    await tick();
    const H2 = await tab("host-again"), back = H2.Party.resume(H2.Party.hosted()!);
    await tick(20);
    const h2 = await back;
    await tick(20);
    expect([why, g!.phase, g!.match, g!.lost]).toEqual(["Match over", "lobby", null, false]);
    expect(h2.members.map((m) => [m.pid, m.away])).toEqual([["host", false], ["g0", false], ["g1", true]]);
    await tick(31_000);
    expect(h2.members.map((m) => m.pid)).toEqual(["host", "g0"]);
    await h2.leave(); store(undefined);
  });

  it("the host ends the match: everyone is back in the lobby, still a party", async () => {
    const { host, guests: [g] } = await party(1);
    for (const p of [host, g!]) p.change({ t: "ready", ready: true });
    await tick(); host.setMode("nonsense"); expect(host.mode).toBe("standard"); host.setMode("deathmatch"); host.start(); await tick();
    for (const p of [host, g!]) p.change({ t: "lock" });
    await tick(3_500);
    expect(FakeWorker.last!.got[0]).toMatchObject({ t: "init", mode: "deathmatch" });
    g!.endMatch(); expect(host.phase).toBe("match"); // a guest can't
    host.endMatch(); await tick();
    expect([host.phase, g!.phase, host.members.length, FakeWorker.last!.terminated]).toEqual(["lobby", "lobby", 2, true]);
  });
});
