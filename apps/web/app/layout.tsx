import type { Metadata } from "next";
import "./globals.css";
import { ENEMY, teamVars } from "@/lib/team";

const origin = (u: string | undefined) => { try { return u && /^https?:/.test(u) ? new URL(u).origin : null; } catch { return null; } };
const ASSETS_ORIGIN = origin(process.env.NEXT_PUBLIC_ASSETS_URL);

export const metadata: Metadata = {
  title: "Breachline",
  description: "A 3v3 tactical hero shooter in the browser. Codename.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* the model CDN: its connection (DNS, TLS) is set up while the page loads */}
        {ASSETS_ORIGIN && <link rel="preconnect" href={ASSETS_ORIGIN} crossOrigin="anonymous" />}
      </head>
      <body style={teamVars({ highlight: ENEMY })}>{children}</body>
    </html>
  );
}
