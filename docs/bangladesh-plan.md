# Breachline in Bangladesh: the plan

Written 24 December 2026. Facts have a source at the end; anything marked *(guess)* is a judgement to test.

## The idea in one line

**খোঁচা ("the poke"): beat your friend, and the game makes a short, funny video of it with a Bangla taunt. They get the
video and a link to take revenge.**

Changed 25 December 2026. The first idea was a rickshaw-art cinema poster. It is built, but nothing we found shows that
young people here share pictures like that. A first version is **built, but not yet tried on a real phone or on real players**.

## What the research says

| Finding | What it means for us |
|---|---|
| **Baper Rasta**, a 3D Dhaka browser game built by one engineer, reports 1.1M players and 15.2M runs from its late-October launch to 15 December 2026 [1]. Press coverage credits familiar Dhaka annoyances and Bangla jokes, and reports people livestreaming it [2][3]. Neither article mentions people sharing pictures from it. | A browser game set in Dhaka can spread here without an ad budget. Copy the reasons, not the game. |
| "রাগ করলা?", two words from a street video, began spreading on 17 May 2026. It filled captions, comments and chats, and by 21 May was on a FIFA World Cup post [13]. | A short, cheeky line that people can repeat travels faster than a picture. |
| Cheap, chaotic games played with friends sold in the millions. One analysis credits voice chat, funny failure and clips, and says Content Warning, a game about filming your friends, "spread through viral clips" [14]. Worldwide, not Bangladesh. | Make losing funny, and make the clip for the player. |
| The same analysis puts players still there after 30 days at about 3% for these games [14]. | Clips bring people in. They do not keep them. |
| TikTok reaches 68.3M adults, Facebook 64.1M, YouTube 54.3M. Median age is 26.3 [4]. | The game must make things worth posting, and links will mostly be opened from social apps. |
| About 41% of web page views were on mobile in November 2026, and around 51% in June [5]. The popular shooters here, Free Fire and PUBG Mobile, are phone games. | Breachline turned phones away until the duel got touch controls. Full 3v3 still needs a computer. |
| Universities already run Valorant and esports events [6][7][8]. | There is a ready PC audience that needs no teaching. |
| A court ordered PUBG and Free Fire blocked in 2021 as harmful [9]. | Stay low on gore, short, with no gambling and no politics. |
| Rickshaw painting is on UNESCO's heritage list (2023) [10], and film stars are one of its classic subjects [11]. | The poster style is local, proud and instantly recognised. I found no proof it is a current youth trend, so test it. |

Baper Rasta was also criticised for a mob-beating scene and for picking on poor drivers. We make fun of the *players*, never
of poor people, a religion, a district or a political side. We also don't copy its newspaper card.

## What we build, in order

### 1. The "beat me" link (first): built
- A 75-second duel against bots on a Dhaka map. At the end: score, poster, **"বন্ধুকে চ্যালেঞ্জ করো"**.
- The link holds the map, hero, bot setup and score to beat. Your friend plays the same setup whenever they like.
- Why first: a new multiplayer game is empty. This is playing *against friends* without both being online, and needs no server.
- After a duel, one button opens a live party with the same friend.
- Limit: a score inside a link can be faked. Fine between friends, not for prizes.

### 2. The খোঁচা video: first version built, replaces the poster
- **What it is:** 9 to 14 seconds, upright, for TikTok, Reels and Messenger. Your best kill, big Bangla words, a taunt,
  then "শোধ নিবি?" (want revenge?) with your score.
- **It is about a friend:** type a friend's name before the duel and one bot wears it. In a live party it is the real friend.
- **The taunt:** six characters, each with a voice, look and sounds of their own: a cricket commentator, a bus helper, Ammu, the tea-stall mama, a news reader and a delivery rider. They talk before the kill, at it, over the slow replay, and end on the dare. The voices are synthetic; no real person or viral clip is copied. For example:
  "পরের বার হেলমেট পরে আসবেন, ভাই" (wear a helmet next time), "নেট স্লো ছিল, না?" (net was slow, right?).
- **The loser gets a turn:** their revenge video answers yours. That back-and-forth is what should spread *(guess)*.
- **The poster** stays as the picture under a link and as the fallback where video cannot be made.
- **Measured on a Mac:** filming made no difference to the frame rate, even with the processor slowed six times (54 fps both
  ways). The file is MP4, 4–6 MB. A Mac does not show what a cheap phone's graphics or memory will do.
- **Try it on a phone:** open `/duel?test=1` on an https address, play, and read the TEST line on the result screen. Do it in
  Chrome, then from inside Facebook and TikTok, whose browsers may block saving or sharing.
- **Rules:** no viral lines or voices from real people without permission. No insults about religion, district, looks or money.
- **Later, if clips work:** hear nearby players' voices in friend matches. It needs microphone permission, a mute button and
  the relay in step 5.

### 3. Phones: touch controls built for the duel, not yet tried on real phones
- Touch controls: left thumb moves, right thumb aims, big fire button, light aim help. Landscape only.
- Start with the duel only, on a light graphics setting. Full 3v3 on phones comes after the duel runs well.
- Test on real Tecno, Infinix, Xiaomi and Samsung budget phones, inside the Facebook and TikTok browsers.
- Phone and mouse players do not meet in ranked-style matches: the mouse always wins.

### 4. Bangla
- Bangla as the first language, English one tap away.
- An announcer with a voice people know: the tea-stall মামা ("আরে মামা, কী দিলা!"). Record a real voice actor.

### 5. Parties that connect on mobile data
- Players connect directly to each other, and some networks block that. Industry estimates put it at 15–25% of connections,
  more on mobile data [12]. A paid relay (TURN) fixes most of it.
- Needs an account and a monthly budget, so this is your decision. Do it before any public launch.

### 6. পাড়া বনাম পাড়া (Para against para)
- Pick your para, district or university. Wins fill a weekly table, and the winner is painted on the Home screen poster.
- Needs a small server, and matches checked by it, because today the host's own computer decides the result.
- Build only if steps 1–3 show that people come back.

## Calendar

| When | What | Go on only if |
|---|---|---|
| Now to 31 Jan | Duel link, first phone version, খোঁচা video | The duel is playable on a budget phone |
| Early Feb, before Ramadan (about 8–9 Feb) | 30–50 real people: friends plus one university club | People share without being asked |
| Ramadan | Fix what they hit, Bangla voice, relay. Evening matches after iftar and Tarabi | Friends can join on mobile data |
| Eid, about 9–11 Mar | Public launch: "ঈদে বন্ধুকে হারাও" | |
| 14 Apr, Pohela Boishakh | A paint-colour mode: rounds end in colour, no blood | People are still playing after Eid |
| After Boishakh | University cup, then para table | |

## Finding the players

1. **One university club first.** Offer a free small cup. One room of friends playing teaches more than a thousand visits.
2. **Post the making of it.** "I built Mirpur 10 in a browser game" is the kind of story that worked for Baper Rasta.
3. **Small creators before big ones.** Send each a duel link with their own score, so their viewers can try to beat them.
4. **A Facebook group and a fixed hour**, such as every Thursday and Friday at 9 pm, so the lobby is never empty.

## How we know it works

Count these without collecting personal data. The target numbers are *(guesses)*; reset them after the playtest.

| Measure | Healthy | Stop and rethink |
|---|---|---|
| Visitors who finish one duel | 50% | under 25% |
| Players who share a link or video | 15% | under 5% |
| New players each sharer brings | 1 or more | under 0.3 |
| Players back the next day | 20% | under 8% |

## What to remove

**Already removed (nothing a player sees):** four retired map tools, the old map-search pictures, about 60 lines of unused
styles and two unused functions.

**Suggested, waiting for your yes:**
- **Hide Driftyard and Saltworks from the map list.** Three Dhaka maps are the reason to come; five choices weaken that.
  Kiln stays, because training uses it.
- **Show new players one button, not four modes.** Standard, Practice and Deathmatch move under "More" until the first
  match is done.

**Keep:** the six heroes, training, parties and mastery. They give people a reason to stay after the joke is old.

## Biggest risks

- **Phones may be too slow or too awkward** for a shooter in a browser. Step 3 is where we find out, before spending on launch.
- **The joke wears out.** The video brings people in; only good matches with friends keep them.
- **The host leaving ends the match.** Acceptable for friends, not for a cup. A cup needs a steady host computer.

## Sources

1. https://baperrasta.com/about (the game's own numbers)
2. https://www.prothomalo.com/bangladesh/1yd1v4j56e
3. https://banglastream.net/feature/highlights/bs22fqr2vw51
4. https://datareportal.com/reports/digital-2027-bangladesh
5. https://gs.statcounter.com/platform-market-share/desktop-mobile/bangladesh
6. East West University clubs, inter-university Valorant championship: https://clubs.ewubd.edu
7. The Daily Star, YUNet university esports summit (story 4060731): https://www.thedailystar.net
8. AIUB, BUTEX Mecha Mayhem: https://www.aiub.edu
9. https://www.tbsnews.net/bangladesh/pubg-remain-banned-bangladesh-hc-406738 (how far it is enforced today is unclear)
10. https://ich.unesco.org/en/RL/rickshaws-and-rickshaw-painting-in-dhaka-01589
11. https://www.arabnews.com/node/2472746
12. https://www.forasoft.com (a vendor's estimate, not measured on Bangladeshi networks)
13. https://www.sottonews.com/article/15817
14. https://appmagic.rocks/blog/friendslop-steam-games-2025

Ramadan and Eid dates depend on the moon: https://en.prothomalo.com/bangladesh/134qyzz16q
