# Breachline ability roster (design, rev 1)

Six heroes, 24 abilities, **24 different core mechanics**. No two abilities share an effect: one smoke, one flash,
one slow, one dash, one heal, and so on. Each one takes a mechanic *archetype* from the tactical hero-shooter genre
(the kits in Valorant built around the duelist / initiator / controller / sentinel roles). Every name, look and
number below is our own.

Ground rules

- **C and Q** are bought each round (price / max charges). **E** is a free signature on a cooldown. **X** is the
  ultimate (6 to 8 points).
- Sized for **3v3, small maps, 70 s rounds**. Ranges stay under about 40 m. Nothing lasts longer than about 15 s,
  except placed devices that last until the round ends.
- Everything fits the pure-TS deterministic sim: arcs and projectiles stepped per tick, areas (`dist2d` +
  `areaReaches`), buffs with an end time, placed boxes and objects, line-of-sight checks (`los`, `raySphere`,
  `rayBox`), and nav paths (`findPath` from bot.ts). There is no physics engine and no randomness except the
  match RNG.
- Every ability has a **telegraph** (something the other side can see or hear before or while it works) and a
  **counter**.
- Every ability has a **bot rule** (when a bot uses it).
- **FEEL** is split into **1P** (what the caster sees and hears) and **3P** (what everyone else sees). The cast pose
  and the held prop matter as much as the world effect. The player should feel they *did* something.

Mechanic ledger (each line is unique):

| # | Mechanic | Hero / key | Code kind (✱ = new) |
|---|---|---|---|
| 1 | Vertical self-launch | Kestrel C | `launch` ✱ |
| 2 | Flash (blind if facing) | Kestrel Q | `flash` |
| 3 | Horizontal dash | Kestrel E | `dash` |
| 4 | Ult weapon swap (thrown blades) | Kestrel X | `talons` ✱ |
| 5 | Delayed burst grenade (instant splash) | Ember C | `cluster` ✱ |
| 6 | Self haste (move + reload) | Ember Q | `haste` |
| 7 | Burning floor (damage over time) | Ember E | `fire` |
| 8 | Kill-fed frenzy | Ember X | `furnace` |
| 9 | Slow field | Murk C | `slow` |
| 10 | Pull to a point (gravity well) | Murk Q | `pull` ✱ |
| 11 | Vision-blocking smoke | Murk E | `smoke` |
| 12 | Long teleport | Murk X | `shift` ✱ |
| 13 | Seeker that makes the target take more damage (vulnerable) | Lumen C | `moth` ✱ |
| 14 | Concuss (aim shake, no ADS, no jump) | Lumen Q | `concuss` ✱ |
| 15 | Recon dart (reveal in line of sight) | Lumen E | `reveal` (reworked) |
| 16 | Wall-piercing beams | Lumen X | `lance` ✱ |
| 17 | Tripwire that holds the target in place | Anvil C | `trap` (reworked) |
| 18 | Auto turret | Anvil Q | `turret` ✱ |
| 19 | Shootable wall | Anvil E | `wall` |
| 20 | Area detain (no guns, no abilities, no plant/defuse) | Anvil X | `suppress` → `detain` |
| 21 | Area that damages you for moving | Mend C | `thorns` ✱ |
| 22 | Overshield on an ally | Mend Q | `shield` |
| 23 | Heal an ally | Mend E | `heal` |
| 24 | Revive | Mend X | `revive` ✱ |

Removed from the current data: Kick Plate (2nd slow), Overdrive (moved to Ember), Pinion / Echo / Daybreak (extra
reveals), Heat Haze (2nd smoke), Cinder Step (2nd dash), Static (folded into Lockdown), Blackout (2nd smoke),
Prism Mine (2nd trap), Bulwark (2nd wall), the old slow Lockdown, the Thornbed slow and Sanctum (heal area).

---

## Kestrel — Entry / duelist · `#3be0aa`

*A falcon. Gets high, gets in, gets the first pick. All air and speed.*

| Key | Name | Player text | Mechanic | Archetype | Params |
|---|---|---|---|---|---|
| C | **Updraft** | Launch yourself straight up. | Sets vertical velocity to 9.5 m/s at once (apex ≈ 2.65 m: you can land on 2.5 m high cover). Air control as normal; the usual in-air spread applies. | Vertical self-boost | price 150, max 2 |
| Q | **Glint** | A flash that bends around corners. | Thrown on a curve that bends toward the side you are strafing, or straight if you stand still. Pops 0.35 s after the throw. Anyone in line of sight who faces the pop is blinded for `1.8 s × facing`. The caster is spared. | Curved flash | price 250, max 2, range 25, radius 30, blind 1.8 s |
| E | **Tailwind** | Dash a short way in the direction you're moving. | Moves you 7 m in 0.2 s along your move input (forward if you aren't moving). You can't fire during it. Stopped by boxes. **Two kills recharge it at once.** | Self-dash | cooldown 30, distance 7 m, 0.2 s |
| X | **Talon Fan** | Swap your gun for five thrown blades. Kills refill them. | A temporary weapon: 5 blades, 150 / 55 / 45 damage (head / body / leg), no falloff, one throw every 0.35 s, perfectly accurate when standing still. A kill refills all 5. Ends when the blades run out, after 15 s, or at round end. | Weapon-swap ultimate | cost 7, 5 blades, 15 s |

FEEL

- **Updraft. 1P:** both hands snap down as if pushing off the air. A green ring blows out under you. The camera
  dips 4° for 80 ms, then lurches up with a short FOV +6 punch. Wind roars, and a whistle rises as you climb.
  **3P:** a crouch-and-spring clip, then a ring of green gusts on the floor and a feather-streak trail for 0.5 s.
  Everyone nearby hears a loud *whump*, so the counter is to aim high.
- **Glint. 1P:** the gun lowers and the left hand pulls a glass shard out of the bracer. A quick side-arm flick,
  and the shard leaves a curved trail. A high *tink* as it leaves the hand. **3P:** a side-arm throw clip. The shard
  glints as it flies and gives off a rising chime 0.2 s before the pop (time to look away), then a white bloom.
  **Counter:** listen for the chime, or turn away.
- **Tailwind. 1P:** the off hand sweeps backward. The view gets green speed lines at the screen edges, FOV +10 for
  the dash, and a hard whoosh. **3P:** a lean-forward blur. The model stretches into 3 fading green afterimages
  along the path, with a gust of dust at the start. **Counter:** the dash ends where it ends, so pre-aim the spot it
  lands on.
- **Talon Fan. 1P:** the gun drops out of view and both hands fan out 5 green blades between the fingers, each blade
  drawn in the viewmodel. Each throw is a snap of the wrist with a small camera kick. Blades left = blades still
  held. On a kill, the blades re-form with a chime. **3P:** a knife-fan held pose and a throwing clip. Blades are
  bright green tracers. A loud steel *shing* when it is cast. **Counter:** she can't spray, and every throw is a
  visible tracer, so trade her from range.

Bot: Updraft to peek a known spot from high cover, or when a ledge is on its path. Glint just before it rounds a
corner toward a known enemy. Tailwind to take an exposed gap or to escape below 40 HP. Talon Fan when an enemy is
known within 25 m.

---

## Ember — Entry / duelist · `#ff8a3d`

*A forge fire. Burns people out of corners, hits harder the longer the fight runs.*

| Key | Name | Player text | Mechanic | Archetype | Params |
|---|---|---|---|---|---|
| C | **Cinder Cluster** | A bomb that bursts and scatters three bomblets. | Lobbed arc, one bounce, 1.2 s fuse. Bursts for 55 damage at the centre, falling off to 15 at 5 m (blocked by `areaReaches`). Then 3 bomblets scatter at fixed angles 1.5 m out and pop 0.4 s later for 25 each in 1.5 m. Damage happens once; nothing lingers. | Cluster grenade | price 200, max 1, range 20, radius 5 |
| Q | **Stoke** | Burn hotter: run and reload faster for 6 s. | Self buff for 6 s: +20 % run speed, reloads 30 % faster, weapon swaps 30 % faster. Felt and seen: the view widens 7 % and the screen edges glow with embers while it lasts. | Self haste | price 150, max 2, duration 6 |
| E | **Kindling** | A firepot that sets the floor alight. | Lobbed arc that lands, then a 3 m burning area for 6 s doing 30 dps to enemies. | Molotov / area denial | cooldown 35, range 22, radius 3, duration 6, 30 dps |
| X | **Furnace** | 10 s of faster fire. Every kill refills health and magazine. | For 10 s: +15 % fire rate. Each kill sets HP to 100, refills the magazine and adds 4 s. Ember glows: enemies see her through smoke (not through walls). | Kill-fed frenzy | cost 6, duration 10 (+4 per kill) |

FEEL

- **Cinder Cluster. 1P:** the gun dips and the left hand palms a glowing iron ball whose seams pulse orange. An
  underarm lob, a ticking fuse you can hear, then a fat *crump* and the bomblets popping in sequence. The screen
  shakes if you are inside 6 m. **3P:** an underarm throw. The ball glows and ticks with a red light that blinks
  faster as the fuse runs down. A 5 m scorch ring flashes on the floor at 0.6 s as the warning, then sparks scatter.
  **Counter:** hear the tick, leave the ring.
- **Stoke. 1P:** she claps the gun's foregrip and the forearms light up with ember veins. An orange haze at the
  screen edges for the whole 6 s. The reload clip plays faster. A rising bellows *whoosh*. **3P:** a fist-to-chest
  pose. Her arms glow and leave a thin ember trail, and her footsteps crackle louder. **Counter:** she is easy to
  hear coming.
- **Kindling. 1P:** an overarm lob of a clay pot. The pot is in hand before the throw, and the flame inside
  flickers. A ceramic smash when it lands. **3P:** an overarm throw, a pot arc with a smoke trail, then a disc of
  fire and heat shimmer that stays clearly inside its ring. **Counter:** wait 6 s, or go around.
- **Furnace. 1P:** both hands burst into flame on the gun. The screen edges burn orange and the gun's muzzle flash
  turns orange. A roaring furnace loop plays, and each kill gives a *whoomph* plus an HP bar that fills on screen.
  **3P:** a head-back roar clip. Her whole body is lit with fire and leaves embers. She is loud and bright, so
  **counter:** she can't hide; focus fire before she gets a kill.

Bot: Cinder Cluster onto a known enemy who isn't moving, or into a planted Charge's defuse spot. Stoke when it
starts an entry or a retake. Kindling on the Charge during a defuse, or into a corner it is about to clear. Furnace
at the start of an entry with two or more enemies alive.

---

## Murk — Controller · `#8f8cff`

*Fog and floodwater. Shrinks the map, pulls people where they don't want to be, turns up where nobody expects.*

| Key | Name | Player text | Mechanic | Archetype | Params |
|---|---|---|---|---|---|
| C | **Drizzle** | A rain puddle that slows anyone in it. | 4 m area for 7 s. Enemies inside move at walk speed (−50 %) and can't jump. | Slow field | price 150, max 2, range 25, radius 4, duration 7 |
| Q | **Undertow** | A whirlpool that drags enemies to its centre. | Forms 0.8 s after it lands. For 1.5 s, enemies within 4.5 m (with `areaReaches`) are moved toward the centre at 3.5 m/s. Running away still makes ground at 1.9 m/s. | Gravity well / pull | price 250, max 1, range 30, radius 4.5, duration 1.5 |
| E | **Fog Bank** | A thick smoke that blocks sight for 15 s. | Sphere smoke, radius 3.5, blocks `los` for 15 s. Placed at your aim point up to 40 m away. | Long-range smoke | cooldown 25, range 40, radius 3.5, duration 15 |
| X | **Tide Shift** | Sink into the floor and come up anywhere you aim. | 2 s channel. During it Murk is a dark statue (still takes damage; dies = no shift), and a violet shade rises at the target (visible to everyone). Then he moves there. Target = aim point up to 60 m (`aimPoint`), on walkable ground. | Long teleport | cost 7, range 60, channel 2 s |

FEEL

- **Drizzle. 1P:** the left hand flicks open upward and droplets fall from the fingers. The thrown capsule bursts
  with a hiss of rain. **3P:** a flick-throw clip. A dark puddle with rain falling into it, ripple rings and a
  violet edge. Anyone slowed leaves splashing footsteps. **Counter:** jump-proof, so walk around or wait 7 s.
- **Undertow. 1P:** the left hand clenches and twists. A violet orb sits in the palm before the throw. A low,
  rising gurgle; on forming, a deep *thrum*. **3P:** a throw-then-twist pose. A swirling violet whirlpool decal with
  spiral lines pointing inward, plus a 0.8 s forming ring (the telegraph). Pulled players lean, and their feet slide.
  **Counter:** you get 0.8 s to step out. Strafing outward still escapes.
- **Fog Bank. 1P:** Murk raises a hand and a violet target ring appears on the floor at the aim point as the hand
  closes. A deep exhale *fsshhh*. **3P:** a hand-raise and point clip. A cloud rolls up over 0.5 s with violet
  wisps. **Counter:** it lasts 15 s with no damage; play around its edges or fight through it.
- **Tide Shift. 1P:** both hands press down. The world drains to violet greyscale, the view sinks 0.4 m, and a 2 s
  ring fills around the crosshair. A rising water roar, then you surface with a splash and a FOV punch. **3P:**
  a kneel-and-press clip, and the body turns to dark glass. At the target a shade rises with a ghostly whisper that
  everyone hears in 3D. **Counter:** shoot the statue (he is rooted for 2 s), or camp the shade.

Bot: Drizzle on a choke the enemy is walking into, or as a retreat. Undertow on 2 or more known enemies, or on the
Charge during a defuse. Fog Bank on a known enemy sightline across the path to the site (attack) or the site
entrance (defence). Tide Shift to the Charge (planted, to defuse) or a flank point when it is the last alive.

---

## Lumen — Initiator / intel · `#ffe14a`

*A lighthouse. Finds you, marks you, then lights you up through the walls.*

| Key | Name | Player text | Mechanic | Archetype | Params |
|---|---|---|---|---|---|
| C | **Moth** | A glowing moth that hunts the nearest enemy and makes them take more damage. | Lands, then crawls along a nav path (`findPath`) toward the nearest enemy within 20 m at 6 m/s for up to 3 s. 1 HP, can be shot. On reaching them (1 m): **Exposed** for 4 s, +25 % damage taken. Fizzles with no enemy. | Seeker | price 200, max 2, range 20, duration 4, +25 % |
| Q | **Sunstroke** | A blast through a wall that rattles anyone behind it. | Aims at a point up to 15 m away, passing through the first box. Placed like the other aimed abilities (a ring preview, click to place; the floor counts, so aiming at the ground puts it there). After a 1.0 s charge, a 3 m burst: 15 damage and **Concussed** for 2.5 s (spread ×3, can't ADS, can't jump). Its job: flush a player holding a corner behind cover. | Concuss through cover | price 250, max 1, range 15, radius 3, duration 2.5 |
| E | **Lantern** | A lamp-dart that reveals enemies it can see. Shoot it out. | Fired on an arc and sticks where it lands. Two pulses (on landing and 1.6 s later): enemies within 15 m **with line of sight to the lantern** (`los`) are revealed for 2 s. 1 HP. | Recon dart | cooldown 35, range 30, radius 15, reveal 2 s |
| X | **Solar Lance** | Three beams of light that pierce every wall. | Lasts 6 s, with 3 shots. Each shot shows a thin aim line along its path to everyone for 0.6 s, then deals 75 damage to everyone on the 60 m line, ignoring boxes. | Wall-piercing ult beams | cost 7, 3 beams, 75 each, range 60 |

FEEL

- **Moth. 1P:** the left hand opens and a moth of light lifts off the palm, wings flapping. A soft buzz. A chime
  when it reaches a target, and an EXPOSED hit marker. **3P:** a palm-up release clip. A small bright moth flutters
  low with a light trail and a loud buzz. An Exposed enemy has a yellow, shimmering halo over the head. **Counter:**
  shoot the moth (1 HP), or kill it before it arrives.
- **Sunstroke. 1P:** the left fist punches forward, and a hot white glow builds in the knuckles for 1 s with a rising
  whine. The camera kicks back on release. **3P:** a fist-punch-into-wall clip. A yellow glowing circle burns
  through on the far side 1 s before the burst (the telegraph). Concussed players stagger, and their view
  shakes. **Counter:** step off the glowing circle in time.
- **Lantern. 1P:** a small bow-like launcher folds out over the wrist. A *thwip* shot, and the lantern trails light.
  Each pulse is a sonar ping with a wave on screen. **3P:** a raised-forearm shot clip. The lantern sticks and glows,
  and pulses a yellow wave. Revealed players get a yellow outline for Lumen's team. **Counter:** shoot it before the
  second pulse, or stay out of its sight.
- **Solar Lance. 1P:** the right hand drops the gun and opens toward the target. The palm glows, and a thin line
  previews where each beam goes. A hum builds, then a crack like a cannon and a camera shove per beam. **3P:**
  she lifts off 0.3 m with an arm out. The aim line shows on everyone's screen for 0.6 s (the dodge window), then a
  thick beam passes through walls with a bright glow. **Counter:** watch the line and sidestep within 0.6 s.

Bot: Moth when an enemy is known within 20 m but not visible. Sunstroke at a known enemy behind thin cover, at one in
sight 6-15 m away before the duel, or into the defuse spot. Lantern at the site it is heading to (attack), or toward the expected entrance at round start
(defence). Solar Lance at the last-known enemy positions, one beam each.

---

## Anvil — Sentinel / anchor · `#c9d2dc`

*A smith's yard. Rivets, steel and a gun that never sleeps. Holds a site alone.*

| Key | Name | Player text | Mechanic | Archetype | Params |
|---|---|---|---|---|---|
| C | **Rivet** | A tripwire that pins the first enemy who crosses it. | Placed on a box face within 6 m. The wire runs across to the facing box (raycast, ≤ 10 m). The first enemy to cross it is **Tethered** for 2 s (can't move, can shoot), there is a loud clank, and their spot is pinged on Anvil's team map. The wire has 20 HP, glints faintly, and lasts the round. | Tripwire | price 200, max 2, range 6, span 10, hold 2 s |
| Q | **Sentry** | A small turret that shoots at enemies in front of it. | Placed within 5 m and faces where you look. 100° arc, 25 m range, `los` required. Unfolds for 1.5 s after landing (amber eye, no detection or fire), then arms (red eye, a ka-chunk). A 0.5 s lock-on, then 5 shots/s, 7 damage each, with loose spread. 150 HP: bullets, blasts, fire and beams damage it; a health bar shows once it's hurt. Lasts the round. One at a time. | Auto turret | price 300, max 1, range 25, 150 HP, 7 × 5/s |
| E | **Forge Wall** | A tall steel wall that rises out of the floor. | A 6 × 3 m box rises over 1 s, across your view; right-click while aiming turns it a quarter (along your view). 600 HP, can be shot through with wall-bang penalties as an ability box. Lasts 20 s. | Shootable wall | cooldown 40, range 12, 6 m, 20 s, 600 HP |
| X | **Lockdown** | An anvil that, if it isn't destroyed, disarms everyone near it. | Thrown to the aim point (≤ 20 m). 4 s wind-up with a red 12 m ring and an alarm (anvil 200 HP). If it survives: enemies inside (`areaReaches`) are **Detained** for 5 s: no firing, no abilities, no plant/defuse. They can still move. | Area detain | cost 8, range 20, radius 12, wind-up 4 s, detain 5 s |

FEEL

- **Rivet. 1P:** he kneels and hammers a rivet gun against the wall with two hard taps that kick the camera. A
  steel wire flicks across. **3P:** a kneel-and-hammer clip, with sparks at the anchor. A thin, faintly shining
  wire with rivet heads at both ends. A caught enemy shows a steel cable around the legs. **Counter:** look for the
  shine and shoot the wire (20 HP).
- **Sentry. 1P:** he drops a folded box, gives it a boot, and it unfolds with mechanical clicks. A *ka-chunk* when
  it is armed. **3P:** a toss-and-kick clip. A squat grey turret with a red eye that sweeps its arc and turns
  solid red with a beep when it locks on (0.5 s warning). **Counter:** it is loud and weak; shoot it from outside
  25 m or from behind.
- **Forge Wall. 1P:** both hands slam the floor. The screen shakes, and the wall rises in front with a grinding
  roar and sparks. **3P:** a slam clip, with a glowing seam in the floor 0.3 s before the wall rises (you can see
  where it is coming). The steel cracks visibly as its HP drops. **Counter:** shoot it down, or wait 20 s.
- **Lockdown. 1P:** he heaves a small anvil overhand with a camera dip. On landing, a red ring spreads and an alarm
  starts, with a 4 s ring over the crosshair. **3P:** a two-handed overhand throw clip. A smoking anvil hums inside
  a red ring with a loud alarm. On trigger, Detained enemies show chains of light on their wrists and their guns
  drop out of the aiming pose. **Counter:** shoot the anvil within 4 s, or leave the 12 m ring.

Bot: Rivet at the site entrance during the defence buy, anchored on the choke. Sentry facing the main entrance,
from behind cover. Forge Wall across the route the enemy pushes on, or over the Charge to cover a plant or defuse.
Lockdown on the site during a retake, or on the planted Charge when 2 or more enemies guard it.

---

## Mend — Support sentinel · `#7be36b`

*A gardener. Thorns for the enemy, life for the team, and a seed that brings a fallen friend back.*

| Key | Name | Player text | Mechanic | Archetype | Params |
|---|---|---|---|---|---|
| C | **Thornbed** | Brambles that cut anyone who runs through them. | A 3.5 m area for 10 s. Enemies inside take 6 damage per metre they move while running, 2 per metre while walking, 0 crouched or still. Every metre makes a loud rustle. | Damage for moving | price 200, max 2, range 20, radius 3.5, duration 10 |
| Q | **Graft** | Wrap yourself or an aimed ally in a 50-point bark shield. | `aimedAlly()` (or self): overshield 50 for 10 s, used up before HP. | Overshield | price 250, max 1, range 20, amount 50, duration 10 |
| E | **Salve** | Heal an aimed ally by 60, or yourself by 30. | Heal over time for 3 s. Self-heal is halved. | Targeted heal | cooldown 40, range 20, amount 60 (self 30), duration 3 |
| X | **Second Spring** | Bring a fallen teammate back to life. | Aim at a teammate's body within 3 m. 1.5 s channel (rooted, can't shoot); they stand up on that spot with 60 HP, no armor, and keep their guns. One revive per round. | Revive | cost 7, range 3, channel 1.5 s, 60 HP |

FEEL

- **Thornbed. 1P:** a handful of seeds is thrown in a fan, with a crunch of vines coming up. **3P:** a scatter-throw
  clip. Dark thorny vines curl up out of the floor in the 3.5 m ring. Anyone cut leaves green sap sparks and a
  rustle. **Counter:** crouch-walk or stand still in it (no damage), or go around.
- **Graft. 1P:** the left hand flattens and a ring of bark wraps the wrist and spreads out to the target. A woody
  creak. If it is on you, a green bark band forms over the bottom of the screen and a shield bar shows on the HUD.
  **3P:** a palm-out clip. A green line to the target, and a translucent bark shell on their body that cracks when
  shot. **Counter:** it only buys 50 HP; burst through it.
- **Salve. 1P:** a small green vial is held up and squeezed, and the light flows to the target with a soft chime.
  Healing numbers tick up. **3P:** a hold-up-and-squeeze clip. A green light stream to the target, who has green
  motes rising for 3 s. **Counter:** interrupt by killing Mend; the 3 s heal can be outdamaged.
- **Second Spring. 1P:** she kneels with both hands on the ground, and roots and flowers grow round the body. A
  ring fills over the crosshair for 1.5 s. A swell of choir-like synth. **3P:** a kneeling channel clip with a green
  bloom and a light pillar visible over walls for the channel (the telegraph). The ally rises with the stand-up
  clip. **Counter:** shoot her during the 1.5 s; the pillar gives her away.

Bot: Thornbed on a choke the enemy is pushing, or under its own feet while holding a corner. Graft on the ally
taking an entry, or on itself before a peek. Salve on the lowest ally below 60 HP within 20 m. Second Spring on the
nearest dead ally when no enemy is known within 15 m.

---

## Engineering notes (for the implementer)

- **New player buffs** (go into the snapshot, since the worker sim must carry them): `exposed`, `concussed`,
  `tethered`, `detained`, `talons` (count + until), `stoke` (= haste), `shifting` (target + until).
- **New effect kinds** with state the client draws: `launch` (none, a self event only), `cluster` (fuse, bomblets),
  `pull`, `moth` (pos + path index), `lantern` (pulse times), `lance` (aim line, fire time), `turret` (hp, yaw,
  lockAt), `wire` (a, b, hp), `lockdown` (hp, armAt), `thorns`, `shift` shade, `revive` channel.
- **Damage sources** for the kill feed: `cluster`, `fire`, `thorns`, `turret`, `talons`, `lance`.
- **Shootable devices** (moth, lantern, wire, turret, lockdown anvil): reuse the `hp` field on `Effect`, and make
  bullets test them with `raySphere`, like walls.
- **Buy-phase rule:** keep the current gate (no X in the buy phase), and also refuse Lantern, Moth and Sunstroke
  in the buy phase. They scout or hit through the barrier.
- **fx / warm():** each new world look must be pooled and pre-warmed: cluster ring, whirlpool decal, moth sprite,
  lantern pulse, lance beam + aim line, turret eye, wire line, red lockdown ring, thorn decal, revive pillar, shade,
  bark shell. Use as few materials as possible (most are tinted copies of the existing disc / ring / beam / sprite
  materials).
- **guns.ts viewmodel props** (1P held items): glass shard (Glint), iron ball (Cinder Cluster), clay pot (Kindling),
  violet orb (Undertow), moth (Moth), wrist launcher (Lantern), rivet gun (Rivet), folded turret (Sentry), small anvil
  (Lockdown), vial (Salve), seed fan (Thornbed), blades (Talon Fan). Others are hand-only gestures.
- **Order of work:** reworks to existing kinds first (Glint curve, Tailwind 2-kill refill, Lantern LOS, Rivet tether,
  Lockdown detain, Graft and Salve numbers, Furnace numbers). Then simple new kinds (launch, cluster, pull, thorns,
  concuss). Then devices (turret, moth, wire). Then ults (talons, lance, shift, revive).
