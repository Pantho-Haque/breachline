import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ENEMY, teamVars } from "@/lib/team";

const origin = (u: string | undefined) => { try { return u && /^https?:/.test(u) ? new URL(u).origin : null; } catch { return null; } };
const ASSETS_ORIGIN = origin(process.env.NEXT_PUBLIC_ASSETS_URL);

export const metadata: Metadata = {
  title: "টক্কর · Tokkor",
  description: "Dhaka's hero shooter in your browser: 3v3 matches and 75-second duels with friends.",
};

/** cover: the game runs under the notch and the home bar; what you read or press keeps clear with env(safe-area-inset-*). */
export const viewport: Viewport = { viewportFit: "cover", themeColor: "#080b10" };

/** Before the first paint: the opening (components/Intro.tsx) plays once per tab, and only when you land on the menu. */
const INTRO_GATE = `try{if(location.pathname!=="/"||sessionStorage.blIntro||matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.dataset.intro="off";sessionStorage.blIntro=1}catch{document.documentElement.dataset.intro="off"}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>{/* data-intro is set by the script below */}
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_GATE }} />
        {/* the model CDN: its connection (DNS, TLS) is set up while the page loads */}
        {ASSETS_ORIGIN && <link rel="preconnect" href={ASSETS_ORIGIN} crossOrigin="anonymous" />}
      </head>
      <body style={teamVars({ highlight: ENEMY })}>{children}</body>
    </html>
  );
}
