# টক্কর (Tokkor)

A 3v3 tactical hero shooter in the browser. First to 5 rounds inside a 15-minute clock; attackers plant the Charge,
defenders stop or defuse it. Play against bots on your own machine, or online with up to five friends (peer to
peer: one of you hosts in their browser, no server). The design doc is `docs/design.html`, the
plan is `PLAN.md`.

## Play it on your PC

Needs Node 22+ and pnpm 11 (`corepack enable`), and the Mixamo files in `assets-src/` (see `CREDITS.md`).

```sh
pnpm install
pnpm dev            # copies the heroes and animations into the app, then starts http://localhost:3000
pnpm play           # the same game as a production build: much faster than dev mode (play and judge speed here)
```

Open http://localhost:3000. The Play tab is the hub: under **Vs bots** pick a mode tile (Standard, Last Team Standing, Fast, Team Deathmatch, Deathmatch,
Practice Range) and a difficulty, then **Play**: hero select (40 s, lock in), the loading screen, the match. Under
**Online with friends**, create a party or join one by code (see below). Every finished match earns account XP
(`lib/progress.ts`: match, rounds won, kills, a win bonus, double for the first win of the day), shown as your level
on the menu and counted up on the match summary. Each hero also levels on its own (hero mastery: Bronze to Master, a
tier every five levels), shown on hero select, the summary and the Career tab.
New players get **Training** first on the hub (`/play?mode=practice&tutorial=1`, `client/tutorial.ts`): 12 steps on
the range, each done by doing it (look, move, jump, crouch, buy, shoot, headshot, aim, reload, swap, ability, ult).
`pnpm dev` is for editing: unminified code and React's checks make it stutter (on an M2, frames over 33 ms several
times a second); `pnpm play` runs what Vercel serves (60 fps steady, ~400 fps of headroom).

**Beat me** (`/duel`) is a 75-second free-for-all against bots on a Dhaka map. It ends with your own cinema poster and a link:
a friend who opens it gets the same map, spots and bots, and tries to beat your score (`lib/duel.ts`, `client/poster.ts`).
It plays on phones too, held sideways: `components/TouchControls.tsx` for the thumbs, `client/aim.ts` for the light aim help. The duel's taunt video is `client/clip.ts` (filming) and `client/khocha.ts` (the six characters).

Faster loading: `pnpm assets:glb` (Node only, no Blender) compresses the heroes into `apps/web/public/assets-glb/`
(about 10x smaller). `pnpm assets:glb heroes` redoes only the heroes, `pnpm assets:glb charge` only the Charge (made by `tools/charge/`; the order is in `docs/decisions.md`). How to change a character: `docs/characters.md`. Once that folder exists, `pnpm dev` uses it. Rerun it after changing `assets-src/`.
`… guns` only the guns. Phones get the same models with half-size pictures (`heroes/small`, `guns/small`).
Hero portraits (`apps/web/public/portraits/`) are renders of the models: with `pnpm dev` running,
`PW=<playwright-core> CHROME=<chrome> node tools/portraits.mjs http://localhost:3000` redraws them (page `/dev/portraits`, `page.dev.tsx`: `next dev` only, left out of production builds by `pageExtensions`).
Buy menu gun art (`apps/web/public/ui/guns/`: `<id>.webp` flat silhouettes for the small slots, `<id>-3q.webp` lit
three-quarter colour renders for the cards and detail pane) comes from the same gun models: `PW=… CHROME=… node tools/portraits.mjs http://localhost:3200 guns`.
Armor icons are hand-drawn SVGs in `apps/web/public/ui/armor/`.
During the buy phase (25 s on pistol rounds, 15 s otherwise) you can test-fire any gun: no ammo is used and nobody is hurt.
Guns are our own, built in Blender (`tools/guns/`, finished files in `blender-final/guns/`). `tools/guns/pack.sh` makes them light: a full gun for the
player's own eyes, unpacked when held (`client/guns.ts`), and a tiny one for everyone else's hands. How they are held, reloaded and worked is
`client/handling.json`, written from the Blender files by `tools/cast/handling.py` and `.mjs` and played by `client/handling.ts`.
Bullets leave holes by what they hit (`client/fx.ts` SURFACES): chipped craters in brick, plaster and concrete, splinters
in crates, bright punched rings in steel, with sparks, sawdust or grit to match; a shot through cover holes it going in,
and the floor stops bullets.
The buy menu (the Armory, full screen) shows every gun as a card with a lit colour render, by class (Halberd is the scoped
tan AK, Mauler the olive AK on a bipod), with what each buy
really costs (heavy over a light you just bought is the difference), owned / equipped / can't-afford states, a gun's
damage by range, fire rate, mag, reload, wall pen and moving accuracy on hover, your abilities with charges, the team's
loadouts and the least you'll have next round. The detail pane shows the card under the mouse ("Viewing") and otherwise
holds the last one you clicked; your own gun gets a "Your primary" banner and a big render, and each buy flashes a
"Bought …" toast by your credits. Ability cards read "1 / 2" with a Buy chip, E is marked Free, X shows its ult points. Click buys, right-click or Delete sells, arrows move, Esc closes. Tab shows both teams with ult, loadout, damage and the round history.
Hits answer at once in three tiers: a white diamond for a body hit, a gold one for a headshot, and a red cross for a kill
(gold if it was a headshot). Each kill stamps a badge under the crosshair that counts your kills this round (Eliminated,
Double kill, Triple kill; Ace when you alone took the whole enemy team), with a kill tone that climbs a step per kill.
Credits you earn pop up by your money ("+200"), "Ultimate ready" flashes once over the ability bar when X fills, and when
you're the last one standing on your team a "Last alive 1 v N" tag sits above your health (`components/flair.css`).
Abilities cast while buying land inside your spawn; ultimates and self-centred reveals wait for the round.
In hero select, click an ability (or press C / Q / E / X) to watch a looping demo of it on a training floor, using the
game's own effects, with a caption giving its real numbers (`components/AbilityPreview.tsx`, `client/abilityDemo.ts`):
the hero throws (rifle away, a trail from the hand to the landing spot), rolls a disc or kneels to place, and two red
training dummies (a hero model) show what it does to an enemy, tagged with the numbers: walking slowed through a disc,
blinded by a flash while the one facing away is spared, sight cut by a smoke or wall, lit up through cover by a reveal.
An agent a bot teammate already took still opens for a look ("Taken by Rakib"); only locking it is blocked.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| W A S D | move | Mouse 1 / 2 | fire / scope (snipers) |
| Shift | walk (silent) | R | reload |
| Ctrl | crouch | 1 / 2 / 3 | primary / sidearm / knife |
| Space | jump | F (hold) | plant or defuse the Charge |
| C Q E X | abilities (X is the ultimate); placed ones (Forge Wall, Fog Bank, Sentry, Rivet, Tide Shift, Lockdown) show a ghost first: left click places, right click or the key again cancels | B | buy menu (buy phase) |
| Tab | scoreboard | Esc | pause (resume, settings, how to play, quit) |
| F (press) | pick up / swap the gun at your feet | G | drop your primary (for a teammate) |
| Y | look over your gun | | |
| F (hold 1 s) | take a Cell (+1 ultimate point) | Z / Mouse 3 | ping a spot for your team |
| V (hold) | comm wheel: point and release | T | reset targets and cooldowns (practice range) |
| 4 | drop the Charge (for a teammate) | M (hold) | tactical map (click: ping) |
| P | practice range: pick another agent (also the **Change agent** button on the ability card), watch each ability's demo, refill / ult toggles | | |

Sound is synthesized live, or played from `public/sfx` where a recording exists ([docs/sound.md](docs/sound.md)): menu music starts on your first click or key; the **Sound on/off** switch at
the top of the menu is the master mute (music, blips and matches; remembered), and Settings has the music volume and
the spoken announcer toggle. Leaving a match cuts its sound at once (queued lines, the plant beep, speech).

**Sides and objective.** You attack first (hero select says so): carry the Charge to site A or B and hold **F** for 3.5 s
inside the gold outline to plant, then guard it. Defenders stop the plant, run out the round clock or defuse (hold **F**
for 6 s, half-way saved). Sides swap after round 4. Your side is a neutral white pill (sword = attack, shield = defend).

Colours mean one thing each: allies azure (a thin Fresnel rim, so the hero's own colours still show, plus a name tag
and chevron over their heads, faint through walls; a tag fades when a closer player stands under it), enemies your Enemy highlight (red by default; Amber is the
colour-blind-safe choice) as a rim on their body when in sight, and gold is only ever the objective (sites, the Charge,
the ◆ on the carrier's tag).

The minimap (top left) shows sites (gold), your spawn and the enemy's, and callouts, with where you are written under it; hold **M** for a large tactical map with a legend; while it is open the mouse moves a cursor over it and a click pings that spot for your team. Settings can switch it from north-up to rotating with you. The
heading strip under the score shows where A, B, pings and a planted Charge lie. All keys can be changed in Settings on the menu. Name, settings, the last 20 matches and your totals are saved in this
browser's local storage (`tokkor:v1:*`).

The top bar shows each ally's health, a white dot when their ultimate is ready and an amber diamond on the Charge
carrier, plus one chip per finished round (won or lost, and how). While you're dead you watch a teammate (click for
the next): a SPECTATING plate names them, and the health, armor and ammo shown are theirs. A ring round the crosshair fills while you plant or
defuse, with the time left and the defuse half-way save. After each round a card shows who won and how, the round's MVP
and your money: `+round +kills +plant (team) = +total` (or `defuse`), and what you'd get for losing the next one.
The buy menu suggests a buy for your money (what a bot would get).

The objective is always on screen: a round-start banner (ATTACK / DEFEND, sides swapped, match point), your side badge
and one line about the Charge under the heading strip, markers with distance to the sites (while you carry it, or after
a plant), the dropped Charge and its carrier (only when the carrier is off screen or behind a wall; markers off screen
sit on the left or right edge with an arrow), and key prompts when you can plant or defuse. In the world every site
entrance has floor arrows and a big A/B on the wall it faces, and the plantable floor has a gold outline (brighter while
you carry the Charge). **How to Play** is on the menu (and the pause menu). Holding the use key where you can't plant says why (off-site with
the distance to A and B, buy phase, airborne); a released plant flashes "Plant cancelled"; in the last 5 s an 8 m ring
marks the blast and the HUD says when it's too late to defuse. Your first two matches show coach tips, one at a time.

## Layout

```
apps/web/        Next.js app (menu, game, HUD) → Vercel
  client/        Three.js renderer, asset loader, input, sound, the local game loop; world.ts = each map's look
                 (THEMES: time of day, sun/fill/exposure, a per-map grade of the one HDRI sky); guns.ts = gun models and
                 how every hero holds them: per-weapon grips (where each palm closes, which way it faces, finger curl)
                 posed on the hero's own hand bones, first-person poses (VIEW_*), third-person holds (measureHolds)
  components/    HUD, buy menu, scoreboard, settings (panels.css: the shared panel design system)
  lib/storage.ts local storage (versioned keys)
packages/game/   the rules in pure TypeScript: movement, guns, economy, rounds, abilities, bots, the maps (Kiln, Driftyard, Saltworks and the Dhaka maps: Gulshan 2, Mirpur 10, Uttara)
scripts/         assets.mjs (local copy), login.mjs (the Vercel login check before a deploy)
tools/           convert.mjs (FBX → compressed .glb via three.js + gltf-transform), portraits.mjs (also the buy menu's guns), charge/ (the Charge, Blender)
```

## Checks

```sh
pnpm typecheck
pnpm test           # ~800 unit tests: rules, netcode, the online host and party, the training, storage, views
pnpm test:soak      # long randomised matches on every map and mode (~3 min): invariants, determinism, physics
pnpm test:coverage  # the same unit tests with line and branch coverage
pnpm build          # production build of the web app
E2E_URL=http://localhost:3000 pnpm test:e2e       # 48 scenarios in a real browser (start `pnpm play` first); E2E_GPU=1 uses the real graphics card
ONLINE_URL=http://localhost:3000 pnpm test:online # two browsers play one peer-to-peer match: ping, prediction, bandwidth
```

What each layer guards:
- **Rules** (`packages/game`): every ability's timeline, the economy (no credits from thin air), collision, wall
  penetration, bots, and randomised soaks that check nothing goes NaN, out of the map or out of range.
- **Online host and party** (`room.test.ts`, `party.test.ts`, `p2p.test.ts`): every guest message is untrusted. Size
  and rate limits, clamped inputs, 20 s of a hostile guest's garbage, diff snapshots that rebuild the host's view
  exactly, a fake peer-to-peer network for joining, hero select, the match pipe, leaving, and peers posing as the host.
- **Training** (`tutorial-match.test.ts`): every hero finishes every step against the real rules, on every map.
- **Browser** (`e2e/run.mjs`): menus, buy, HUD, rounds, plant and defuse, audio, avatars, first-person hands and
  arms (the sleeve's cut closed, no joint twisted over 40°, forearm and wrist keep 90% of their thickness), bullet holes by surface, the full training, performance, and UI text (`e2e/ui-audit.mjs`: no text over other text, cut off or truncated on the menus, HUD, Armory and summary at 1280×720 and 1024×640; overlaps confirmed by pixels).
- The suites were checked by breaking the code on purpose (rate limit, size limit, input clamps, lobby rules, host
  checks, the arm rig): each break makes a test fail.

## Online play (peer to peer, no server)

**Online with friends** on the menu (`/online`): one player creates a party and hosts it in their own tab (the match
runs there, in a Web Worker); up to five friends join with the 6-letter code or invite link, over WebRTC. Pick teams
and ready up; the host starts hero select (40 s, live picks, lock in), then everyone loads into the match. Free public
Nostr relays introduce the browsers (through [Trystero](https://github.com/dmotz/trystero)); game data then goes
browser to browser. Nothing to run or pay for: `pnpm play` locally, then a normal and a private window.
How it works: [multiplayer.html](multiplayer.html); the netcode and its tests: [docs/netcode.md](docs/netcode.md).

```sh
PARTY_URL=http://localhost:3000 node apps/web/e2e/party.mjs    # friends in a party: 2 to 7 real browsers, lobby to rematch
LEAVE_URL=http://localhost:3000 pnpm test:leave                 # full screen, and quitting from every moment of a match
DUEL_URL=http://localhost:3000 pnpm test:duel                   # the beat-me duel: played in full, shared, answered by a friend
TOUR_URL=http://localhost:3000 pnpm test:tour                   # a picture of every screen and videos, in tour/index.html (needs ffmpeg)
PARTY_URL=http://localhost:3200 pnpm test:party                 # up to seven browsers in one party (needs `pnpm dev`)
ONLINE_URL=http://localhost:3000 node apps/web/e2e/online.mjs   # two real browsers, 150 ms simulated ping
```

## Deploying

Vercel is the only service. `pnpm run deploy`: login check → the compressed models (`public/assets-glb`, ~7.5 MB; built by `tools/convert.mjs` only if
missing: rerun `pnpm assets:glb` after changing `assets-src/`) → `vercel build
--prod` with the models served by Vercel itself → `vercel deploy --prebuilt --prod`. No other service, no env vars.
Offline and online play both work; each browser keeps its own career and match history (online matches included).
Git pushes never deploy (`git.deploymentEnabled: false` in `apps/web/vercel.json`).
