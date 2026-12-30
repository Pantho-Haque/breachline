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
          <dt>বাঁ স্টিক</dt><dd>ঠেলে হাঁটো। ছেড়ে দিলেও চলবে, আঙুল তখন ঘোরার জন্য খালি। স্টিকে ট্যাপ করলে থামবে</dd>
          <dt>বাকি জায়গা</dt><dd>যেকোনো আঙুল টেনে চারপাশে দেখো</dd>
          <dt>লাল বাটন</dt><dd>চেপে গুলি, টেনে নিশানা</dd>
        </dl>
      </section>
      <section>
        <h2>ছোট বাটন</h2>
        <dl>
          <dt>গোল আর প্লাস</dt><dd>জুম, আবার ট্যাপে আগের মতো</dd>
          <dt>ওপর, নিচ তীর</dt><dd>লাফ; বসা (আবার ট্যাপে দাঁড়ানো)</dd>
          <dt>ঘোরানো তীর</dt><dd>রিলোড</dd>
          <dt>বন্দুক</dt><dd>বন্দুক বদল</dd>
          <dt>চোখ</dt><dd>বন্দুকটা দেখো</dd>
        </dl>
        <p><b>সেটিংসে</b> বাটন সরানো, নিজে নিজে গুলি, বাঁ দিকে গুলির বাটন আর ফোন কাত করে নিশানা আছে।</p>
      </section>
      <section>
        <h2>ডুয়েল</h2>
        <p>75 সেকেন্ড, সবাই সবার বিরুদ্ধে। যে জ্বলছে সে শত্রু।</p>
        <p><b>+100</b> কিল · <b>+25</b> হেডশট · <b>−25</b> মরলে</p>
        <p>ফিরে আসার পর 3 সেকেন্ড গুলি লাগে না, যদি নিজে গুলি না করো।</p>
      </section>
      <section>
        <h2>3v3, বটের সাথে</h2>
        <dl>
          <dt>শপ</dt><dd>প্রতি রাউন্ডের আগে: ট্যাপে কেনো, আবার ট্যাপে বেচো</dd>
          <dt>ওপরের সারি</dt><dd>তোমার 4 অ্যাবিলিটি। ছায়া দেখালে লাল বাটনে বসাও, আবার ট্যাপে বাতিল</dd>
          <dt>হলুদ বাটন</dt><dd>চেপে বসাও, নিষ্ক্রিয় করো বা তোলো। দরকার হলে নিজেই আসে</dd>
        </dl>
        <p>অ্যাটাকের দল A বা B-তে চার্জ বসায়। ডিফেন্সের দল আটকায়, বা নিষ্ক্রিয় করে।</p>
      </section>
      <section>
        <h2>বন্ধুকে চ্যালেঞ্জ</h2>
        <p>তোমার সেরা কিল দিয়ে মজার ভিডিও হয়। লিংকসহ পাঠাও: বন্ধু পাবে একই ম্যাপ, একই শত্রু, আর তোমার স্কোর হারানোর চেষ্টা।</p>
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
              <li><kbd>{k("buy")}</kbd> চেপে বাধা খোলার আগে বন্দুক কেনো।</li>
              <li>চার্জ যার কাছে তার সাথে A বা B-তে যাও (বা নিজেই নাও)।</li>
              <li>সোনালি দাগের ভেতরে <kbd>{k("use")}</kbd> {TIMINGS.plant} সেকেন্ড চেপে চার্জ বসাও, তারপর পাহারা দাও।</li>
            </ol>
          </div>
          <div>
            <p>{def}</p>
            <ol>
              <li><kbd>{k("buy")}</kbd> চেপে বাধা খোলার আগে বন্দুক কেনো।</li>
              <li>একটা সাইট ধরো: A/B লেখা দরজাগুলোয় চোখ রাখো।</li>
              <li>ওরা বসালে গিয়ে চার্জের ওপর <kbd>{k("use")}</kbd> {TIMINGS.defuse} সেকেন্ড চেপে ধরো।</li>
            </ol>
          </div>
        </div>
      </section>
      <section className="htp-card">
        <h2>ম্যাচ</h2>
        <p>দুই দল, 3 জন করে। আগে <b>{std.winRounds} রাউন্ড</b> জিতলে ম্যাচ তোমার। সময় সর্বোচ্চ <b>{std.clock / 60} মিনিট</b>: শেষ হলে যার রাউন্ড বেশি সে জেতে, সমান হলে ড্র।</p>
        <p>{std.swapAfter} রাউন্ড পর পক্ষ বদল হয় (রাউন্ড {std.swapAfter + 1} আবার পিস্তল দিয়ে শুরু)।</p>
      </section>
      <section className="htp-card">
        <h2>অ্যাটাক আর ডিফেন্স</h2>
        <p>{atk} চার্জ (বোমা) নিয়ে <b>A</b> বা <b>B</b> সাইটে বসায়। চার্জ ফাটলে বা সব ডিফেন্ডার মরলে জেতে।</p>
        <p>{def} বসাতে দেয় না, {TIMINGS.combat} সেকেন্ড পার করে, বা বসানো চার্জ নিষ্ক্রিয় করে। বসানোর আগে সবাইকে মারলেও জেতে।</p>
        <p>তুমি কোন পক্ষে, চার্জের কী অবস্থা, কোন দিকে যেতে হবে: সব স্ক্রিনে থাকে।</p>
      </section>
      <section className="htp-card">
        <h2>স্ক্রিন পড়া</h2>
        <ul>
          <li><b style={{ color: "var(--ally)" }}>সঙ্গীরা</b> নীল, মাথার ওপরে নীল নাম (দেয়ালের ওপার থেকেও হালকা দেখা যায়)।</li>
          <li><b style={{ color: "var(--enemy)" }}>শত্রু</b> চোখে পড়লে লাল জ্বলে (সেটিংসে কমলা করা যায়)।</li>
          <li><b className="htp-gold">সোনালি</b> মানে লক্ষ্য: A/B সাইট, চার্জ <b className="htp-gold">◆</b>, আর যার কাছে চার্জ।</li>
          <li>মিনিম্যাপে (ওপরে বাঁয়ে) সাদা তীর তুমি। <kbd>{k("tacmap")}</kbd> চেপে বড় ম্যাপ: ক্লিক করে দলকে জায়গা দেখাও।</li>
          <li>স্কোরের নিচের ফিতায় দিক দেখায়, আর A, B, পিং আর বসানো চার্জ কোন দিকে।</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>চার্জ</h2>
        <ul>
          <li>একজন অ্যাটাকারের কাছে থাকে। সে মরলে পড়ে যায় (সোনালি আলো), কাছে গিয়ে <kbd>{k("use")}</kbd> চাপলে ওঠে। <kbd>{k("drop")}</kbd> চেপে সঙ্গীর জন্য নামানো যায়।</li>
          <li>সাইটের জ্বলা দাগের ভেতরে <kbd>{k("use")}</kbd> {TIMINGS.plant} সেকেন্ড চেপে বসাও।</li>
          <li>বসানোর {TIMINGS.planted} সেকেন্ড পর ফাটে। সময় কমলে আলো আর শব্দ দ্রুত হয়।</li>
          <li>নিষ্ক্রিয় করতে <kbd>{k("use")}</kbd> {TIMINGS.defuse} সেকেন্ড, একবারে একজন। {TIMINGS.defuseHalf} সেকেন্ড পার হলে অর্ধেকটা পুরো দলের জন্য জমা থাকে।</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>কেনা আর টাকা</h2>
        <ul>
          <li>প্রতি রাউন্ডের শুরুতে {TIMINGS.buy} সেকেন্ড কেনার সময় (পিস্তল রাউন্ডে {TIMINGS.buyPistol})। <kbd>{k("buy")}</kbd> চেপে বন্দুক, আর্মার, অ্যাবিলিটি কেনো। তখন গুলি করে দেখা ফ্রি।</li>
          <li>শুরুতে {n(ECONOMY.start)}। রাউন্ড জিতলে {n(ECONOMY.win)}, হারলে {ECONOMY.loss.map(n).join(" / ")} (পরপর হারলে বাড়ে)।</li>
          <li>প্রতি কিলে +{ECONOMY.kill}, বসালে বা নিষ্ক্রিয় করলে +{ECONOMY.objective}, সর্বোচ্চ {n(ECONOMY.cap)}।</li>
          <li>বেঁচে থাকলে অস্ত্র থেকে যায়। এই রাউন্ডে কেনা জিনিস বেচা যায়, টাকা না থাকলে দলের কাছে চাওয়া যায়।</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>অ্যাবিলিটি আর সেল</h2>
        <div className="htp-ab">
          <kbd>{k("abilityC")}</kbd><span>প্রতি রাউন্ডে শপ থেকে কেনা</span>
          <kbd>{k("abilityQ")}</kbd><span>প্রতি রাউন্ডে শপ থেকে কেনা</span>
          <kbd>{k("abilityE")}</kbd><span>সিগনেচার: ফ্রি, কিছুক্ষণ পর আবার</span>
          <kbd>{k("abilityX")}</kbd><span>আল্টিমেট: পয়েন্ট পুরো হলে</span>
        </div>
        <p style={{ marginTop: 10 }}>আল্টি পয়েন্ট: কিল, মৃত্যু, বসানো, নিষ্ক্রিয় করা আর <b>সেল</b> নেওয়ায় +1। প্রতি রাউন্ডে ম্যাপে দুটো বেগুনি সেল থাকে, <kbd>{k("use")}</kbd> {ORB_TIME} সেকেন্ড চেপে নাও।</p>
        <p>দেয়াল, ধোঁয়া, ফাঁদ এসব আগে ছায়া দেখায়: <b>বাঁ ক্লিকে</b> বসে, ডান ক্লিকে বা একই কী চেপে বাতিল।</p>
        <p>কেনার সময় অ্যাবিলিটি তোমার শুরুর জায়গার ভেতরেই থাকে, আল্টিমেট বাধা খোলার পর।</p>
        <p><Link href="/select" className="htp-link">সব হিরোর অ্যাবিলিটি দেখো ›</Link></p>
      </section>
      <section className="htp-card">
        <h2>ম্যাপ পড়া</h2>
        <div className="htp-map">
          <MapPreview map={MAPS.mirpur} labels className="htp-mapimg" />
          <p>প্রতি ম্যাপে দুটো সাইট, <b className="htp-gold">A</b> আর <b className="htp-gold">B</b>, আর দুই দলের শুরুর জায়গা। ডিফেন্স সাইটের কাছ থেকে শুরু করে। খেলার সময় মিনিম্যাপে একই ছবি, সাথে তুমি, তোমার দল আর দেখা যাওয়া শত্রু।</p>
        </div>
      </section>
      <section className="htp-card">
        <h2>কত রকম খেলা</h2>
        <ul>{(Object.keys(MODES) as Mode[]).map((m) => <li key={m}><b>{toBangla(MODES[m].name) ?? MODES[m].name}</b>: {toBangla(MODES[m].blurb) ?? MODES[m].blurb}</li>)}</ul>
      </section>
    </>
  );
}
