# Phone test, 25 December 2026

Played on a real phone: **Poco M2** (Helio G80, 6 GB, Android 11, Chrome), joined by cable. Every tap, slide and shot went in as a touch on the screen. The whole test ran twice: before the fixes and after them.

## Result

| What | Before | After |
|---|---|---|
| Speed in a duel | 18 to 29 frames a second | **43**, also while it films your kills |
| Opening | Only on the menu, not on a duel link | One tap on any page: logo, full screen, sideways, split, page. About 2 seconds |
| Full screen | Only inside a match | Every page. If you leave it, the next tap brings it back |
| Seeing enemies | Hard past about 15 m | A red glow, clear at 40 m on all three maps |
| Old hero pictures | Could stay on a phone for a week or more | Replaced at once: a picture's address changes when the picture does |
| Pages with text or buttons too small | Several | None, upright or sideways |
| Pages that broke on a phone | Hero select (3v3) cut off; party page of no use | They say "3v3 needs a computer" and offer a duel |

![The opening](phone-shots/opening.jpg)
![Enemies at 25 m, before and after](phone-shots/enemies.jpg)

## What was wrong, and the fix

**How it works**

1. **Slow.** The blur behind the health, ammo and map boxes cost a third of the speed. Removed on phones; the picture is also drawn a little less sharp (1.5× instead of 2×).
2. **Old faces.** Files were stored on the phone under a name that never changed. The picture on shared duel links also showed an old hero, and was made again.
3. **No hero choice.** A phone player could not pick a character. All six are now on the duel page.
4. **How to Play taught keyboard keys.** Phones now get a guide for thumbs.
5. **Kill list colours.** In a duel, some enemies had the friendly blue. Now everyone but you is red.
6. **3v3 links** opened pages a phone cannot use.

**How it looks**

1. **Fonts.** Android had no display font and fell back to a plain one. It now uses the phone's own condensed font.
2. **Buttons.** Flat and different on every page; some under 40 px. One raised style now, all 40 px or more.
3. **Text.** Some labels were 9.6 to 11.9 px. All are 12 px or more.
4. **Pause, settings and help** were laid out again for a sideways screen.

![Pages, before and after](phone-shots/pages.jpg)
![The game now](phone-shots/game.jpg)

## Played again after the fixes

| Check | Result |
|---|---|
| Menu, opening, hero choice, Start | Works, full screen and sideways all the way |
| Duel by thumb: walk, aim, shoot, jump, reload | Works. 3 kills, 3 deaths, 275 points in one game |
| Pause | Clock stops. Settings, How to Play and Resume work |
| Result, taunt video, Try again, Quit | Work |
| Career, Settings, How to Play, browser Back | Work, still full screen |
| Every page scrolled to the end, upright and sideways | Nothing cut off or too small |
| My shots and their sounds | 31 shots, 31 sounds |
| Sounds that come from a place (steps, shots) | 320 checked, 0 on the wrong side |
| Loudness | Peak 0.44 of 1, no distortion |
| Errors | None |

Automatic tests on the computer: unit 866 passed (4 skipped as always), full browser suite 48 of 48, duel suite 9 of 9, leaving and quitting 10 of 10, parties 8 of 8.

## Open

- **Career stays at 0 on a phone.** Duels are left out of Career on purpose, but a phone can only play duels. The page now says so. Counting them is a decision about the game.
- **iPhone** does not let a web page fill the screen or turn it. The opening plays, the browser's bars stay. Not tested on a real iPhone.
- **Not checked by a person:** how the sounds are by ear on the phone's speaker, and how the buttons feel under a thumb.
- **Not tested:** links opened inside Facebook or TikTok, and phones weaker than this one.
- The new faces planned for January will change the pictures. Run `tools/duel-card.mjs` again after that.
