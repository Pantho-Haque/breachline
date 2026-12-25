import { pub } from "@/lib/pub";
import type { Metadata } from "next";
import { parseDuel, PLACE } from "@/lib/duel";
import { DuelInvite } from "@/components/DuelInvite";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const read = async (p: Props["searchParams"]) => {
  const q = await p;
  return parseDuel({ get: (k) => { const v = q[k]; return (Array.isArray(v) ? v[0] : v) ?? null; } });
};

/** What Facebook, Messenger or WhatsApp show for the link: whose score it is, and the poster. */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const d = await read(searchParams), r = d?.rival;
  const title = r ? `${r.name} · ${PLACE[d.map][0]} · ${r.score.toLocaleString("en")} · পারলে হারাও!` : "পারলে হারাও! · Tokkor";
  const description = "75 seconds in Dhaka, in your browser. No install. Beat the score.";
  return { title, description, openGraph: { title, description, images: [{ url: pub("/ui/duel.jpg"), width: 1200, height: 630 }] }, twitter: { card: "summary_large_image" } };
}

export default async function DuelPage({ searchParams }: Props) {
  return <DuelInvite duel={await read(searchParams)} />;
}
