# Online netcode

How online play stays smooth over a real connection: the research it follows, how it works, what was measured, and how to test it.

The code:

| File | Role |
|---|---|
| `packages/game/src/net.ts` | Shared pieces |
| `room.ts` | The server room, with no transport |
| `client.ts` | The client, with no transport |
| `apps/worker/src/match-room.ts` | The Durable Object around the room |
| `apps/web/client/online.ts` and `game.ts` (`netFrame`) | The browser side |
| `apps/web/app/online` | The lobby |

## The problem

Browsers only have WebSockets, which run over TCP. Messages arrive in order and nothing is lost, but a lost packet stalls everything behind it until it's resent, about one round trip later ([Gaffer On Games](https://gafferongames.com/post/why_cant_i_send_udp_packets_from_a_browser/)).

The server is authoritative: it runs the same rules as offline play, at 30 ticks a second, in a Cloudflare Durable Object. The aim is to be playable at 150 ms ping and 2 % packet loss (PLAN.md NFR4) without anyone feeling the delay.

## What the research says, and what we do

| Technique | Source | Here |
|---|---|---|
| **Client-side prediction:** apply your own input at once; don't wait for the server | [Gambetta II](https://gabrielgambetta.com/client-side-prediction-server-reconciliation.html) | Your player is simulated locally with the exact rules (`predictPlayer`), at the server's tick rate. Damage, effects and devices stay on the server. |
| **Server reconciliation:** on each update, reset to the server's state and replay the inputs it hasn't seen | Gambetta II | Commands are numbered. Each snapshot acks the last one applied and carries your player at full precision (`me`). The client replays the rest (`Predictor.reconcile`). |
| **Exact input application** | Rocket League / Overwatch input buffers | The server queues each player's commands and applies exactly one per tick. When none has arrived it holds the player rather than guessing, so the replay lands exactly where the prediction did. A backlog beyond two commands is applied at once instead of lingering as extra lag. |
| **Correction smoothing** | — | A remaining correction (a hit that slowed you, a body push) becomes a visual offset that fades over about 100 ms instead of a snap. Teleports over 2 m snap. |
| **Entity interpolation:** draw other players slightly in the past, between two real updates | [Gambetta III](https://gabrielgambetta.com/entity-interpolation.html) | `Interpolator` and `ServerClock`. |
| **Adaptive interpolation delay** | Overwatch talk (interp ~60 → 20 ms at higher update rates) | The delay is one tick plus the 90th percentile of late arrivals, plus 10 ms. It grows fast when jitter appears and shrinks slowly. A rare TCP stall is ridden out by extrapolating up to 0.1 s; an unexplained jump fades out at no more than 3 m/s. |
| **Lag compensation:** judge a shot where the target was on the shooter's screen | [Gambetta IV](https://gabrielgambetta.com/lag-compensation.html), Valve's Source engine | Each command carries the server time the shooter was viewing. For that shooter's tick the server rewinds the other bodies there, up to 0.4 s back (`rewound`). |
| **Delta snapshots** | Quake 3 / Source | WebSocket delivers every message in order, so each snapshot only says what changed since the last one sent to that player (`diffSnapshot`). Updates go every tick (30 Hz), with no cost to the delay. |
| **Small, frequent messages** (TCP head-of-line blocking) | [HPBN](https://hpbn.co/websocket/) | Typical messages are 200–450 bytes. No big message holds up the stream. |
| **Billing-aware input** | [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing): incoming WebSocket messages billed at 20:1, outgoing free | Commands go in bundles of two: about 15 messages a second up, 30 down. |
| **Server clock that keeps real time** | — | The timer fires twice per tick and runs as many ticks as the wall clock says are due. A timer running late made server time drift slow, which every client read as jitter. |
| **Placement** | [Durable Object data location](https://developers.cloudflare.com/durable-objects/reference/data-location/) | Default placement: the lobby object starts near the host and the match is created from it. No location hint, as Cloudflare advises. |

## Measured

**`packages/game/src/netsim.test.ts`** runs the real server room and two real clients through a simulated TCP link: 75 ms each way, ±15 ms jitter and 2 % loss (stalls).

| | Result |
|---|---|
| Your own corrections | p95 under 2 cm (the server applies exactly what was predicted) |
| Other players drawn | no step over 2× run speed in a 60 fps frame; never frozen for more than 6 frames; about 100 ms in the past |
| Hits on a strafing target, aiming at what's on screen | over 85 % with lag compensation; under 60 % without |
| Bandwidth | under 1.2 KB per snapshot and 36 KB/s down; about 15 messages a second up |

**`apps/web/e2e/online.mjs`** uses two real browsers, the lobby, and the real Worker in `wrangler dev` with `NET_SIM_MS=75,15`. Last run, in combat:

| | Result |
|---|---|
| Ping shown (command → ack) | ~195 ms: 150 simulated, plus bundling and the 2-command server buffer |
| Your movement after a key press | 6–21 ms (the next frame or so) |
| Your corrections | p95 under 2 cm when nothing hits you; up to ~1 m when a bot shot and slowed you (faded, not snapped) |
| Others drawn | p99 speed 6–7 m/s, max under 8 m/s (normal running): no jumps |
| Interpolation delay | 88 ms |
| Bandwidth down | 6–12 KB/s (200–400 bytes a message) |

## Testing it yourself

```sh
pnpm -C packages/game exec vitest run src/netsim.test.ts src/net.test.ts   # simulated network, no browser
# real browsers against the real Worker, at 150 ms ping:
(cd apps/worker && pnpm run seed && npx wrangler dev --port 8787 --var NET_SIM_MS:75,15 --var ALLOW_LOCALHOST:true)
(cd apps/web && NEXT_DIST_DIR=.next-online WORKER_URL=http://localhost:8787 NEXT_PUBLIC_WORKER_WS=ws://localhost:8787 npx next dev -p 3101)
ONLINE_URL=http://localhost:3101 node apps/web/e2e/online.mjs
```

In a match, press **`** for the readout: fps, ping, how far back others are drawn, and the last correction.

## Limits

- Effects of other players' abilities on you (a slow, a pull, a hit's tag-slow) are only known after a round trip. You get a small correction that fades.
- Your abilities' world effects (smokes, walls, devices) appear when the server's snapshot says so, about half a round trip after your cast animation.
- WebTransport (UDP-like datagrams) would remove the TCP stall entirely, but Durable Objects don't offer it. The 90th-percentile delay with extrapolation rides most stalls out.
