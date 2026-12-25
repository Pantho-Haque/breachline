import Link from "next/link";
import { HowToPlay } from "@/components/HowToPlay";

export const metadata = { title: "How to Play · টক্কর" };

export default function HowToPlayPage() {
  return (
    <main className="htp">
      <div className="htp-wrap">
        <div className="htp-head">
          <h1>How to Play</h1>
          <span>
            <Link className="btn htp-train" href="/play?mode=practice&tutorial=1&map=kiln">Start the training</Link>{" "}
            <Link className="btn" href="/">Back to menu</Link>
          </span>
        </div>
        <HowToPlay />
      </div>
    </main>
  );
}
