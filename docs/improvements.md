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

## Next

- [ ] Try all of the above on the real phone: tilt (direction and speed), vibration, automatic fire, installing, no internet, and 3v3 (speed above all)
- [ ] Time the first visit on a real slow mobile connection. The six heroes are now half of the download (4.4 MB)
- [ ] Playing live with friends on a phone (the party page still asks for a computer)
- [ ] Bluetooth controllers

## Waiting for a decision

- Should duels count in Career? Today they do not, so a phone always shows 0.
