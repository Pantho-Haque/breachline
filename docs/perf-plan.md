# Performance plan

How Breachline stays light, what was measured, what was fixed, and the guards that keep it that way.

## How to measure

`apps/web/e2e/profile.mjs` plays a hard-bot 3v3 on kiln with you driven by a bot too. It runs on the real GPU (ANGLE/Metal), uncapped, so fps shows headroom. It reports:

- frame-time stats;
- JS ms per frame by subsystem;
- `renderer.info`;
- the heap trend;
- HUD and React updates per second;
- the top CPU and allocation sites.

To profile, build for production with `window.__bl` exposed and the compressed assets, then serve the build on a spare port:

```sh
cd apps/web
NEXT_DIST_DIR=.next-perf NEXT_PUBLIC_PERF=1 NEXT_PUBLIC_ASSET_FORMAT=glb NEXT_PUBLIC_ASSETS_URL=/assets-glb npx next build
NEXT_DIST_DIR=.next-perf npx next start -p 3301
E2E_PLAYWRIGHT=$PWD/node_modules/playwright-core/index.mjs E2E_URL=http://localhost:3301 PROF_PRESET=high node e2e/profile.mjs
```

Options:

- `PROF_PRESET`: `low`, `medium` or `high`.
- `PROF_DPR=2` for Retina.
- `PROF_MAP=mirpur` to profile another map (default `kiln`).
- `PROF_THROTTLE=4` for a slow laptop.
- `PROF_VSYNC=1` to cap at the display rate.

The dev server's numbers are higher, because development React adds overhead. Compare like with like.

## Baseline (Apple M2, 1600×900, DPR 1, production build, 3 × 12 s windows of a bot fight)

| preset | fps | p95 | p99 | frames > 33 ms | JS / frame | of which `renderer.render` | garbage / frame |
|---|---|---|---|---|---|---|---|
| medium | 454 | 3.8 ms | 4.8 ms | 0 | 2.0 ms | 1.8 ms | 73 KB |
| high | 242 | 7.7 ms | 10.9 ms | 0 | 3.6 ms | 2.9 ms | 80 KB |

Earlier runs measured while three other agents were driving browsers on the same GPU showed 72 fps on High, with spikes. That was contention, not the game.

The rules, bots, HUD and effects together cost about 0.3 ms a frame. HUD pushes are throttled to about 9 a second. Nothing besides drawing is close to the budget.

## Hotspots, ranked

1. **Shader-program lookups every frame.**
   - Cause: transparent double-sided materials (avatar hair and cloth, glow rings) are drawn in two passes by three.js, back faces then front. It switches shader program between the passes, so `getParameters` and `getProgramCacheKey` ran about 3 times a frame.
   - Cost: the largest garbage source, about 25 KB per object per frame, which turns into regular GC pauses.
   - Fixed: `render.ts` `singlePass()` / `singleSided()` set `forceSinglePass` on those materials, in `warm()` and in `teamMaterial()`; clones keep the flag. Lookups dropped to **0 per frame**.
2. **Resolution adapter oscillating.**
   - Cause: `adaptResolution` stepped the pixel ratio up after 8 s of smooth frames. On a 60 Hz display frames always look smooth, so a GPU at its limit resized the canvas about every 10 s, ran slow, and dropped back down. That was a hitch every ~10 s.
   - Fixed: a step up that doesn't hold doubles the wait before the next try (8 s, 16 s … 2 min). Covered by a unit test, which counts 12 resizes in 5 minutes against about 60 before.
3. **High preset.**
   - What it costs: 2× pixel ratio on Retina, a 4096 shadow map (baked once, so only sampled per frame) and 8× anisotropic filtering, about 1.5× the GPU time of Medium. That's acceptable on an M2.
   - Kept as is, because the resolution adapter now handles a GPU that can't keep up without hitching.
4. **Small per-frame allocations in new code.**
   - Fixed: a closure and an array literal in the third-person reload and Rivet render paths.
   - Left alone, because they're engine-side: three.js's uniform setters and animation sampling, plus `nearestBox` returning `{ t, box }` (about 0.3 MB/s; callers keep two results at once).

## After (same machine, same build settings)

| preset | fps | p95 | p99 | frames > 33 ms | garbage / frame | program lookups / frame |
|---|---|---|---|---|---|---|
| medium | 385 | 3.9 ms | 5.2 ms | 0 | 60 KB | 0 |
| high | 321 | 5.3 ms | 7.3 ms | 0 | 68 KB | 0 (was ~3) |

Uncapped fps varies ±15 % run to run on the same build. Read p95, p99 and long frames, not fps.

## Budget: what keeps it light

- No shader compiles after `warm()`. Every new look goes in the warm-up group: fx proto, `propWarmGroup()`.
- No geometry or texture growth during a match. Effects use fixed pools and shared geometries. Props have no textures.
- **No shader-program lookups in steady play.** A new effect's first draw is the only one allowed.
- Materials:
  - per-effect copies are `clone()`s, so they share a program;
  - a transparent double-sided material must stay single-pass.
- HUD React state updates at ~10 Hz. Per-frame DOM writes (blind, Stoke glow, crosshair gap) happen only on change.
- JS per frame (rules + bots + scene sync, excluding `renderer.render`) under 1 ms on an M2 in a 6-player fight.
- No `new` vectors, arrays or closures in per-frame paths. Use module scratch objects (`IK_T`, `TP_L`, `WK_A` …).
- Static shadows are baked once (`shadowMap.autoUpdate = false`). Players use blob shadows.
- Pixel ratio:
  - capped at 2 on High and 1 otherwise;
  - lowered automatically when frames run slow, and raised only after a backoff.

## Guards

- `e2e/run.mjs` "performance" scenario: 60 s of a hard-bot fight must show:
  - no new shader programs;
  - no geometry or texture growth;
  - fewer than 0.3 program lookups per frame. It measured 0 in 602 frames, against about 3 per frame before.
- `client/render.test.ts` "adaptive resolution": a GPU that can't hold the sharper step makes at most 12 resizes in 5 minutes.
- `client/ability-fx.test.ts` "pools stay fixed": 200 blasts and pings add no meshes.
