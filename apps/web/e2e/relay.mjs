// A tiny Nostr relay inside the test, so browsers in a party find each other with no internet (party.mjs, tour.mjs).
/** Passes events between the browsers' relay sockets. `lose(name)`: true drops that player's event. */
export class Relay {
  subs = new Set(); lose = () => false;
  async attach(ctx, name) {
    await ctx.routeWebSocket(/^wss:/, (ws) => {
      const mine = new Map(), url = ws.url();
      ws.onMessage((raw) => {
        const [t, a, ...filters] = JSON.parse(raw);
        if (t === "REQ") { this.subs.delete(mine.get(a)); const s = { url, ws, id: a, filters }; mine.set(a, s); this.subs.add(s); ws.send(JSON.stringify(["EOSE", a])); }
        else if (t === "CLOSE") this.subs.delete(mine.get(a));
        else if (t === "EVENT") {
          ws.send(JSON.stringify(["OK", a.id, true, ""]));
          if (this.lose(name)) return;
          const x = a.tags.find((g) => g[0] === "x")?.[1];
          for (const s of this.subs) if (s.url === url && s.filters.some((f) => f.kinds.includes(a.kind) && f["#x"].includes(x))) s.ws.send(JSON.stringify(["EVENT", s.id, a]));
        }
      });
      ws.onClose(() => { for (const s of mine.values()) this.subs.delete(s); });
    });
  }
}
