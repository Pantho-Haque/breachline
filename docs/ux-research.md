# Who plays, and what the interface owes them

Research of 28 December 2026 for the new interface ([ui-plan.md](ui-plan.md)). **Try the result:** `pnpm dev`, then `http://localhost:3200/dev/ui`. A friend's challenge: `http://localhost:3200/dev/ui/duel?m=mirpur&s=9&d=easy&n=Rafi&h=mama&p=1225`.

**This is desk research and measurements of our own game. No player was interviewed.** What only players can answer is at the end, with a test for it.

How sure: **A** read at the source, or measured by us. **B** seen only in a search summary or a second-hand page. **C** our judgement.

## What we found

| # | Finding | Sure | What it means for the screen |
|---|---|---|---|
| 1 | The most common phone screen in Bangladesh is 360×800 (16.9%); the next five are 360 to 412 wide ([StatCounter](https://gs.statcounter.com/screen-resolution-stats/mobile/bangladesh), Nov 2026). | A | Design at 800×360 sideways and 360×800 upright first. PC second. |
| 2 | Android 11 and 12 are still about a fifth of phones ([StatCounter](https://gs.statcounter.com/android-version-market-share/mobile-tablet/bangladesh)). Free Fire is reported to win over PUBG where phones are cheap ([digitalinasia](https://digitalinasia.com/what-asia-actually-plays-gaming-tracker/)). | A / B | No blur or heavy effects in a match. The Poco M2 stays the test phone. |
| 3 | Bangladesh's free top chart on Google Play today: Ludo King is 1st, Free Fire 3rd, and five of the first ten are "Sheru Bhai" or "Sapua Bhai" life simulators, about a familiar local character ([Google Play, Bangladesh](https://play.google.com/store/games?hl=bn&gl=BD&device=phone), 28 Dec 2026). | A | Local people and places are wanted. Our heroes and neighbourhoods lead the menu, by their Bangla names. |
| 4 | Free Fire and PUBG Mobile both describe themselves to Bangladesh in Bangla letters, with the English gaming words spelled in Bangla (ড্যামেজ, স্কোয়াড) ([Free Fire](https://play.google.com/store/apps/details?id=com.dts.freefireth&hl=bn&gl=BD), [PUBG Mobile](https://play.google.com/store/apps/details?id=com.tencent.ig&hl=bn&gl=BD)). Free Fire writes numbers as 0-9; PUBG mixes 0-9 and ০-৯. | A | Write the same way: রিলোড, হেডশট, ম্যাচ. Not textbook Bangla. |
| 5 | People write in all three: of 558,827 comments on Bangladeshi YouTube channels, 33.5% were English, 32.0% Bangla letters, 24.2% Bangla in English letters ([study](https://arxiv.org/pdf/2611.31176)). No study says which language they want a **game** in. | B | Bangla first, and an English switch that is always visible, never buried in settings. |
| 6 | Friends are a main reason to play: peer pressure and belonging, from 28 young Free Fire players in Rajshahi over 1.5 years ([study](https://www.tandfonline.com/doi/full/10.1080/02673843.2026.2683711), abstract only); friendship and relief from stress, from 25 students in Khulna ([study](https://www.researchgate.net/publication/397251906_Factors_Contributing_to_Online_Gaming_Attraction_A_Study_of_Khulna_University_Students)). | B | The friend's name and score are the biggest thing on a challenge. "With friends" is one tap from the menu. |
| 7 | In a survey of 989 university students who play, 51.3% play to relieve stress ([Scientific Data](https://pmc.ncbi.nlm.nih.gov/articles/PMC12706032/)). They are volunteers around 23 years old, not all our players. | A | Short rounds, no nagging, no forms before playing. |
| 8 | Players of these games know a stick on the left and fire on the right, a second fire button for a third finger, and moving buttons around ([Sportskeeda](https://www.sportskeeda.com/free-fire/best-hud-settings-free-fire-beginner-s-guide)). Beginners are told to use bigger buttons. | B | Keep that layout. Offer "2 fingers / 3 fingers" and "normal / large buttons" as two plain choices. |
| 9 | Median mobile download is 38.7 Mbps ([DataReportal](https://datareportal.com/reports/digital-2027-bangladesh)), so half of connections are slower. Web game sites aim for under 5 seconds of loading ([Poki](https://poki.com/blog/building-web-browser-games-2026)). | A / B | Say how big the download is and how far it is, before Play. |
| 10 | Bold and italic are not traditional emphasis in Bangla, joined letters must not be split, and devices have different fonts ([W3C](https://www.w3.org/TR/2026/DNOTE-beng-lreq-20260315/)). | B | No letter spacing on Bangla, taller lines, medium weights. |

## Our game against that

Measured on the shipping game, 28 December 2026.

| What | Today | In the prototype |
|---|---|---|
| Friend's link at 360×640 (a small phone inside a chat app's browser): the button | bottom edge at 656 px of 640, **cut off** | 391 to 451 px, always whole |
| Words on that page | 36 English, 6 Bangla | one language, your choice |
| Menu on a phone, words | 33 English, 2 Bangla | one language, your choice |
| Taps from a fresh page to playing, from the menu | 4 and a form | 3, no form |
| Taps from a friend's link | 3, plus scrolling on small phones | 3, no scrolling |
| First download | 10.6 MB, starts by itself on the menu without a word | the same files, with size and progress under Play |
| The left fire button at 800×360 | lies on the minimap | clear of it |
| "Try again" after a duel at 800×360 (with the new look) | below the edge of the screen | on the screen |

On a simulated 5 Mbps connection the challenge page was ready to play after 17 seconds. The files are the wait, so the page must be worth reading in that time.

One mistake of our own: the first version of the new look made the fire button white, while the first-duel help says "press the **red** button". It is red again, and the only red control.

## What we decided

1. **The headline is your neighbourhood** (মিরপুরে লড়াই), and Mirpur, Gulshan and Uttara are the first choice on the menu. No other shooter can say that.
2. **One main button per screen.** Play starts a duel at once with the hero and name you had last time.
3. **A challenge says who, how much, and Play**, in that order. Hero and name are filled in already and sit under the button.
4. **Bangla first, with a visible switch.** Informal "তুমি", known gaming words, 0-9 digits, one language at a time.
5. **Dhaka first in 3v3 too.** It used to pick any map, often one with no link to Dhaka.
6. **Two choices for thumbs** instead of a page of sliders; the sliders stay below for those who want them.

Left out of the prototype on purpose: naming an enemy after a friend. It is a good joke, but it was a form field before the first game. It could come back later.

## What this cannot tell us

- Whether players **want** Bangla in a shooter, and whether ours sounds right. The Bangla here was written by Claude: **a native speaker must read every line.**
- Whether "তুমি" is right. Free Fire says "আপনি".
- How it feels in the hand. It was tested in Chrome at phone sizes with simulated fingers, not on a phone, and not inside Facebook's or Messenger's browser.
- What people pay for data. We found no good source.

**Test with 5 to 8 people** who play Free Fire or PUBG, on their own phones, 15 minutes each, before building it for real. Say nothing while they try.

| Ask them to | Watch for | Good enough |
|---|---|---|
| Open a friend's link sent in Messenger, and play | Do they find Play? How long to the first shot? | 4 of 5 shoot without help |
| Say what the page wants from them | Do they understand it is a challenge from Rafi? | 4 of 5 |
| Use the menu in Bangla, then in English | Which do they leave it on? Which words make them stop or laugh? | Write down every word |
| Play one duel | Do they look for a button in the wrong place? | Note each one |
| Send it to a friend | Would they really? To whom, in which app? | 2 of 5 do it unasked |

With minors, ask a parent first, and record no names or faces.

## Next in the match itself

The preview cannot fix these without changing the game: goal markers slide under the thumb buttons; ability and gun names are still English; "How to play" and most of the party page are English. (After losing to a friend, "Try again" is now the main button: [result-page.md](result-page.md).)
