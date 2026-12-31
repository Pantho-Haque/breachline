# Making the game's sounds

| Sound | Tool | Name of the WAV in `assets-src/audio/sfx/` |
|---|---|---|
| Guns | Audacity | `gun/<weapon>-<n>.wav`, such as `gun/pip-1.wav` |
| Footsteps | Audacity | `step/concrete-<n>.wav` (the only surface so far) |
| Ability casts | VCV Rack | `ability/<kind>-<n>.wav`, the kinds in `ABILITY_SOUNDS` |
| Drawing a weapon | `tools/guns/sounds.py`, while the gun file is built | `draw/<weapon>-1.wav` (played by the game when the weapon comes to your own hand; its start is not trimmed, it runs with the movement) |
| UI | VCV Rack | `ui/<name>-<n>.wav`, the names in `UI`: hover, click, select, lockIn, tick, tickLast, buy, deny |

1. Export a WAV: 48 kHz, 24-bit, mono for guns and steps. Number the takes from 1 (3-4 per gun, 4-6 steps): the game picks one at random.
2. `pnpm sfx` trims the silence at the start, sets the peak to -3 dB and writes `apps/web/public/sfx/`.
3. Restart the dev server. How loud a group plays is `SFX_GAIN` in `apps/web/client/audio.ts`.

The game adds distance, left/right and a little pitch change, so keep recordings dry. Any sound without a file is synthesized.
Still synthesized only: reloads, ability landings, the Charge, hit and kill sounds.

`python3 tools/sfx/rack.py` renders the Rack sounds without opening a window, and saves each patch in
`assets-src/audio/rack/` to change by ear in Rack.

`assets-src/` is not in git: back up your masters yourself. Only use CC0 or your own recordings, and list the CC0 ones in
[CREDITS.md](../CREDITS.md).
