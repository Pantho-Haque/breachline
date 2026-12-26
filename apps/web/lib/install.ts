// Offline copy (public/sw.js) and "add to home screen". Loaded with every page (components/Intro.tsx): Chrome offers
// installing once, early, and the offer has to be kept until the player presses our button.
type Offer = Event & { prompt(): Promise<void> };
let offer: Offer | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e as Offer; tell(); });
  addEventListener("appinstalled", () => { offer = null; tell(); });
  if (process.env.NODE_ENV === "production") void navigator.serviceWorker?.register("/sw.js").catch(() => {});
}
export const onInstall = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** What this device can do: ask Chrome, follow Safari's steps by hand, or nothing (installed already, or not offered). */
export const canInstall = (): "ask" | "safari" | null =>
  matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches && !document.fullscreenElement ? null
    : offer ? "ask" : /iPhone|iPad/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone ? "safari" : null;
export function install() { const o = offer; offer = null; tell(); void o?.prompt(); }
