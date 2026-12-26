"use client";
// Live matches with friends are for computers: a phone that lands on the party page (a friend's link) gets the bots or the duel instead.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { isTouch } from "@/lib/touch";

export function NeedsComputer({ children }: { children: ReactNode }) {
  const [touch, setTouch] = useState<boolean | null>(null); // known after mount
  useEffect(() => setTouch(isTouch()), []);
  if (touch === false) return children;
  if (!touch) return null;
  return (
    <main className="needs-pc">
      <h1>Playing with friends needs a computer</h1>
      <p>Open this link on a laptop or desktop to join them. On your phone, play 3v3 against bots, or the 75-second duel and dare a friend.</p>
      <div><Link className="btn primary" href="/duel">Play a duel</Link><Link className="btn" href="/select">3v3 against bots</Link><Link className="btn" href="/">Menu</Link></div>
    </main>
  );
}
