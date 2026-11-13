// The match server, in the host's tab: a Web Worker so the host's own rendering (and a background tab's slowed
// timers) can't stall everyone's match. Runs RoomCore: 30 ticks a second
// against the wall clock, one snapshot diff per player per tick. The page (p2p.ts) relays peers' messages in and out.
import { BotController, MAPS, NET, RoomCore, TIMINGS, createMatch, seatPlayers, type MapId, type Seat } from "@breachline/game";

export type HostIn =
  | { t: "init"; mid: string; seats: Seat[]; seed: number }
  | { t: "connect" | "disconnect"; pid: string }
  | { t: "in"; pid: string; data: string };
/** out: this tick's messages, [player, JSON] each; over: the match ended */
export type HostOut = { t: "out"; msgs: [string, string][] } | { t: "over" };

let room: RoomCore | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let started = 0, done = 0;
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
    const maps = Object.keys(MAPS) as MapId[];
    const m = createMatch({ map: maps[msg.seed % maps.length]!, players: seatPlayers(msg.seats), seed: msg.seed, mode: "standard" });
    room = new RoomCore(m, new BotController("normal", msg.seed), msg.mid, (what, err) => console.error(what, err));
    return;
  }
  if (!room) return;
  if (msg.t === "connect") {
    const w = room.connect(msg.pid);
    if (w) post({ t: "out", msgs: [[msg.pid, JSON.stringify(w)]] });
    if (!timer) timer = setInterval(tick, (NET.tick * 1000) / 2); // twice per tick: tick() runs what's due
  } else if (msg.t === "disconnect") room.disconnect(msg.pid); // a bot holds the seat
  else if (msg.t === "in") room.message(msg.pid, msg.data, Date.now());
};
