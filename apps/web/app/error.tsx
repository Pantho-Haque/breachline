"use client";
import Link from "next/link";
import { useEffect } from "react";

/** Any render error below the root layout: say so, offer a retry and the way home instead of a blank page. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <main className="fallback" role="alert">
      <div className="eyebrow">Something went wrong</div>
      <h1>Something broke</h1>
      <p className="muted">The page hit an error and stopped. Your settings and match history are saved in this browser.</p>
      {msg && <pre>{msg.slice(0, 300)}</pre>}
      <div className="row">
        <button type="button" className="btn primary" onClick={() => retry()}>Try again</button>
        <Link className="btn" href="/">Main menu</Link>
      </div>
    </main>
  );
}
