// Matches fill the screen. Only a click, tap or key press may ask for it, so every button that starts a match calls
// goFull() (menu, hero select, duel, Play again), and so does the click that starts or resumes play. Moving between our
// pages keeps it. On a phone the whole site is full screen and sideways from the opening's tap on (components/Intro.tsx).
// iPhones have no full screen for pages: nothing happens there.
import { isTouch } from "./touch";

type Keys = { keyboard?: { lock?: (codes: string[]) => Promise<void> } };
type Turn = { lock?: (o: string) => Promise<void> };

/** Resolves once the screen is full (and, on Android, turned). */
export async function goFull() {
  if (document.fullscreenElement) return;
  const touch = isTouch();
  await document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).then(() => {
    if (touch) return (screen.orientation as Turn | undefined)?.lock?.("landscape"); // Android turns the game sideways
    // Chrome: Esc reaches the game (its menu) instead of dropping out of full screen (holding it still does), and
    // Ctrl+W (crouch + forward) doesn't close the tab. On a Mac that's Cmd+W, which nobody holds to play.
    const mac = navigator.platform.startsWith("Mac");
    return (navigator as Keys).keyboard?.lock?.(mac ? ["Escape"] : ["Escape", "KeyW", "KeyT", "KeyN"]);
  }).catch(() => {});
}

// Esc outside a match (the party lobby, hero select): the game holds the key, so it has to let go itself.
if (typeof window !== "undefined") window.addEventListener("keydown", (e) => { if (e.code === "Escape" && !e.defaultPrevented && !document.querySelector(".stage")) leaveFull(); });

export function leaveFull() { if (document.fullscreenElement && !isTouch()) void document.exitFullscreen().catch(() => {}); }
