# Credits

## First characters (Mixamo, Adobe): no longer in the game
The game's characters are ours since 2026-12-25 (see "Character voices and models"). These were used under the Mixamo licence (royalty-free in games; raw files are not redistributed, `assets-src/` stays out of git).

| Hero | Source character (Mixamo) |
| --- | --- |
| Kestrel | Arissa |
| Ember | Survivor (A. Lusth) |
| Murk | Medea (M. Arrebola) |
| Lumen | Eve (J. Gonzales) |
| Anvil | Dreyar (M. Aure) |
| Mend | Paladin (J. Nordstrom) |

## Animations (Mixamo, Adobe)
31 clips from Mixamo in `assets-src/animations/` (idle, walk, run, strafe, crouch, jump, fire, reload, hit, 4 deaths, throw, kneel, knife), shared by all six heroes.

## Map textures (Poly Haven, CC0)
All CC0 1.0 (public domain, https://polyhaven.com/license). The 1K JPG originals are in `assets-src/textures/<asset>/`;
the game ships WebP copies (colour, OpenGL normal, packed AO/roughness/metal) in `apps/web/public/textures/`.

| Used for | Asset | Authors | Source |
| --- | --- | --- | --- |
| Walls, chimneys (`textures/brick`) | Red Brick | Rob Tuytel | https://polyhaven.com/a/red_brick |
| Plinths, string course, caps (`textures/cap`) | Brushed Concrete | Dimitrios Savva, Dario Barresi | https://polyhaven.com/a/brushed_concrete |
| Courtyard floor (`textures/concrete`) | Concrete Floor 02 | Rob Tuytel | https://polyhaven.com/a/concrete_floor_02 |
| Site A/B floors (`textures/tiles`) | Patio Tiles | Dario Barresi | https://polyhaven.com/a/patio_tiles |
| Crates, low cover (`textures/planks`, 512 px) | Weathered Brown Planks | Dimitrios Savva, Rico Cilliers | https://polyhaven.com/a/weathered_brown_planks |
| Sheds, high cover (`textures/metal`, 512 px) | Corrugated Iron | Dimitrios Savva, Jenelle van Heerden | https://polyhaven.com/a/corrugated_iron |
| Sky and image-based light (`textures/sky.hdr`, 1K) | Kloofendal 48d Partly Cloudy (Pure Sky) | Greg Zaal, Jarod Guest | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky |
| Driftyard container walls and cover, cranes, ship (`textures/container`, colour made greyscale for paint tints) | Container Side | Dimitrios Savva | https://polyhaven.com/a/container_side |
| Driftyard quay floor (`textures/asphalt`) | Asphalt 02 | Rob Tuytel | https://polyhaven.com/a/asphalt_02 |
| Driftyard site floors (`textures/plate`, 512 px) | Metal Plate | Rob Tuytel | https://polyhaven.com/a/metal_plate |
| Saltworks salt-crust floor, salt heaps (`textures/salt`, colour made greyscale and lifted) | Mud Cracked Dry 03 | Dario Barresi, Dimitrios Savva | https://polyhaven.com/a/mud_cracked_dry_03 |
| Saltworks whitewashed walls (`textures/plaster`) | Plastered Wall 02 | Charlotte Baglioni | https://polyhaven.com/a/plastered_wall_02 |

## Dhaka maps: Gulshan 2, Mirpur 10, Uttara (map data)
The street layout, building footprints and heights come from open data, fetched by `tools/maps/fetch.mjs` and
`fetch_overture.sh`. The raw files are in `maps-src/<id>/01-raw/`, and each one's `SOURCES.md` gives its date.

| Data | Source | Licence |
| --- | --- | --- |
| Streets, buildings, building levels, metro viaduct and station, trees, poles | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Extra building footprints (Microsoft ML Buildings, Google Open Buildings) and transport segments | Overture Maps Foundation, https://overturemaps.org | ODbL 1.0 |
| Shop / office / mosque points (to guess what a building is used for) | Overture Maps Foundation places | CDLA Permissive 2.0 |

The maps are a Produced Work of these databases. The derived data in `maps-src/` is shared under ODbL.

The buildings' looks are invented (`tools/maps/dress.py`); no photos are used.

| Used for | Asset | Licence |
| --- | --- | --- |
| Facades, shopfronts, station tile, cast concrete, pavers, leaves (`textures/facade-*`, `station`, `cement`, `paver`, `leaf`) | Drawn by `tools/maps/textures.mjs` | Ours |
| Shop signs (`textures/signs`): 40 invented Bangla shop names, no real brands | Drawn by `tools/maps/textures.mjs` in Noto Sans Bengali (Google, https://fonts.google.com/noto/specimen/Noto+Sans+Bengali); only the rendered atlas ships | SIL Open Font License 1.1 |
| Buses, rickshaw art, billboards, road signs, posters (`textures/banners`): invented operators and products, public place names only | Drawn by `tools/maps/textures.mjs` in Noto Sans Bengali (Google, SIL OFL) | Ours |

## Guns (Quaternius, CC0)
"Ultimate Guns Pack" by Quaternius (https://quaternius.com/packs/ultimategun.html), CC0 1.0 (public domain,
https://creativecommons.org/publicdomain/zero/1.0/). The GLB files came from the pack's mirror on Poly Pizza
(https://poly.pizza/bundle/Ultimate-Guns-Pack-cpgUfI4t2F) and are in `assets-src/guns/glb/<pack name>.glb`
(`SOURCE.txt` there lists each file's Poly Pizza id). The game copies them to `public/assets/guns/` (local) or ships
meshopt-compressed copies (deploy); `apps/web/client/guns.ts` maps them to weapons:

| Weapon (class) | Pack model |
| --- | --- |
| Pip (Sidearm) | Pistol_5 |
| Needle (Sidearm) | Revolver_1 |
| Hornet (SMG) | SubmachineGun_3 |
| Wasp (SMG) | SubmachineGun_2 |
| Brute (Shotgun) | Shotgun_2 |
| Ranger (Rifle) | AssaultRifle2_1 |
| Lancer (Rifle) | AssaultRifle_4 |
| Halberd (Rifle) | AssaultRifle_2 |
| Kite (Sniper) | SniperRifle_4 |
| Longbow (Sniper) | SniperRifle_3 |
| Gale (Heavy) | Bullpup_1 |
| Mauler (Heavy) | AssaultRifle_2 + Bipod |
| Knife | Bayonet |

## First announcer voice (Kokoro TTS, Apache-2.0): no longer in the game

`archive/voice-{af_heart,am_michael}/*.mp3`: the 10 announcer lines, recorded once with
[Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0) through `kokoro-js`, voices `af_heart` and
`am_michael`, then trimmed and loudness-normalised with ffmpeg. Lines are in our own words.

## Character voices (Gemini TTS) and models

`apps/web/public/voice/heroes/*/*.mp3`: our own lines (`tools/cast/cast.json`), spoken by Google Gemini text-to-speech. Six
synthetic voices, no real person; the round announcer uses the news reader's. The character bodies start from the MPFB extension for Blender; clothes and gear are ours.
Skin, eyebrows, eyelashes and eyes: [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html), CC0.

The tea seller's and bus helper's faces: pictures of invented people, generated with Google's image model through Antigravity from written descriptions (`tools/cast/faces.py`). No real person's photo was used as input.

## Taunt video voices (Gemini TTS)

`apps/web/public/taunts/*.mp3`: our own lines, spoken by Google Gemini text-to-speech (six synthetic voices, no real person),
made in the OpenMontage project and joined by `tools/taunts.py`. Every other sound in the video is made in code (`client/khocha.ts`).

## Fonts

| What | From |
|---|---|
| Duel poster lettering (`apps/web/public/fonts`): Baloo Da 2 ExtraBold, © 2019 The Baloo 2 Project Authors | Google Fonts, https://fonts.google.com/specimen/Baloo+Da+2, SIL Open Font License 1.1 (`OFL.txt` beside the files) |
