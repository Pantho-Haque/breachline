# Open questions

What came up while fixing the 30 December list and needs the owner's word. Each has a recommendation. Once decided, move the answer to [decisions.md](decisions.md) and delete it here.

## 1. One team wipes out the other

You asked for "one team kills the other team, and that is how you win". Built: **Team Deathmatch**, where everyone respawns and the first team to 40 kills wins, like PUBG Mobile's. The other way to read it is **rounds without the Charge**: no respawn, the last team standing takes the round, like Free Fire's Clash Squad.

| | Team Deathmatch (built) | Elimination rounds |
|---|---|---|
| When you die | back after 2 s | out until the next round, you watch |
| Good for | quick fun, warming up, uneven friends | tense matches; Free Fire players know it |
| Work left | none | small: the round machine and shop exist; it needs an ending for two teams that hide |

**Recommendation:** play Team Deathmatch first. If friends miss the tension, add Elimination ("শেষ দল") as a fourth type.

## 2. Settings of the new match types

- Team Deathmatch: 40 kills, 8 minutes, abilities on. Is 40 right for three a side?
- Deathmatch: 30 kills, no abilities, as it already was.

**Recommendation:** keep them for a week of play, then change the numbers.

## 3. The rest of the lag

Fixed now: a lost message from a player no longer freezes them, and the ping is on screen. What is left, by effect:

1. **The host's line and computer carry the whole match.** Everyone's ping is their distance to the host. Today: let the friend with the best line and computer host, on a cable or near the router. A rented server in Singapore or Mumbai would end this, for a monthly bill and more work.
2. **Updates from the host still wait for lost ones.** Sending them on the never-waiting channel means changing how the differences between updates are made. A few days' work with real risk; no cost afterwards.
3. **Some mobile networks block a direct line.** A relay fixes joining, not speed. The code is ready and needs a Cloudflare key ([netcode.md](netcode.md#the-relay-for-blocked-networks-optional-not-set-up-yet)).

**Recommendation:** 3 first (some friends can't join at all), then 2. Look at a server only when strangers play each other.

## 4. The host reloads during a match

The party survives, the match does not: it ran in the page that closed. Saving the match every few seconds and picking it up again is possible. Handing it to another player is much harder.

**Recommendation:** leave it. Do the saving only if it happens often.

## 5. Joining a match that has started

A new friend is told the party is playing. In both deathmatches they could simply take a bot's seat.

**Recommendation:** yes for the two deathmatches, no for Plant & Defuse.

## 6. Smaller ones

- **Everyone's ping on the scoreboard**, as in Valorant. Easy; it shows who is lagging, and may start blame.
- **T and H for the touchpad.** They sit next to the walking and ability keys and can be changed in Settings. Does it feel right on a real laptop?
- **The Charge is no longer picked up by walking over it.** It was needed for handing it over. Bots leave it to a nearby friend for 5 s, then take it.
- **Who may say "I am the host"?** After the host's page closes, a guest trusts whoever in the room says they run the party. Someone with the party's code could abuse that. Fine among friends; it needs a key before parties with strangers.
