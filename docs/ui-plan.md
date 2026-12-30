# UI plan: a professional look, and one tap to play

Written 28 December 2026. Approved and **in the game since 29 December 2026**, except the parts under [Not built yet](#not-built-yet).

| Page | What it holds |
|---|---|
| This one | The look, and the order of work |
| [result-page.md](result-page.md) | The end of a duel: every state |
| [language.md](language.md) | How Bangla and English work, and how to add a line |
| [ux-research.md](ux-research.md) | Who plays, what we found, the test with real players |
| [decisions.md](decisions.md) | What was decided, and why |

**See every screen at once:** `pnpm play`, then in a second terminal `TOUR_URL=http://localhost:3000 pnpm test:tour`, then open `tour/index.html`: a picture of each page and each moment of a match, and videos.

## What was wrong

Checked in the running game on 28 December at 1440×810 (PC), 844×390 (phone sideways) and 390×844 (upright).

| # | Problem | Where |
|---|---|---|
| 1 | **Three looks in one game.** Mint on dark navy (menu, match), purple rays with a yellow and teal frame (duel page), newspaper posters (result). The mint and navy could be any hero shooter; the posters could only be ours. | all pages |
| 2 | **Four taps and a form before the first shot on a phone.** Tap to start, Play, a page with hero, name, friend's name, place and enemies, Start, Tap to play. | `Intro`, `page.tsx`, `DuelInvite`, `Game` |
| 3 | **The best thing we have is hidden.** The street and the hero sit under a dark layer on the menu, and hero select is an empty black room. | `home.css`, `/select` |
| 4 | **The biggest words on the PC menu are "RANDOM MAP".** They say nothing to a new player. | `page.tsx` |
| 5 | **A round starts by saying the same thing four times on PC** (tag, sentence, banner, tip). On the phone the sentence and the banner cover the middle of the view. | `Objective`, `Hud` |
| 6 | **Things lie on top of each other on the phone:** the "Charge · Rakib" marker under the ability and jump buttons, "YOU" over "YOUR SPAWN" on the map. | `touch.css`, `Minimap` |
| 7 | **English and Bangla are mixed in one sentence**, with no way to choose. | all pages |
| 8 | **The two small buttons on the phone menu touch each other** ("3v3 against bots", "Play with friends"). | `phone.css` |
| 9 | **The end of a duel does not say who won what, what to do next, or that the video will be lost.** "Copy link" looks like the video's link. | `DuelResult`, see [result-page.md](result-page.md) |

## The new look, in five rules

The first try (painted signboards, yellow buttons, round letters) was turned down on 28 December: childish, and too far from the game. The interface must look as serious as the new guns and models, and stay out of their way.

1. **Neutral graphite, not navy.** Dark glass and thin lines. The colour on the screen comes from the street, the hero and the gun.
2. **One accent, cartridge brass,** and it only means "active" or "objective". The main button is warm white. Mint is gone, also from the logo. Team colours stay the player's own setting.
3. **Condensed letters in medium weights, normal sentences.** No wide-spaced capitals, no slanted or glossy buttons, corners of 2 px.
4. **Say each thing once.** In a match the compass, the match clock, the side tag, the words "health" and "armor", and the ability names are gone; bars and icons say it.
5. **Thumb buttons are thin rings,** so the street shows through. Fire is the one red control, because the first duel's help says "the red button".

Colours: graphite `#0c0d0f`, panel `#101214`, white `#f2f1ee`, grey `#9c9ea1`, brass `#d9ae5f`, warning `#e5604f`. Letters: the condensed font each device already has, and its own Bangla font. The newspaper posters keep their loud look: they are jokes to share, not interface.

## What is built

| Screen | New | Where |
|---|---|---|
| Menu | The headline is your neighbourhood; the three Dhaka places and the six heroes are picked right there; Play starts a duel at once. 3v3 has its own button, difficulty, mode and map behind it | `app/page.tsx` |
| A friend's challenge | Who, how many points, Play. Hero and name are filled in and sit under the button. Without a challenge the page is a small form | `components/DuelInvite.tsx` |
| Start screen | Skipped for someone who comes from a friend's link | `components/Intro.tsx` |
| End of a duel | Rows with the scores, one white button, the video kept by itself | `components/DuelResult.tsx` |
| Career | Your videos | `app/page.tsx` |
| Everything else (hero select, match, buy menu, pause, settings, scoreboard, end of a 3v3 match, party, help, 404) | The new colours and letters, thin rings for the thumbs, less said twice, Bangla. The order of things did not change | `app/look.css` |
| How to play | The rules and the thumbs in Bangla | `components/HowToPlayBn.tsx` |

`app/look.css` is loaded last and wins over the older style files. That was the safe way to change every screen at once while others were working in the same files. **It is a debt:** a rule it replaces is still sent to the player.

## Not built yet

In this order. Each is one pull request. Size: **S** a few files, **M** one screen with its tests, **L** many files.

1. **The picture in Messenger (S).** `app/duel/page.tsx`: it should carry the sender's score and hero. Today every link shows `/ui/duel.jpg`.
2. **The match (M).** One sentence with the goal, gone after 4 seconds (`Objective.tsx`, `Hud.tsx`); goal markers that keep clear of the thumb buttons and the minimap; a white crosshair for new players, nobody's own choice changes. The frame rate on the Poco M2 must not drop.
3. **Hero select, the end of a 3v3 match, the party (M).** The hero stands in the street, not in an empty room. `MatchSummary.tsx` and `PartyRoom.tsx` get the same rows and one white button as the end of a duel.
4. **The menu shows how big the download is** and how far it is, under Play (S).
5. **Move `look.css` into the style files it overrides (L),** screen by screen, deleting what it replaces. The `-fixes.css` files should be gone at the end. The tour's pictures must look the same before and after.

### For every step

- **Sizes:** 1920×1080, 1440×810, 844×390, 800×360, 640×360 sideways; 390×844, 360×800, 360×640 upright. The tour takes the pictures; look at them.
- **A real Android phone** before it ships, and once inside Messenger's own browser.
- Buttons at least 44 px. Keyboard works on a PC. Less movement for people who ask their device for it.
- The page that describes the change is updated in the same pull request, with a row in [decisions.md](decisions.md).

Not planned: a UI library, animated menus. The street and the heroes carry it.

## Getting it in front of people

The link is our advertisement, so steps 1 and 2 matter most: play, get a video, send it, a friend taps and is playing. No install, no login. More in [bangladesh-plan.md](bangladesh-plan.md).

- Count four things: link opened, first shot, match finished, link sent. Without them we cannot tell if any of this works.

## Not known yet

- Checked in Chrome with real touch input, not on a real phone. Android has other condensed letters than a Mac, so the text will look a little different there. One free font for every device (**Anek Bangla**) would fix it and is one more download.
- Bangla comes first for everyone. The player test in [ux-research.md](ux-research.md) should say whether that is right.
- **A native speaker must read the Bangla.**
