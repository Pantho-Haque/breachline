# Dhaka maps: Gulshan 2, Mirpur 10, Uttara

Three 3v3 maps on real Dhaka junctions. The street pattern, landmarks and the neighbourhood around come from open data;
the arenas are designed by hand to play fair. Buildings, shops, buses and products are invented (no photos, no real
brands). Only public place names are real.

Gameplay stays on the 2 m grid (`packages/game/src/map.ts`): 80 × 60 cells, 160 × 120 m. The model is visual only, and
matches the grid's collision boxes.

## What each map is

| Map | Real place | Site A | Mid | Site B |
|---|---|---|---|---|
| Gulshan 2 | Gulshan 2 Circle | tower forecourt, medium range | the circle: yellow box junction, billboard island | DNCC kitchen market: stalls, carts, close range |
| Mirpur 10 | Mirpur 10 circle and metro station | fire-service yard | the road under the station: piers, stair houses, stopped buses | hospital yard under construction |
| Uttara | Rajlakshmi, Dhaka–Mymensingh highway | mosque forecourt | market arcade and atrium | the highway: bus bays, busway piers, footbridge |

## How the layouts are designed

`tools/maps/layouts.py` holds each map as rectangles: floors, buildings, solids, and every piece of cover, placed on
purpose. Three lanes; mid connects to both sites; each site has a main, a link and a back way in; long views are cut by
parked vehicles. The first version took raw building outlines and scattered cover at random, which gave no lanes,
chokes or defined sites.

Cover has three heights: `o` 1.1 m (crouch behind; carts, sacks, barriers), `m` 1.7 m (stand behind; CNGs, rickshaws,
microbuses), `O` 2.5 m (buses, vans, stalls). A 1.7 m vehicle is never within a jump of 2.5 m cover.

The script refuses a map with unreachable floor and prints times, long sightlines and one-cell gaps
(`04-gameplay/routes.json`, `preview.png`). `packages/game/src/dhaka.test.ts` holds the shipped grid to the same rules.

## Look

`tools/maps/dress.py` builds the model from the layout: whole facade runs (bays stretched to fit), shopfronts and
boards, balconies, signs, cables, the station and viaduct, props that fill their collision box, and the real buildings
up to 110 m outside. Anything that hangs over a lane is above head height.

`tools/maps/textures.mjs` draws the surfaces and the two Bangla atlases (`signs`, `banners`).

The engine side is `apps/web/client/world.ts` (`SURFACES`, `model()`, the `dhaka()` theme) and `client/sites.ts`
(`wayMarks`: painted A/B arrows from each spawn to each site on big maps).

**Calm colours, on all six maps** (`client/sober.ts`). Every surface, sign, vehicle and passer-by goes through one grade
in the shader: loud colours lose most of their colour and some light, dull ones a little, pink and purple nearly all. The
sky photo keeps a quarter of its colour (`gradeSky`). Heroes, guns, effects and the A/B marks are left out, so they stand
out. To change how calm it is, edit `GRADE`; the model and texture files stay as they are.

**What moves, on all three maps.** `dress.py` draws a street behind each spawn's railings (`FENCED`, `street()`) and puts
each vehicle in the model as `V_<vehicle>_<surface>` (`vehicle()`), nose along +x. `apps/web/client/traffic.ts` drives
them: lanes and speeds in `LANES`, the metro in `metroAt`, crows in `PERCHES`. Wires, flags and tinsel are the `cloth`
surface; their uv says how far the wind takes them. A phone and low graphics get half the vehicles. Nothing here is
in the rules, and bullets that pass between the bars go on to what stands behind.
What only one map has (`MOVERS`): glass lifts and a tower crane over Gulshan 2; an airliner climbing out over Uttara,
with a footbridge people cross.

**People** (`client/crowd.ts`): two figures, posed on the graphics card, one draw each. `dress.py` says where they are:
`STANDS` on the balconies, `WAYS` for walkers; both travel as the scene's extras. Near a shot they duck, then lean out,
wave or run. A kill makes everyone cheer, wherever it was. They never turn towards a shooter, ignore silenced guns, and
only those in view within 75 m are drawn. Nobody stands on a roof or at a player's height, where they could be taken
for an enemy.

Budget per map: 40 draw calls, 150k triangles, 8 MB (`export.mjs` fails above it).

## Rebuild

```bash
uv run tools/maps/layouts.py                       # grids → packages/game/src/maps.ts, 04-gameplay/
node tools/maps/textures.mjs                       # textures (needs E2E_CHROME)
python3 tools/maps/dress.py gulshan2               # model → 06-export/ (one map at a time)
node tools/maps/export.mjs gulshan2                # compressed → apps/web/public/maps/
node tools/maps/audit.mjs                          # nothing to walk through, nothing invisible
node tools/maps/shots.mjs gulshan2 /tmp/shots      # player's-eye pictures (needs the dev server)
uv run tools/maps/cards.py /tmp/shots              # menu pictures (needs shots of all six maps)
```

**High-poly versions in Blender**: `blender-final/maps/<id>.blend` (not in git), for looking at and working on.
`tools/maps/blend.py` runs `dress.py` with its drawing primitives swapped for the detailed parts in `tools/maps/hp.py`, so
the layout, the signs and the collision are the game's. It fails if `dress.py` no longer has what it hooks into, and prints
two checks: every shop sign where the game has it, nothing standing in a free square. 59 to 74 million triangles with the
repeats: **not for the browser**; what goes into the game still has to fit the budget above.

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b -P tools/maps/blend.py -- gulshan2   # about 2 minutes; overwrites the file
```

Data steps, only to refresh from OpenStreetMap and Overture: `fetch.mjs`, `fetch_overture.sh`, `prepare.mjs`. Sources
and dates are in `maps-src/<id>/01-raw/SOURCES.md`. Each map's centre and rotation are in `layouts.py` (they replace
`00-area.json`).

## Checks

```bash
cd packages/game && npx vitest run src/dhaka.test.ts
E2E_ONLY=Dhaka node apps/web/e2e/run.mjs
PROF_MAP=mirpur node apps/web/e2e/profile.mjs
```
