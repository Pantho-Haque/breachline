# Improvements, in order

The working list for making the game easier to start, easier to control and more reliable, phone first. Take the next open item, build it, test it, tick it. Started 26 December 2026.

## Why these

- Players shoot with one right thumb that also turns, zooms, jumps and crouches. The big phone shooters answer that with a choice of fire modes, a second fire button on the left, tilt aiming (gyroscope) and buttons you can move and resize. Before 26 December we had none of them.
- [CrazyGames](https://docs.crazygames.com/resources/getting-to-the-first-frame/) counts loading until real play starts and says: load what the first minute needs, fetch the rest behind it. [Facebook](https://developers.facebook.com/docs/games/build/instant-games/game-performance) asks for about 5 seconds. A first duel here took 22.
- New players stay when they learn by doing, not by reading ([PocketGamer.biz](https://www.pocketgamer.biz/pgc-digital-how-to-enhance-the-first-time-user-experience)).
- Mobile data here is slow and drops: a lost connection must not mean starting over.

## Round 1: control

- [x] Crouch with one tap (tap again or jump to stand)
- [x] Fire mode: your button, or automatic when the crosshair is on an enemy
- [x] A second fire button for the left hand
- [x] Tilt the phone to aim: off, while zoomed, always
- [x] Separate look speed while zoomed
- [x] Move, resize and fade every button
- [x] Vibration when you hit, kill and are hit

## Round 2: getting in

- [x] Download while the player chooses a hero, not after START
- [x] Learn by doing: short prompts in the first duel that go away when you have done them
- [x] Install as an app: own icon, no browser bars (the only full screen an iPhone has)

## Round 3: speed and reliability

- [x] Downloads survive a dropped or stalled connection
- [x] The screen never goes dark while loading or playing
- [x] Opens and plays without internet once downloaded

Measured on a computer acting as a phone, files already downloaded: START to ready went from 4.7 to 2.1 seconds, Try again to playing takes 1.5 seconds with one tap. The loading screen used to hold every match for at least 4 seconds to show two teams; a duel has none.

## Round 4: choice

- [x] Choose the place and how hard the enemies are, on the duel page
- [x] Your best score at each level, on the duel page and the result
- [x] Aim help: off, normal, strong
- [x] A pistol keeps shooting while the button is held (the help said so; it fired once)
- [x] One error in a frame no longer freezes the match

## Round 5: a smaller first visit

- [x] A phone downloads about 10 MB before it can play, not 16: the sky and the bump textures that light graphics never read are left out, and only the chosen place is waited for
- [x] (2 January 2027) It had grown again: the new heroes, and on a computer all three maps in both models. Now a computer waits for the chosen place only, in the model its graphics read; the others come behind the menu, and a place still missing shows its own bar (`mapFiles`, `gather` in `store.ts`)
- [x] The heroes' and guns' triangles are packed again (a later step of `convert.mjs` had unpacked them), and the phones' shine pictures are really half size

| A first visit | Before | Now |
|---|---|---|
| Files a computer waits for, unpacked | 59.7 MB | 36.8 MB |
| The same over the line | 38 MB | 29 MB |
| Files a phone waits for over the line | 13.5 MB | 11.7 MB |

- [x] A connection cut four times in the middle still finishes by itself

## Round 6: found by testing on a busy computer

- [x] Aim help no longer holds you on an enemy when you slowly turn away (a slow swipe turned 0.06, now 0.38). It still slows the turn, and still pulls when the thumb goes that way or rests
- [x] "Challenge a friend" waits until the game knows if there is a video. Tapped at once on a slow phone, it sent the poster
- [x] Quit works even at the very moment the match finishes loading (the tap was lost, so you had to press it again)

## Round 7: 3v3 on a phone

- [x] Against bots, from the phone menu: match, hero and shop each fit one screen
- [x] Buttons for the four abilities, the shop, and one that shows when you can plant, defuse or pick up. They can be moved like the rest
- [x] No keyboard names in the phone texts; when you are out, a tap watches the next teammate

Not known yet: how smoothly six heroes run on the Poco M2.

## Round 8: shots land where they look

Checked for every hero in ten poses and three directions, every 2 cm (against bots):

| | Before | Now |
|---|---|---|
| Hit area that was empty air (standing / running) | 37% / 40% | 0% |
| Visible body a bullet passed through | 15–45% | 1% at most |
| Furthest miss that still counted | 47 cm | 2 cm, the size of the ruler |
| Bullets stopped by nothing beside a rickshaw or stall (Mirpur) | 7.3% | 0.2% |

- [x] A shot is tested against the body as it is drawn, triangle by triangle, and starts where the camera is
- [x] On the Dhaka maps a bullet flies through a visible gap in a rickshaw or stall, and marks sit on the drawn surface
- [x] A bullet goes where the crosshair points; its kick then moves the view. The gap in the crosshair is the real spread
- [x] The struck part jerks along the shot, blood leaves the wound, and a body falls the way the bullet was going
- [x] Automatic fire waits for the real body, not a box around it
- [ ] Online the host has no screen, so it uses one average body per pose: about 15–20% air and 13–22% missed (it was a fixed box)
- [ ] The backpack of the Delivery Bhai counts as body, so he is a little wider than the others

## Round 9: a living Mirpur 10

- [x] Buses, CNGs and rickshaws drive on a street behind each spawn, seen through railings that used to be a blank wall
- [x] A metro train each way stops at the station; crows sit on the fence and fly off when someone shoots near them
- [x] Wires, paper flags and rickshaw tinsel move in the wind
- [x] A very quiet street hum with a rare horn or bell. It stops while another player can be heard walking
- [x] Cost: 3 more draws, under half a millisecond of a frame with the processor slowed 6 times
- [x] People: walking round the footbridges and on the far pavements, and on 80-odd balconies. They duck at a shot, then lean out to watch, and cheer a kill
- [x] Longer, more frequent trains: six cars, and nearly always one in sight of each spawn
- [x] Washing on the balconies moves in the wind
- [x] The same for Gulshan 2 (lifts, a tower crane) and Uttara (airliners, a walked footbridge)

## Round 10: six real people

- [x] Every hero holds every gun: stock in the shoulder, both hands closed on that gun's own grips. The left hand used to float open beside the barrel
- [x] Arms have elbows and a person's proportions. They used to curve like a hose
- [x] The menu heroes hold the gun with both hands, as in a match
- [x] Pistols are held properly in both hands: the left hand used to stand open beside the grip
- [x] The guard's beard no longer sparkles, and his shirt pockets lie on the shirt
- [x] The gun follows where the enemy looks, up and down, and comes down on a run
- [x] Six different bodies and heights, each with their own way of standing. They used to be one body in six costumes
- [x] Nobody steps or breathes in time with the others
- [x] Shirts and jackets no longer split at the back in a jump
- [x] The enemy highlight is a fine line round the silhouette. It used to paint whole heads, caps and the end of a saree red
- [x] Heroes, files and bots carry their real names. Old saves and duel links still open

## The duel's result page and the party (27 December 2026)

- [x] One main action, the score with where the points came from, and the party beside it. A smaller screen has two tabs: Dare a friend, Play live
- [x] The video's controls sit under it, not over its words
- [x] The game's own characters in the video and in the list of who teases
- [x] Open a party, send the link, watch seats fill, pick sides and a map, get ready and start, all on that page
- [x] Hero select held upright on a phone asks to turn it

## Party problems found on the live site (27 December 2026)

Found by playing full matches on tokkor.vercel.app with four browsers on one computer. Fixed the same day; still to be deployed and tried on the live site.

- [x] The first load was slow (14 to 93 seconds). The match page's code and the game files now load from the lobby on, in that order. First visit, everyone locking in at once: 15 seconds at 10 Mbps, 31 at 4 Mbps; time spent in the lobby and hero select comes off that
- [x] The match waits for everyone to load, up to a minute, and says who it waits for. You can walk and buy meanwhile
- [x] A reload or a broken connection gives you your seat back, in the lobby, hero select or the match; a bot plays until then. A reload takes about 5 seconds, a broken connection about 1 once the internet is back
- [x] "The host left" only when the host really left; otherwise "Connection lost"
- [x] "Back to the party" works even if the internet is down at that moment
- [ ] A slow line made the ping climb to 5–50 seconds and then cut the player off (seen over a VPN). The host now holds updates back (`NET.inFlight`). Still to do: repeat the match over the VPN
- [x] Phones can join and host
- [x] A party link shows a picture (`ui/party.jpg`, made by `tools/duel-card.mjs`)
- [x] The code box on the menu shows all six letters
- [x] A wrong code fails after 14 seconds, not 25, and one with a 0, O, 1 or I at once

Still so: if the host reloads or closes the game, the match is over for everyone. Not tried: friends in different homes, mobile data, a real phone (see Next).

## Calmer colours on every map (27 December 2026)

The buildings, signs, goods and skies looked like a toy. All of them now go through one grade (`client/sober.ts`, see
[dhaka-maps.md](dhaka-maps.md)); players, guns and the A/B marks keep their full colour. Checked with pictures of all six
maps, with players in them, on normal and low graphics; still 60 fps on this computer.

## The Dhaka maps, detailed (2 January 2027)

- [x] Warm sun and blue sky; real shops, windows, vehicles and trees; worn ground with puddles; the station's entrances and signs; a face for each site; street life
- [x] Nothing to walk through, nothing invisible, in both models (`audit.mjs`)
- [ ] The owner plays it and says what to change
- [x] The same for Gulshan 2 (bank plaza, kitchen market, the water lily over the circle) and Uttara (mosque forecourt, bus terminal)
- [x] All the Bangla read again and rewritten where it was stiff; Resume no longer says “start again” ([language.md](language.md))
- [ ] Record the announcer's line for a defused Charge again: the voice still says the old words, চার্জ নিষ্ক্রিয় হয়েছে
- [ ] Try it on a real phone and on a computer weaker than this one

## Next

- [ ] Two rare habits of bots, older than this round: two defenders standing in each other at a Charge in a corner (1 in about 100 matches), and two bots 40 m apart that wait behind cover and never shoot

- [ ] Try all of the above on the real phone: tilt (direction and speed), vibration, automatic fire, installing, no internet, and 3v3 (speed above all)
- [ ] Time the first visit on a real slow mobile connection.
- [x] Playing live with friends on a phone
- [ ] Two real phones on two mobile networks in one party; a TURN key if they can't reach each other ([netcode.md](netcode.md))
- [ ] Bluetooth controllers

## Waiting for a decision

- Should duels count in Career? Today they do not, so a phone always shows 0.
