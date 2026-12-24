"use client";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { duelQuery, parseDuel } from "@/lib/duel";
import { MAPS, isMode, type Difficulty, type Mode } from "@breachline/game";

// WebGL and pointer lock only exist in the browser.
const Game = dynamic(() => import("@/components/Game"), { ssr: false });

// /play?map=kiln&hero=kestrel&allies=ember,murk&enemies=lumen,anvil,mend&difficulty=normal
// Unknown heroes are refilled at random by the game; an unknown map falls back to Kiln.
function Play() {
  const q = useSearchParams();
  const hero = q.get("hero") ?? "kestrel";
  const difficulty = (["easy", "normal", "hard"].includes(q.get("difficulty") ?? "") ? q.get("difficulty") : "normal") as Difficulty;
  const m = q.get("map") ?? "";
  const map = (Object.hasOwn(MAPS, m) ? m : "kiln") as keyof typeof MAPS;
  const list = (k: string, n: number) => (q.get(k) ?? "").split(",").filter(Boolean).slice(0, n);
  const mode: Mode = isMode(q.get("mode")) ? q.get("mode") as Mode : "standard"; // &mode=standard|fast|practice|deathmatch
  // online: /play?online=<match id> (the party lobby sends you here)
  const mid = q.get("online");
  const online = mid ? { mid } : undefined;
  const tutorial = mode === "practice" && q.get("tutorial") === "1"; // the guided training (client/tutorial.ts)
  // a "beat me" duel (lib/duel.ts): /play?duel=1&m=mirpur&s=<seed>… The link's map and bots win over the rest.
  const query = q.get("duel") === "1" && !mid ? parseDuel(q) : null;
  const duelKey = query && duelQuery(query), duel = useMemo(() => (duelKey ? parseDuel(new URLSearchParams(duelKey))! : undefined), [duelKey]); // one object per link: Game restarts when it changes
  if (duel) return <Game hero={hero} difficulty={duel.difficulty} map={duel.map} allies={[]} enemies={[]} mode="deathmatch" duel={duel} />;
  return <Game hero={hero} difficulty={difficulty} map={map} allies={list("allies", 2)} enemies={list("enemies", 3)} mode={mode} online={online} tutorial={tutorial} />;
}

export default function PlayPage() {
  return <Suspense><Play /></Suspense>;
}
