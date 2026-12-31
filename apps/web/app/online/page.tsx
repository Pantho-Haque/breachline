"use client";
// Playing with friends, peer to peer (client/p2p.ts): the party's lobby, then hero select, then everyone goes to the
// match. No game server: the match runs in the host's browser.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { mapPicture } from "@/components/MapTiles";
import { PartyRoom, useParty } from "@/components/PartyRoom";
import { PartySelect } from "@/components/PartySelect";
import { startLang } from "@/lib/lang";
import "./online.css";

function Online() {
  useEffect(startLang, []); // here, not in Intro.tsx: this part wakes up later
  const router = useRouter(), q = useSearchParams(), party = useParty();
  // from the menu: ?create=1 opens a party at once; a friend's link: ?code=XXXXXX&join=1&from=Name
  const [asked] = useState(() => ({ open: q.get("create") === "1", code: q.get("code")?.toUpperCase().slice(0, 6) ?? "", go: q.get("join") === "1", from: q.get("from")?.trim().slice(0, 16) }));
  const inside = !!party?.members.length;
  useEffect(() => { if (inside) history.replaceState(null, "", `/online?code=${party!.code}`); }, [inside, party]);
  // The match's code first, then the game files: they start while friends gather, and so don't hold up the match page.
  useEffect(() => {
    router.prefetch("/play");
    if (inside) void import("@/components/Game").then(() => import("@/components/HeroStage")).then((m) => m.sharedAssets().assets).catch(() => {}); // the match screen shows a failure, with a retry
  }, [inside, router]);
  // the host started: everyone to the match
  useEffect(() => { if (party?.match) router.push(`/play?${new URLSearchParams({ online: party.match, map: party.map, mode: party.mode })}`); }, [party, party?.match, router]);

  if (inside && party!.phase === "select") return <PartySelect party={party!} />;
  if (inside && party!.phase === "match") return <main className="online"><div className="party-wait" role="status"><i className="party-spin" aria-hidden="true" /><b>Opening the match…</b></div></main>;
  return (
    <main className="online">
      <div className="online-bg" style={{ backgroundImage: mapPicture(inside && party!.pick !== "random" ? party!.pick : "gulshan2").backgroundImage }} aria-hidden="true" />
      <header className="online-head">
        <Link href="/" className="online-back">← Menu</Link>
        <h1>{inside ? "Your party" : "Play with friends"}</h1>
      </header>
      <PartyRoom open={asked.open} invited={asked.code ? asked : undefined} from={asked.from} />
      {!inside && (
        <ol className="online-steps">
          <li><b>Send the link</b>Friends open it on a phone or a computer. Nothing to install.</li>
          <li><b>Get ready</b>Pick sides and a map. The host starts.</li>
          <li><b>Pick heroes and play</b>The match runs in the host&apos;s browser, so the host keeps the page open.</li>
        </ol>
      )}
    </main>
  );
}

export default function OnlinePage() {
  return <Suspense><Online /></Suspense>;
}
