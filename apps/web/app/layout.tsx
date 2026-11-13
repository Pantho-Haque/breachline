import type { Metadata } from "next";
import "./globals.css";
import { ENEMY, teamVars } from "@/lib/team";

const origin = (u: string | undefined) => { try { return u && /^https?:|^wss?:/.test(u) ? new URL(u.replace(/^ws/, "http")).origin : null; } catch { return null; } };
const ASSETS_ORIGIN = origin(process.env.NEXT_PUBLIC_ASSETS_URL), WORKER_ORIGIN = origin(process.env.NEXT_PUBLIC_WORKER_WS);

export const metadata: Metadata = {
  title: "Breachline",
  description: "A 3v3 tactical hero shooter in the browser. Codename.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* the model CDN and the match server: their connections (DNS, TLS) are set up while the page loads */}
        {ASSETS_ORIGIN && <link rel="preconnect" href={ASSETS_ORIGIN} crossOrigin="anonymous" />}
        {WORKER_ORIGIN && <link rel="preconnect" href={WORKER_ORIGIN} crossOrigin="anonymous" />}
      </head>
      <body style={teamVars({ highlight: ENEMY })}>{children}</body>
    </html>
  );
}
