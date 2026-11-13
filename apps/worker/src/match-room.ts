// One live online match: the authoritative copy of packages/game, run by RoomCore (packages/game room.ts) at 30 ticks
// a second. Players send their numbered commands in bundles (~15 messages a second: incoming messages are what's
// billed); each tick every player gets a snapshot diff (outgoing messages aren't billed). See packages/game net.ts.
// Empty seats and disconnected players are bots, so a match always plays out.
import { DurableObject } from "cloudflare:workers";
import {
  BotController, HEROES, MAPS, NET, RoomCore, TIMINGS, buy, createMatch, requestGun, sell,
  type Cmd, type MapId, type InputCommand, type PlayerSetup, type Team,
} from "@breachline/game";

export interface Seat { pid: string; name: string; hero: string; team: 0 | 1; }

const SLOTS = new Set(["primary", "sidearm", "knife"]);
const KEYS = new Set(["C", "Q", "E", "X"]);
const BOT_NAMES = ["Rook", "Sable", "Vane", "Fen", "Iris", "Juno"];

/** Never trust a client message: clamp numbers, whitelist enums. */
export function parseInput(x: unknown): InputCommand | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
  return {
    mx: num(o.mx, -1, 1), mz: num(o.mz, -1, 1), yaw: num(o.yaw, -1e4, 1e4), pitch: num(o.pitch, -1.45, 1.45),
    jump: o.jump === true, crouch: o.crouch === true, walk: o.walk === true, fire: o.fire === true,
    reload: o.reload === true, use: o.use === true, ping: o.ping === true, drop: o.drop === true, dropCharge: o.dropCharge === true,
    ...(Number.isInteger(o.call) ? { call: o.call as number } : {}), // the rules ignore unknown calls
    ...(typeof o.turn === "number" && Number.isFinite(o.turn) ? { turn: Math.round(num(o.turn, 0, 3)) } : {}), // quarter turns of a Forge Wall
    ...(typeof o.view === "number" && Number.isFinite(o.view) ? { view: o.view } : {}), // the rules clamp it to the last LAG_COMP s
    ...(o.mark && typeof o.mark === "object" ? { mark: { x: num((o.mark as Record<string, unknown>).x, -1e4, 1e4), z: num((o.mark as Record<string, unknown>).z, -1e4, 1e4) } } : {}), // the rules clamp it to the map
    slot: (SLOTS.has(o.slot as string) ? o.slot : "primary") as InputCommand["slot"],
    ability: (KEYS.has(o.ability as string) ? o.ability : null) as InputCommand["ability"],
    ads: Math.round(num(o.ads, 0, 2)), // the rules cap it at the gun's zoom levels
  };
}

export function seatPlayers(seats: Seat[]): PlayerSetup[] {
  const players: PlayerSetup[] = seats.map((s) => ({ id: s.pid, name: s.name, team: s.team, hero: s.hero, bot: false }));
  let n = 0;
  for (const team of [0, 1] as Team[]) {
    while (players.filter((p) => p.team === team).length < 3) {
      const used = new Set(players.filter((p) => p.team === team).map((p) => p.hero));
      players.push({ id: `bot${n}`, name: BOT_NAMES[n % BOT_NAMES.length]!, team, hero: HEROES.find((h) => !used.has(h.id))!.id, bot: true });
      n++;
    }
  }
  return players;
}

/** A bundle of numbered commands, or null. At most 8 (a bundle is NET.bundle; a backlog after a stall is a few more). */
export function parseCmds(x: unknown): Cmd[] | null {
  if (!Array.isArray(x) || x.length === 0 || x.length > 8) return null;
  const out: Cmd[] = [];
  for (const c of x) {
    const cmd = parseInput(c), seq = (c as { seq?: unknown } | null)?.seq;
    if (!cmd || !Number.isInteger(seq) || (seq as number) < 1) return null;
    out.push({ ...cmd, seq: seq as number });
  }
  return out;
}

export class MatchRoom extends DurableObject<Env> {
  private room: RoomCore | null = null;
  private mid = "";
  private sockets = new Map<string, WebSocket>();
  private rate = new Map<string, { at: number; n: number }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private saved = false;

  /** The match and each player's newest command (tests and diagnostics read these). */
  get m() { return this.room?.m ?? null; }
  get inputs() { return this.room?.inputs ?? {}; }
  get botInputs() { return this.room?.botInputs ?? {}; }

  /** Called by the Lobby (RPC) before any ticket is handed out. */
  async init(mid: string, seats: Seat[], map?: MapId, mode = "standard") {
    if (this.room) return;
    if (mode !== "standard") throw new Error(`mode ${mode} is offline only`); // fast, practice and deathmatch: not online yet
    this.mid = mid;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const maps = Object.keys(MAPS) as MapId[];
    // the lobby may pick a map; otherwise each match gets a random one
    const m = createMatch({ map: map && Object.hasOwn(MAPS, map) ? map : maps[seed % maps.length]!, players: seatPlayers(seats), seed, mode: "standard" });
    this.room = new RoomCore(m, new BotController("normal", seed), mid, (what, err) => console.error(what, err)); // seeded bots: otherwise every match opens with the same plan
  }

  async fetch(req: Request): Promise<Response> {
    const room = this.room;
    if (!room) return new Response("no such match", { status: 404 });
    if (this.saved) return new Response("match over", { status: 410 }); // a late socket would restart the timer and never be closed
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected a WebSocket", { status: 426 });
    const pid = req.headers.get("x-pid") ?? "";
    const p = room.m.players.find((x) => x.id === pid);
    if (!p || pid.startsWith("bot")) return new Response("not in this match", { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    this.sockets.get(pid)?.close(4000, "replaced");
    this.sockets.set(pid, server);
    server.addEventListener("message", (e) => this.lagged(`in:${pid}`, () => this.onMessage(pid, e.data)));
    server.addEventListener("close", () => {
      if (this.sockets.get(pid) !== server) return;
      this.sockets.delete(pid);
      room.disconnect(pid); // AFK or disconnected: a bot plays the seat
    });
    server.send(JSON.stringify(room.connect(pid)));
    if (!this.timer) this.timer = setInterval(() => this.tick(), (NET.tick * 1000) / 2); // twice per tick: tick() runs what's due
    return new Response(null, { status: 101, webSocket: client });
  }

  private onMessage(pid: string, data: unknown) {
    const room = this.room;
    if (!room || typeof data !== "string" || data.length > 4096) return;
    const now = Date.now(), r = this.rate.get(pid) ?? { at: now, n: 0 };
    if (now - r.at > 1000) { r.at = now; r.n = 0; }
    if (++r.n > (Number(this.env.INPUT_HZ) || 20) * 2) return; // flooding: drop
    this.rate.set(pid, r);
    let msg: { t?: string; cmd?: unknown; cmds?: unknown; item?: unknown };
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== "object") return; // "null" parses too, and a throw here stalls the room
    const m = room.m;
    if (msg.t === "cmds") { const cmds = parseCmds(msg.cmds); if (cmds) room.input(pid, cmds); }
    else if (msg.t === "buy" && typeof msg.item === "string") buy(m, pid, msg.item);
    else if (msg.t === "sell" && typeof msg.item === "string") sell(m, pid, msg.item);
    else if (msg.t === "request" && typeof msg.item === "string") requestGun(m, pid, msg.item);
  }

  /**
   * The timer fires about every tick but not exactly (it runs late under load): run however many ticks the wall
   * clock says are due, so the match's time keeps pace with real time. A server clock that drifted slow looked like
   * jitter to every client, and they pushed everyone else further into the past to cover it.
   */
  private started = 0;
  private done = 0;
  private tick() {
    const room = this.room;
    if (!room) return;
    const m = room.m, now = Date.now();
    if (!this.started) this.started = now;
    const due = Math.floor((now - this.started) / (NET.tick * 1000));
    if (due - this.done > 10) this.done = due - 1; // stalled for a while (a deploy, a hiccup): don't fast-forward the match
    while (this.done < due) {
      this.done++;
      for (const [pid, msg] of room.tick()) {
        const data = JSON.stringify(msg);
        this.lagged(`out:${pid}`, () => { try { this.sockets.get(pid)?.send(data); } catch { /* closing */ } });
      }
      if (m.over || m.time > TIMINGS.matchClock + 5) { void this.end(); return; }
    }
  }

  /**
   * Testing only: NET_SIM_MS="75,15" holds every message 75 ms ± 15 ms each way, in order (like TCP), so the netcode
   * can be played and measured at 150 ms ping on localhost. Unset (always, deployed): runs at once.
   */
  private lagged(lane: string, fn: () => void) {
    const sim = String((this.env as unknown as { NET_SIM_MS?: string }).NET_SIM_MS ?? "").split(",").map(Number);
    if (!(sim[0]! > 0)) return fn();
    const at = Math.max(this.lagLast.get(lane) ?? 0, Date.now() + sim[0]! + (Math.random() * 2 - 1) * (sim[1] || 0));
    this.lagLast.set(lane, at);
    setTimeout(fn, at - Date.now());
  }
  private lagLast = new Map<string, number>();

  private async end() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const m = this.room?.m;
    if (!m || this.saved) return;
    this.saved = true;
    const winner = m.result?.winner ?? "draw";
    const humans = m.players.filter((p) => !p.id.startsWith("bot"));
    try {
      await this.env.DB.batch([
      this.env.DB.prepare("INSERT INTO matches (id, mode, map, score_a, score_b, winner, seconds, created_at) VALUES (?, 'online', ?, ?, ?, ?, ?, ?)")
        .bind(this.mid, m.map.id, m.score[0], m.score[1], String(winner), Math.min(960, Math.round(m.time)), Date.now()),
      ...humans.map((p) => this.env.DB.prepare("INSERT INTO match_players (match_id, player_id, team, hero, kills, deaths, assists, headshots) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(this.mid, p.id, p.team, p.hero, p.kills, p.deaths, p.assists, p.headshots)),
      ]);
    } catch (err) {
      console.error("saving the match result", err); // a D1 failure must not leave everyone in a dead match
    } finally {
      setTimeout(() => { for (const ws of this.sockets.values()) ws.close(1000, "match over"); this.sockets.clear(); }, 3000);
    }
  }
}
