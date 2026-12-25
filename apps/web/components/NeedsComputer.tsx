"use client";
// 3v3 needs a keyboard for its abilities: a phone that lands on hero select or the party page (a friend's link) gets the duel instead.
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
      <h1>3v3 needs a computer</h1>
      <p>Open this link on a laptop or desktop to play in teams. On your phone, play the 75-second duel and dare a friend.</p>
      <div><Link className="btn primary" href="/duel">Play a duel</Link><Link className="btn" href="/">Menu</Link></div>
    </main>
  );
}
