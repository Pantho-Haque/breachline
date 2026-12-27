// Party connections for networks that block direct ones (mobile data, offices): short-lived logins for a relay (TURN),
// made from a Cloudflare Realtime key that stays on the server. Without the key it answers with none, and parties
// connect directly only. Set up: docs/netcode.md.
export const dynamic = "force-dynamic";

const HOURS = 6; // longer than any party
type Server = { urls: string | string[]; username?: string; credential?: string };

export async function GET(req: Request) {
  const none = (status = 200) => Response.json([], { status, headers: { "Cache-Control": "no-store" } });
  // our own pages only (browsers fill this in): the relay's traffic is on our account
  if (req.headers.get("sec-fetch-site") !== "same-origin") return none(403);
  const { TURN_KEY_ID: id, TURN_KEY_API_TOKEN: token } = process.env;
  if (!id || !token) return none();
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ ttl: HOURS * 3600 }), signal: AbortSignal.timeout(2000),
    });
    if (!r.ok) throw new Error(`TURN ${r.status}`);
    const { iceServers } = await r.json() as { iceServers: Server[] };
    return Response.json(iceServers.filter((s) => s.credential), { headers: { "Cache-Control": "no-store" } });
  } catch (e) { console.error("ice", e instanceof Error ? e.message : e); return none(); }
}
