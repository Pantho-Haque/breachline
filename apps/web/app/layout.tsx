import type { Metadata } from "next";
import "./globals.css";
import { ENEMY, teamVars } from "@/lib/team";

export const metadata: Metadata = {
  title: "Breachline",
  description: "A 3v3 tactical hero shooter in the browser. Codename.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={teamVars({ highlight: ENEMY })}>{children}</body>
    </html>
  );
}
