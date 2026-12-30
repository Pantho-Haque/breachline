# Online netcode

How online play stays smooth over a real connection: the research it follows, how it works, what was measured, and how to test it.

The code:

| File | Role |
|---|---|
| `packages/game/src/net.ts` | Shared pieces |
| `room.ts` | The server room, with no transport |
| `client.ts` | The client, with no transport |
| `party.ts` | The party lobby rules, with no transport |
| `apps/web/client/p2p.ts` | The peer-to-peer session: finding peers, the host's lobby, relaying match messages |
| `apps/web/client/host.worker.ts` | The match server, in a Web Worker in the host's tab |
| `apps/web/client/online.ts` and `game.ts` (`netFrame`) | The browser side of the match |
| `apps/web/app/online` | The lobby page |

## The problem

There is no game server. The player who creates a party hosts it: their tab runs the same rules as offline play, at 30 ticks a second, in a Web Worker, and is the authority for everyone. The others connect to the host over WebRTC data channels. [Trystero](https://github.com/dmotz/trystero) introduces the browsers through free public Nostr relays, which only see the encrypted connection offers; the game data goes browser to browser.

The snapshots use a reliable, ordered data channel, like TCP: nothing is lost, but a lost packet holds up the ones behind it until it's resent, about one round trip later ([Gaffer On Games](https://gafferongames.com/post/why_cant_i_send_udp_packets_from_a_browser/)). The snapshot diffs rely on that order. Commands have a channel of their own that drops what it loses. The aim is to be playable at 150 ms ping and 2 % packet loss (PLAN.md NFR4) without anyone feeling the delay.

(The netcode first ran in a Cloudflare Durable Object over WebSockets; that version, `apps/worker`, was removed and is in the git history. The same `RoomCore` ran there.)

## What the research says, and what we do

| Technique | Source | Here |
|---|---|---|
| **Client-side prediction:** apply your own input at once; don't wait for the server | [Gambetta II](https://gabrielgambetta.com/client-side-prediction-server-reconciliation.html) | Your player is simulated locally with the exact rules (`predictPlayer`), at the server's tick rate. Damage, effects and devices stay on the server. |
| **Server reconciliation:** on each update, reset to the server's state and replay the inputs it hasn't seen | Gambetta II | Commands are numbered. Each snapshot acks the last one applied and carries your player at full precision (`me`). The client replays the rest (`Predictor.reconcile`). |
| **Exact input application** | Rocket League / Overwatch input buffers | The server queues each player's commands and applies exactly one per tick. When none has arrived it holds the player rather than guessing, so the replay lands exactly where the prediction did. Keys already held stay held, so a late message does not cancel a plant; after 15 ticks of silence they are let go. A backlog beyond two commands is applied at once instead of lingering as extra lag. |
| **Correction smoothing** | — | A remaining correction (a hit that slowed you, a body push) becomes a visual offset that fades over about 100 ms instead of a snap. Teleports over 2 m snap. |
| **Entity interpolation:** draw other players slightly in the past, between two real updates | [Gambetta III](https://gabrielgambetta.com/entity-interpolation.html) | `Interpolator` and `ServerClock`. |
| **Adaptive interpolation delay** | Overwatch talk (interp ~60 → 20 ms at higher update rates) | The delay is one tick plus the 90th percentile of late arrivals, plus 10 ms. It grows fast when jitter appears and shrinks slowly. A rare TCP stall is ridden out by extrapolating up to 0.1 s; an unexplained jump fades out at no more than 3 m/s. |
| **Lag compensation:** judge a shot where the target was on the shooter's screen | [Gambetta IV](https://gabrielgambetta.com/lag-compensation.html), Valve's Source engine | Each command carries the server time the shooter was viewing. For that shooter's tick the server rewinds the other bodies there, up to 0.4 s back (`rewound`). |
| **Delta snapshots** | Quake 3 / Source | WebSocket delivers every message in order, so each snapshot only says what changed since the last one sent to that player (`diffSnapshot`). Updates go every tick (30 Hz), with no cost to the delay. |
| **Small, frequent messages** (head-of-line blocking) | [HPBN](https://hpbn.co/websocket/) | Typical messages are 200–450 bytes. No big message holds up the stream. |
| **Input that never waits** | Quake 3 / Source | Commands go every tick, each message repeating the two before it, over a second channel that is unordered and never resends (`openFast` in `p2p.ts`). A lost message costs nothing. If the channel is not there, they use the ordinary one. |
| **Server clock that keeps real time** | — | The host's worker timer fires twice per tick and runs as many ticks as the wall clock says are due. A timer running late made server time drift slow, which every client read as jitter. |
| **The match off the main thread** | — | The host's match runs in a Web Worker: the host's own rendering, and the slowed timers of a page in the background, can't stall it. |

## Measured

**`packages/game/src/netsim.test.ts`** runs the real server room and two real clients through a simulated link: 75 ms each way, ±15 ms jitter and 2 % loss (a stall on the way down, gone on the way up).

| | Result |
|---|---|
| Your own corrections | p95 under 2 cm (the server applies exactly what was predicted) |
| Other players drawn | no step over 0.24 m in a 60 fps frame. Over ten random seeds the longest freeze is 2 frames and the biggest step 0.2 m; before the second channel and the cap on catching up they were 9 frames and 0.48 m; about 100 ms in the past |
| Hits on a strafing target, aiming at what's on screen | over 85 % with lag compensation; under 60 % without |
| Bandwidth | under 1.2 KB per snapshot and 36 KB/s down; 30 messages a second and under 24 KB/s up |

**`apps/web/e2e/party.mjs`** plays the whole party flow with up to seven real browsers over real WebRTC: six friends in a lobby, a full party, joining while the relays drop messages, hero select, and on each Dhaka map a match where friends walk, one shoots another, one leaves (a bot takes the seat), the match ends and they play again; then the host leaving. It brings its own small relay, so it needs no internet. `PARTY_ONLY="lobby"` runs part of it.

**`apps/web/e2e/online.mjs`** uses two real browsers peer to peer: one creates a party and hosts, the other joins by code through the public relays. The host's `?netsim=75,15` delays every message 75 ± 15 ms each way. Measured on the guest, in combat (dev server and production build):

| | Result |
|---|---|
| Joining the party (relays + WebRTC handshake) | ~1.9 s |
| Ping shown (command → ack) | ~200 ms: 150 simulated, plus the wait for the next tick on each side |
| Your movement after a key press | 22–31 ms (the next frame or so) |
| Your corrections | p95 0–6 cm (higher when a bot's hit slowed you; faded, not snapped) |
| Others drawn | p99 speed ~7 m/s (normal running): no jumps |
| Interpolation delay | 87–93 ms |
| Bandwidth down | 10–11 KB/s (~385 bytes a message) |
| The host's frame rate while hosting | 61 fps (the display's cap) |

## Testing it yourself

```sh
pnpm -C packages/game exec vitest run src/netsim.test.ts src/net.test.ts src/party.test.ts   # simulated network, no browser
# two real browsers, peer to peer, at 150 ms ping (needs the internet for the relays):
ONLINE_URL=http://localhost:3000 node apps/web/e2e/online.mjs
```

By hand: open `/online?netsim=75,15` (the host's delay is optional) in one window, create a party, and join it from a private window with the code.

In a match, press **`** for the readout: fps, ping, how far back others are drawn, and the last correction.

## Limits

- Effects of other players' abilities on you (a slow, a pull, a hit's tag-slow) are only known after a round trip. You get a small correction that fades.
- Your abilities' world effects (smokes, walls, devices) appear when the server's snapshot says so, about half a round trip after your cast animation.
- The snapshots' channel is reliable and ordered, so a packet lost on the way from the host still stalls the ones behind it. Changing that is in [open-questions.md](open-questions.md#3-the-rest-of-the-lag).
- The host decides everything, so a host with a modified page could cheat, and the host plays at 0 ping. Fine for friends.
- A guest's seat is theirs until the match ends. The host gives each guest a key, kept in the guest's browser. After a reload or a broken connection the guest says hello with it and gets the same player back; a bot plays meanwhile. A guest tries for a minute.
- The first round's clock stands still until every guest has loaded, or for a minute (`go` in `host.worker.ts`).
- The host says goodbye (`bye`) when it leaves on purpose, and `away` when its page closes: guests then wait a minute for it to come back.
- The host's tab ending ends the match: closing it, reloading it, or a laptop going to sleep. The party survives if the host comes back (`Party.resume`): same code, same seats, everyone in the lobby. The match itself is lost; there's no host migration.
- Some networks (strict corporate, university or mobile ones) block direct connections. Without a TURN relay key (below) those players can't join; the page says so.
- Every player's position goes to every client, even behind walls.

## Reaching each other (27 December 2026)

What stopped parties from connecting, and what was done:

| Problem | Now |
|---|---|
| The party page turned every phone away | Phones join and host. Checked with a computer hosting and a simulated phone playing a match |
| Of the library's 29 public relays, 12 were dead or refused our messages, and it picked some of those | `RELAYS` in `p2p.ts` names eight that carried every test message, from three rounds |
| A friend had to open the link, then find and press Join | The link joins by itself, or asks only for a name |
| "No open party with that code" also when the party was there but the networks blocked it | Two messages: nobody there, or found but blocked |
| A line slower than the match queued updates without end: ping went from 0.25 s to 40 s, then the player dropped (seen in a test on an overloaded computer) | The player's page says how many updates have arrived (`got`). With 30 on the way (`NET.inFlight`), the host waits, then sends one difference that brings them to now (`room.ts`) |

### The relay for blocked networks (optional, not set up yet)

`app/api/ice` asks Cloudflare Realtime for a login that lasts six hours and gives it to our own pages. Without a key it gives none, and parties connect directly only. To set it up:

1. In the Cloudflare dashboard open **Realtime**, then **TURN Server**, and create a key.
2. In the Vercel project's settings, add `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` (production). Never put them in the repository.
3. Deploy again.

Tested with a stand-in for Cloudflare only: a real key has not been tried.
