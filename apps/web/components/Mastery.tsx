"use client";
// Hero mastery (lib/progress.ts masteryOf): a level badge in its tier's colour for hero select tiles and details, and
// the per-hero list on the Career tab.
import { HEROES } from "@breachline/game";
import { masteryOf } from "@/lib/progress";
import { Portrait } from "./Portrait";
import "./mastery.css";

export function MasteryBadge({ xp, long = false }: { xp: number; long?: boolean }) {
  const m = masteryOf(xp);
  return <b className={`mastery ${m.tier.toLowerCase()}`} title={`${m.tier} · level ${m.level} · ${m.into.toLocaleString("en")} / ${m.need.toLocaleString("en")} XP to the next`}>{long ? `${m.tier} · Lv ${m.level}` : m.level}</b>;
}

/** Every hero's mastery, most played first (the Career tab). */
export function MasteryList({ mastery }: { mastery: Record<string, number> }) {
  const rows = [...HEROES].sort((a, b) => (mastery[b.id] ?? 0) - (mastery[a.id] ?? 0));
  return (
    <ul className="mastery-list">
      {rows.map((h) => {
        const xp = mastery[h.id] ?? 0, m = masteryOf(xp);
        return (
          <li key={h.id} style={{ ["--hero" as string]: h.color }}>
            <Portrait hero={h.id} size={30} />
            <span><b>{h.name}</b><small>{xp ? `${m.into.toLocaleString("en")} / ${m.need.toLocaleString("en")} XP` : "Not played yet"}</small></span>
            <i><em style={{ width: `${(m.into / m.need) * 100}%` }} /></i>
            <MasteryBadge xp={xp} long />
          </li>
        );
      })}
    </ul>
  );
}
