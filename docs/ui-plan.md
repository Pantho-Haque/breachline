# UI plan: a professional look, and one tap to play

Written 28 December 2026. Status: **prototype ready, waiting for the owner's approval.** Players still see the old look. This is the whole plan: what is wrong, the look, what the prototype already shows, and the steps to build it for real.

| Page | What it holds |
|---|---|
| This one | The look, and the order of work |
| [result-page.md](result-page.md) | The end of a duel: every state, and how to build it |
| [ux-research.md](ux-research.md) | Who plays, what we found, the test with real players |
| [decisions.md](decisions.md) | What was decided, and why |

**Try it on the real game:** run `pnpm dev` and open `http://localhost:3200/dev/ui`. It turns the new look on and opens the menu; every screen after that is the real game with the new look, with whatever guns and models are in the project that day. Reload the page to get the old look back.

Everything is in [`apps/web/app/dev/ui`](../apps/web/app/dev/ui): the look (`ui-next.css`), a new menu (`page.dev.tsx`), a new challenge page (`duel/page.dev.tsx`), the end of a duel (`result.tsx`, with `clips.ts` for the kept videos), and the Bangla lines (`bn.ts`) that `layer.ts` puts over the running game. Development only: none of it is in a production build.

## What is wrong today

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

## What the prototype already shows

| Screen | New | Done in the prototype |
|---|---|---|
| Menu | The headline is your neighbourhood; the three Dhaka places and the six heroes are picked right there; Play starts a duel at once | yes, all sizes |
| A friend's challenge | Who, how many points, Play. Hero and name are filled in and sit under the button | yes, all sizes |
| Match | New colours, thin rings for the thumbs, less said twice, Bangla | the look only; the order of things is still the old one |
| End of a duel | Rows with the scores, one white button, the video kept by itself | yes, all sizes |
| Career | Your videos | yes |
| Settings | "2 fingers / 3 fingers", "normal / large buttons" | yes |
| Hero select, end of a 3v3 match, party | New colours and Bangla only | look only |

## Steps

Nothing starts before the owner says yes. Each step is one pull request and can ship alone. The order puts first what most people see and what brings the next player.

Size: **S** a few files, **M** one screen with its tests, **L** many files.

### 1. The end of a duel (M)

All of it is in [result-page.md](result-page.md#building-it-for-real): nine steps, the files, the tests, and when it is done. First, because this is where videos are lost today and where the next player is invited. Until step 3 it brings its own colours with it.

### 2. A friend's challenge (S)

- `components/DuelInvite.tsx`: take over `dev/ui/duel/page.dev.tsx`. Two pages in one file today; keep the form only for people who come without a challenge.
- `app/duel/page.tsx`: the picture shown in Messenger carries **the sender's score and hero**. Today every link shows `/ui/duel.jpg`.
- `components/Intro.tsx`: skip the start screen for someone who comes from a link.
- Old links must keep working. The name in the link is somebody else's text: keep `lib/duel.ts` cleaning it.
- **Done when** a link leads to the first shot in 2 taps, the button is on the screen at 360×640, and `pnpm test:duel` passes.

### 3. The look (L)

- Put the colours and letters of `ui-next.css` where all pages get their values now (the `:root` block), then go screen by screen: `panels.css`, `home.css`, `phone.css`, `buy.css`, `touch.css`, `party.css`, the rest.
- For each screen, delete what the new rules replace. The two `-fixes.css` files should be gone at the end.
- Minimap, markers and damage numbers are drawn in code: change their colours there.
- **Done when** a screen looks the same with and without `/dev/ui`, at every size in the list below. Then its part of `ui-next.css` goes.

### 4. The menu (M)

- `app/page.tsx`: take over `dev/ui/page.dev.tsx`. Same saved hero, name and place as now (`lib/storage.ts`); no new kind of save.
- 3v3 starts on a Dhaka map unless the player picks another.
- Show how big the download is and how far it is, under Play.
- **Done when** nothing is cut off from 640×360 to 1920×1080, Play starts a duel in one tap, and `pnpm test:e2e` passes.

### 5. Bangla and English (L)

- One file with every line in both languages, and one small function that returns the right one. No library. `bn.ts` is the first draft of the Bangla.
- Move the words out of the components into it, page by page. Abilities, guns and "How to play" are the biggest part and have no Bangla yet.
- Tests that look for English words set the language to English first.
- Delete `layer.ts` and `bn.ts`.
- **A native speaker reads every line before it ships.**
- **Done when** no screen mixes the two, in either language.

### 6. The match (M)

- One sentence with the goal, gone after 4 seconds (`Objective.tsx`, `Hud.tsx`).
- Goal markers keep clear of the thumb buttons and the minimap.
- White crosshair for new players; nobody's own choice changes.
- **Done when** nothing overlaps at 800×360 and the frame rate on the Poco M2 is not lower than before.

### 7. Hero select, the end of a 3v3 match, the party (M)

- Hero select: the hero stands in the street, not in an empty room.
- `MatchSummary.tsx` and `PartyRoom.tsx`: the same rows and the same one white button as the end of a duel.
- **Done when** the three share those rows in one component, and `pnpm test:online` passes.

### 8. Clean up (S)

Delete `app/dev/ui`, and correct the pages that speak of it.

### For every step

- **Sizes:** 1920×1080, 1440×810, 844×390, 800×360, 640×360 sideways; 390×844, 360×800, 360×640 upright. Look at real pictures of each.
- **A real Android phone** before it ships, and once inside Messenger's own browser.
- Buttons at least 44 px. Keyboard works on a PC. Less movement for people who ask their device for it.
- The page that describes the change is updated in the same pull request, with a row in [decisions.md](decisions.md).

Best time for the test with 5 to 8 players ([ux-research.md](ux-research.md)): **before step 3.** They can use the prototype.

Not planned: a UI library, animated menus. The street and the heroes carry it.

## Getting it in front of people

The link is our advertisement, so steps 1 and 2 matter most: play, get a video, send it, a friend taps and is playing. No install, no login. More in [bangladesh-plan.md](bangladesh-plan.md).

- The picture Messenger shows should carry **the sender's score and hero**. Today every link shows the same picture (`/ui/duel.jpg`).
- Count four things: link opened, first shot, match finished, link sent. Without them we cannot tell if any of this works.

## What the preview cannot show

- Inside the match only the look and the words change. The order of things there is still the old one (step 6). A line can flash in English for a moment before the Bangla replaces it.
- The crosshair keeps the player's own colour (mint unless changed). White would suit the new look as the default.
- Checked in Chrome at 1440×810, 844×390, 800×360, 640×360, 390×844, 360×800 and 360×640, with real touch input, not yet on a real phone. Android has other condensed letters than a Mac, so the text will look a little different there.

## To decide

1. The end of a duel, then the whole look: yes, or what should change?
2. Add one font for every device: **Anek Bangla** (free licence, condensed, Bangla and Latin in one family)? It makes Android look like the Mac. It is one more download for the player.
3. Bangla first for everyone (the preview does this), or follow the phone's language? The player test in [ux-research.md](ux-research.md) should answer it.
4. Which steps next, and does the order fit? Step 1 can start as soon as you say yes.
