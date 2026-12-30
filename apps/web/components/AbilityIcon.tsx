// Original monochrome HUD glyphs, 24×24 with a 2 px stroke in currentColor: one per ability kind, plus the Charge,
// the headshot mark and the four ways a round ends. Plain SVG (no images, nothing to load).
import type { AbilityKind } from "@tokkor/game";
import type { ReactNode } from "react";

const ICONS: Record<AbilityKind, ReactNode> = {
  smoke: <><path d="M7 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 8.6 4.2 4.2 0 0 1 17.2 18Z" /><circle cx="12" cy="13.5" r="2" /></>,
  flash: <><circle cx="12" cy="12" r="2.5" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2 19 19M19 5l-2.8 2.8M7.8 16.2 5 19" /></>,
  slow: <path d="m6 5 6 5 6-5M6 12l6 5 6-5M8 21h8" />,
  fire: <path d="M12 2.5c.8 3.6 6 5.8 6 11.2a6 6 0 0 1-12 0c0-2.6 1.4-4.2 2.6-5.4.3 2 1.2 3.2 2.4 3.7C11 9 10.6 5.6 12 2.5Z" />,
  reveal: <><path d="M2 13c2.6-4.6 6-7 10-7s7.4 2.4 10 7" /><circle cx="12" cy="13.5" r="3" /><path d="M12 2v2M5 4.5 6.2 6M19 4.5 17.8 6" /></>,
  trap: <><path d="M4 7v12M20 7v12M4 14h5.5M14.5 14H20" /><path d="m12 11.5 2.5 2.5-2.5 2.5-2.5-2.5Z" /></>,
  wall: <><rect x="3" y="5" width="18" height="14" rx="1" /><path d="M3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M12 9.7v4.6M8 14.3V19M16 14.3V19" /></>,
  haste: <path d="m5 6 6 6-6 6M13 6l6 6-6 6" />,
  dash: <><path d="M2 8h7M4 12h8M2 16h7" /><circle cx="17" cy="12" r="4" /></>,
  heal: <path d="M12 4v16M4 12h16" />,
  shield: <path d="m12 2.5 8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5Z" />,
  revive: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v9M7.5 12h9" /></>, // stub: rules contract, preview replaces (and every icon below)
  launch: <path d="M12 21V5M6 11l6-6 6 6" />, talons: <path d="M5 19 19 5M9 19l10-10M5 15 15 5" />, cluster: <><circle cx="12" cy="12" r="5" /><circle cx="4" cy="5" r="1.5" /><circle cx="20" cy="5" r="1.5" /><circle cx="12" cy="21" r="1.5" /></>,
  pull: <path d="M12 12m-8 0a8 8 0 1 0 16 0a5 5 0 1 0-10 0a2 2 0 1 0 4 0" />, shift: <path d="M3 18h18M7 18V8l5-4 5 4v10" />, moth: <path d="M12 6v12M12 9 5 5v8l7-2M12 9l7-4v8l-7-2" />,
  concuss: <><circle cx="12" cy="12" r="3" /><path d="M5 5l3 3M19 5l-3 3M5 19l3-3M19 19l-3-3" /></>, lance: <path d="M2 12h20M6 8v8M18 8v8" />, turret: <><rect x="6" y="11" width="12" height="8" rx="1" /><path d="M12 11V6h7" /></>,
  thorns: <path d="M3 20c4-6 6-10 9-16 3 6 5 10 9 16M8 12l-3-1M16 12l3-1" />,
  detain: <><path d="M4.5 9.5a10.5 10.5 0 0 1 15 0M7.8 13a6 6 0 0 1 8.4 0M12 17v.5M4 3l16 18" /></>,
  furnace: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2.6" fill="currentColor" /><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" /></>,
};

function Svg({ size, color, children, label, weight = 2 }: { size: number; color?: string; children: ReactNode; label?: string; weight?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? "currentColor"} strokeWidth={weight}
      strokeLinecap="round" strokeLinejoin="round" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ flex: "none", display: "block" }}>
      {children}
    </svg>
  );
}

/** One ability's icon. Shared with the buy menu, agent select and How to Play. */
export function AbilityIcon({ kind, size = 24, color }: { kind: AbilityKind; size?: number; color?: string }) {
  return <Svg size={size} color={color}>{ICONS[kind]}</Svg>;
}

/** The Charge: a cut diamond with a lit core. */
export function ChargeGlyph({ size = 16, color }: { size?: number; color?: string }) {
  return <Svg size={size} color={color} label="Charge"><path d="m12 2 9 10-9 10-9-10Z" /><path d="m12 8 4 4-4 4-4-4Z" fill="currentColor" /></Svg>;
}

/** Your side, in neutral white wherever it's shown (gold is the objective, azure/red the teams): a sword or a shield. */
export function SideGlyph({ side, size = 14 }: { side: "atk" | "def"; size?: number }) {
  return <Svg size={size} weight={2.4}>{side === "atk" ? <path d="M20 4 9.5 14.5M20 4h-4.5M20 4v4.5M6.5 12.5l5 5M9 15l-5 5" /> : ICONS.shield}</Svg>;
}

/** Headshot: a crosshair in a ring. */
export function HeadshotGlyph({ size = 14, color }: { size?: number; color?: string }) {
  return <Svg size={size} color={color} label="headshot"><circle cx="12" cy="12" r="8" /><path d="M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6" /></Svg>;
}

export const REASON_TEXT: Record<string, string> = { eliminated: "Team eliminated", outlasted: "Time ran out: the team with more left wins", time: "Time ran out", detonated: "Charge detonated", defused: "Charge defused" };
const REASON: Record<string, ReactNode> = {
  eliminated: <path d="M5 5l14 14M19 5 5 19" />,
  detonated: <path d="M12 2v6M12 16v6M2 12h6M16 12h6M5 5l4 4M15 15l4 4M19 5l-4 4M9 15l-4 4" />,
  defused: <path d="m4 12.5 5 5L20 6.5" />,
  outlasted: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2.5" /></>,
  time: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2.5" /></>,
};
/** How a round ended: elimination, detonated, defused or time. Tiny sizes want a heavier `weight`. */
export function ReasonGlyph({ reason, size = 14, color, weight }: { reason: string; size?: number; color?: string; weight?: number }) {
  return <Svg size={size} color={color} weight={weight}>{REASON[reason] ?? REASON.eliminated}</Svg>;
}
