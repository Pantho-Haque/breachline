# Decisions

Newest first. Dates are the day the work was committed, or decided. Add a row for every choice someone may question later.

| Date | Decision | Why | More |
|---|---|---|---|
| 2026-12-27 | The maps' colours are calmed in the shader, for everything except players, guns, effects and site marks | The bright buildings and goods looked like a toy and pulled the eye off the enemy; one place to tune, and no model or texture is made again | [dhaka-maps.md](dhaka-maps.md) |
| 2026-12-27 | Phones join and host live parties (replaces "live matches with friends still need a computer") | Friends open the link on a phone; turning them away was the main reason parties failed | [netcode.md](netcode.md) |
| 2026-12-27 | The duel's result page holds the whole party; hero select stays a page of its own | One place to dare a friend or play with them now; the party survives another duel while friends gather | [improvements.md](improvements.md) |
| 2026-12-27 | The taunt video uses the game's own characters. Nirapotta Chacha speaks for the cricket commentator, who has no body in the game | The flat drawings looked like another game | `FACE` in `client/khocha.ts` |
| 2026-12-26 | The hero ids are the characters' own names (`rider`, `mama`, `helper`, `news`, `guard`, `ammu`). Old saves and duel links still open (`heroId()` in `data.ts`) | The old names belonged to the first cast; keeping both was confusing | [characters.md](characters.md) |
| 2026-12-26 | Heroes differ in height (1.65 to 1.90 m) and build. A shorter hero is a smaller target; the camera height is the same for all | Six different people was the point. The spread is kept small so that nobody becomes the only right choice | [characters.md](characters.md) |
| 2026-12-26 | An enemy is marked by a fine line round the silhouette only. No red tint, no glow over the body | The tint painted whole heads and hats red at a distance. The line is the same width at 5 m and 45 m | [improvements.md](improvements.md) |
| 2026-12-26 | The people watching never look at a shooter, and a kill is cheered all over the map | Otherwise the crowd would tell you where the enemy is | [dhaka-maps.md](dhaka-maps.md) |
| 2026-12-26 | Traffic, trains and crows are only drawn: they never stop a bullet, hide a player or enter the rules. No bus crosses the arena | A moving thing in a fight would decide duels by luck, and online every screen would need the same bus | [dhaka-maps.md](dhaka-maps.md) |
| 2026-12-26 | Mirpur's two spawn walls became railings (still a solid 5 m wall in the rules) | From inside the arena the streets outside could not be seen at all | [dhaka-maps.md](dhaka-maps.md) |
| 2026-12-26 | Street sound is far below a footstep, and stops while anyone else can be heard walking | Hearing enemies matters more than mood | [improvements.md](improvements.md) |
| 2026-12-26 | Against bots, the drawn body and the drawn cover decide a hit. Online the host uses average body shapes | A player must be able to trust the crosshair; the host has no screen, and letting a guest decide its own hits would allow cheating | [improvements.md](improvements.md) |
| 2026-12-26 | 3v3 against bots works on a phone (replaces the 25 December row that sent phones away); live matches with friends still need a computer | It only lacked buttons and pages that fit | [improvements.md](improvements.md) |
| 2026-12-26 | Phone players choose how to shoot (button or automatic), aim (thumb or tilt), and where the buttons are. Automatic fire and tilt start off | One right thumb has to do everything; the big phone shooters all offer this | [improvements.md](improvements.md) |
| 2026-12-26 | Crouch on a phone is one tap, not a hold | The thumb that holds it cannot aim or shoot | [improvements.md](improvements.md) |
| 2026-12-26 | A duel starts as soon as it is loaded; a returning phone player needs no "Tap to play" | It waited at least 4 seconds every time | [improvements.md](improvements.md) |
| 2026-12-26 | The game keeps a copy of its pages and code (`public/sw.js`), always asking the internet first | Opens without internet or on a bad line, and never holds back an update | [improvements.md](improvements.md) |
| 2026-12-25 | On a phone, every page starts with "Tap to start", then stays full screen and sideways | Only a tap may fill the screen; it should feel like an installed game | [phone-test.md](phone-test.md) |
| 2026-12-25 | Enemies glow on phones and in duels | They could not be seen past about 15 m on a small screen | [phone-test.md](phone-test.md) |
| 2026-12-25 | No blur behind the boxes in a match on phones | It cost a third of the speed | [phone-test.md](phone-test.md) |
| 2026-12-25 | Pictures and voices carry a version in their address | Returning players kept seeing the old heroes | [phone-test.md](phone-test.md) |
| 2026-12-25 | You choose your hero on the duel page; 3v3 pages on a phone say they need a computer | A phone could not choose, and those pages did not fit | [phone-test.md](phone-test.md) |
| 2026-12-25 | The six Bangladeshi characters are in the game. The hero ids (`kestrel`, `ember`, …) stay (changed the next day) | Saves, duel links and online play use the ids; only names, models, portraits and voices changed | [characters.md](characters.md) |
| 2026-12-25 | One voice at a time: heroes and the announcer share a turn, and kill lines are at least 8 seconds apart | Six talkers at once is noise, and round calls must stay clear | `apps/web/client/audio.ts` |
| 2026-12-25 | The round announcer speaks Bangla, in the news reader's voice. The English recordings moved to `archive/` | Old voices stay in the repository but out of the build | [characters.md](characters.md) |
| 2026-12-25 | Four characters go in with drawn faces; their photo-real ones follow in January | The picture limit resets about 2027-01-01, and swapping a face is one command | [characters.md](characters.md) |
| 2026-12-25 | Faces come from generated photos of people who do not exist. Real people's faces from newspapers are not used | The hand-shaped faces looked like cartoons. Being in a newspaper is not permission to be a game character | [characters.md](characters.md) |
| 2026-12-25 | The other five characters are built from one shared kit of functions, one script each. The news reader has a bun | Same cloth, skin and skeleton rules for everyone, so a fix reaches all five. The ready-made bob covered half her face | `tools/cast/kit.py`, [characters.md](characters.md) |
| 2026-12-25 | The game is called **টক্কর** (Tokkor in Latin letters), no longer Breachline. The web address, the GitHub repository and this folder keep the old name for now | A Bangla word for a clash, a head-to-head; "Breach" is also a Valorant character. Changing the address breaks links already shared | [design.html](design.html) |
| 2026-12-25 | Starting a match fills the screen; Esc always opens the pause menu, where quitting is one press (online it asks first). Every other match screen has a Quit button | In full screen Chrome gave the Esc key to the game and the game ignored it, so players were stuck | `apps/web/lib/fullscreen.ts`, `apps/web/e2e/leave.mjs` |
| 2026-12-25 | Skin, eyebrows, lashes and eyes come from the MakeHuman system assets pack | Photo-based and CC0, so free to use in a game; hand-made ones looked like plastic | [characters.md](characters.md) |
| 2026-12-25 | Characters look realistic, not toy-like; faces get a sarcastic expression but copy no known person | The first rider looked like a cartoon. A recognisable face needs that person's permission | [characters.md](characters.md) |
| 2026-12-25 | The six Mixamo heroes and the English announcer will be **switched off, not deleted**: kept for reference, left out of the build. **Not done yet**: it waits until all six new models are in the game | A game cannot run without heroes; the old ones are the reference for body and animation | [characters.md](characters.md) |
| 2026-12-25 | New heroes are **original Bangladeshi characters**. No real person's face, voice or viral line | They have not agreed to it, and words they never said would be put in their mouths; it also risks takedowns. Follows the rule already in the Bangladesh plan | [bangladesh-plan.md](bangladesh-plan.md) |
| 2026-12-25 | New heroes keep the old heroes' abilities and the Mixamo skeleton | Balance, bots and all animations keep working | [characters.md](characters.md) |
| 2026-12-25 | Character voices come from Google Gemini TTS, one request per character | The key is on the free tier: 10 requests a day per model | [characters.md](characters.md) |
| 2026-12-25 | Characters are built by scripts in an open Blender | You can watch and correct each part, and rebuild it any time | [characters.md](characters.md) |
| 2026-12-25 | Logo opening, and a home screen built around one Play button | — | commit `75ed9b0` |
| 2026-12-25 | The duel ends in a short taunt video with six voiced characters | A clip that friends send each other brings new players | [bangladesh-plan.md](bangladesh-plan.md) |
| 2026-12-24 | The "beat me" duel link comes first in the Bangladesh plan | — | [bangladesh-plan.md](bangladesh-plan.md) |
| 2026-12-24 | Dhaka maps rebuilt as hand-designed arenas with a generated Dhaka look; no real brands or photos | The first version had weak positions and did not look like Dhaka | [dhaka-maps.md](dhaka-maps.md) |
| 2026-11-14 | Online play is peer to peer; Vercel only serves files | Free to run | [netcode.md](netcode.md) |
| 2026-11-14 | Game files are kept on the player's device | No second download | commit `a3be575` |
| Start | 3v3, first to 5 rounds, 15-minute hard cap, a draw is possible | Short matches with friends | [../PLAN.md](../PLAN.md) |
| Start | Original names, maps, guns and abilities only | We copy kinds of mechanics, never another game's content | [requirements.md](requirements.md) |
| Start | Next.js and Three.js, not Unity | Unity was too much setup | [../PLAN.md](../PLAN.md) |
