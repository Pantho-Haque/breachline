// The browser side of an online match: the WebSocket to the Match Durable Object, and the netcode client
// (packages/game client.ts) it feeds. LocalGame drives it each frame (game.ts netFrame); see packages/game net.ts.
import { ClientCore, PROTOCOL, type ServerMsg } from "@breachline/game";

/** Where match and lobby sockets connect: the Worker (Vercel can't proxy WebSockets). Same host in local dev with a proxy. */
export function wsBase(): string {
  const env = process.env.NEXT_PUBLIC_WORKER_WS;
  if (env) return env.replace(/\/$/, "");
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
}

/** Seconds on the page's monotonic clock (what the netcode's local times are in). */
export const nowS = () => performance.now() / 1000;

export class OnlineLink {
  core!: ClientCore;
  private inbox: { msg: ServerMsg; at: number }[] = [];
  /** why the socket closed (null while open) */
  closed: string | null = null;

  private constructor(private ws: WebSocket) {}

  /** Opens the match socket; resolves once the welcome and the first (full) snapshot are in. */
  static connect(url: string, timeoutMs = 15_000): Promise<OnlineLink> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url), link = new OnlineLink(ws);
      let welcome: Extract<ServerMsg, { t: "welcome" }> | null = null;
      const timer = setTimeout(() => { ws.close(); reject(new Error("The match server didn't answer.")); }, timeoutMs);
      ws.onmessage = (e) => {
        let msg: ServerMsg;
        try { msg = JSON.parse(e.data as string) as ServerMsg; } catch { return; }
        const at = nowS();
        if (msg.t === "welcome") {
          if (msg.v !== PROTOCOL) { clearTimeout(timer); ws.close(); reject(new Error("This page is out of date: reload it to play online.")); return; }
          welcome = msg;
          return;
        }
        if (!link.core) {
          if (!welcome) return;
          link.core = new ClientCore(welcome, msg, at);
          clearTimeout(timer);
          resolve(link);
          return;
        }
        link.inbox.push({ msg, at });
      };
      ws.onclose = (e) => {
        link.closed = e.reason || (e.code === 1000 ? "Match over" : "Connection lost");
        if (!link.core) { clearTimeout(timer); reject(new Error(e.code === 1006 ? "Couldn't reach the match server." : e.reason || "The match refused the connection.")); }
      };
    });
  }

  /** Messages received since the last call, with their arrival times. */
  drain() { const i = this.inbox; this.inbox = []; return i; }

  send(o: object) { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o)); }

  close() { try { this.ws.close(1000, "left"); } catch { /* already closed */ } }
}
