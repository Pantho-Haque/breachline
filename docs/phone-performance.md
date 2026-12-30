# Low-end phone performance, 29 December 2026

How the beat-me duel (the mode phones play) loads and runs on a cheap Android phone. Version tested: commit `8882b28`, production build.

**This was a simulation, not a real phone.** No phone was connected, so the test ran in Chrome on an M2 Mac, set up like a cheap phone: a small touch screen, a slowed processor and a slowed network. It can't slow the graphics chip, so **read the frame rates as the best case**. See [What this test can't tell](#what-this-test-cant-tell).

## In short

| Area | Verdict | Main number |
|---|---|---|
| Frame rate, budget phone | Good | 60 fps on all three maps |
| Frame rate, very weak phone | Playable, not smooth | 44 to 50 fps, dipping to about 20 |
| First load, normal 4G | Slow | 22 s budget, 31 s very weak |
| First load, slow 4G | **Poor** | 84 s |
| Later loads | Fair to slow | 8 s budget, 17 s very weak |
| Freezes while loading | **Poor** | One freeze of 3 s (budget) or 8 s (very weak) |
| Graphics memory | **Risky** | About 350 MB of textures |
| Four minutes of play | Good | No memory leak, no slowdown over time |
| Menu pages | Good | First content in 0.6 to 1.0 s on normal 4G |

Loading and memory need work before frame rate does.

## The test setup

| | |
|---|---|
| Screen | 720 × 1600, held sideways, touch |
| Graphics | Low, which the game always uses on phones |
| Match | 75-second duel, normal bots, a bot playing for you |
| Maps | Mirpur, Gulshan 2, Uttara |
| Networks | Normal 4G: 9 Mbps, 170 ms delay. Slow 4G: 1.6 Mbps, 150 ms delay |

| Name in this report | Chrome's slowdown setting | Slowdown measured | Roughly like |
|---|---|---|---|
| Budget phone | 6× | 5× | Helio G80, Unisoc T606 |
| Very weak phone | 15× | 13× | Helio G25 |

The phone names are approximate: they come from general knowledge of these chips, not from a side-by-side test.

## Frame rate

Middle value of 12 samples of 10 seconds for each map and phone, in three rounds. "Slowest 1 %" is the frame rate during the worst moments, which is what a player feels as stutter. The screen limit is 60 fps.

| Phone | Map | Average fps | Range | Slowest 1 % | 95 % of frames within | Worst frame |
|---|---|---|---|---|---|---|
| Budget | Mirpur | **60** | 59 to 60 | 60 fps | 17 ms | 50 ms |
| Budget | Gulshan 2 | **60** | 60 | 60 fps | 17 ms | 33 ms |
| Budget | Uttara | **60** | 59 to 60 | 60 fps | 17 ms | 50 ms |
| Very weak | Mirpur | **44** | 33 to 53 | 19 fps | 33 ms | 83 ms |
| Very weak | Gulshan 2 | **48** | 40 to 53 | 20 fps | 33 ms | 83 ms |
| Very weak | Uttara | **50** | 44 to 53 | 20 fps | 33 ms | 83 ms |

- Mirpur is the heaviest map, but only slightly.
- On the very weak phone, about 2 % of frames take longer than two screen refreshes. Almost none pass 50 ms.
- **A more careful estimate for the very weak phone is about 30 fps.** Chrome's slowdown affects short bursts of work less than long ones, so the game was slowed about 7×, not 13×. At the full 13×, a frame would need about 32 ms.
- **The only real-phone figure is 43 fps**, on a Poco M2 (Helio G80) on [25 December](phone-test.md). That is below the 60 fps simulated here, and it was measured before the new high-detail heroes and guns. The gap fits a phone held back by its graphics chip, but this test can't prove it.

## Where each frame's time goes

Milliseconds of processor time per frame on Mirpur. A 60 fps frame has 16.7 ms.

| Work | Budget | Very weak | Share (very weak) |
|---|---|---|---|
| Sending the picture to the graphics chip | 2.8 | 8.1 | 45 % |
| Preparing the scene: bodies, hands on guns, name tags | 2.6 | 6.9 | 38 % |
| Bots | 0.2 | 1.1 | 6 % |
| Traffic and crowd (inside "preparing the scene") | 0.3 | 0.8 | 4 % |
| Hits and sounds | 0.15 | 0.6 | 3 % |
| On-screen display | 0.05 | 0.2 | 1 % |
| **Whole frame** | **6.3** | **18.0** | |

Drawing and preparing the scene take over 80 % of the time. At the budget setting, turning off kill filming, traffic, sounds or the on-screen display one at a time changed nothing you could see: it stayed at 59 to 60 fps.

## What is drawn

| | Mirpur | Gulshan 2 | Uttara |
|---|---|---|---|
| Triangles per frame, usual | 184,000 | 162,000 | 172,000 |
| Triangles per frame, most | 224,000 | 199,000 | 216,000 |
| Draw calls, usual / most | 61 / 80 | 60 / 80 | 56 / 78 |
| Graphics time per frame on the M2 | 2.6 ms | 2.3 ms | 2.2 ms |

- Draw calls are low, which is good for phones.
- The graphics time is for comparing maps and later versions. It isn't a phone's time.
- The game starts at 1200 × 540 and lowers this to 1000 × 450 when frames are late. The very weak phone spent most of its time at that lowest step, so it has almost no room left to speed itself up.

## Loading

Opening a duel on Mirpur directly, until "Tap to play".

| Phone | Network | First visit | of which downloading and opening files | Next visit | Longest freeze |
|---|---|---|---|---|---|
| Budget | Normal 4G | **22 s** | 14 s | 8 s | 3.1 s |
| Very weak | Normal 4G | **31 s** | 17 s | 17 s | 7.8 s |
| Budget | Slow 4G | **84 s** | 70 s | 8 s | 3.4 s |

Players who arrive through the menu may wait less, because this test skips anything the menu loads ahead. Each row is one quiet run.

**The first visit downloads about 16.6 MB:**

| Files | Size |
|---|---|
| Heroes, guns, Charge and animations | 12.4 MB |
| Surface pictures | 3.7 MB |
| Map | 0.3 MB |
| Code and the rest | 0.2 MB |

Later visits download 0 to 0.9 MB, so keeping files on the phone works.

**After the files arrive, the phone is still busy for 6 to 15 s.** In a recording of a next visit on the budget phone:

- about 28 % of the time went on sending textures to the graphics chip;
- about 11 % went on measuring each hero's feet so it stands on the ground. The result is the same every time, so it could be worked out in advance.

**Menu pages:**

| Page | Budget, normal 4G | Very weak, normal 4G | Budget, slow 4G |
|---|---|---|---|
| Home: first content / main content | 0.6 / 1.3 s | 1.0 / 1.8 s | 0.9 / 2.7 s |
| Duel: first content / main content | 0.7 / 0.7 s | 1.0 / 1.0 s | 0.8 / 0.8 s |

Nothing on these pages jumps around while loading (layout shift 0.001 or less).

## Memory

| | |
|---|---|
| Textures on the graphics chip | about **350 MB** (estimate: picture sizes, uncompressed) |
| Shapes (geometry) | 24 MB |
| Game data in the browser | 49 to 113 MB |
| Whole page, on the Mac | about 750 MB, plus 370 MB for Chrome's graphics process |

Phones with 2 to 3 GB of memory may close or reload the page at this size. That is a risk, not something this test saw.

**The biggest textures on Mirpur:**

| What | Memory |
|---|---|
| 7 map pictures at 2048 × 2048 (building fronts, signs, banners) | 156 MB |
| 10 pictures at 1024 × 1024, mostly map surfaces | 56 MB |
| 4 heroes | about 65 MB |
| The Charge (two 2048 × 2048 pictures and one smaller) | about 50 MB |

The Charge isn't used in a duel, yet it takes about as much as three heroes.

## Four minutes of play

Budget phone, Mirpur, eight samples of 30 seconds.

| | Start | End |
|---|---|---|
| Game data after clean-up | 52 MB | 58 MB, steady at 52 to 55 before the last sample |
| Shapes / textures / shaders | 172 / 82 / 44 | 172 / 82 / 44 |

No leak, and no slowdown over time. The Mac was busy during this part, so its frame rates (46 to 60 fps) are left out of the results above.

## What to fix first

These are proposals. None is built, and the gains are calculated, not measured.

| # | Change | Expected gain | Effort |
|---|---|---|---|
| 1 | Half-size map pictures on phones, as heroes and guns already have | About 117 MB less memory, smaller download, shorter freeze | Small. Check that signs stay readable |
| 2 | Don't load the Charge in duels | About 50 MB less memory, 1.2 MB less to download | Small |
| 3 | Load only the heroes in the match | About 3.5 MB less on Mirpur's line-up: some 17 s on slow 4G | Small to medium |
| 4 | Work out the heroes' foot positions when building the game | About a tenth of the loading work | Small |
| 5 | Textures in a compressed format that stays compressed on the chip (KTX2) | Often 4 to 8 times less texture memory | Medium |
| 6 | Allow a lower picture size on phones that stay under 40 fps | Helps only if the graphics chip is the limit. Test on a real phone first | Small |

## What this test can't tell

- **Real graphics speed.** A cheap phone's graphics chip is many times slower than an M2's, and it may be the real limit.
- **Heat and battery.** Phones slow down when hot, often after 10 to 15 minutes.
- **Touch delay**, and real mobile networks with gaps and drops.
- **iPhones, Firefox and the browsers inside Facebook or TikTok.**
- **The new interface**, which is being built now and is not in the tested version.

**Next step:** connect a cheap Android phone by cable and repeat this. Fifteen minutes of play would settle frame rate, heat and memory.

## How the numbers were checked

Other work on the Mac froze it several times during the first runs, which made the game look slower than it is: 34 to 47 fps on Mirpur at the budget setting, not 60. The frame-rate, graphics and loading tests were repeated once it was quiet. A fixed calculation timed beside every frame-rate sample showed no freezes in the 81 samples used here. The long-play figures come from the earlier runs; freezes there affect speed, not memory.

## Run it again

Make the build described in [perf-plan.md](perf-plan.md), serve it on port 3310, then:

```sh
cd apps/web
E2E_URL=http://localhost:3310 PP_OUT=/tmp/phone.json node e2e/phone-perf.mjs load,fps,gpu,soak
```

Close other heavy programs first. In the output, `hostMs` should stay close to its usual value (about 180 to 300 on an M2). Ignore samples where it is much higher.
