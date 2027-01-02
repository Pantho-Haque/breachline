# Bangla and English

Bangla comes first; **English** is one tap away at the top of the menu, and the browser remembers it (`tokkor:v1:lang`). Changing it reloads the page.

## How it works

There are two ways a line gets its Bangla. Both are in `apps/web/lib/lang.ts`.

1. **New pages hold both lines** where they are used: `const { t } = useLang(); t("খেলো", "Play")`. Use this for anything new.
2. **Older screens are written in English** and swapped as they appear: `lib/bn.ts` holds the English line and its Bangla. The swap runs before the browser paints. `BN` is for fixed lines, `BN_RE` for lines with a number or a name in them.

Words drawn on a canvas (the minimap, the map pictures) are not on the page, so they go through `inLang("…")`.

## Adding or changing a line

- On a page that uses `t(…)`: change it there.
- On any other: write the English in the component, then add it to `lib/bn.ts`. A part of a line that React fills in by itself (`Round {n}`) reaches the swap in pieces. Write it as one string (`` {`Round ${n}`} ``) and add a rule to `BN_RE`.
- A name somebody typed is never translated: put `translate="no"` on its element.
- A line without Bangla stays English; nothing breaks. `window.__missed` in the browser's console lists the ones seen so far, and `pnpm test:tour` fails on them.

## How the Bangla sounds

- **তুমি**, not আপনি. Say the whole thought, the way a friend talks; a clipped line ("বাধা খুললে বসাও") reads like a telegram.
- Say what will happen, not the dictionary word: Resume is **চালিয়ে যাও** (আবার শুরু means start over), defuse is **ডিফিউজ**, an ability that recharges is **আবার রেডি** (চার্জ is only ever the bomb), deaths are **ডেথ**, credits are **টাকা**, and the keys are **কিবোর্ড** (কী also means "what").
- The match runs in a **ব্রাউজার**, never "এই ফোনে": many play on a computer.
- A number in the middle of a sentence needs the whole sentence as one string, or the words land in English order.
- The gaming words people already use stay: ম্যাচ, হেডশট, রিলোড, টিম.
- Digits stay 0 to 9, in map names too (মিরপুর 10); only signs painted in the world and the posters use ০ to ৯. Heroes, guns, abilities and places have Bangla names. Keys (Shift, Esc) and units (HP, XP) do not.
- No spaced-out letters: they pull Bangla apart.

**A native speaker still has to read all of it.**

## Tests

- Tests that look for English words set the language first: `localStorage["tokkor:v1:lang"] = "en"`.
- `lib/lang.test.ts` checks the swap itself.

## Known limits

- A page made on the server shows its English for a moment until its script runs.
- Bot voices and the announcer keep the language they were recorded in.
- The text sent along with a duel link is Bangla in both languages.
