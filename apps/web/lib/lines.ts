// What each hero says at the end of a match, written out under them (the recordings: tools/cast/cast.json, public/voice/heroes).
export const END_LINES: Record<string, Record<"win" | "loss", [bn: string, en: string]>> = {
  rider: { win: ["পাঁচটা স্টার কিন্তু পাওনা রইল!", "That's five stars you owe me!"], loss: ["ঠিকানা ভুল ছিল ভাই, আবার যাই।", "Wrong address, brother. We go again."] },
  mama: { win: ["আজকের চা আমার তরফ থেইকা!", "Tea's on me today!"], loss: ["চিনি কম হইছিল মামা, আরেক কাপ বানাই।", "Not enough sugar, mama. I'll make another cup."] },
  helper: { win: ["লাস্ট স্টপেজ! ভাড়া সবাই দিয়া যান!", "Last stop! Everybody pay the fare!"], loss: ["জ্যামে পড়ছিলাম ওস্তাদ, পরের ট্রিপে দেখেন।", "Got stuck in traffic, boss. Watch the next trip."] },
  news: { win: ["আজকের প্রধান খবর, আমরা জিতেছি।", "Tonight's top story: we won."], loss: ["কারিগরি ত্রুটির জন্য আমরা আন্তরিকভাবে দুঃখিত।", "We sincerely apologise for the technical fault."] },
  guard: { win: ["বিল্ডিং ঠিক আছে। এইবার একটু ঘুমাই।", "The building is safe. Now, a little sleep."], loss: ["একটু চোখ লাইগা গেছিল, বাবা।", "I only closed my eyes for a minute, son."] },
  ammu: { win: ["দেখছো? আম্মুর কথা শুনলে এমনই হয়।", "See? That's what happens when you listen to your mother."], loss: ["সব ওই ফোনটার দোষ!", "It's all that phone's fault!"] },
};
