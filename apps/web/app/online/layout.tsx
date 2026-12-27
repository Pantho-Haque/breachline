import type { Metadata } from "next";
import { pub } from "@/lib/pub";

/** What Messenger or WhatsApp show for a party's link. */
const title = "টক্কর খেলবি? পার্টিতে আয়!", description = "Play Tokkor with friends, 3v3 in Dhaka, in your browser. No install: open the link and you're in.";
export const metadata: Metadata = { metadataBase: new URL("https://tokkor.vercel.app"), title, description, openGraph: { title, description, images: [{ url: pub("/ui/party.jpg"), width: 1200, height: 630 }] }, twitter: { card: "summary_large_image" } };

export default function OnlineLayout({ children }: { children: React.ReactNode }) { return children; }
