// A hero's rendered portrait (public/portraits, made by tools/portraits.mjs) in a frame: hero colour, or the team
// colour when `team` is set; greyed out when dead. No hero = an empty slot (still picking).
import { heroById } from "@breachline/game";

export function Portrait({ hero, size = 32, variant = "bust", team, dead, className = "" }: {
  hero?: string | null; size?: number; variant?: "bust" | "card"; team?: "ally" | "enemy" | "me"; dead?: boolean; className?: string;
}) {
  const h = hero ? heroById(hero) : null;
  const style = { width: size, height: variant === "card" ? size * 1.5 : size, ["--hero" as string]: h?.color ?? "#56606e" };
  return (
    <span className={`pt ${variant} ${team ?? ""}${dead ? " dead" : ""} ${className}`} style={style} title={h?.name}>
      {h && <img src={`/portraits/${h.id}-${variant}.webp`} alt={h.name} draggable={false} decoding="async" />}
    </span>
  );
}
