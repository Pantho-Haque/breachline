# The end of a duel

Written 28 December 2026. Approved and **in the game since 29 December 2026.**

**See it:** `pnpm dev`, open `http://localhost:3200`, press খেলো and play one duel (75 seconds). To see it against a friend's score, start from `http://localhost:3200/duel?m=mirpur&s=9&d=easy&n=Rafi&h=mama&p=1225`. Get at least one kill: no kill, no video.

Every state as a picture, and the video playing: `pnpm test:tour`, then open `tour/index.html`. The rest of the interface: [ui-plan.md](ui-plan.md).

| Won, video being made | Won, saved and copied |
|---|---|
| ![](ui-shots/result-won-making.jpg) | ![](ui-shots/result-won-saved.jpg) |

| Leaving too early | Lost, phone upright | Alone, on a PC |
|---|---|---|
| ![](ui-shots/result-leaving.jpg) | ![](ui-shots/result-lost-upright.jpg) | ![](ui-shots/result-solo-pc.jpg) |

## What was wrong, and what answers it

The owner named these on 28 December. The rule for every answer: **the screen shows it; no sentence explains it.**

| Problem | Answer |
|---|---|
| Who scored what? | Two rows like a leaderboard: face, name, score, and a bar for the size of the score. The winner is on top, in brass. Your row says তুমি. The headline says জিতেছ! or হেরে গেছ, with the difference |
| What do I do next? | One white button. After a loss: আবার চেষ্টা. After a win, or alone: send it to the friend, by name |
| "Copy link" looks like the video's link | The two are apart. The video's own buttons (sound, সেভ) sit right under the video. The game link is its own row, with a gamepad, শুধু খেলার লিংক, and the address itself. The send button shows ▶ + gamepad, because it sends both |
| The video is lost if I don't save it | Every finished video is kept on the device by itself: a tick and রেকর্ডে রাখা হলো. The last six are in রেকর্ড, under তোমার ভিডিও. The সেভ button puts it on the phone, and its arrow turns into a tick |
| Waiting while the video is made | The character already stands in the frame, under a dial that counts the seconds. The send button fills up at the same speed. Everything else works meanwhile |
| Leaving during the wait | The dial comes to the middle of the screen and **the game goes on by itself when the video is done**. Two ways out: এখানেই থাকি, or ভিডিও ছাড়াই যাও |
| Another character throws away the finished video | Finished videos are remembered. Going back to one is instant; its picture has a ▶ |
| The file was called `tokkor-rider.mp4` | `tokkor-with-<player>.mp4`. Bangla names work. No name: `tokkor-with-me.mp4` |

## Every state

| State | Headline | White button | Second button | Frame |
|---|---|---|---|---|
| Won | জিতেছ! +difference | Rafi-কে পাঠাও | আবার খেলো | video |
| Lost | হেরে গেছ −difference | আবার চেষ্টা | Rafi-কে পাঠাও | video |
| Level | সমান সমান | Rafi-কে পাঠাও | আবার খেলো | video |
| Alone | the points, and নতুন সেরা for a record | বন্ধুকে পাঠাও | আবার খেলো | video; the friend's row is empty, with a ? |
| No kill, or a browser that can't film | as above | as above | as above | the five pictures, no video tab, no waiting |
| Video being made | | sending waits, all else works | | dial with seconds |
| No share sheet (most PCs) | | saves the file **and** copies the link; both show a tick | | |

At the bottom, small: একসাথে (a party), অন্য এলাকা (choose again), মেনু.

## What we looked at

Read as search summaries, not whole articles, so treat them as pointers. We found no good study of a duel's result page; the rows and the button order are our own judgement.

| Finding | Source | Used for |
|---|---|---|
| Twelve PUBG Mobile players skipped numbers they did not understand | [Key Lime Interactive](https://info.keylimeinteractive.com/mobile-games-post-match-statistics-ux) | Three small numbers, no table |
| For waits of 10 seconds or more, show how far it is | [NN/g](https://nngroup.com/articles/progress-indicators) | The dial (9 to 14 seconds) |
| Ask before leaving only if something is really lost | [NN/g](https://www.nngroup.com/articles/confirmation-dialog/) | The leaving screen comes only while the video is being made |
| Check that the device can share a file; if not, download it and say so | [web.dev](https://web.dev/patterns/files/share-files) | The send button on a PC |
| Offer the clip right after the moment | [Rocket League](https://www.rocketleague.com/news/capture-rocket-league-clips-with-postparty-app/) | The video starts by itself |
| Players get annoyed when the next match is hard to reach | [Game Developer](https://gamedeveloper.com/design/how-post-game-screens-keep-us-playing-or-don-t-) | "Again" is always one tap |
| An export that holds the screen makes people complain | [Adobe forum](https://community.adobe.com/feature-requests-681/p-make-it-possible-to-close-screen-or-exit-app-during-export-661924) | Nothing is blocked while it films |

## Where it is in the code

| File | What |
|---|---|
| `components/DuelResult.tsx` | The page: the rows, the buttons, filming, the pictures, sending |
| `lib/clips.ts` | Keeps the videos (browser Cache storage, `tokkor-my-videos`, last six), names the files, saves and shares them |
| `app/page.tsx` | তোমার ভিডিও in রেকর্ড |
| `app/look.css` | The `.rs-*` rules. Their `@keyframes` stay outside the big `:root` block: inside it they broke the colours once |

A finished video is remembered per character while the page is open, so going back to one does not film again. Without a share sheet, sending saves the file and copies the link, and both show a tick.

## Tested

`pnpm test:duel` plays real duels and checks: who won and by how much, the file's name (`tokkor-with-…`), the copied link, the wait screen that moves on by itself, leaving without the video, the video in রেকর্ড after a reload, going back to a character, a slow line and no line, and that nothing is cut off from 640×360 to 1920×1080 or upright at 360×640. `lib/clips.test.ts` covers odd names, the seventh video and a storage that is full or closed.

**Not tested:** a real phone, an iPhone, the browser inside Messenger or Facebook, the real share sheet with a video, a level score, a full disk.

## Open

- Someone who has not typed a name is called "Player", and that is **printed in the video**. Ask for the name before the first video, or leave the name out of it?
- **The party** is one button here (একসাথে) that leads to the party page; it used to sit beside the score. One tap more for friends who play together. Watch whether they find it.
- Browsers may delete kept videos when the phone is full, and private windows forget them. Download is the only safe copy.
- A native speaker must read the Bangla.
- The text that goes along with the link is Bangla even when the game is in English.
