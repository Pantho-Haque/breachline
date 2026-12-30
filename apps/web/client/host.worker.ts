// The match server, in the host's tab: a Web Worker so the host's own rendering (and a background tab's slowed
// timers) can't stall everyone's match. Runs RoomCore: 30 ticks a second
// against the wall clock, one snapshot diff per player per tick. The page (p2p.ts) relays peers' messages in and out.
import { BotController, MAPS, MODES, NET, RoomCore, TIMINGS, createMatch, freeMode, seatPlayers, type MapId, type Mode, type Seat } from "@tokkor/game";

export type HostIn =
  | { t: "init"; mid: string; seats: Seat[]; seed: number; map: MapId; mode: Mode }
  | { t: "connect" | "disconnect"; pid: string }
  | { t: "in"; pid: string; data: string }
  | { t: "go" } // everyone has loaded (or had their time): the first round's clock may run
  | { t: "test"; phaseT?: number; score?: [number, number]; still?: boolean; charge?: string; place?: Record<string, { x: number; z: number; yaw: number }> };
/** out: this tick's messages, [player, JSON] each; over: the match ended */
export type HostOut = { t: "out"; msgs: [string, string][] } | { t: "over" };

let room: RoomCore | null = null, bots: BotController | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let started = 0, done = 0, held = true;
const post = (o: HostOut) => (self as unknown as Worker).postMessage(o);

function tick() {
  if (!room) return;
  const m = room.m, now = Date.now();
  if (!started) started = now;
  const due = Math.floor((now - started) / (NET.tick * 1000));
  if (due - done > 10) done = due - 1; // stalled (the machine slept): don't fast-forward the match
  const msgs: [string, string][] = [];
  while (done < due) {
    done++;
    if (held) { // they can walk and buy meanwhile
      m.phaseT = m.phaseTotal;
      if (freeMode(m)) { m.clock = MODES[m.mode].clock; for (const p of m.players) p.safeUntil = m.time + 1; } // no buy phase to wait in: nobody can be hurt yet
    }
    for (const [pid, msg] of room.tick()) msgs.push([pid, JSON.stringify(msg)]);
    if (m.over || m.time > TIMINGS.matchClock + 5) {
      if (msgs.length) post({ t: "out", msgs });
      if (timer) clearInterval(timer);
      timer = null; room = null;
      post({ t: "over" });
      return;
    }
  }
  if (msgs.length) post({ t: "out", msgs });
}

self.onmessage = (e: MessageEvent<HostIn>) => {
  const msg = e.data;
  if (msg.t === "init") {
    const m = createMatch({ map: Object.hasOwn(MAPS, msg.map) ? msg.map : "kiln", players: seatPlayers(msg.seats), seed: msg.seed, mode: Object.hasOwn(MODES, msg.mode) ? msg.mode : "standard" });
    room = new RoomCore(m, bots = new BotController("normal", msg.seed), msg.mid, (what, err) => console.error(what, err));
    return;
  }
  if (!room) return;
  if (msg.t === "connect") {
    const w = room.connect(msg.pid);
    if (w) post({ t: "out", msgs: [[msg.pid, JSON.stringify(w)]] });
    if (!timer) timer = setInterval(tick, (NET.tick * 1000) / 2); // twice per tick: tick() runs what's due
  } else if (msg.t === "go") held = false;
  else if (msg.t === "disconnect") room.disconnect(msg.pid); // a bot holds the seat
  else if (msg.t === "in") room.message(msg.pid, msg.data, Date.now());
  else if (process.env.NODE_ENV === "development" && msg.t === "test") { // e2e/party.mjs only: skip waits and set up a duel
    const m = room.m;
    if (msg.still) bots!.think = () => ({});
    if (msg.score) m.score = msg.score;
    if (msg.phaseT !== undefined) m.phaseT = msg.phaseT;
    if (msg.charge) { m.charge.state = "carried"; m.charge.carrier = msg.charge; }
    for (const [pid, at] of Object.entries(msg.place ?? {})) { const p = m.players.find((x) => x.id === pid); if (p) { p.pos.x = at.x; p.pos.z = at.z; p.yaw = at.yaw; } }
  }
};
