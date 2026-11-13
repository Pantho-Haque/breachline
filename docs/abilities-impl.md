# Ability roster: implementation plan (rev 1)

Design source: `docs/abilities.md` (names, numbers, FEEL, bot lines). This file says **how** to build it so every
ability has a visible wind-up, a release and a follow-through, in first person (1P), third person (3P), the world
and the lobby preview. Four builders work at once; section 2 is the contract they all code against.

Ground truth today (read before changing anything):

- `packages/game/src/match.ts` `useAbility()` fires instantly: cost paid, effect pushed at `aimPoint()`, one
  `ability` event. Nothing is in flight, there is no wind-up, the gun never leaves the hands.
- `render.ts` avatars: Mixamo clips via `pickClip()` (+ `overlay()` upper half). The `throw` clip is loaded but never
  played. The plant/defuse agent just added a **procedural work pose**: `workBones()` (spine + both arms),
  `armIK()`, `turnWorld()`, `workPose()` (3P) and `workHands()` + `VIEW_MOTION.work` + `workE` blend (1P: gun drops
  out of view, both hands IK to targets). **Casting reuses exactly this machinery.** Work (plant/defuse) wins over a
  cast; a cast only blends in while `workW === 0` / `workE === 0`.
- `fx.ts`: `looks` (shared geo+mat per kind), one holder per live effect (`syncEffects`/`build`), additive `glow` and
  normal `dust` particle pools, tracers. `Renderer.warm()` compiles everything in the hidden `proto` group.
  The e2e perf scenario fails if programs/geometries/textures grow after warm.
- `audio.ts` `ability(kind)` = one non-positional voice per kind from `ABILITY_SOUNDS`.
- `abilityDemo.ts` lobby demos: `planOf(kind)` → throw / roll / place / pulse / self / haste / dash.
- The orbit camera on the planted Charge (`orbit.ts`, `game.ts orbitView`) already exists; leave it alone.
- The web client runs the sim locally and reads `Match` directly. The worker sends `snapshot()`; anything the
  client draws must also be in the snapshot.

---

## 1. The shared idea: one cast state machine, read by every view

```
press ──windup──▶ release ──recover──▶ end
 cost paid        effect starts         gun back up
 event ability    event cast/release    p.cast = null
```

- The sim owns the timing (`p.cast`), so 1P, 3P, preview, bots and the online snapshot all agree, and an enemy
  sees the wind-up (the telegraph) exactly when it happens.
- Each ability's `cast` spec in `data.ts` says how long each phase lasts, which **gesture** the body makes, which
  **hand**, which **prop** is held and whether the caster is **rooted**. Views map gesture → motion; they never
  switch on hero names.
- Thrown things fly visibly: the sim stores `from`, `thrown`, `start` (landing) and an `arc` / `via` / `bounce`,
  and a pure `flightAt(e, now, out)` (exported by the game package) gives the in-flight point to fx, 1P and the
  preview. The sim ignores an effect until it lands (`now < e.start`).
- Two ultimates swap the gun for a **special** (`p.special`: Talon Fan blades, Solar Lance beams). While a special
  is on, the fire button drives it and views draw hands/blades instead of the gun.
- Hand states in both views: `left` = the right hand keeps the gun, lowered and canted (VIEW_MOTION.cast); the left
  hand leaves the foregrip, takes the prop, performs. `both` = the gun drops out of view exactly like planting
  (VIEW_MOTION.work) and both hands perform. `right` = Solar Lance only (gun holstered, right palm forward).

---

## 2. CONTRACT (exact names; every builder codes against this)

### 2.1 data.ts

```ts
export type AbilityKind =
  | "launch" | "flash" | "dash" | "talons"      // Kestrel C Q E X
  | "cluster" | "haste" | "fire" | "furnace"    // Ember
  | "slow" | "pull" | "smoke" | "shift"         // Murk
  | "moth" | "concuss" | "reveal" | "lance"     // Lumen
  | "trap" | "turret" | "wall" | "detain"       // Anvil
  | "thorns" | "shield" | "heal" | "revive";    // Mend
// removed: "healArea", "suppress"

export type Gesture = "pushDown" | "sidearm" | "sweep" | "fan" | "underarm" | "clap" | "overarm" | "roar" | "flick"
  | "twist" | "raise" | "kneelPress" | "palmUp" | "punch" | "wristShot" | "palmOut" | "kneelHammer" | "tossKick"
  | "slam" | "heave" | "scatter" | "squeeze" | "kneelChannel";
export type Prop = "shard" | "ironBall" | "clayPot" | "capsule" | "orb" | "moth" | "wristBow" | "rivetGun"
  | "turret" | "anvil" | "seeds" | "vial" | "blades";

export interface CastSpec {
  windup: number;   // s, press → release (channels: the whole channel)
  recover: number;  // s, release → end (gun comes back up)
  gesture: Gesture;
  hand: "left" | "right" | "both";
  prop?: Prop;      // held from press until release (thrown props then fly)
  root?: boolean;   // can't move or jump during windup
  flight?: number;  // s, release → landing, thrown kinds only
  arc?: number;     // m, flight apex above the straight line
}
// Ability gains `cast: CastSpec` (required). Names/desc/numbers per docs/abilities.md.
export function sourceName(weapon: string): string; // kill-feed label: gun name, "Knife", or the ability name for
// "cluster" | "fire" | "thorns" | "turret" | "talons" | "lance" | "charge"
```

Cast table (copy into `data.ts` exactly; builders tune visuals around these numbers, not the reverse):

| Hero / key | Name | kind | gesture | hand | prop | windup | recover | root | flight | arc |
|---|---|---|---|---|---|---|---|---|---|---|
| Kestrel C | Updraft | launch | pushDown | both | – | 0.08 | 0.30 | | | |
| Kestrel Q | Glint | flash | sidearm | left | shard | 0.22 | 0.25 | | 0.35 | 0.3 |
| Kestrel E | Tailwind | dash | sweep | left | – | 0.05 | 0.25 | | | |
| Kestrel X | Talon Fan | talons | fan | both | blades | 0.45 | 0 | | | |
| Ember C | Cinder Cluster | cluster | underarm | left | ironBall | 0.30 | 0.25 | | 0.70 | 1.5 |
| Ember Q | Stoke | haste | clap | left | – | 0.25 | 0.15 | | | |
| Ember E | Kindling | fire | overarm | left | clayPot | 0.35 | 0.30 | | 0.65 | 2.5 |
| Ember X | Furnace | furnace | roar | both | – | 0.60 | 0.20 | | | |
| Murk C | Drizzle | slow | flick | left | capsule | 0.20 | 0.20 | | 0.50 | 1.2 |
| Murk Q | Undertow | pull | twist | left | orb | 0.30 | 0.35 | | 0.55 | 1.5 |
| Murk E | Fog Bank | smoke | raise | left | – | 0.35 | 0.25 | | | |
| Murk X | Tide Shift | shift | kneelPress | both | – | 2.00 | 0.30 | yes | | |
| Lumen C | Moth | moth | palmUp | left | moth | 0.30 | 0.20 | | 0.40 | 0.6 |
| Lumen Q | Sunstroke | concuss | punch | left | – | 0.35 | 0.30 | | | |
| Lumen E | Lantern | reveal | wristShot | left | wristBow | 0.25 | 0.25 | | 0.35 | 0.4 |
| Lumen X | Solar Lance | lance | palmOut | right | – | 0.40 | 0 | | | |
| Anvil C | Rivet | trap | kneelHammer | both | rivetGun | 0.60 | 0.25 | yes | | |
| Anvil Q | Sentry | turret | tossKick | left | turret | 0.50 | 0.30 | | 0.35 | 0.4 |
| Anvil E | Forge Wall | wall | slam | both | – | 0.40 | 0.30 | yes | | |
| Anvil X | Lockdown | detain | heave | both | anvil | 0.55 | 0.35 | | 0.60 | 2.0 |
| Mend C | Thornbed | thorns | scatter | left | seeds | 0.25 | 0.25 | | 0.50 | 1.5 |
| Mend Q | Graft | shield | palmOut | left | – | 0.25 | 0.20 | | | |
| Mend E | Salve | heal | squeeze | left | vial | 0.35 | 0.20 | | | |
| Mend X | Second Spring | revive | kneelChannel | both | – | 1.50 | 0.40 | yes | | |

### 2.2 match.ts state

```ts
interface Player {
  // ...existing
  cast: null | { key: AbilityKey; kind: AbilityKind; start: number; release: number; end: number;
                 aim: Vec; target: string | null; released: boolean };
  special: null | { kind: "talons" | "lance"; until: number; left: number; next: number };
  dashKills: number;    // Tailwind: kills since E went on cooldown (2 → recharged)
  reviveUsed: boolean;  // Second Spring: once per round
  thornM: number;       // Thornbed: metres moved inside thorns not yet charged
}
interface Buffs {       // all "until" times unless noted; `suppressed` is renamed `detained`
  haste; slow; blind; revealed; detained; furnace; dash; overshield; overshieldUntil; healRate; healUntil;
  dashX: number; dashZ: number;   // Tailwind direction (unit)
  exposed; concussed; tethered; mired; pulled;
}
interface Effect {
  id; kind; owner; team; pos: Vec; radius; start; until; amount; box?; hp?; popAt?; done?;
  thrown?: number;  // release time; IN FLIGHT from `from` to `pos` while thrown <= now < start
  from?: Vec;       // hand position at release
  arc?: number;     // flight apex (m) over the straight line
  via?: Vec;        // quadratic Bezier control point (Glint's curve); arc ignored when set
  bounce?: boolean; // Cinder Cluster: lands short at 65 % of the flight, hops the rest
  armAt?: number;   // kind-specific second moment, table 2.4
  to?: Vec;         // second point: wire end (trap), beam end (lance)
  yaw?: number;     // facing: turret base, wall, moth heading
  target?: string | null; // moth quarry, turret target, tethered / revived / healed / shielded player
  next?: number;    // turret: next shot time
}
export function flightAt(e: Effect, now: number, out: Vec): Vec; // pure, no allocation; e.pos when landed
export function aimPoint(m, p, range, boxes): Vec;                // now exported (1P aim markers use it)
```

`flightAt`: `s = clamp((now - thrown) / (start - thrown), 0, 1)`. With `via`: quadratic Bezier from → via → pos.
With `bounce`: s < 0.65 → parabola from → B (B = lerp(from, pos, 0.8) on the floor) with apex `arc`; s ≥ 0.65 →
parabola B → pos with apex `arc * 0.25`. Otherwise lerp(from, pos, s) plus `arc * 4 s (1 - s)` on y.

`pos.y` is the floor (or cover top, `groundBelow`) under the point, except Glint (pop point, eye height) and
Lantern (the 3D stick point) and Moth (crawl point, y = floor + 0.3).

### 2.3 Events (added to GameEvent)

```ts
| { t: "ability"; id; key; kind; pos }                 // unchanged, now at PRESS (cost paid, windup starts)
| { t: "cast"; id: string; key: AbilityKey; kind: AbilityKind; stage: "release" | "cancel"; pos: Vec; target?: string | null }
| { t: "land"; eid: number; kind: AbilityKind; pos: Vec }       // a thrown effect touches down (now crosses start)
| { t: "burst"; eid: number; kind: AbilityKind; pos: Vec; radius: number; part?: number; to?: Vec; target?: string }
| { t: "broken"; eid: number; kind: AbilityKind; pos: Vec }     // shot out, replaced or fizzled device
| { t: "recharge"; id: string; key: "E" | "X" }                 // Tailwind 2-kill refill, Talon Fan kill refill
| { t: "refused"; id; key; why?: "buy" | "noTarget" | "noSurface" }  // nothing spent
// "shot" also comes with weapon "talons" (id = player) and "turret" (id = `fx${eid}`, no avatar)
// "kill"/"hit" damage sources: gun ids, "knife", "charge", "cluster", "fire", "thorns", "turret", "talons", "lance"
// "respawn" {id} also fires when Second Spring revives someone
```

`burst` uses: cluster main (part 0) and bomblets (parts 1..3), pull forming, concuss blast, reveal pulse (part 0,
1), lance beam (with `to`), trap snap (`target`), turret lock-on (`target`), detain trigger, moth contact
(`target`), shift surfacing (pos = arrival), revive done (`target`), thorns cut (pos = victim, `target`, ≤ 1 per
metre).

### 2.4 Effect timeline per kind (times relative to the cast's release `R`)

| kind | effect exists | thrown → start | other fields | until | sim acts |
|---|---|---|---|---|---|
| launch | none | | | | at R: `vel.y = 9.5`, `onGround = false` |
| flash | yes | R → R+0.35 (curve `via`) | popAt = start | popAt+0.25 | pop at popAt (existing rule), caster spared |
| dash | none | | buffs.dash = R+0.2, dashX/Z | | 35 m/s along move input (forward if idle), boxes stop it, no firing |
| talons | none | | special {left 5, until R+15} | | fire = blade throw |
| cluster | yes | R → R+0.7, bounce | popAt = R+1.2, armAt = popAt+0.4, yaw | armAt+0.3 | 55→15 over 5 m at popAt; 3 bomblets 1.5 m out at yaw+0/120/240°, 25 in 1.5 m at armAt |
| haste | none | | buffs.haste = R+6 | | run ×1.15, reload ×0.7, swap 0.3→0.21 s |
| fire | yes | R → R+0.65 | | start+6 | 30 dps enemies inside |
| furnace | none | | buffs.furnace = R+10 | | fire rate ×1.15; kill → hp 100, mag full, +4 s; seen through smoke |
| slow | yes | R → R+0.5 | | start+7 | enemies inside: mired (×0.5 speed, no jump) |
| pull | yes | R → R+0.55 | armAt = start+0.8 | armAt+1.5 | armAt..until: enemies within 4.5 m (areaReaches) moved 3.5 m/s to centre; pulled |
| smoke | yes | none (start = R) | | R+15 | blocks los (existing) |
| shift | yes, at PRESS | none (start = press) | armAt = R, target = caster | R+0.4 | caster rooted; at R caster moves to pos |
| moth | yes | R → R+0.4 | target, yaw, hp 1 | start+3 (or contact) | crawls findPath to nearest enemy ≤ 20 m at 6 m/s; ≤ 1 m → exposed 4 s |
| concuss | yes | none (start = R) | armAt = R+1.0 | armAt+0.3 | at armAt enemies ≤ 3 m (areaReaches) concussed 2.5 s |
| reveal | yes | R → R+0.35 | armAt = start+1.6, hp 1 | armAt+0.5 | pulses at start and armAt: enemies ≤ 15 m with los to it → revealed 2 s |
| lance | yes, per beam | none (start = shot) | to = end of 60 m line, armAt = start+0.6 | armAt+0.35 | 75 to every enemy on the line at armAt, ignores boxes |
| trap | yes | none (start = R) | to = wire end, hp 20 | R+120 / tether+2 | first enemy across → tethered 2 s, ping, done, target |
| turret | yes | R → R+0.35 | popAt = start+0.4 (armed), yaw, hp 150, armAt = lock time, target, next | R+120 | 100° arc, 25 m, los; lock 0.5 s; then 7 dmg × 5/s, spread 0.06 |
| wall | yes | none; start = R+0.3 (box appears) | yaw, hp 600 | start+20 | box only from start |
| detain | yes | R → R+0.6 | armAt = start+4, hp 200 | armAt+0.6 | at armAt if hp > 0: enemies ≤ 12 m (areaReaches) detained 5 s |
| thorns | yes | R → R+0.5 | | start+10 | 6 dmg/m running, 2 walking, 0 crouched; burst per metre |
| shield | none | | target | | target overshield 50 until R+10 |
| heal | none | | target | | target heals 60 over 3 s (self 30) |
| revive | yes, at PRESS | none (start = press) | armAt = R, target = body | R+1.0 | at R: body alive, hp 60, armor 0, its dropped primary back |

### 2.5 Cast rules (sim)

- Press needs: alive, phase not end/over, not deathmatch, no cast running, not detained, not acting, not dashing.
  Refusals with no cost: buy phase X / moth / concuss / reveal (`why:"buy"`); Rivet without a box face ≤ 6 m and a
  facing box ≤ 10 m (`noSurface`); Second Spring without a dead teammate ≤ 3 m in front, or already used
  (`noTarget`); Tide Shift with no spot the body fits on the aim line (`noSurface`).
- Cost is paid at press. `p.cast` is set; `ability` event.
- Windup and recover: can't fire, reload start, ADS (forced 0) or swap; rooted kinds can't move or jump.
- Release happens inside `updatePlayer` on the first tick with `now >= release`, using that tick's input (Tailwind
  direction, Glint strafe side). `cast` event stage `release`.
- Death, becoming detained or the round ending before release cancels: `cast` stage `cancel`, the press-time effect
  (shift shade, revive pillar) is removed, no refund. After release only death/round end clears `p.cast`.
- Special: fire drives it; no reload, no ADS, slot swaps ignored; ends at `left === 0` (after the last beam
  fires), `until`, death or round end.
- Statuses: detained = no fire, no special fire, no abilities, no plant/defuse (can move); tethered = speed 0, no jump,
  can shoot; concussed = spread ×3, no ADS, no jump; mired = speed ×0.5, no jump; exposed = damage taken ×1.25;
  pulled = set every tick inside an active pull (visual only).
- Shootable devices take bullet body damage via `raySphere`: moth (r 0.25 at pos), lantern (r 0.2), rivet heads
  (r 0.2 at pos and to), turret (r 0.45 at pos + 0.4), lockdown anvil (r 0.4 at pos + 0.3). hp ≤ 0 → `broken`, gone.

### 2.6 Snapshot

Every player (public): `cast: {key, kind, start, release, end, target} | null`, `special: {kind, until, left} | null`,
`status: {exposed, concussed, tethered, detained, mired, pulled, haste, furnace, dash, healing: boolean; shield: number}`.
Effects: add `y, owner, amount, hp, popAt, armAt, thrown, from, arc, via, bounce, to, yaw, target, done`
(rounded like the rest; undefined fields omitted). `PROTOCOL` → 2.

---

## 3. Client building blocks (who builds them, signatures others use)

| Module | Owner | API |
|---|---|---|
| `client/props.ts` (new) | firstPerson | `propMesh(prop: Prop, accent: string): THREE.Object3D` (geometry/materials built once per prop+accent, new Object3D each call is fine), `PROP_GRIP: Record<Prop, { pos: V3; rot: V3; scale: number }>` (palm offset in hand-bone space, metres), `propWarmGroup(): THREE.Group` (one of each, for warm). Blades prop = 5 blades fanned, `setBlades(obj, n)` shows n. |
| `client/gestures.ts` (new) | world | `gesturePose(g: Gesture, hand, t, cast, out)`: hand targets in body space (x right, y up from feet, z forward), spine lean, kneel flag, gun visible; `applyCastPose(avatarBones, root, out, w)`. Move/export `Arm`, `armIK`, `turnWorld`, `workBones` here (or just `export` them from render.ts) so the preview can use them. |
| `Fx` public methods | world | `burst(kind, pos, radius, part?, to?)`, `land(kind, pos)`, `broken(kind, pos)`, `castFx(kind, stage, pos, yaw)` (gust ring, dust puff, streaks), `marker(on, pos, radius, color)` (one pooled caster-only ring for Fog Bank / Tide Shift / Lockdown / Sentry aim previews), `tracer(from, to, color)`. `syncEffects` draws flight (prop along `flightAt`) and every landed look. |
| `Sound` | firstPerson | `castSound(stage: "windup"\|"release"\|"land"\|"burst"\|"broken"\|"recharge", kind, ear, yaw, at: Vec \| null, part?)`, `loop(key: string, kind, at: Vec \| null, on: boolean)` for fuse tick, furnace roar, tide roar, lockdown alarm, undertow gurgle, lance hum, revive choir. Positional for others (like `shot`). |
| HUD | firstPerson | `HudState.status: {id, label, left, total, color, good}[]`, `HudState.special: {kind, left, max, secs} \| null`, `abilities[].active`, channels reuse `progress` (label = ability name), DOM `tint` layer next to `blind`. |

---

## 4. Per ability: world, 3P, 1P, sound, HUD, bot, preview

Abbreviations: **W** world (fx.ts), **3P** avatar (render.ts + gestures.ts), **1P** viewmodel/camera (guns.ts,
render.ts viewmodel block, game.ts), **S** sound, **H** HUD, **B** bot, **P** preview demo.

### Kestrel `#3be0aa`
- **Updraft (launch).** W: green gust ring decal expanding 0→2.5 m in 0.3 s at the feet + 12 dust puffs outward;
  feather streaks = green glow particles left behind the body for 0.5 s. 3P: crouch dip (kneel-ish knees via spine
  lean 0.3 + hips lower 0.15 m during windup), arms push down (both hands to hips height, out to the sides) then the
  existing `jump` clip takes over. 1P: both hands sweep down into view (palms down, low centre), gun drops; camera
  pitch −4° for 80 ms then +FOV 6 eased out over 0.4 s. S: windup air suck, release whump (loud, positional) +
  rising whistle 0.5 s. H: none. B: when the path has a ledge (target spot on a high box) or to peek from cover
  with an enemy known within 20 m. P: hero springs up onto a high box, ring on the floor.
- **Glint (flash).** W: shard (prop) flies the Bezier curve with a white sparkle trail; 0.2 s before pop a glint
  star (glow, scale up) + chime; pop = existing `flash()` bloom. 3P: left side-arm flick (left hand from bracer at
  hip to out-left-forward at release). 1P: gun lowers/cants (VIEW_MOTION.cast); left hand rises from bottom-left
  holding the glowing shard, cocks back across the body, flicks out left; the shard leaves the hand at release and
  then is drawn by fx (world). S: windup glass tink, release swish, pre-pop chime (positional), pop. B: before
  rounding a corner toward a known enemy; strafe toward the corner side. P: shard curves round a wall section and
  blinds the dummies behind it.
- **Tailwind (dash).** W: dust puff at the start; green speed streaks along the path; 3 afterimages = 3 ghost copies
  of the avatar mesh (shared additive ghost material, fading over 0.3 s; one pooled set per Kestrel avatar, created
  in warm) or, if too heavy, green streak particles in body shape. 3P: lean forward 0.35 rad, the left arm swept
  back. 1P: left hand sweeps back past the bottom-left, FOV +10 for 0.2 s, green speed-line tint 0.25 s. S: hard
  whoosh. H: recharge flash on E when 2 kills refill it (`recharge`). B: cross an exposed gap; escape below 40 HP.
  P: dash across the floor leaving afterimages.
- **Talon Fan (talons).** W: green tracers (Tracers gains per-tracer colour), steel sparks on hit, blades vanish on
  impact. 3P: gun hidden while special; fan pose (both hands at chest, blades prop in right hand); each throw =
  right-arm snap (short gesture keyed off the `shot` event). 1P: gun drops out of view (both); blades prop held
  fanned in the right hand (count = `special.left`), left hand open beside it; each throw: wrist snap forward
  0.12 s + camera pitch kick 0.6°; on `recharge` X: blades re-form (scale 0→1, chime). S: cast steel shing
  (loud), throw whip, refill chime. H: X slot shows `3/5 · 9 s`; crosshair sits tight (perfect when still). B: an
  enemy known within 25 m. P: hero throws 3 blades into a dummy, one dies, blades re-form.

### Ember `#ff8a3d`
- **Cinder Cluster (cluster).** W: iron ball flight with bounce, ember sparks trail; on the floor a red blink
  light (glow emit) whose rate goes 3 → 12 Hz towards popAt; 5 m scorch ring (orange ring look) appears at land
  and flashes bright at popAt−0.6; burst = small explode (glow + dust), 3 bomblets fly 1.5 m out (glow balls on the
  flight formula) and pop at armAt. 3P: underarm (left hand from behind the hip, low swing forward). 1P: left hand
  palms the ball with pulsing orange seams (emissive pulse), swings back low and lobs; camera shake if within 6 m
  of a pop. S: ticking fuse loop (positional, speeds up), crump + 3 staggered pops. B: onto a still enemy, or the
  defuse spot. P: lob, tick, ring flash, burst, bomblets on the dummies.
- **Stoke (haste).** W: none. 3P: fist to chest (left hand to sternum, 0.25 s), then arms glow: ember particles at
  both hands while haste, louder crackling steps. 1P: left hand slaps the foregrip (a quick off-and-back of the
  support hand with a 0.5° kick); forearm ember veins (an emissive tint on the FP body arm material, lerped, no new
  program: drive `emissive` on the existing material) for 6 s; orange edge haze tint; reload clip plays faster
  (mixer timeScale 1/0.7). S: bellows whoosh, crackle loop on steps. H: status chip "Stoke 6 s". B: start of an
  entry or retake. P: hero glows and sprints a short run with ember trail; tag "+15 % speed".
- **Kindling (fire).** W: clay pot flight with smoke trail (dust), ceramic shards (dust burst) on land, existing
  fire disc + heat shimmer, clear ring edge (ring look orange). 3P: overarm left. 1P: pot in the left hand
  (flame flicker = small glow sprite child), overarm from behind the head. S: whoosh, smash on land, fire loop
  existing. B: the Charge during a defuse; a corner to clear. P: as today, with the pot visible.
- **Furnace (furnace).** W: avatar on fire: glow particles over the body every frame (budget 20/s), orange point
  of light skipped (no new lights); renderOrder above smoke so she reads through smoke. 3P: head-back roar (spine
  lean −0.35, both arms out-down) 0.6 s. 1P: both hands come into view with flame (glow particles in the gun pass?
  no: use the emissive tint + a flame sprite on each hand prop slot), then back to the gun; burning screen edges
  (tint), orange muzzle flash colour; each kill: whoomph + HP bar fill pulse. S: roar loop while active (others
  hear it positional), whoomph on kill. H: chip "Furnace 10 s" (+4 s flash on kill). B: entry with 2+ enemies
  alive. P: roar, glow, kill a dummy, HP refills.

### Murk `#8f8cff`
- **Drizzle (slow).** W: capsule flight, rain burst on land; dark puddle disc (slow look re-tinted dark violet with
  a violet ring edge), falling rain streak particles inside (dust pool, 15/s), ripple rings; splashes at feet of
  mired players. 3P: flick-throw left. 1P: left hand flicks open upward with droplets (dust particles in view? no:
  a droplets prop = the capsule plus 3 tiny blue spheres), throws. S: rain hiss loop on the area, splash steps. H:
  status chip "Mired" on self. B: a choke enemies walk into; behind itself on retreat. P: dummy walks in, slows.
- **Undertow (pull).** W: orb flight; whirlpool decal (spiral texture, rotating, violet) + forming ring shrinking
  from 4.5 m to 0 over start→armAt (the 0.8 s telegraph); active: inward particles. 3P: throw then twist (left
  fist turns, 0.35 s recover). Pulled players: spine lean toward the centre, feet slide (legs clip at speed 0). 1P:
  violet orb in the palm, clench and twist on recover. Self pulled: camera roll 3° toward the centre. S: gurgle
  rising (positional), thrum at armAt. B: on 2+ known enemies or the defuse. P: two dummies dragged in.
- **Fog Bank (smoke).** W: existing smoke, rolls up over 0.5 s, violet wisps; caster-only target ring at the aim
  point during windup (`fx.marker`). 3P: hand raise and point (left arm up-forward). 1P: left hand raised, palm
  toward the aim, closes at release; marker ring on the floor at `aimPoint(40)`. S: deep exhale fsshhh. B: a known
  sightline (attack) / site entrance (defence). P: as today.
- **Tide Shift (shift).** W: at the target a violet shade (dark tall glow column + upward wisps, rising from the
  floor over the 2 s channel) visible to all; splash at both ends at armAt. 3P: kneel (kneel-idle clip) with both
  palms pressed to the floor; body turns to dark glass (shared glass material swap, warmed); sinks 0.2 m at the
  end. 1P: both hands press down into view, world desaturates to violet (tint layer, mix-blend saturation), view
  sinks 0.4 m over the channel, `progress` ring 2 s; at surface FOV punch +8 and splash. S: water roar rising,
  whisper at the shade (3D, everyone), splash. H: progress "Tide Shift". B: to the planted Charge to defuse, or a
  flank spot when last alive. P: hero kneels, shade rises across the floor, hero appears there.

### Lumen `#ffe14a`
- **Moth (moth).** W: moth = 2 flapping quads (one shared geometry, wing flap by scale.x sine) with a yellow glow
  trail, crawling low; contact sparkle; fizzle puff. Exposed players: shimmering yellow halo ring over the head
  (one pooled sprite per avatar). 3P: palm-up release (left hand up at chest, opens). 1P: left palm up, the moth
  prop lifts off the palm (wings flapping) at release; EXPOSED crosshair mark on contact (`burst` moth with your
  ownership). S: buzz loop (positional), chime on contact. H: status chip "Exposed" when it's on you. B: an enemy
  known within 20 m but not visible. P: moth crawls to a dummy, halo appears.
- **Sunstroke (concuss).** W: glowing yellow circle on the floor at the target from start (brightens to armAt, the
  telegraph), burst = yellow shock ring + sparks; concussed players stagger (head wobble). 3P: left fist punches
  forward and holds (knuckle glow sprite), release recoil. 1P: left fist forward, white-hot knuckle glow growing
  for the windup, rising whine; camera kick back at release. Self concussed: camera shake + wobble 2.5 s, ADS
  blocked. S: whine, thump through wall, ringing on victims. H: chip "Concussed". B: enemy behind thin cover; the
  defuse spot. P: blast through the wall section onto the dummies.
- **Lantern (reveal).** W: lantern prop flies the dart arc and sticks, glowing, pulsing; pulse = expanding yellow
  sphere ring to 15 m (reveal look) at start and armAt; revealed: existing marker + yellow rim. 3P: raise forearm
  and shoot (left arm up, wrist bow visible on the forearm). 1P: wrist bow folds out on the left forearm during
  windup, thwip; each pulse: sonar ping + screen wave (tint pulse). S: thwip, ping ×2. B: the site it heads to
  (attack), the entrance (defence). P: as today, now LOS-limited.
- **Solar Lance (lance).** W: aim line (thin additive beam, 0.6 s) visible to all, then thick beam (additive
  cylinder, 0.35 s fade) through walls with sparks where it crosses boxes. 3P: gun hidden; lifts 0.3 m (root
  offset) with the right arm out toward the aim; recoil per beam. 1P: gun drops, right palm opens and glows, hum
  builds per beam (0.6 s), crack + camera shove 1.5° per beam. S: hum, cannon crack (loud, map-wide). H: X slot
  `2/3 · 4 s`. B: last-known enemy positions, one beam each. P: three lines across the floor through a wall,
  dummies hit.

### Anvil `#c9d2dc`
- **Rivet (trap).** W: rivet heads at both ends (small cylinders) and a thin wire (unit cylinder stretched,
  glint = opacity pulse); snap: sparks; caught player: steel cable ring round the legs (pooled torus per avatar).
  3P: kneel-and-hammer: kneel-idle clip, right hand (rivet gun prop) taps the wall twice (0.2 s, 0.4 s) with sparks.
  1P: kneel (eye lowers 0.4 m, like crouch), rivet gun in the right hand, two taps with 1.5° camera kicks, wire
  flicks across at release. S: two hard clanks, wire twang, loud clank on trigger. H: minimap ping (existing). B:
  defence buy: the site entrance choke. P: wire across the floor, dummy pinned.
- **Sentry (turret).** W: folded box flies 0.35 s, unfolds over 0.4 s (scale/rotate parts), squat grey turret with
  a red eye (glow sprite) sweeping ±50° slowly; solid red + beep on lock (armAt), muzzle flash + red tracers.
  3P: toss low with the left hand, then a kick (right leg forward: hips/leg bones nudged, or skip the kick if the
  leg IK is not worth it). 1P: left hand drops the box below the view, boot kick (camera bob 1°), click-click,
  ka-chunk at popAt. S: clicks, ka-chunk, beep on lock, turret shots (light, positional). B: facing the main
  entrance from behind cover. P: turret unfolds, sweeps, locks a dummy, fires.
- **Forge Wall (wall).** W: glowing floor seam (thin orange line) from R to start, wall rises over 0.35 s from
  start with sparks along the base, cracks as hp drops (wall material gets a `crack` uniform per wall: clone the
  material, same program). 3P: slam (both hands to the floor, kneel 0.4 s). 1P: both hands slam the floor into
  view, camera shake 0.3 s. S: slam, grinding roar, crack sounds at 66/33 % hp. B: across the enemy push route; over
  the Charge during a plant/defuse. P: as today.
- **Lockdown (detain).** W: anvil flight (heavy arc), lands with dust; hums, smoking; red 12 m ring pulsing faster to
  armAt; trigger: red shockwave; detained players get light chains (2 torus rings at the wrists) and 3P arms drop
  out of aim (IK hands down). 3P: two-handed overhand heave. 1P: anvil in both hands overhead, camera dip, heave;
  `progress` ring "Lockdown" 4 s for the caster; when detained yourself: gun lowered pose + red chain vignette. S:
  grunt, thud, alarm loop 4 s (positional, loud), clank of chains. H: chip "Detained" on self. B: the site on a
  retake; the planted Charge when 2+ enemies guard it. P: anvil lands, ring, dummies chained.

### Mend `#7be36b`
- **Thornbed (thorns).** W: seeds scatter (dust specks) to the landing point; a dark vine disc + ~16 instanced
  thorn spikes (one InstancedMesh pool) curling up over 0.4 s; green sap sparks on each `burst` thorns. 3P:
  scatter throw (left hand sweep). 1P: fan-throw of seeds from the left hand. S: vine crunch, rustle per metre
  (positional), cut. B: a choke the enemy pushes; under its feet when holding a corner. P: dummy runs through and
  takes ticks.
- **Graft (shield).** W: green line caster hand → target at release (0.3 s beam); translucent bark shell on players
  with overshield (shared capsule geometry, one material, opacity × shield/50; crack flash on hit). 3P: palm out
  toward the target. 1P: left palm flat, bark ring spreads from wrist (prop-less: a ring of 6 bark chips); on self:
  bark band tint at the bottom of the screen + HUD shield bar (existing `me.shield`). S: woody creak. B: the ally
  taking the entry; itself before a peek. P: shell on an ally dummy (ally colour).
- **Salve (heal).** W: green light stream caster → target (0.4 s), green motes rising off healing players.
  3P: hold up and squeeze (left hand up at chest height). 1P: vial in the left hand, held up, squeezed (scale pulse),
  light flows; healing numbers tick (HUD, 20 HP steps). S: soft chime, trickle. B: the lowest ally below 60 HP
  within 20 m. P: ally dummy healed.
- **Second Spring (revive).** W: light pillar at the body (tall additive cylinder, depthTest off so it shows over
  walls) + green bloom and root ring decal for the channel; the ally stands up. 3P: kneel channel (kneel-idle +
  both hands to the body); revived avatar plays its death clip backwards over 1 s (stand up). 1P: kneel, both
  hands on the ground, flowers/roots ring at the body, `progress` 1.5 s, choir swell. S: choir swell, bloom chime.
  B: nearest dead ally when no enemy known within 15 m. P: fallen dummy rises.

---

## 5. Budgets and rules for the visuals

- No per-frame allocation: scratch vectors at module level, reused result objects (see `pickClip`/`clipSpeed`).
- Every new material is created once and compiled in `warm()` (fx `proto`, prop warm group, glass material, ghost
  material). Tinted variants of MeshBasic/Standard with the same defines share a program; new shaders only if
  unavoidable and then warmed. Geometry/texture counts must not grow during play (perf e2e).
- Particle budget: keep within the existing pool caps (`CAPS`); ambient emitters (fire, rain, furnace body) cap their
  rate by preset.
- Effects: one holder per live effect as today; flight drawn by the same holder (prop child moved by `flightAt`).
- Priority on bones: death > work (plant/defuse) > cast/special > clip.

## 6. Work order and packages

1. **rules** step 1 (first ~30 min): types, `cast` table, removed kinds, new fields/events, `flightAt`,
   `aimPoint` export, with stub entries so `pnpm typecheck` stays green across the web app (one-liners marked
   `// stub: <owner> replaces`). Then mechanics, bots, snapshot, tests.
2. **firstPerson** starts with `props.ts`, **world** with `gestures.ts`: both are consumed by the preview.
3. world + firstPerson wire casts in their halves of `render.ts` (avatar half vs viewmodel half).
4. preview builds the demos on top of gestures/props/Fx, last; e2e preview scenario.

Acceptance for the whole roster: every ability cast in the practice range shows (a) a held prop or gesture before
release in 1P, (b) the gesture in 3P, (c) its world look, (d) a sound per stage; bots use every ability in a soak;
perf scenario flat; `pnpm typecheck`, `pnpm test`, touched e2e scenarios green.
