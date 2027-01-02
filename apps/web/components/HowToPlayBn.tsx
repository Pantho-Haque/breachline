"use client";
// How to Play in Bangla: the same rules as HowToPlay.tsx, written as Bangla sentences (keys sit in the middle of them, so
// they can't be swapped word by word like the rest). Change a rule there, change it here.
import Link from "next/link";
import { ECONOMY, MAPS, MODES, ORB_TIME, TIMINGS, type Mode } from "@tokkor/game";
import type { Action } from "@/lib/storage";
import { toBangla } from "@/lib/lang";
import { SideGlyph } from "./AbilityIcon";
import { MapPreview } from "./MapPreview";

export function ThumbsBn() {
  return (
    <div className="thumbs">
      <section>
        <h2>দুই আঙুল</h2>
        <dl>
          <dt>বাঁ স্টিক</dt><dd>ঠেলে হাঁটো। ছেড়ে দিলেও হাঁটতে থাকবে, তখন ওই আঙুল দিয়েও চারপাশে দেখতে পারবে। থামতে স্টিকে ট্যাপ করো</dd>
          <dt>ফাঁকা জায়গা</dt><dd>আঙুল টেনে চারপাশে দেখো</dd>
          <dt>লাল বাটন</dt><dd>চেপে ধরলে গুলি, চেপে রেখে টানলে নিশানা</dd>
        </dl>
      </section>
      <section>
        <h2>ছোট বাটন</h2>
        <dl>
          <dt>গোল আর প্লাস</dt><dd>জুম। আবার ট্যাপ করলে জুম বন্ধ</dd>
          <dt>ওপর আর নিচের তীর</dt><dd>ওপরেরটায় লাফ, নিচেরটায় বসা (আবার ট্যাপ করলে দাঁড়াবে)</dd>
          <dt>ঘোরানো তীর</dt><dd>রিলোড</dd>
          <dt>বন্দুক</dt><dd>বন্দুক বদল</dd>
          <dt>চোখ</dt><dd>বন্দুকটা ঘুরিয়ে দেখো</dd>
        </dl>
        <p><b>সেটিংসে</b> গিয়ে বাটনের জায়গা বদলাতে পারো, নিজে থেকে গুলি চালু করতে পারো, বাঁ দিকে আরেকটা গুলির বাটন রাখতে পারো, আর ফোন নাড়িয়ে নিশানা করতে পারো।</p>
      </section>
      <section>
        <h2>ডুয়েল</h2>
        <p>75 সেকেন্ড, সবাই সবার বিরুদ্ধে। যার শরীরের চারপাশ জ্বলছে, সে-ই শত্রু।</p>
        <p><b>+100</b> কিল · <b>+25</b> হেডশট হলে · <b>−25</b> মরলে</p>
        <p>মরে ফিরে আসার পর 3 সেকেন্ড তোমার গায়ে গুলি লাগবে না, যদি তুমি আগে গুলি না করো।</p>
      </section>
      <section>
        <h2>3v3, বটের সাথে</h2>
        <dl>
          <dt>শপ</dt><dd>প্রতি রাউন্ডের আগে খোলে। ট্যাপ করে কেনো, আবার ট্যাপ করলে ফেরত</dd>
          <dt>ওপরের সারি</dt><dd>তোমার 4টা অ্যাবিলিটি। কোথায় বসবে আবছা দেখালে লাল বাটন চেপে বসাও, আবার ট্যাপ করলে বাতিল</dd>
          <dt>হলুদ বাটন</dt><dd>চেপে ধরে চার্জ বসাও, ডিফিউজ করো বা কিছু তুলে নাও। দরকার হলে বাটনটা নিজেই চলে আসে</dd>
        </dl>
        <p>অ্যাটাকের দল A বা B-তে চার্জ (বোমা) বসায়। ডিফেন্সের দল সেটা ঠেকায়, বসিয়ে ফেললে ডিফিউজ করে।</p>
      </section>
      <section>
        <h2>বন্ধুকে চ্যালেঞ্জ করো</h2>
        <p>তোমার সেরা কিল নিয়ে একটা মজার ভিডিও তৈরি হয়। লিংকসহ বন্ধুকে পাঠাও। সে একই ম্যাপে, একই শত্রুর সাথে খেলে তোমার স্কোর হারানোর চেষ্টা করবে।</p>
      </section>
    </div>
  );
}

const n = (x: number) => x.toLocaleString("en-US");

/** The PC page's cards, all but the key list. */
export function RulesBn({ k }: { k: (a: Action) => string }) {
  const std = MODES.standard, atk = <span className="atk"><SideGlyph side="atk" />অ্যাটাক</span>, def = <span className="def"><SideGlyph side="def" />ডিফেন্স</span>;
  return (
    <>
      <section className="htp-card htp-wide htp-first">
        <h2>প্রথম রাউন্ড</h2>
        <div className="htp-two">
          <div>
            <p>{atk}</p>
            <ol>
              <li><kbd>{k("buy")}</kbd> চেপে বন্দুক কেনো, সামনের বাধা সরে যাওয়ার আগেই।</li>
              <li>চার্জ যার কাছে, তার সাথে A বা B-তে যাও। তোমার কাছে থাকলে তুমিই নিয়ে যাও।</li>
              <li>সোনালি দাগের ভেতরে <kbd>{k("use")}</kbd> {TIMINGS.plant} সেকেন্ড চেপে ধরে চার্জ বসাও, তারপর পাহারা দাও।</li>
            </ol>
          </div>
          <div>
            <p>{def}</p>
            <ol>
              <li><kbd>{k("buy")}</kbd> চেপে বন্দুক কেনো, সামনের বাধা সরে যাওয়ার আগেই।</li>
              <li>A বা B, একটা সাইট পাহারা দাও। ঢোকার পথগুলোতে চোখ রাখো।</li>
              <li>ওরা চার্জ বসিয়ে ফেললে কাছে গিয়ে ডিফিউজ করো: <kbd>{k("use")}</kbd> {TIMINGS.defuse} সেকেন্ড চেপে ধরো।</li>
            </ol>
          </div>
        </div>
      </section>
      <section className="htp-card">
        <h2>ম্যাচ</h2>
        <p>দুই দল, প্রতি দলে 3 জন। যে দল আগে <b>{std.winRounds} রাউন্ড</b> জেতে, ম্যাচ তাদের। সময় সর্বোচ্চ <b>{std.clock / 60} মিনিট</b>। সময় শেষ হলে যাদের রাউন্ড বেশি তারা জেতে, সমান হলে ড্র।</p>
        <p>{std.swapAfter} রাউন্ড পর পক্ষ বদল হয়, আর {std.swapAfter + 1} নম্বর রাউন্ড আবার শুধু পিস্তল দিয়ে শুরু হয়।</p>
      </section>
      <section className="htp-card">
        <h2>অ্যাটাক আর ডিফেন্স</h2>
        <p>{atk} চার্জ (বোমা) নিয়ে <b>A</b> বা <b>B</b> সাইটে বসায়। চার্জ ফাটলে, বা ডিফেন্সের সবাই মরলে রাউন্ড জেতে।</p>
        <p>{def} {TIMINGS.combat} সেকেন্ড চার্জ বসাতে না দিলে, বা বসানো চার্জ ডিফিউজ করলে রাউন্ড জেতে। চার্জ বসানোর আগে অ্যাটাকের সবাইকে মারলেও জেতে।</p>
        <p>তুমি কোন পক্ষে, চার্জ কোথায়, কোন দিকে যেতে হবে, সব স্ক্রিনেই দেখা যায়।</p>
      </section>
      <section className="htp-card">
        <h2>স্ক্রিনে কোনটা কী</h2>
        <ul>
          <li><b style={{ color: "var(--ally)" }}>সঙ্গীরা</b> নীল, মাথার ওপরে নীল নাম। দেয়ালের ওপাশে থাকলেও হালকা দেখা যায়।</li>
          <li><b style={{ color: "var(--enemy)" }}>শত্রু</b> সামনে পড়লে লাল হয়ে জ্বলে। সেটিংসে গিয়ে কমলাও করা যায়।</li>
          <li><b className="htp-gold">সোনালি</b> মানে যেখানে যেতে হবে: A আর B সাইট, চার্জ <b className="htp-gold">◆</b>, আর যার কাছে চার্জ।</li>
          <li>ওপরে বাঁ দিকের মিনিম্যাপে সাদা তীরটা তুমি। <kbd>{k("tacmap")}</kbd> চেপে ধরলে বড় ম্যাপ খোলে, সেখানে ক্লিক করে দলকে জায়গা দেখাতে পারো।</li>
          <li>স্কোরের নিচের লম্বা কম্পাসে দেখা যায় A, B, দলের দেখানো জায়গা আর বসানো চার্জ কোন দিকে।</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>চার্জ</h2>
        <ul>
          <li>অ্যাটাকের একজনের কাছে থাকে। সে মরলে মাটিতে পড়ে যায়, সোনালি আলো দেখে চেনা যায়। তুলে নিতে কাছে গিয়ে <kbd>{k("use")}</kbd> চাপো। <kbd>{k("drop")}</kbd> চেপে সঙ্গীর জন্য নামিয়ে রাখা যায়।</li>
          <li>সাইটের জ্বলজ্বলে দাগের ভেতরে দাঁড়িয়ে <kbd>{k("use")}</kbd> {TIMINGS.plant} সেকেন্ড চেপে ধরে বসাও।</li>
          <li>বসানোর {TIMINGS.planted} সেকেন্ড পর ফাটে। সময় যত কমে, আলো আর শব্দ তত দ্রুত হয়।</li>
          <li>ডিফিউজ করতে <kbd>{k("use")}</kbd> {TIMINGS.defuse} সেকেন্ড চেপে ধরো, একসাথে একজনই পারে। {TIMINGS.defuseHalf} সেকেন্ড পার হলে অর্ধেক কাজ জমা থাকে, পরে দলের যে কেউ বাকিটা শেষ করতে পারে।</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>কেনা আর টাকা</h2>
        <ul>
          <li>প্রতি রাউন্ডের শুরুতে {TIMINGS.buy} সেকেন্ড কেনাকাটার সময়, পিস্তল রাউন্ডে {TIMINGS.buyPistol}। <kbd>{k("buy")}</kbd> চেপে বন্দুক, আর্মার, অ্যাবিলিটি কেনো। তখন ইচ্ছামতো গুলি করে দেখতে পারো, গুলি ফুরাবে না।</li>
          <li>শুরুতে পাবে {n(ECONOMY.start)} টাকা। রাউন্ড জিতলে {n(ECONOMY.win)}, হারলে {ECONOMY.loss.map(n).join(" / ")} (পরপর হারলে একটু একটু করে বাড়ে)।</li>
          <li>প্রতি কিলে +{ECONOMY.kill}, চার্জ বসালে বা ডিফিউজ করলে +{ECONOMY.objective}। সর্বোচ্চ {n(ECONOMY.cap)} টাকা জমানো যায়।</li>
          <li>বেঁচে থাকলে বন্দুক পরের রাউন্ডেও থাকে। এই রাউন্ডে কেনা জিনিস ফেরত দেওয়া যায়। টাকা না থাকলে দলের কাছে চাইতে পারো।</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>অ্যাবিলিটি আর সেল</h2>
        <div className="htp-ab">
          <kbd>{k("abilityC")}</kbd><span>প্রতি রাউন্ডে শপ থেকে কিনতে হয়</span>
          <kbd>{k("abilityQ")}</kbd><span>প্রতি রাউন্ডে শপ থেকে কিনতে হয়</span>
          <kbd>{k("abilityE")}</kbd><span>সিগনেচার: ফ্রি, কিছুক্ষণ পর আবার রেডি</span>
          <kbd>{k("abilityX")}</kbd><span>আল্টিমেট: পয়েন্ট ভরলে ব্যবহার করা যায়</span>
        </div>
        <p style={{ marginTop: 10 }}>কিল করলে, মরলে, চার্জ বসালে, ডিফিউজ করলে বা <b>সেল</b> নিলে 1টা করে আল্টি পয়েন্ট পাবে। প্রতি রাউন্ডে ম্যাপে দুটো বেগুনি সেল থাকে, কাছে গিয়ে <kbd>{k("use")}</kbd> {ORB_TIME} সেকেন্ড চেপে ধরে নাও।</p>
        <p>দেয়াল, ধোঁয়া, ফাঁদ কোথায় বসবে সেটা আগে আবছা দেখা যায়। <b>বাঁ ক্লিক</b> করলে বসবে, ডান ক্লিক করলে বা একই কী আবার চাপলে বাতিল।</p>
        <p>কেনার সময় অ্যাবিলিটি শুধু তোমাদের শুরুর জায়গার ভেতরেই ব্যবহার করা যায়। আল্টিমেট ব্যবহার করা যায় বাধা সরার পর।</p>
        <p><Link href="/select" className="htp-link">সব হিরোর অ্যাবিলিটি দেখো ›</Link></p>
      </section>
      <section className="htp-card">
        <h2>ম্যাপ চেনা</h2>
        <div className="htp-map">
          <MapPreview map={MAPS.mirpur} labels className="htp-mapimg" />
          <p>প্রতি ম্যাপে দুটো সাইট, <b className="htp-gold">A</b> আর <b className="htp-gold">B</b>, আর দুই দলের শুরুর জায়গা। ডিফেন্স শুরু করে সাইটের কাছ থেকে। খেলার সময় মিনিম্যাপে এই ছবিটাই থাকে, সাথে দেখা যায় তুমি, তোমার দল আর যে শত্রু ধরা পড়েছে।</p>
        </div>
      </section>
      <section className="htp-card">
        <h2>কত রকম খেলা</h2>
        <ul>{(Object.keys(MODES) as Mode[]).map((m) => <li key={m}><b>{toBangla(MODES[m].name) ?? MODES[m].name}</b>: {toBangla(MODES[m].blurb) ?? MODES[m].blurb}</li>)}</ul>
      </section>
    </>
  );
}
