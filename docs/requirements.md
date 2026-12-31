# Functional requirements: what the genre offers, and where Tokkor stands

The reference is Valorant's gameplay (the genre leader). We copy **kinds of mechanics only**: every name below
in the "Ours" column is original (the Charge, Kiln, Kestrel, Lancer…). Status is checked against the code.

**Locked decisions that differ on purpose:** 3v3 (not 5v5) · first to **5** rounds (not 13) · sides swap after
round 4 · a **15:00 hard match clock** where an equal score is a **draw** · no overtime, no tie-break rounds.

Status: ✅ done · 🟡 partial · ❌ missing · ⛔ won't do (intentionally different).

**Totals (73 features):** 65 done · 5 partial · 2 missing · 1 won't do.

## Round flow and economy
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 1 | Buy phase | 30 s (45 s round 1), barriers hold teams in spawn | ✅ | 15 s buy, 25 s on standard pistol rounds (`TIMINGS.buy`, `buyPistol`; `Match.phaseTotal` = the phase's length), spawn barriers (wall-high frosted gate with a bright top and foot rail and faint hatching every 2 m that fades out within ~6 m of the eye, so it never streaks the sky, `client/world.ts`); abilities cast while buying land inside your spawn, ultimates and self-centred reveals are refused (`refused` event, nothing spent) |
| 2 | Combat round timer | 100 s, defenders win on time | ✅ | 70 s, defenders win on time |
| 3 | Plant / fuse | 4 s plant on a site, 45 s fuse | ✅ | 3.5 s plant, 30 s fuse, the **Charge** (`client/charge.ts`: a steel tiffin carrier made in Blender (`tools/charge/`), on the carrier's back, beacon when dropped, legs deploy on plant, white ring while being defused, an 8 m blast ring pulsing with the beeps in the last 5 s); sites signed in the world (`client/sites.ts`); the carrier can drop it for a teammate with **4** (buy phase or combat; they can't re-take it for 1.5 s) |
| 4 | Defuse with half checkpoint | 7 s, progress saved at 3.5 s | ✅ | 6 s, saved at 3 s on the Charge (`charge.saved`), so the next defender starts there; one defender at a time (`charge.defuser`, `defusing` on/off events) |
| 5 | Win conditions | elimination, time, detonation, defuse | ✅ | same four reasons |
| 6 | Credits | win 3000, loss 1900/2400/2900, kill 200, plant 300, cap 9000 | ✅ | 2800 / 1700-2200-2700 / 250 / 300 / cap 9500 |
| 7 | Pistol rounds, side swap | round 1 and 13 reset | ✅ | rounds 1 and 5 reset, swap after 4 |
| 8 | Keep gun if you survive | survivors keep weapons and armor | ✅ | `startRound` keeps survivors' kit |
| 9 | Sell back in buy phase | full refund for this phase's buys | ✅ | `sell()`; heavy over a light costs the difference, and selling it returns you to that light (never free armor); last round's kit comes back when you sell what replaced it |
| 10 | Overtime / win by 2 | at 12-12 | ⛔ | 15:00 clock, draws allowed |
| 11 | Match clock | none | ✅ | 15:00 hard stop, most rounds wins; a team that reached 5 wins on rounds even if the clock runs out in the end phase |
| 12 | Loss-streak bonus reset on pistol | yes | ✅ | |

## Buy menu
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 13 | Buy weapons, armor, abilities | grid menu on B | ✅ | `BuyMenu.tsx` + `buy.css` + `buy-fixes.css`: a full-screen Armory, gun cards with lit three-quarter colour renders (`public/ui/guns/<id>-3q.webp`, `tools/gun-icons.mjs`; Halberd scoped and tan, Mauler olive on a bipod, Ranger grey, so the AKs read apart) in class columns, armor cards (`public/ui/armor`), ability cards (AbilityIcon, "1 / 2" charges and a Buy chip that goes at the cap; E badged Free, X with its ult points), Equipped / Owned / Sell / Suggested / Ask team / can't-afford states, arrows + Delete + Esc on the keyboard, a "Buy all" for the suggestion; net prices (heavy over this phase's light, a gun replacing one bought this phase), a detail pane (a big render with a "Your primary / sidearm" banner, or "Viewing" while you hover a gun that isn't yours; it holds the last card you clicked when the mouse leaves; a "Bought …" toast by the credits on each buy; damage per part near/far with one-hit kills marked, fire rate, mag, reload, wall pen from PENETRATION, moving accuracy, burst; opens on your gun, the suggested one or your sidearm, never a "can't afford"), a "Suggested:" buy for your funds (BotController.shop's thresholds), next-round minimum (funds + loss bonus) and a pulsing last-5 s countdown, your loadout as silhouettes in the header; light armor under heavy reads "Heavy on", not owned; ↗ marks guns you can request |
| 14 | Request a gun from a teammate | "request" pings the team | ✅ | click a primary you can't afford (with none in hand); the richest bot teammate buys it and drops it at your feet (`requestGun`, `buyFor`); "No teammate can afford a …" otherwise |
| 15 | Buy for a teammate (drop) | buy then drop with G | ✅ | G drops your primary; teammates pick it up |
| 16 | Show teammates' loadouts | team panel in buy menu | ✅ | Team panel in the buy menu: portrait, primary (silhouette + name), armor icon, funds |
| 17 | Test-fire in spawn | no (practice range only) | ✅ | free, harmless test shots in buy phase |

## Weapons and gunplay
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 18 | Hitscan, head/body/leg multipliers | yes | ✅ | `hitPlayers` + `Weapon.damage` |
| 19 | Damage falloff | by range bands | ✅ | one band per gun |
| 20 | Learnable recoil pattern | fixed pattern, then sway | ✅ | `recoilOf` |
| 21 | Move / jump inaccuracy, counter-strafe | yes | ✅ | `moveSpread`, airborne penalty, first-shot accuracy |
| 22 | Crouch accuracy bonus | yes | ✅ | ×0.75 spread |
| 23 | Alt-fire / ADS zoom | right-click zoom on most guns, scope on snipers | ✅ | right-click ADS (`InputCommand.ads`), scope zoom levels on snipers |
| 24 | Burst fire | yes (some guns) | ✅ | Ranger: 3-round burst per trigger pull (it finishes if you let go), held = bursts 0.25 s apart; an empty mag or reload ends it |
| 25 | Wall penetration | low / medium / high per gun, damage reduced through cover | ✅ | `PENETRATION` by gun class; low/high cover and ability walls, never 5 m walls |
| 26 | Shotgun pellets | yes | ✅ | `pellets` |
| 27 | Knife | yes, faster movement | ✅ | slot 3; held blade-forward in a saber grip, a fast right-to-left slash in first person (`VIEW_MOTION.swing`) |
| 28 | Weapon drops on death | primary (or sidearm) falls to the floor | ✅ | `m.drops`, drawn as the gun model on the floor |
| 29 | Pick up / swap guns | walk over to fill an empty slot, F to swap | ✅ | auto-pickup into an empty primary slot, F swaps |
| 30 | Tracers, impacts, hit markers | yes | ✅ | tracers, puffs, crosshair hit flash, hit sound |
| 31 | 12 distinct guns | 17+ | ✅ | 12 original guns |

## Movement
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 32 | Run / walk / crouch / jump | yes | ✅ | |
| 33 | Silent walk | walking and crouching make no footsteps | ✅ | footsteps only when running |
| 34 | Weapon weight changes speed | heavier = slower, knife fastest | ✅ | knife ×1.1, heavies ×0.9 |
| 35 | Slowed by tagging (hit slow) | getting shot slows you | ✅ | bullets and knife slow you for `TAG_SLOW` (0.2 s); fire and the Charge don't |

## Abilities and ultimates
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 36 | 4 abilities: 2 bought, 1 signature, 1 ultimate | yes | ✅ | C/Q bought, E free cooldown, X ultimate |
| 37 | Smoke, flash, slow, molly, recon, trap, wall, dash, heal | yes | ✅ | 14 ability kinds; smoke is drawn double-sided, so it stays opaque from inside; bots path round ability walls even when one cuts through their own cell |
| 38 | Ult points from kills | +1 per kill | ✅ | |
| 39 | Ult points from dying | +1 per death | ✅ | |
| 40 | Ult points from plant / defuse | +1 | ✅ | |
| 41 | Ult orbs on the map | pick-ups worth +1 | ✅ | two **Cells** per round (`orbSpots`: open floor left and right of mid), hold F for 1 s |
| 42 | Ability suppression | yes | ✅ | Static |
| 43 | Destructible walls | yes | ✅ | Forge Wall has HP |

## Hero select
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 44 | Agent select, unique per team | 80 s lock-in | 🟡 | hero picked on the menu; unique per team; no timed lock-in screen (flow agent); clicking an ability (or C/Q/E/X) loops a 3.6 s demo of it in the 3D stage: the hero's cast clip plus the in-game `Fx` look (smoke, flash pop, slow/fire discs, trap, rising wall, reveal/suppress rings, heal dome, shield bubble, speed streaks) against two enemy dummies, with an HP/shield readout and a caption of its numbers from `data.ts` (`client/abilityDemo.ts`, `components/AbilityPreview.tsx`). The dummies are a hero model tinted in the enemy colour (same program as the heroes) with their own clips: they walk 55% slower through a disc ("SLOWED −55%"), stagger white-blinded while the one facing away is spared, lose their red sight line in a smoke or behind a wall, show through cover when revealed, die to Furnace; throws hide the rifle and draw the path from the hand; discs skim, traps and walls are placed kneeling; the flash is a soft bloom round the pop. An agent a bot teammate took still opens for a look ("Taken by Rook", Lock In off) |

## Comms and information
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 45 | Ping a spot | middle mouse / Z marks the world for the team | ✅ | world marker + minimap + sound, 4 s |
| 46 | Auto "enemy spotted" | seen enemies appear red on the minimap for the team | ✅ | `spotted` flag from teammates' sight, callout ping |
| 47 | Comm wheel / voice lines | radial menu of callouts | ✅ | hold V, point the mouse, release: 6 calls shown to your team under the kill feed, with a minimap ping where it applies (`CALLS`) |
| 48 | Text / voice chat | yes | ❌ | later, online only |
| 49 | Last-known position "?" | after losing sight | ✅ | faded red "?" on the minimap for 4 s after an enemy leaves sight |

## HUD and feedback
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 50 | Health, armor, ammo, credits, abilities | yes | ✅ | `Hud.tsx`: health / armor / shield bars and a red screen edge under 30 HP; mag turns amber at ≤ 25 %, `[R] RELOAD` at 0; weapon stack with its keys and gun silhouettes and a Charge tile when you carry it; a static dark wash behind the bottom corners and brighter labels for bright floors; the hint pill steps aside while a coach tip shows; a one-line goal under the tracker in the buy phase and the first 8 s of rounds 1 and 5 (`goalLine` in `Objective.tsx`); ability tiles with original icons (`AbilityIcon.tsx`, one per kind), charge pips, the E cooldown sweep and ult segments. Top bar: ally health bars, ult-ready dot, Charge-carrier badge, phase caption (BUY / ROUND n / CHARGE), one chip per finished round (won/lost, how) with the side swap marked, a Charge glyph on the planted fuse, the timer red in its last 10 s. Plant / defuse / Cell ring round the crosshair with the time left and the defuse half-way mark (`HALF SAVED`). Round-end card: won/lost and how, round MVP, your money line (`+round +kills +plant (team) = +total`, or defuse; next loss bonus). Side badge and round banner are neutral white with a sword / shield (`SideGlyph`): gold is only the objective, azure/red only the teams. Waypoints off screen sit on the left/right edge at mid-height with ‹ › (never the minimap or kill-feed corners) |
| 51 | Kill feed | yes | ✅ | killer and victim portraits (`Portrait.tsx`), victim greyed; killer-team edge and tint, a headshot glyph, your deaths tinted, up to 5 lines that fade (CSS) over their last 400 ms |
| 52 | Minimap with sites, allies, spike | yes | ✅ | `Minimap.tsx`: static layers (walls, cover, filled A/B sites, spawns, per-map callouts) baked once per side to an offscreen canvas, 10 Hz icons only: your arrow + view cone ("YOU" for the first 10 s of round 1), ally/enemy arrows, last-known ?, Charge in objective gold (dropped/planted pulse; the carrier gets a gold ring), ally/enemy pings, Cells as white hollow diamonds. Spawns read YOUR SPAWN (ally) / ENEMY SPAWN (enemy) at their outer edge; no red except enemies. Your location (A SITE, YOUR SPAWN, nearest callout) under it. Hold M (`keys.tacmap`) for a centred 3× tactical map with a legend (`TacMap.tsx`); while open the mouse moves a cursor over it instead of turning and a left click pings that spot (`MapPing` in `client/comms.ts` → `InputCommand.mark`). Settings: fixed north-up (default, N marker) or rotate with you (N tick on the edge north has turned to). `Compass.tsx`: heading strip under the score with N/E/S/W (all white), degree ticks, and a row above them for A/B, planted Charge and ping bearings (no label collisions). The combat report starts below the location line (`mapLocBottom`); the tactical map legend has ◯ CARRIER |
| 53 | Scoreboard on Tab | K/D/A, credits, ult | ✅ | `Scoreboard.tsx` (team blocks tinted ally/enemy with side tag and score, portrait + name + hero per row, ult pips in the hero's colour (glowing when ready), loadout (primary silhouette + armor icon), K/D/A, damage, funds, the Charge carrier, round chips; sits between the compass line and the ability bar); hero portraits everywhere a hero is shown (select, versus, HUD top bar, feed, buy menu team, death recap, menu): `public/portraits/`, rendered from the models by `tools/portraits.mjs` |
| 54 | Combat report | per enemy: damage dealt / taken, hits | ✅ | on death and at round end; per enemy row with dealt/taken bars, Kill / Killer tags (`CombatReport.tsx`) |
| 55 | Death recap | who killed you, with what, their HP | ✅ | top of the combat report |
| 56 | Spectate teammates after death | yes | ✅ | "You are out" card, then a colourless, framed picture; a "Watching" plate with their portrait, name, hero and health; click or tap for the next one; your own health, guns, abilities and crosshair hidden |
| 57 | Match summary | yes | ✅ | First the line-up (`Victory.tsx`, `lineup.ts`), then `MatchSummary.tsx`: result, every player in one table with the MVPs marked, round timeline by half (each round tile shows how it ended), scoreboard (no live kit columns), your highlights (first bloods, multi-kills, clutches), stats; Play again (same setup), Change hero, Menu |
| 58 | Crosshair editor | full editor | ✅ | Settings → Crosshair: colour, length, gap, thickness, centre dot, outline, live preview (`Settings.crosshair`) |
| 59 | Damage direction indicator | red arc toward the shooter | ✅ | red arcs around the crosshair, turn with you, fade over ~1 s |

## Audio

Recorded takes replace the synthesized sounds one at a time; a sound with no file stays synthesized. See [sound.md](sound.md).
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 60 | Footsteps by distance | yes, key information | ✅ | synthesized, positional, silent when walking/crouching |
| 61 | Planted beeps accelerate | yes | ✅ | the Charge's lights flash on the same schedule |
| 62 | Positional gunshots | yes | ✅ | delayed by speed of sound |
| 63 | Ability sounds | per ability | ✅ | `Sound.ability(kind)`: an original synthesized voice per kind (smoke whoosh, flash zip, fire crackle, wall thud, reveal sonar ping, heal/shield rise, slow fall, trap click, dash/haste swish, suppress buzz); the planted Charge's beep turns into a two-tone alarm under 10 s; buy / deny blips (`uiBuy`, `uiDeny`); objective sounds from `Announcer` whatever the voice setting: rising plant ticks, a defuse hiss with a 4 Hz tick (both sides), a checkpoint chime at half, a chime when you pick up the Charge |
| 63a | Menu / agent-select music | yes | ✅ | `client/music.ts`: original synthesized loop (124 BPM, A minor, groove → snare-roll build → drop with hook), starts on the first click/key, ducks in the last 5 s of hero select, fades out before the match; menu "Sound on/off" switch (the master mute: matches too, saved) and Settings → Menu music volume |
| 63b | UI sounds and round announcer | yes | ✅ | hover / click / pick / lock-in / countdown blips; `Announcer` in `client/audio.ts`: Attack! / Defend!, Charge planted / defused, 30 seconds, Sides swapped, Match point, Last one standing, round won / lost stings, plus browser speech (Settings → Announcer voice); silent in practice and deathmatch; leaving a match disposes its `Sound` (output unhooked, speech cancelled) so nothing plays on after |

## Modes
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 64 | Standard vs bots / custom | yes | ✅ | offline vs bots, 3 difficulties; mode picker on the Play tab (`?mode=` on /play). Bots: post-plant holds 9-15 m from the Charge next to cover, everyone clears the blast in the last 4 s, defuse only with time to finish; team economy (pistol / force / save / full, `BotController.plans`); detour for Cells; ultimates on a rule per kind (see `bot.test.ts`) |
| 65 | Online with friends | yes | ✅ | peer to peer: party code or invite link, the host's browser runs the match (Web Worker), friends join over WebRTC (Trystero, public Nostr relays); prediction, interpolation, lag compensation. `multiplayer.html` |
| 66 | Practice range | yes | ✅ | mode `practice`: free guns any time, endless reserve, 4 dummies (standing / strafing) at 10/20/30 m and the longest sightline (~38 m), damage panel, T resets targets and cooldowns; goes through agent select (no clock, no bot picks, every agent); P panel (or the **Change agent** button on the ability card; the Click to play card says so) switches agent in place (`practiceHero`), plays each ability's agent-select demo in a capped stage when you click it, and toggles instant ability refill / ult always ready (`m.practice`); ability card with keys and one-line explanations; the targets panel names your reset key; target chips show slowed / blind / revealed / burning / suppressed |
| 67b | Last Team Standing | rounds, no respawn, no objective | ✅ | mode `elim`: first to 5 rounds, sides swap after 4, on time the team with more left wins, all visible for the last 15 s |
| 67a | Team Deathmatch | two teams, respawn, first to a number of kills | ✅ | mode `teamdm`: first team to 40 kills or 8:00, free guns, abilities refilled each life, respawn after 2 s |
| 67 | Deathmatch | free-for-all, instant respawn | ✅ | mode `deathmatch`: everyone is an enemy, free guns, no abilities, 50 armor, respawn after 2 s out of enemies' sight, first to 30 kills or 8:00 |
| 68 | Fast mode (short match, random guns) | yes | ✅ | mode `fast`: first to 3, swap after 2, 8:00 clock, 3,900 funds every round, full C/Q charges |

## Settings and anti-frustration

Panels (scoreboard, pause menu, settings, round-end card, combat report, comm wheel, match summary) share one design system: tokens in `app/globals.css` `:root` (`--surface-1..3`, `--r-*`, `--sp-*`, `--fs-*`, `--ally`/`--enemy`), classes in `components/panels.css`. Pause menu: Resume, Settings, How to Play (both in place), Leave match (with a confirm).
| # | Feature | Valorant behaviour | Status | Ours / plan |
|---|---|---|---|---|
| 69 | Keybinds, sensitivity, FOV, volume | yes | ✅ | `SettingsPanel.tsx`: tabs Controls / Audio / Video / Crosshair / Keys, sliders with values, segmented choices, switches, team-colour and crosshair previews; also in the pause menu, where sensitivity, FOV, aim mode, flash, volume, voice and crosshair apply at once (keys, graphics, highlight, minimap say "Next match") |
| 70 | Enemy highlight colour, reduced flash | yes | ✅ | one team colour language (`lib/team.ts`): allies always azure, enemies the highlight (red, or amber = colour-blind safe; no yellow/purple, which Lumen and Murk use) in the world, HUD, minimap, kill feed and scoreboard; ally name tags + chevron (faint through walls, fade with distance, fade out when a closer player's head is under them; a gold ◆ on the Charge carrier's tag, which replaces the carrier waypoint while they're in sight), a thin azure Fresnel rim on allies (no body tint: dark suits like Lumen's read as the hero, not a blue shape; same rim shader as enemies), enemy rim highlight only in sight |
| 71 | AFK detection | kick + penalty | 🟡 | PLAN FR10: AFK → bot takes over (online) |
| 72 | Surrender vote | yes | ❌ | later, online only |
| 73 | Reconnect | yes | 🟡 | server side (M5) |

## How the new pieces work (rules in `packages/game/src/match.ts`)
- **Drops:** `dropWeapon` on death (primary, or a bought sidearm) and on G (primary only, any phase). Walking over a
  primary fills an empty primary slot (never your own just-dropped gun); F swaps with the nearest gun in 1.8 m.
  Planting, defusing and Cells take priority over F. Floor guns clear each round. Bots with no primary walk to one within 15 m.
- **Penetration:** `traceBullet` multiplies damage by `PENETRATION[class] ^ hardness` for each box crossed
  (ability wall 1, low cover 1.5, high cover 2; 5 m walls stop everything). Below 15 % the bullet stops.
- **Ult points:** +1 per kill, death, plant, defuse and Cell, capped at the ultimate's cost (`addUlt`).
- **Charge height:** planted where the carrier stands (on the ground: planting needs `onGround`); a dropped Charge falls
  to what's under it (`groundBelow`), also when an ability wall it lay on goes. Tested.
- **Bot paths and ability walls:** `findPath` shuts a cell only when a wall reaches its centre and refuses steps whose
  line crosses a wall (the first step starts at the bot itself), so a wall through the bot's own cell never pins it.
- **Animations:** strafe-right is strafe-left mirrored at load (`mirrorClip` in `client/assets.ts`, joints checked
  exact against the original), so it no longer slides at run speed.
- **Combat report:** `Player.report[enemyId]` (dealt/taken damage and hits, kills) and `Player.killedBy`, reset each round.
- **Ping:** Z or middle mouse, one marker per player for 4 s, team only (also filtered in `snapshot`).
  **Spotting:** 4×/s, any enemy inside a ~100° view with line of sight is `spotted` for 0.6 s (the minimap uses it);
  a fresh sighting after 3 s unseen drops an automatic red callout ping.
- **Footsteps:** client-side from velocity, every ~2.1 m when running; walking and crouching are silent; heard to ~30 m.
- **Tagging:** `damage()` sets a 0.2 s slow (`buffs.slow`, ×0.45 speed) for bullets and the knife.
- **Requests:** `requestGun` (buy phase, no primary in hand) → after 1 s the richest bot teammate that can afford it
  calls `buyFor`, which drops the gun at your feet (you pick it up automatically). Bots now shop 3 s into the buy phase
  so requests can come first. Online: the `request` message.
- **Damage direction / last-known:** client-side in `client/game.ts` (`hurt`, `seen`), drawn by `DamageArcs.tsx` and the minimap.
- **Modes:** `createMatch({ mode })`, rules per mode in `MODES` (rounds to win, side swap, clock, kills to win).
  Practice and deathmatch are "free modes" (`freeMode`): no round machine, buying is free at any time, reserve ammo is
  endless, the dead come back (`respawn`; deathmatch picks a `safeSpawn` 12 m from and out of sight of enemies).
  Deathmatch uses `foes()` so everyone is an enemy (hits, kill credit, spotting, bots); bots buy a rifle and hunt the
  nearest enemy. The online Worker runs standard only and refuses other modes.
- **Comm wheel:** `client/comms.ts` (hold V; the mouse picks a slice and stops turning); the call rides on the next
  `InputCommand.call`, the rules rate-limit it to one a second and send it to the caller's team only.
- **Objective HUD:** `client/objective.ts` (in `pushHud`) says what the Charge is doing, which waypoints to show and
  the plant/defuse key prompt; `components/Objective.tsx` draws the side badge, tracker line, round/side-swap/match-point
  banner, coach tips for the first two matches (one at a time from the HUD state, each until done or 7 s; `tokkor:v1:tips`
  = `{ matches, seen }`), hold-the-use-key hints, "Plant cancelled", too late to defuse / get clear / a teammate is defusing, and the waypoints, which a small rAF loop projects
  through the game camera every frame (live player / Charge positions, DOM writes only on change).
  **How to Play:** `/how-to-play` (`components/HowToPlay.tsx`, every number read from `TIMINGS`/`ECONOMY`/`MODES`, a "Your first round"
  card), linked from the menu and the pause menu. The versus screen names each team's side and the goal; hero select explains the roles and says "You attack first: plant the Charge".
  How to Play has a "Reading the screen" card (team colours, gold = objective, minimap, compass, side pill). Coach tips no longer repeat the
  side-swap banner or the spectate line.
- **Guns in hand:** the first-person pass draws at a 70° FOV (was 52°), so arms and gun take about a fifth of the view;
  rifles sit lower right, yawed a little toward the crosshair; the index finger lies along the trigger guard; the pistol's
  support hand cups low round the shooting hand, clear of the slide. In third person, moving with the knife layers the
  knife-ready pose over the walk on every hero (the walks carry a rifle). Gun metal parts are metalness 0.7 under the
  image light (same programs). Shared models read apart by `PICKS` tint and parts (`scope`, `bipod`) in `client/guns.ts`.
- **Lighting / grade:** per map in `client/world.ts` `THEMES` (Kiln sunny late morning, Driftyard golden hour, Saltworks
  bright high sun; Saltworks has a warmer key, a cool blue-grey fill, a darker crust and exposure 0.88 so the floor stops
  reading as a white sheet; every map's fog starts nearer, 40–45 m, for an atmospheric fade): warm sun key + sky fill (`fill`, `env`), per-map exposure on Khronos Neutral tone mapping (true team colours).
  `gradeSky` edits the one HDRI once at load: removes the photo's sun (it lit every shadow through the image light from the
  wrong side), paints a sun where the map's sun light is, tints by height, makes the lower half the floor's bounce colour.
  The low preset's gradient dome gets the same sun glow. No post pass; no new materials, draw calls or shaders.
