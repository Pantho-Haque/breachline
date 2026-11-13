// A party lobby, named by its 6-letter code. Up to 6 players pick heroes and teams (max 3 a side);
// the host starts, and every member gets a match ticket. Uses WebSocket hibernation: an idle lobby costs nothing.
import { DurableObject } from "cloudflare:workers";
import { HEROES } from "@breachline/game";
import { sign } from "./auth";
import { claimMatchSlot } from "./usage";

export interface Member { pid: string; name: string; hero: string; team: 0 | 1; ready: boolean; joined: number; }

export class Lobby extends DurableObject<Env> {
  private sockets() { return this.ctx.getWebSockets(); }
  private members(): Member[] {
    return this.sockets().map((ws) => ws.deserializeAttachment() as Member | null).filter((m): m is Member => !!m).sort((a, b) => a.joined - b.joined);
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected a WebSocket", { status: 426 });
    const pid = req.headers.get("x-pid"), name = decodeURIComponent(req.headers.get("x-name") ?? "Player");
    if (!pid) return new Response("no player", { status: 401 });
    const members = this.members();
    const existing = members.find((m) => m.pid === pid);
    if (!existing && members.length >= 6) return new Response("lobby full", { status: 409 });
    for (const ws of this.sockets()) if ((ws.deserializeAttachment() as Member | null)?.pid === pid) ws.close(4000, "replaced");
    const team: 0 | 1 = existing?.team ?? (members.filter((m) => m.team === 0).length < 3 ? 0 : 1);
    const taken = new Set(members.filter((m) => m.team === team && m.pid !== pid).map((m) => m.hero));
    const hero = existing?.hero ?? HEROES.find((h) => !taken.has(h.id))!.id;
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid, name, hero, team, ready: false, joined: existing?.joined ?? Date.now() } satisfies Member);
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > 512) return;
    let msg: { t?: string; hero?: string; team?: number; ready?: boolean };
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== "object") return; // "null" parses too
    const me = ws.deserializeAttachment() as Member;
    const others = this.members().filter((m) => m.pid !== me.pid);
    if (msg.t === "hero" && HEROES.some((h) => h.id === msg.hero) && !others.some((m) => m.team === me.team && m.hero === msg.hero)) me.hero = msg.hero!;
    if (msg.t === "team" && (msg.team === 0 || msg.team === 1) && others.filter((m) => m.team === msg.team).length < 3) {
      me.team = msg.team;
      if (others.some((m) => m.team === me.team && m.hero === me.hero)) me.hero = HEROES.find((h) => !others.some((m) => m.team === me.team && m.hero === h.id))!.id;
    }
    if (msg.t === "ready") me.ready = !!msg.ready;
    ws.serializeAttachment(me);
    if (msg.t === "start") await this.start(ws, me);
    this.broadcast();
  }

  async webSocketClose() { this.broadcast(); }
  async webSocketError() { this.broadcast(); }

  private broadcast() {
    const members = this.members();
    const msg = JSON.stringify({ t: "lobby", members: members.map((m, i) => ({ ...m, host: i === 0 })) });
    for (const ws of this.sockets()) { try { ws.send(msg); } catch { /* closing */ } }
  }

  /** A start in flight: a double-clicked or repeated start must not spend two daily slots or split the party. */
  private starting = false;
  private async start(ws: WebSocket, me: Member) {
    const members = this.members();
    const fail = (reason: string) => ws.send(JSON.stringify({ t: "error", reason }));
    if (members[0]?.pid !== me.pid) return fail("Only the host can start.");
    if (this.starting) return;
    if (!members.every((m) => m.ready)) return fail("Everyone has to be ready.");
    this.starting = true;
    try {
      if (!(await claimMatchSlot(this.env))) return fail("Today's online match budget is used up. Play against bots, or try again after midnight UTC.");
      const mid = crypto.randomUUID();
      const room = this.env.MATCH.get(this.env.MATCH.idFromName(mid));
      await room.init(mid, members.map(({ pid, name, hero, team }) => ({ pid, name, hero, team })));
      const seated = new Set(members.map((m) => m.pid)); // someone who joined during the awaits has no seat
      for (const s of this.sockets()) {
        const m = s.deserializeAttachment() as Member | null;
        if (!m || !seated.has(m.pid)) continue;
        const ticket = await sign({ kind: "match", mid, pid: m.pid, exp: Date.now() + 120_000 }, this.env.MATCH_TICKET_SECRET);
        m.ready = false; // the next start needs everyone to ready up again
        s.serializeAttachment(m);
        s.send(JSON.stringify({ t: "start", mid, ticket }));
      }
    } finally {
      this.starting = false;
    }
  }
}
