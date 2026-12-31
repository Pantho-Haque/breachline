# Characters

Six original Bangladeshi characters replace the Mixamo heroes. Each took over one hero's abilities, so the rules did not change.
The source of truth for looks, voices and lines is [`tools/cast/cast.json`](../tools/cast/cast.json). Names and blurbs shown in the game are in
`packages/game/src/data.ts`. The id of each is in the table. Saves and duel links made before 26 December 2026 hold the
first cast's ids; `heroId()` in the same file turns them into the new ones.

| Character | Took over from | Voice | In the game since 2026-12-25 |
|---|---|---|---|
| **ডেলিভারি ভাই** (Delivery Bhai, `rider`) | kestrel | Puck | Drawn skin; photo-real face in January |
| **চায়ের মামা** (Cha-er Mama, `mama`) | ember | Charon | Photo-real invented face |
| **বাসের হেল্পার** (Bus Helper, `helper`) | murk | Fenrir | Photo-real invented face; side picture in January |
| **সংবাদ পাঠক** (News Reader, `news`) | lumen | Kore | Drawn skin; photo-real face in January |
| **দারোয়ান চাচা** (Darwan Chacha, `guard`) | anvil | Algenib | Drawn skin; photo-real face in January |
| **আম্মু** (Ammu, `ammu`) | mend | Sulafat | Drawn skin; photo-real face in January |

![All six in the game: rider, tea seller, helper, news reader, guard, Ammu](cast-in-game.png)

![Rider and Ammu in a match: standing, running, crouching, falling](cast-in-match.png)

![All six in Blender: guard, helper, rider, tea seller, Ammu, news reader](cast-line-up.png)

![All six in one frame of the game's run animation](cast-run.png)

![Cha-er Mama with his photo-real invented face](mama-face.png)

![Bus Helper with his photo-real invented face](helper-face.png)

![The rider: one frame of the game's run animation from three sides, and a skin close-up](rider-first-look.png)

## Rules

- **Faces come from photo-real pictures of people who do not exist**, made from words only. Faces built from MakeHuman shapes and stock skins looked like dolls. A face from a newspaper is not free to use: that person must agree in writing.
- Everyone is invented: no real person's face, voice, name or viral line.
- Jokes are about the game, never about religion, district, looks or money.
- What we took from 2026's viral clips is the rhythm: a short, everyday question at the perfect moment.
- Realistic, not toy-like: ordinary builds, worn cloth, real street gear. Look at news photos of the job before modelling.
- Check every side, not only the front: the first helmet, strap and collar were wrong only from the side.
- Skin is built in layers: photo, tint, blotches, darker under-eyes, oily nose and forehead, spots, pores, single beard hairs. One flat tint looks like plastic. Judge it with the `skin` and `skin_side` close-ups in `photo.py`.
- Faces are mixed from general features plus an expression. Never model one from a photo of a known person.
- In the game: about 23,000 triangles near and 7,000 far, one material each (`tools/cast/pack.py`), about 3 MB per character, 2 MB on phones.
- Test the game's run pose, front and back. Standing still hides cloth that pokes through.

## Bodies

`tools/cast/build.py` gives each character their own build when they are packed: how wide, deep and long each part of the body is.
Skin, cloth and gear change together. How they carry themselves (stoop, lean, feet) is `BEARING` in `apps/web/client/stance.ts`.
The references are jobs, never a person.

| Character | Height | Drawn from | Body | Bearing |
|---|---|---|---|---|
| Delivery Bhai | 1.80 m | a cyclist in his twenties | wide shoulders, flat stomach, strong legs | leans forward, on his toes |
| Cha-er Mama | 1.70 m | a tea-stall owner of fifty | round belly, thick arms, short neck | planted, leaning back a little |
| Bus Helper | 1.87 m | a helper hanging off the bus door all day | tall, wiry, long arms and legs | slouched, one hip out |
| News Reader | 1.76 m | a presenter on camera | slim, long neck, narrow shoulders | upright |
| Darwan Chacha | 1.90 m with the cap | a retired night guard | big-boned and gaunt, large hands, thin legs | bent upper back |
| Ammu | 1.65 m | a mother in her fifties | the shortest, full hips and arms | weight low and forward |

![Five of the six with the same rifle: five heights, five ways of standing](cast-bodies.png)

**Hands on the gun.** The clips were made for one rifle. After each clip, `stance.ts` puts the stock to the shoulder and the eye behind the
sight, and both arms reach for where `handling.ts` says the hands are at that moment: on the grip, on the magazine, on the bolt. Those places are
worked out in Blender on each hero's own hands (`tools/cast/handling.py`, about 10 minutes a hero) and are the same in first person, on other
players and in the menu. The gun comes down on a run.

![The menu pose: both hands on the rifle, elbows down](cast-hold.png)

**Arms.** `arms()` in `tools/cast/build.py` makes a real elbow: extra rings of triangles round the joint, a bend within 4 cm, a
narrower joint and a fuller forearm. The upper arm is longer than the forearm, as in a person. Before this the two were equal and the bend was
spread over a third of the arm, so arms curved like a hose. `LOOK=<folder>` with `pack.py` shows the shapes with bent arms in seconds.

Try a change with every gun and in every movement: a pose that looks right standing can split the cloth in a jump.

## Looks and lines

### ডেলিভারি ভাই (Delivery Bhai)

Man, mid 20s, ordinary build, stubble, one raised eyebrow and half a smile. Faded purple half-sleeve polo worn outside, washed jeans, half-face helmet with a mustard stripe, soft delivery bag with wide straps, ID card, watch, worn shoes.

| When | Line |
|---|---|
| Chosen (`pick`) | ঠিকানা বলেন ভাই, পাঁচ মিনিটে আসতেছি! |
| Match starts (`start`) | অর্ডার কনফার্ম! চলেন, বের হই। |
| Kill (`kill`) | পার্সেল বুঝায়া দিছি, ভাই! |
| Several kills (`multi`) | আজকে তো ডেলিভারির উপর ডেলিভারি! |
| Ultimate (`ult`) | এক্সপ্রেস ডেলিভারি! সামনে থেকে সরেন! |
| Low health (`low`) | ভাই, বাইকের তেল শেষ, একটু কভার দেন! |
| Match won (`win`) | পাঁচটা স্টার কিন্তু পাওনা রইল! |
| Match lost (`loss`) | ঠিকানা ভুল ছিল ভাই, আবার যাই। |

### চায়ের মামা (Cha-er Mama)

Man, about 50, round belly, thick moustache. Checked lungi, white vest, red gamcha on the shoulder, belt of clay cups, sandals.

| When | Line |
|---|---|
| Chosen (`pick`) | বসেন মামা, চুলা গরম আছে। |
| Match starts (`start`) | পানি ফুটতেছে মামা, রেডি হন। |
| Kill (`kill`) | চা কি বেশি গরম হয়া গেল, মামা? |
| Several kills (`multi`) | এক কেটলিতে সবাইর চা হয়া গেল! |
| Ultimate (`ult`) | এইবার কড়া লিকার! চুলা ফুল! |
| Low health (`low`) | মামা, আমার আগুন নিভা যাইতেছে! |
| Match won (`win`) | আজকের চা আমার তরফ থেইকা! |
| Match lost (`loss`) | চিনি কম হইছিল মামা, আরেক কাপ বানাই। |

### বাসের হেল্পার (Bus Helper)

Man, about 30, wiry. Faded orange shirt with rolled sleeves, folded notes between the fingers, towel round the neck, worn trousers.

| When | Line |
|---|---|
| Chosen (`pick`) | আসেন আসেন, ডাইরেক্ট গাড়ি! |
| Match starts (`start`) | ওস্তাদ, বামে চাপায়া টান দেন! |
| Kill (`kill`) | আপনের স্টপেজ আয়া পড়ছে, নামেন! |
| Several kills (`multi`) | নামেন নামেন, গাড়ি খালি করেন! |
| Ultimate (`ult`) | শর্টকাট মারতেছি ওস্তাদ, ধইরা বসেন! |
| Low health (`low`) | ওস্তাদ, ব্রেক করেন! চাপা খাইছি! |
| Match won (`win`) | লাস্ট স্টপেজ! ভাড়া সবাই দিয়া যান! |
| Match lost (`loss`) | জ্যামে পড়ছিলাম ওস্তাদ, পরের ট্রিপে দেখেন। |

### সংবাদ পাঠক (News Reader)

Woman, mid 30s. Navy blazer over a red and white saree, neat tied hair, earpiece, clip-on microphone, press card.

| When | Line |
|---|---|
| Chosen (`pick`) | শিরোনামে থাকছি আমি নিজেই। |
| Match starts (`start`) | সরাসরি যাচ্ছি ঘটনাস্থলে। |
| Kill (`kill`) | এইমাত্র একজনের খেলা শেষ হলো। |
| Several kills (`multi`) | একের পর এক দুঃসংবাদ, তবে আমাদের নয়। |
| Ultimate (`ult`) | বিশেষ বুলেটিন! দেয়ালের আড়ালেও খবর আছে। |
| Low health (`low`) | দর্শক, আমার সংযোগ বিচ্ছিন্ন হতে পারে। |
| Match won (`win`) | আজকের প্রধান খবর, আমরা জিতেছি। |
| Match lost (`loss`) | কারিগরি ত্রুটির জন্য আমরা আন্তরিকভাবে দুঃখিত। |

### দারোয়ান চাচা (Darwan Chacha)

Man, about 60, tall and heavy, grey beard. Light blue guard shirt with shoulder flaps, navy trousers, cap, big key ring, torch, whistle.

| When | Line |
|---|---|
| Chosen (`pick`) | আমি থাকতে গেট দিয়া মশাও ঢুকবো না। |
| Match starts (`start`) | গেট বন্ধ। এইবার দেখি কে আসে। |
| Kill (`kill`) | খাতায় নাম না লেইখা ঢুকলেন ক্যান? |
| Several kills (`multi`) | আজকে মেহমান একটু বেশি মনে হয়। |
| Ultimate (`ult`) | তালা মাইরা দিছি! কেউ নড়বেন না! |
| Low health (`low`) | বাবা, চাচারে একটু দেইখো! |
| Match won (`win`) | বিল্ডিং ঠিক আছে। এইবার একটু ঘুমাই। |
| Match lost (`loss`) | একটু চোখ লাইগা গেছিল, বাবা। |

### আম্মু (Ammu)

Woman, about 50, sturdy. Green cotton saree with a maroon border, end tucked at the waist, glasses, medicine pouch, flat sandals.

| When | Line |
|---|---|
| Chosen (`pick`) | আগে ভাত খাও, তারপর খেলা। |
| Match starts (`start`) | সাবধানে যাবা, আর ফোন ধরবা! |
| Kill (`kill`) | কতবার বলছি, সামনে আসবা না! |
| Several kills (`multi`) | সবগুলারে একসাথে বকা দিতে হয়! |
| Ultimate (`ult`) | ওঠো বাবা, এত তাড়াতাড়ি ঘুমায় না! |
| Low health (`low`) | আমার প্রেশারটা কমে গেল মনে হয়! |
| Match won (`win`) | দেখছো? আম্মুর কথা শুনলে এমনই হয়। |
| Match lost (`loss`) | সব ওই ফোনটার দোষ! |

### ঘোষক (Announcer)

The news reader's voice calls the rounds for everyone (`announcer` in `cast.json`): attack, defend, planted, defused, 30 seconds,
sides swapped, match point, last one standing, round won, round lost.

## When they speak

`Sound.say` in `apps/web/client/audio.ts` plays a line; `heroTalk` in `apps/web/client/game.ts` decides when.

- You: chosen, match start, low health (under 35, once a round), match won or lost.
- Everyone, heard from where they stand, up to about 45 m: ultimates and kills. Your third kill in a row and later ones use `multi`.
- Heroes and the announcer share one turn, so nobody talks over anybody. A line that would come too late is not said, but a round call is never lost because a hero is talking: it waits. Also, kill lines are at least 8 seconds apart.
- Settings has one switch, **Voices**.

## Making the voices

```bash
~/Desktop/OpenMontage/.venv/bin/python tools/cast/voices.py ammu
~/Desktop/OpenMontage/.venv/bin/python tools/cast/check_voices.py ammu
```

The first speaks the lines, the second has them transcribed and compares them with the script. The API key stays in OpenMontage.
Raw WAVs: `assets-src/voices/` (not committed). Game files: `apps/web/public/voice/heroes/<character>/<cue>.mp3`.
The free tier allows 10 requests a day per model. The rider, and the first line of the guard and the news reader, used
`gemini-3.8-flash-tts`; the rest used `gemini-3.8-flash-lite-tts` (set `TTS_MODEL`).

## Making a model

Needs Blender 5.3 with the MPFB extension, and the MakeHuman system assets pack unpacked in
`assets-src/downloads/makehuman-system/data/` (link in [CREDITS.md](../CREDITS.md); not committed). It has skins, eyebrows, lashes, eyes, hair, clothes and shoes.

1. `python3 tools/blender/live.py open` starts Blender with the live link.
2. In that Blender, import `assets-src/characters/kestrel/model.fbx`. Its skeleton must be named `Armature`: bone directions are copied from it.
3. Run one script per character, body included: `tools/cast/rider.py`, `mama.py`, `helper.py`, `guard.py`, `ammu.py` or `news.py`. They share `tools/cast/kit.py`: `piece` cuts clothes from the body, `cover` keeps one layer outside another, `strip` makes straps and scarves, `saree` drapes one. `tools/cast/lineup.py` takes the pictures.
4. `python3 tools/blender/live.py run tools/cast/save.py` saves all six in `assets-src/cast/cast.blend` (not committed). The rider only: run `tools/cast/bake.py` before it.

## Putting a model in the game

After any change in a finished character, for example new faces in January:

```bash
tools/cast/pack.sh rider guard
pnpm assets
pnpm assets:glb heroes
node tools/portraits.mjs http://localhost:3200
E2E_CHROME=<path to Chrome> node tools/duel-card.mjs   # the picture on shared duel links
```

`pack.sh` takes about four minutes per character, reads `blender-final/source/` and changes nothing there, so an open Blender is not touched. It removes
what cannot be seen, reduces triangles, and photographs folds, skin, cloth and soft shadows of the full model into one set of pictures (colour and
normal 2048, roughness 1024). Colours are muted by an eighth, as Blender's film look does. It leaves out the news reader's papers and the helper's folded notes: those hands hold guns.
`cast.json`'s `replaces` says which hero each one becomes. Restart the dev server afterwards, or players keep the old file.
The thumbs of all six were rebuilt with `tools/cast/thumbs.py` (they pointed about 55 degrees the wrong way at rest). It is already in `source/`; a new hero needs it once, before `handling.py`.

If hands, bones or a gun's shape changed: `Blender -b blender-final/source/<who>.blend -P tools/cast/handling.py -- <who> $PWD/assets-src/cast/handling/<who>.json`, then `node tools/cast/handling.mjs`.
If a gun changed: `tools/guns/pack.sh <gun>`, `pnpm assets:glb guns` and `node tools/portraits.mjs http://localhost:3200 guns` for the buy menu.
Then run `pnpm test` and the browser tests ([README](../README.md#checks)).

`python3 tools/blender/live.py shot out.png` takes a picture of the 3D view.

### A photo-real face

Done for the tea seller and the bus helper. The other four wait for pictures.

1. Describe the person in `WHO` in `tools/cast/faces.py` and run `python3 tools/cast/faces.py <name>`, one person at a time. It saves `front.png` and `side.png` in `assets-src/faces/<name>/` (not committed). Images have their own weekly limit on the Google plan: on 2026-12-25 it ran out after about four pictures and comes back about 2027-01-01. The same prompts for pasting into the Gemini app are in `assets-src/faces/PROMPTS.md`.
2. Read 33 points in the front picture and 22 in the side picture (pixels, in the picture scaled to 864 x 1152) into `tools/cast/faces.json`, in the same order as the tea seller's. `null` skips a point. `anchors.json` holds where the same points sit on the head mesh, which all bodies share. `mm` (size of a pixel) is worked out unless you set it. Without `side`, the ears and the back of the jaw get painted skin.
3. In the character's script: no face or mood shapes, `bend(name)` after `make_body` moves the head to those points, `wear()` after `head` lays the pictures on the skin, and `hairline(hair)` fades ready-made hair into the picture's own. The code is `tools/cast/likeness.py`.

Brows, moustache and stubble are in the picture, so add none. The rider's script already uses the shared kit, but running it before he has pictures gives him a plain face: his present one is only in `assets-src/cast/cast.blend`.

## The high-poly cast

Waiting for approval (2026-12-28); the game still uses the models above. The files are in `blender-final/`, not in git.

To remake finished characters after a change in the movements: `tools/cast/build.sh [names]`. It starts from the bodies and clips kept in `blender-final/source/`.

From the very beginning, one character at a time (each script's first lines show the command):

1. `tools/cast/high.py`: smooth skin, real folds from a cloth simulation, arms and thighs that twist along their length. `drape.py` keeps legs inside a lungi or saree, and shirt, trousers and skin together at the hip.
2. `clips.py` and `work.py`: the game's motion clips and the approved plant/defuse as plain numbers.
3. `moves.py` (with `reel.py`, `weapon.py`, `hands.py`): 22 movements on one timeline. Soles on the floor, stock in the shoulder, eye behind the sight, both hands on the gun, and the parts moving with the hand that works them. The guns and their handling come from `tools/guns/`. It prints what it measured: anything under the floor, arms too short, joints that jump.
4. `floor.py`: checks the finished meshes against the floor. `moves.py` alone once said "nothing below the floor" while a sandal was 26 mm in it: it looked at four points, not the shoe.
5. `stage.py`: floor, light and camera, for one file or for all six.

Look at the run from the front before approving anything in long cloth: standing and kneeling looked right while the running leg came through.

### How a hand holds a gun

Touching the gun is not enough: a flat hand on a bent wrist also touches it. `settle()` in `tools/guns/hands.py` places the hand and bends all fingers together, and weighs these rules (from hand-motion studies and shooting manuals):

- **Fingers** bend most at the middle joint: about 42-54 degrees at the knuckle, 52-58 in the middle, and the tip about 0.6 of the middle. Thinner things need more bend. Fingers lie side by side.
- **Thumb** closes on the other side from the fingers. A handguard lies in the V between thumb and fingers.
- **Wrist** stays near straight: up to 32 degrees back, 10 to the palm, 20 to the little finger, 10 to the thumb. More is only for a moment in a reload.
- **Elbow** hangs under the hand. It swings round to keep the wrist straight (`Pose.swivel` in `moves.py`), but never through the chest or belly.
- **Pistol**: arms long, shoulders square to it. Held close, the wrists have to fold.
- **Shooting hand**: the web between thumb and finger sits high behind the grip, the thumb crosses to the left side, three fingers wrap under the trigger guard, and the first finger lies along it. On pistols the other hand wraps over those fingers. `THUMB` in `tools/guns/show.py` says where the thumb goes.

Check: `Blender -b -P tools/guns/grips.py -- <folder> <gun>...` makes close-ups and marks joints outside their range as BAD. `moves.py` prints wrists over 60 degrees and joints that turn over 45 in one frame. A pistol's ring and little finger are marked BAD "off": they lie on the other hand, which is right.

### Drawing a weapon

Every weapon comes to hand in its own way, with its own sound (`tools/guns/draws.py`, `tools/guns/sounds.py`). Approved in Blender and in the game since 2026-12-31, in first person; other players are seen just holding the new weapon.

| Weapon | How it comes out | Seconds |
|---|---|---|
| Pip | One hand brings it up, the other racks the slide over the top | 0.80 |
| Needle | Two turns round the trigger finger, caught; the cylinder runs on | 1.15 |
| Hornet | Muzzle high, the handle drawn back and chopped home | 0.92 |
| Wasp | Beside the face, two twists screw the silencer tight | 1.06 |
| Brute | Barrel to the ceiling, pumped hard on the way down | 1.02 |
| Ranger | Bolt locked back, a slap on the catch sends it home | 0.88 |
| Lancer | In on its side by the front hand, the other rips the bolt | 1.00 |
| Halberd | From across the chest, the palm drives the magazine home | 0.90 |
| Kite | The bolt flicked open and shut in one go | 1.06 |
| Longbow | A heavy lift with the bolt open, a slow push, a hard lock | 1.38 |
| Gale | Swung in by the foregrip, stock to the shoulder, handle run | 1.16 |
| Mauler | Heaved up by the drum, dropped into the hands, the drum patted | 1.42 |
| Knife | Thrown up, one turn in the air, caught | 1.02 |

- See them: `blender-final/guns/Show guns.command` plays all 13 in turn; picking a gun draws it. A quick try of one change: `DRAFT=/tmp/x Blender -b -P tools/guns/show.py -- pip`.
- The sound is made from the same moments as the movement, so the two can't drift apart. Masters: `assets-src/audio/sfx/draw/`.
- **In the game** they are keys in `client/handling.json`, not baked frames. After a change in Blender: `tools/cast/handling.py` for each hero (10 to 15 minutes each, two at a time), `node tools/cast/handling.mjs`, `pnpm sfx`. `drawing` in `client/render.ts` plays them; a shot, aiming, a reload or a stab cuts them short, and the hands glide to the grip instead of jumping.

## Still to do

1. From about 2027-01-01: photo-real faces for the rider, guard, Ammu and news reader, and the helper's side picture. Then pack them again.
2. Ability names and props are still the first cast's (Talon Fan, Forge Wall). The rules do not depend on them.
3. Small flaws: pointed cloth at the shoulders (vest, blazer collar), the tea seller's cup rope gapping at the back when he runs, the news reader's missing earpiece, the guard's thick beard strands.
4. Try it on a real phone.

The first cast (Mixamo) is not in the game: models stay in `assets-src/characters/`, the English announcer in `archive/`.
