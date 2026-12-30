import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./phone.css";
import "./look.css";
import { Intro } from "@/components/Intro";
import { ENEMY, teamVars } from "@/lib/team";

const origin = (u: string | undefined) => { try { return u && /^https?:/.test(u) ? new URL(u).origin : null; } catch { return null; } };
const ASSETS_ORIGIN = origin(process.env.NEXT_PUBLIC_ASSETS_URL);

export const metadata: Metadata = {
  title: "টক্কর · Tokkor",
  description: "Dhaka's hero shooter in your browser: 3v3 matches and 75-second duels with friends.",
  appleWebApp: { capable: true, title: "টক্কর", statusBarStyle: "black-translucent" },
};

/** cover: the game runs under the notch and the home bar; what you read or press keeps clear with env(safe-area-inset-*). */
export const viewport: Viewport = { viewportFit: "cover", themeColor: "#0c0d0f" };

/** Before the first paint: the language (lib/lang.ts), and whether the opening plays, waits for a tap, or stays away (components/Intro.tsx). */
const INTRO_GATE = `try{const l=localStorage.getItem("tokkor:v1:lang")==="en"?"en":"bn";document.documentElement.lang=document.documentElement.dataset.lang=l}catch{}try{const d=document.documentElement.dataset,p=location.pathname,m=(q)=>matchMedia(q).matches;if(p.startsWith("/play")||p.startsWith("/dev"))d.intro="off";else if(m("(pointer: coarse)"))d.intro="tap";else{if(!/^\\/(duel)?$/.test(p)||sessionStorage.blIntro||m("(prefers-reduced-motion: reduce)"))d.intro="off";sessionStorage.blIntro=1}}catch{document.documentElement.dataset.intro="off"}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn" data-lang="bn" suppressHydrationWarning>{/* data-intro and the language are set by the script below */}
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_GATE }} />
        {/* the model CDN: its connection (DNS, TLS) is set up while the page loads */}
        {ASSETS_ORIGIN && <link rel="preconnect" href={ASSETS_ORIGIN} crossOrigin="anonymous" />}
      </head>
      <body style={teamVars({ highlight: ENEMY })}><Intro />{children}</body>
    </html>
  );
}
