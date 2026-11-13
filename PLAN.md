# Breachline (codename): browser 3v3 tactical hero shooter

## Context
An original game in the Valorant genre: attack/defend rounds, plant/defuse, a buy phase with an economy, characters with abilities, and precise gunplay. We moved off Unity because it was too much setup. The new stack is a **Next.js web app on Vercel**, with **Cloudflare (Workers, Durable Objects, D1, R2)** for online play. Players open a link and play, with nothing to install.

**Locked decisions**
- **3v3.** Empty slots are filled by bots. Matches are mostly with friends, at most 3 per team.
- **15-minute hard cap per match.**
- **Smooth, detailed characters** (about 20–30k triangles, skinned and animated). Phase 1 uses **Mixamo**; the no-account fallback is **Quaternius CC0**. Unique hero models can replace them later with no code changes.
- **Free to run.** A **separate Cloudflare account** just for the game, so it can't use up the quota of your existing Workers and Durable Objects. Everything stays within 60% of the free daily limits.
- **Original IP only.** No Valorant agent names, abilities, gun names, maps or art; we only use the same *kinds* of roles and mechanics (smoke, flash, wall, dash, heal). The character names are ours: Kestrel, Ember, Murk, Lumen, Anvil, Mend. "Breachline" stays a codename, and the public title gets picked before release.

---

## Architecture
```
Player browser
 ├─ Vercel: Next.js app (menus, HUD, Three.js game, OFFLINE bot matches run here)
 ├─ Cloudflare R2: 3D models, textures, audio (free egress)
 └─ Cloudflare Worker (separate CF account)
      ├─ /api/*        auth token, profile, history, leaderboard → D1 (SQLite)
      ├─ /lobby/:code  Durable Object "Lobby": party code, ready-up
      └─ /match/:id    Durable Object "Match": 6 WebSockets, authoritative sim,
                        writes result to D1 at match end
```
- **`game/` is pure TypeScript with no React or DOM.** It holds movement, guns, recoil, damage, economy, the round state machine, abilities and bots. The **same code** runs in the browser (offline play and client prediction) and in the Match Durable Object (online authority), so offline and online behave the same.
- **Rendering:** Three.js in one client component (`app/play`), driven by a fixed-step loop. React only draws the HUD and menus, and updates the HUD from a small store at ≤10 Hz, not every frame.
- **Physics:** Rapier (`@dimforge/rapier3d-compat`) for the character controller and raycasts. It also runs in the Worker.
- **Netcode (M5):** clients send bundled input at **20 Hz**. The server simulates at 30 Hz and sends snapshots at 20 Hz (outgoing messages are free). Clients predict their own movement, interpolate other players and get reconciled to the server. The server rewinds hitboxes to check hits (lag compensation, up to 200 ms).

### Repo layout (one repo, pnpm workspaces)
```
breachline/
  web/          Next.js App Router → Vercel
    app/        page.tsx (menu), play/page.tsx (game, client-only), api not used
    components/ hud/, buy/, select/, scoreboard/
    render/     Three.js scene, character + viewmodel loaders, VFX, audio
  game/         pure TS: sim, rules, bots, maps (shared)
  worker/       Cloudflare Worker + Durable Objects + D1 migrations (wrangler)
  assets-src/   raw Mixamo/Quaternius files (gitignored, never published raw)
  tools/        convert-characters (Blender CLI) + optimize (gltf-transform)
  PLAN.md       this file
```

---

## Game rules (3v3, ≤ 15 min)
| Rule | Value |
|---|---|
| Teams | 3v3, with bots filling empty slots |
| Win | **First to 5 rounds**. Sides swap after round 4 |
| Round | Buy 15 s → combat 70 s → after the plant, 30 s fuse → end 5 s |
| Match clock | **15:00 hard stop**. When time runs out, most rounds wins; an equal score is a **draw** |
| Typical length | 9–13 min |
| Economy | Start 800. Win +2,800. Loss +1,700 / 2,200 / 2,700 (streak). Kill +250. Plant/defuse +300. Cap 9,500 |
| Roster | 6 original characters × 4 abilities (2 bought, 1 free signature, 1 ultimate) |
| Arsenal | 12 original guns (Pip, Needle, Wasp, Hornet, Brute, Ranger, Lancer, Halberd, Kite, Longbow, Mauler, Gale) |
| Maps | Kiln (M2), then Driftyard and Saltworks (M4). Each is sized for 3v3: shorter routes, 2 sites |

---

## Characters: getting the models to me

### Route A: Mixamo (needs a free Adobe ID; Google or Apple sign-in works)
1. Open **mixamo.com** and sign in.
2. **Characters** tab: pick up to **6 characters**, one per hero. Pick ones with distinct silhouettes. They get recoloured and renamed as our heroes.
3. For **each character**, first download the base model: **Download → Format: FBX Binary, Skin: With Skin, Pose: T-pose**.
4. Then, still with that character selected, go to the **Animations** tab, find and apply each animation below, and download it with **Format: FBX Binary, Skin: Without Skin, FPS: 30, Keyframe Reduction: none**. Tick **"In Place"** on every movement animation.
   - Idle: `Rifle Idle`, `Rifle Aiming Idle`
   - Move: `Rifle Walk` (forward, backward, strafe left, strafe right), `Rifle Run`
   - Crouch: `Rifle Crouch Idle` (or `Crouch Idle`), `Rifle Crouch Walk` (or `Crouch Walking`)
   - Jump: `Rifle Jump`
   - Combat: `Firing Rifle`, `Rifle Reload`, `Hit Reaction`, `Rifle Death` (or `Dying`), `Throw` (for abilities), `Pistol Idle`
   - If an exact name isn't there, the closest match is fine.
   - Animations are shared across characters, so they're only needed **once**, from any one character.
5. Put the files here:
   ```
   ~/Desktop/mine/breachline/assets-src/characters/<hero>/model.fbx      (one per hero)
   ~/Desktop/mine/breachline/assets-src/animations/<animation-name>.fbx
   ```
   Then tell me. Total size is about 100–200 MB.
6. **Licence:** Mixamo characters and animations are royalty-free for use in games, including commercial ones. The raw files must not be redistributed, so `assets-src/` stays out of git and only the optimised in-game `.glb` files are published.

### Route B: no account (Quaternius, CC0)
- Download the **Quaternius** animated character packs from quaternius.com. They are free, need no account, and are CC0, so anything is allowed. They're stylised but smooth and come with animations.
- Unzip them into `assets-src/characters/` the same way, or just tell me and I'll download them myself.

### What I do with the files (`tools/`)
1. **Convert:** a headless Blender script (Blender is free, installed with `brew install --cask blender`) imports each FBX and merges the shared animations into one rig. It exports `hero.glb` (body + animations) plus `viewmodel-arms.glb` (first-person arms).
2. **Optimise:** `gltf-transform optimize` applies meshopt compression, WebP textures at 2K for heroes and 1K for props, and a lower-detail model (LOD) to swap in at distance. That's roughly 5–10× smaller.
3. **Upload:** the optimised files go to **R2** (`assets.<domain>` or `r2.dev`). The game loads them through `GLTFLoader` + `MeshoptDecoder`.
4. **Hero identity:** per-hero material tint, accent colour, small attachments (a visor, a pack) and the name. Abilities are original VFX drawn in code: smoke volumes, flash, wall and so on.

---

## Requirements

### Functional
| ID | Requirement | Milestone |
|---|---|---|
| FR1 | First-person movement: walk, run, crouch, jump. Moving costs accuracy, counter-strafing restores it. Footstep audio. Pointer lock, sensitivity, FOV | M1 |
| FR2 | Hitscan guns with head/body/leg damage multipliers and falloff, recoil patterns, spread, reload and swap. 4 guns in M1, 12 by M4 | M1–M4 |
| FR3 | Buy phase and economy: buy guns, armor and abilities, plus the loss-streak bonus | M2 |
| FR4 | Round state machine plus the **15:00 match clock**, first to 5, side swap, draw rule, plant/defuse | M2 |
| FR5 | 6 characters × 4 abilities, and character select (no duplicates on a team) | M3 |
| FR6 | Bots: patrol, choose a site, plant, hold, retake, buy and use abilities. 3 difficulties. They fill empty 3v3 slots | M2–M3 |
| FR7 | 3 maps from text layout files, plus a practice range | M2–M4 |
| FR8 | Modes: vs bots (offline), Practice, Custom; online custom with friends (party code) | M2 / M5 |
| FR9 | HUD, minimap, killfeed, scoreboard, buy menu, match summary, settings, crosshair editor | M2–M4 |
| FR10 | Online: lobby code, 3v3 match in a Durable Object, reconnect, AFK → bot takes over | M5 |
| FR11 | Profiles, match history, leaderboard (D1), simple rating | M6 |

### Non-functional
| ID | Target |
|---|---|
| NFR1 Performance | 60 fps on an M1 or mid-range laptop and 120 fps on an M2, both at 1080p on medium. Fixed-step sim, no allocations per frame in hot paths |
| NFR2 Load | ≤ 15 MB before the menu is interactive. Heroes and maps stream in afterwards. A repeat visit loads from the browser cache |
| NFR3 Visual quality | Skinned heroes of 20–30k triangles, physically based materials, baked map lighting, an environment map, bloom and ambient occlusion. Low/medium/high presets |
| NFR4 Netcode | 20 Hz input, 30 Hz server sim, 20 Hz snapshots. Playable at 150 ms RTT and 2% packet loss. Hitbox rewind ≤ 200 ms |
| NFR5 Cost budget | Online usage stays **≤ 60% of the Durable Objects free daily limit** (100k requests/day). That's about **5,400 requests per 3v3 match, so about 11 matches a day**, more in practice because dead players send nothing. Offline play costs $0 |
| NFR6 Fairness | Online, the server decides hits, money, rounds and abilities. Client messages are validated and rate-limited |
| NFR7 Testability | `game/` is pure TS and unit-tested. A headless bots-vs-bots match runs in Node |
| NFR8 Match length | Guaranteed ≤ 15:00 by the hard clock. Covered by a test |
| NFR9 Browsers | Latest Chrome, Edge, Firefox and Safari on desktop. Keyboard and mouse only (pointer lock). Mobile shows a "desktop only" notice |
| NFR10 Accessibility | Remappable keys, 3 enemy highlight colours, visual cues for key sounds, reduced-flash option |
| NFR11 IP and licences | Original names, abilities and maps. Asset licences are logged in `CREDITS.md`. Raw Mixamo files are never published |
| NFR12 Observability | A JSON match event log. A debug overlay shows fps, ping, loss and tick. The Worker logs request counts so cost can be watched |

---

## Hosting and cost (all free)
| Piece | Service | Free allowance (check dashboards) |
|---|---|---|
| Frontend | Vercel Hobby (non-commercial) | 100 GB bandwidth/month. Heavy assets live on R2, not here |
| 3D assets | Cloudflare R2 | 10 GB storage, free egress |
| API + lobbies + matches | Workers + Durable Objects (**new CF account**) | ~100k requests/day each, 13,000 GB-s/day DO duration |
| Database | D1 | Generous free reads/writes for profiles and history |
| Code | GitHub | Free |
| Tools | Blender, gltf-transform, wrangler | Free |

Optional costs: a custom domain (~$10/yr), Vercel Pro ($20/month if the game is ever sold), Workers Paid ($5/month if you play more than ~11 online matches a day).

---

## Milestones (local first; nothing is deployed until M4)
- **M0 Scaffold, code only.** Follows trackima's layout: a pnpm 11.17.0 workspace (`apps/*`, `packages/*`) with root `dev`, `build`, `test` and `typecheck` scripts.
  - `apps/web` (Next.js, `breachline-web`) and `packages/game` (`@breachline/game`, pure TypeScript), each with Vitest and a `tsc` typecheck.
  - `scripts/login.mjs`, the `deploy:web` script and `apps/web/vercel.json` follow trackima's pattern. They are in the repo but **not run**.
  - `.gitignore` matches trackima, plus `assets-src/` and `apps/web/public/assets/`.
  - `pnpm assets` (`tools/convert` with Blender, then `tools/optimize` with gltf-transform) writes the hero `.glb` files locally.
- **M1 Local bot match.** `pnpm dev` opens `localhost:3000`: menu → pick a hero (6 animated models) → Kiln blockout → 3v3 vs bots (easy, normal).
  - Rules: first to 5 inside the 15:00 clock, a buy phase (Pip, Wasp, Ranger, Lancer, armor), plant/defuse, HUD, scoreboard, summary, and the knife.
  - Saves go to local storage, versioned and wrapped in try/catch:
    - `breachline:v1:profile` (name, last hero)
    - `breachline:v1:settings` (sensitivity, FOV, keybinds, volume, preset, highlight colour)
    - `breachline:v1:history` (last 20 matches)
    - `breachline:v1:stats` (totals)
- **M2 Heroes.** Abilities with original effects, character select, and bots using abilities.
- **M3 Polish.** Driftyard and Saltworks, 12 guns, settings, crosshair editor, accessibility, audio, graphics presets.
- **Gate:** a local 3v3 match playtested by your group.
- **M4 First deploy.** `pnpm run deploy:web` (trackima flow: login check → `vercel build --prod` → `vercel deploy --prebuilt --prod`), and assets uploaded to R2. *You: Vercel login.*
- **M5 Online with friends.** `apps/worker` with `wrangler.jsonc` (game account id pinned), Lobby and Match Durable Objects, D1 `0001_init.sql`, and `deploy:worker` (login → `d1 migrations apply --remote` → `wrangler deploy`). Also party codes, prediction, lag compensation, and the 11-matches-a-day cost guard. *You: new Cloudflare account.*
- **M6 Profiles.** Local `v1` saves are imported into D1, plus match history, leaderboard and rating.

## Verification
- **Unit tests (Vitest)** on `game/`: economy payouts and the cap, damage with falloff and multipliers, recoil the same on every run, every round state transition, the draw rule, and the 15:00 clock ending a match mid-round.
- **Headless sim in Node:** a bots-vs-bots 3v3 match at 50× speed. It must finish in ≤ 15:00 game-time with a valid result and no exceptions. It runs in CI.
- **Playwright smoke test** against `pnpm dev` (the Vercel deploy from M4): the page loads, pointer lock works, the game renders, and screenshots of the menu, HUD and each map are taken. A frame-time sample is checked against NFR1.
- **Asset check:** `tools/optimize` prints the size per file. It fails if a hero is over 6 MB or the size before the menu is over 15 MB.
- **Online (M5):** run `wrangler dev` with 6 scripted clients playing a full 15-minute match. Assert that the Durable Object's **received messages ÷ 20 ≤ 5,400**, that snapshots stay in sync, and that a hit registers at 150 ms of simulated latency.
