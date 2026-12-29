# The end of a duel

Written 28 December 2026. Status: **prototype, waiting for the owner's approval.** Players still see the old page.

**See it:** `pnpm dev`, open `http://localhost:3200/dev/ui`, press খেলা and play one duel (75 seconds). To see it against a friend's score, start from `http://localhost:3200/dev/ui/duel?m=mirpur&s=9&d=easy&n=Rafi&h=mama&p=1225`. Get at least one kill: no kill, no video.

This is step 1 of the whole plan in [ui-plan.md](ui-plan.md).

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

## How the prototype works

It is a layer, so the shipping code did not change. All in [`apps/web/app/dev/ui`](../apps/web/app/dev/ui), development only.

- `result.tsx` waits for the old page (`.duel-over`), hides it and draws the new one. The old page keeps running underneath: it still films and draws the posters. The new one reads its scores, reads its progress and presses its buttons.
- `clips.ts` keeps the videos (browser Cache storage, `tokkor-my-videos`, last six) and names the files.
- `page.dev.tsx` shows the kept videos in রেকর্ড.
- The look is the last section of `ui-next.css`, classes `.rs-*`. Don't move its `@keyframes` inside the big `:root` block: that broke the colours once.

## Building it for real

Only after approval. One change, one pull request.

1. **`lib/clips.ts`**: move `clips.ts` there, with a test: file names (Bangla, empty, `../`, very long), the seventh video drops the oldest, a full or closed storage does not break the page.
2. **`components/DuelResult.tsx`**: replace its page with the one in `result.tsx`. Keep its filming, posters and link code. Delete the bridge: `propsOf`, `look`, `watchResult`, the hidden page, and the 150 ms timer. Progress and the finished file become ordinary state.
3. **Remember finished videos** per character in that component, and release them (`URL.revokeObjectURL`) when the page closes.
4. **`share()`**: no silent switch to "link copied". No share sheet means save and copy, both with a tick.
5. **`components/duel.css`**: bring in the `.rs-*` rules, delete the `.duel-*` rules nothing uses any more. The party's duel page uses some of them: look before deleting.
6. **The party** (`components/PartyRoom.tsx`) is shown inside today's page. If it becomes a button (see Open), its small version (`compact`) goes; if it stays, it needs a place here.
7. **`app/page.tsx`**: তোমার ভিডিও in Career.
8. **`e2e/duel.mjs`** reads the old page's words and classes (`Challenge a friend`, `Copy link`, `.duel-head h2`, `.duel-score b`, `.duel-chip`). Move those checks, and add: the file is called `tokkor-with-Nadia`, the wait screen moves on by itself, the video is in Career after a reload, going back to a character does not film again.
9. Delete `app/dev/ui/result.tsx` and `clips.ts`, then update this page, [ui-plan.md](ui-plan.md), [characters.md](characters.md) (it describes the video) and [decisions.md](decisions.md).

**Done when** `pnpm test`, `pnpm test:duel` and `pnpm test:online` pass, nothing is cut off from 640×360 to 1920×1080 or upright at 360×640, and one person has saved and sent a video from a real Android phone.

## Tested

In Chrome, 28 December, with real duels and simulated touch: won (800×360, 640×360), lost (1440×810, 360×640, and 800×360 in English), alone (1440×810), no kill (844×390). Checked each time that applied: nothing needs scrolling, the wait and leaving screens, the saved file's name, the copied link, going back to a finished video, the video in Career. The video took 10 to 16 seconds.

**Not tested:** a real phone, an iPhone, the browser inside Messenger or Facebook, the real share sheet with a video, a level score, a full disk.

## Open

- Someone who has not typed a name is called "Player", and that is **printed in the video**. Ask for the name before the first video, or leave the name out of it?
- **The party.** Today's page has the whole party beside the score. Here it is one button (একসাথে, with the number of people when a party is open) that leads to the party page. Fewer things on the page, one tap more for friends who are playing together. Is that right?
- Browsers may delete kept videos when the phone is full, and private windows forget them. Download is the only safe copy.
- A native speaker must read the Bangla.
- The text that goes along with the link is Bangla even when the game is in English.
