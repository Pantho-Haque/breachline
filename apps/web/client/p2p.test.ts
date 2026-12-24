// The peer-to-peer party session (p2p.ts) over a fake Trystero network: each player is its own copy of the module
// (its own Party.current, as in its own tab); messages are JSON round-tripped and delivered on the fake clock. The
// host's match worker is a fake that records what it's told. Covers joining, the lobby, hero select on the clock,
// starting the match, the match pipe, leaving, the host leaving, and peers that aren't the host trying to steer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = ((data: unknown, meta: { peerId: string }) => void) | null;
interface FakeRoom { id: string; code: string; actions: Map<string, { onMessage: Handler }>; onPeerJoin: ((p: string) => void) | null; onPeerLeave: ((p: string) => void) | null; gone: boolean }
const NET = ((globalThis as { __p2pnet?: unknown }).__p2pnet ??= { rooms: [] as FakeRoom[], next: "", fail: new Set<string>() }) as { rooms: FakeRoom[]; next: string; fail: Set<string> };
const later = (f: () => void) => setTimeout(f, 1);

vi.mock("trystero", () => ({
  get selfId() { return NET.next; },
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
          for (const r of NET.rooms) if (r.code === code && !r.gone && r.id !== me.id && (!to || to.includes(r.id))) later(() => { if (!r.gone && !me.gone) r.actions.get(name)?.onMessage?.(JSON.parse(wire), { peerId: me.id }); });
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
  NET.rooms.length = 0;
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
    g!.change({ t: "hero", hero: "mend" }); g!.change({ t: "lock" });
    host.change({ t: "lock" });
    await tick(300); // the host's 200 ms check: everyone's in, a 2 s reveal
    expect(host.match).toBeNull();
    await tick(2_100);
    expect(host.phase).toBe("match");
    expect(g!.phase).toBe("match");
    expect(g!.match).toBe(host.match);
    expect(g!.map).toBe(host.map);
    const init = FakeWorker.last!.got[0]!;
    expect(init).toMatchObject({ t: "init", mid: host.match, map: host.map });
    expect((init.seats as { pid: string; hero: string }[]).find((s) => s.pid === "g0")!.hero).toBe("mend");
  });

  it("time up with nobody locked: everyone is locked on what they hover, no two teammates on one hero", async () => {
    const { host, guests } = await party(2); // three on team A
    for (const g of guests) g.change({ t: "ready", ready: true });
    host.change({ t: "ready", ready: true });
    await tick();
    host.start();
    await tick();
    for (const g of guests) g.change({ t: "hero", hero: "anvil" }); // both hover the same hero
    await tick();
    await tick(40_500);
    await tick(2_500);
    const seats = FakeWorker.last!.got[0]!.seats as { team: number; hero: string }[];
    const a = seats.filter((s) => s.team === 0).map((s) => s.hero);
    expect(new Set(a).size).toBe(a.length);
  });

  it("joining while they pick heroes or play is refused with a reason; a wrong code gives up after two tries", async () => {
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
    await tick(24_500);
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
    await tick(2_500);
    expect([host.map, g!.map, FakeWorker.last!.got[0]!.map]).toEqual(["mirpur", "mirpur", "mirpur"]);
  });

  it("the match pipe: the host plays through its worker; a guest's traffic reaches the worker under the guest's id, and back", async () => {
    const { host, guests: [g] } = await party(1);
    g!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick(); host.start(); await tick();
    host.change({ t: "lock" }); g!.change({ t: "lock" });
    await tick(2_500);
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
    rogue("g0", { t: "lobby", members: [{ pid: "g1", name: "Boss", host: true, team: 0, hero: "kestrel", ready: true, locked: false, joined: 0 }], phase: "match", ms: 0 });
    expect([g!.phase, g!.members[0]!.pid]).toEqual(["lobby", "host"]);
    rogue("g0", { t: "start", mid: "fake", map: "kiln" });
    expect([g!.phase, g!.match]).toEqual(["lobby", null]);
    // in a real match, a rogue "over" doesn't end it
    g!.change({ t: "ready", ready: true }); host.change({ t: "ready", ready: true });
    await tick(); for (const m of host.members) if (m.pid === "g1") rogue("host", { t: "ready", ready: true });
    await tick(); host.start(); await tick();
    expect(host.phase).toBe("select");
    host.change({ t: "lock" }); g!.change({ t: "lock" }); rogue("host", { t: "lock" });
    await tick(2_500);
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
    for (const r of NET.rooms) if (r.id === "new") r.actions.get("ctl")!.onMessage?.({ t: "lobby", members: [{ pid: "host", name: "Hana", host: true, team: 0, hero: "kestrel", ready: false, locked: false, joined: 0 }], phase: "lobby", ms: 0 }, { peerId: "g0" });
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
    await tick(2_500);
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
    host.leave();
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
    await tick(2_500);
    const pipe = g!.matchPipe(), closed: string[] = [];
    pipe.onclose = (why: string) => closed.push(why);
    FakeWorker.last!.reply({ t: "over" });
    await tick();
    expect([g!.phase, g!.match]).toEqual(["lobby", null]);
    expect(closed).toEqual(["Match over"]);
    expect(host.members.every((m) => !m.ready && !m.locked)).toBe(true);
    expect(host.start()).toMatch(/ready/);
  });
});
