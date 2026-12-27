import { useEffect } from "react";

/** Keeps a phone's screen on while `on` (a page in the background lets go of it by itself, and takes it back on return). */
export function useAwake(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let lock: { release(): Promise<void> } | undefined, gone = false;
    const hold = () => { if (document.visibilityState === "visible") void navigator.wakeLock?.request("screen").then((l) => { if (gone) void l.release(); else lock = l; }, () => {}); };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => { gone = true; document.removeEventListener("visibilitychange", hold); void lock?.release().catch(() => {}); };
  }, [on]);
}
