import Link from "next/link";
import { HowToPlay } from "@/components/HowToPlay";

export const metadata = { title: "How to Play · Breachline" };

export default function HowToPlayPage() {
  return (
    <main className="htp">
      <div className="htp-wrap">
        <div className="htp-head">
          <h1>How to Play</h1>
          <Link className="btn" href="/">Back to menu</Link>
        </div>
        <HowToPlay />
      </div>
    </main>
  );
}
