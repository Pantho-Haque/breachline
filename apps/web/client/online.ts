// The browser side of an online match: the pipe to the match (p2p.ts: the host's worker, or the host over WebRTC)
// and the netcode client (packages/game client.ts) it feeds. LocalGame drives it each frame (game.ts netFrame).
import { ClientCore, PROTOCOL, type ServerMsg } from "@breachline/game";
import type { Pipe } from "./p2p";

/** Seconds on the page's monotonic clock (what the netcode's local times are in). */
export const nowS = () => performance.now() / 1000;

export class OnlineLink {
  core!: ClientCore;
  private inbox: { msg: ServerMsg; at: number }[] = [];
  /** why the match connection closed (null while open) */
  closed: string | null = null;

  private constructor(private pipe: Pipe) {}
  /** this tab runs the match (closing it ends it for everyone) */
  get host() { return !!this.pipe.host; }

  /** Starts reading the match; resolves once the welcome and the first (full) snapshot are in. */
  static connect(pipe: Pipe, timeoutMs = 20_000): Promise<OnlineLink> {
    return new Promise((resolve, reject) => {
      const link = new OnlineLink(pipe);
      let welcome: Extract<ServerMsg, { t: "welcome" }> | null = null;
      const timer = setTimeout(() => reject(new Error("The host's match didn't answer.")), timeoutMs);
      pipe.onmessage = (data) => {
        let msg: ServerMsg;
        try { msg = JSON.parse(data) as ServerMsg; } catch { return; }
        const at = nowS();
        if (msg.t === "welcome") {
          if (msg.v !== PROTOCOL) { clearTimeout(timer); reject(new Error("You and the host are on different versions: both reload the page.")); return; }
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
      pipe.onclose = (why) => {
        link.closed = why;
        if (!link.core) { clearTimeout(timer); reject(new Error(why)); }
      };
    });
  }

  /** Messages received since the last call, with their arrival times. */
  drain() { const i = this.inbox; this.inbox = []; return i; }

  send(o: object) { if (!this.closed) this.pipe.send(JSON.stringify(o)); }

  close() { this.closed ??= "left"; }
}
