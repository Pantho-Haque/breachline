// One live online match: the authoritative copy of packages/game. Players send inputs ~20/s; the room
// simulates 30 times a second and sends snapshots 20 times a second (outgoing messages aren't billed).
// Empty seats and disconnected players are bots, so a match always plays out.
import { DurableObject } from "cloudflare:workers";
import {
  BotController, HEROES, MAPS, TIMINGS, buy, createMatch, requestGun, sell, snapshot, step, visibleEvents,
  type GameEvent, type MapId, type InputCommand, type Match, type PlayerSetup, type Team,
} from "@breachline/game";

export interface Seat { pid: string; name: string; hero: string; team: 0 | 1; }

const SIM_DT = 1 / 30;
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

export class MatchRoom extends DurableObject<Env> {
  private m: Match | null = null;
  private mid = "";
  private bots = new BotController("normal");
  private sockets = new Map<string, WebSocket>();
  private inputs: Record<string, InputCommand> = {};
  private rate = new Map<string, { at: number; n: number }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticks = 0;
  private botInputs: Record<string, InputCommand> = {};
  private pending: GameEvent[] = [];
  private saved = false;

  /** Called by the Lobby (RPC) before any ticket is handed out. */
  async init(mid: string, seats: Seat[], map?: MapId, mode = "standard") {
    if (this.m) return;
    if (mode !== "standard") throw new Error(`mode ${mode} is offline only`); // fast, practice and deathmatch: not online yet
    this.mid = mid;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const maps = Object.keys(MAPS) as MapId[];
    // the lobby may pick a map; otherwise each match gets a random one
    this.m = createMatch({ map: map && Object.hasOwn(MAPS, map) ? map : maps[seed % maps.length]!, players: seatPlayers(seats), seed, mode: "standard" });
    this.bots = new BotController("normal", seed); // seeded: otherwise every match opens with the same bot plan
  }

  async fetch(req: Request): Promise<Response> {
    const m = this.m;
    if (!m) return new Response("no such match", { status: 404 });
    if (this.saved) return new Response("match over", { status: 410 }); // a late socket would restart the timer and never be closed
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected a WebSocket", { status: 426 });
    const pid = req.headers.get("x-pid") ?? "";
    const p = m.players.find((x) => x.id === pid);
    if (!p || pid.startsWith("bot")) return new Response("not in this match", { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    this.sockets.get(pid)?.close(4000, "replaced");
    this.sockets.set(pid, server);
    p.bot = false; // back from a disconnect: the bot hands control back
    server.addEventListener("message", (e) => this.onMessage(pid, e.data));
    server.addEventListener("close", () => {
      if (this.sockets.get(pid) !== server) return;
      this.sockets.delete(pid);
      delete this.inputs[pid];
      p.bot = true; // AFK or disconnected: a bot plays the seat
    });
    server.send(JSON.stringify({ t: "welcome", you: pid, mid: this.mid, map: m.map.id }));
    if (!this.timer) this.timer = setInterval(() => this.tick(), SIM_DT * 1000);
    return new Response(null, { status: 101, webSocket: client });
  }

  private onMessage(pid: string, data: unknown) {
    const m = this.m;
    if (!m || typeof data !== "string" || data.length > 1024) return;
    const now = Date.now(), r = this.rate.get(pid) ?? { at: now, n: 0 };
    if (now - r.at > 1000) { r.at = now; r.n = 0; }
    if (++r.n > (Number(this.env.INPUT_HZ) || 20) * 2) return; // flooding: drop
    this.rate.set(pid, r);
    let msg: { t?: string; cmd?: unknown; item?: unknown };
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== "object") return; // "null" parses too, and a throw here stalls the room
    if (msg.t === "input") { const cmd = parseInput(msg.cmd); if (cmd) this.inputs[pid] = cmd; }
    else if (msg.t === "buy" && typeof msg.item === "string") buy(m, pid, msg.item);
    else if (msg.t === "sell" && typeof msg.item === "string") sell(m, pid, msg.item);
    else if (msg.t === "request" && typeof msg.item === "string") requestGun(m, pid, msg.item);
  }

  private tick() {
    const m = this.m;
    if (!m) return;
    // Bots decide 15 times a second; the rules run 30 times a second.
    // A bot bug must never stall step() and ++ticks (it would throw again every tick and freeze the room).
    if (this.ticks % 2 === 0) try { this.botInputs = this.bots.think(m, SIM_DT * 2); } catch (err) { console.error("bot think", err); }
    const inputs = { ...this.botInputs };
    for (const pid of this.sockets.keys()) { const cmd = this.inputs[pid]; if (cmd) inputs[pid] = cmd; }
    // one bad input must never freeze the room for everyone: log it and keep ticking
    try { step(m, SIM_DT, inputs); } catch (err) { console.error("step", err); m.events = []; }
    if (m.events.some((e) => e.t === "phase" && e.phase === "buy")) this.botInputs = {}; // last round's yaw/move must not leak into the new one
    this.pending.push(...m.events);
    m.events = [];
    // 30 sim ticks a second, snapshots on 2 of every 3 = 20 a second. Each player gets their own
    // (their ammo, money and abilities ride along only in theirs).
    if (++this.ticks % 3 !== 0 || m.over) {
      for (const [pid, ws] of this.sockets) {
        try { ws.send(JSON.stringify({ t: "snap", ...snapshot(m, pid), events: visibleEvents(m, this.pending, pid) })); } catch { /* closing */ }
      }
      this.pending = [];
    }
    if (m.over || m.time > TIMINGS.matchClock + 5) void this.end();
  }

  private async end() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const m = this.m;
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
