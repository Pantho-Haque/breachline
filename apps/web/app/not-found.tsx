import Link from "next/link";

export const metadata = { title: "Not found · Breachline" };

export default function NotFound() {
  return (
    <main className="fallback">
      <div className="eyebrow">Error 404</div>
      <h1>Off the map</h1>
      <p className="muted">There&apos;s nothing at this address. The match, the menu and the rules are all one click away.</p>
      <div className="row">
        <Link className="btn primary" href="/">Main menu</Link>
        <Link className="btn" href="/how-to-play">How to Play</Link>
      </div>
    </main>
  );
}
