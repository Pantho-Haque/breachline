import type { MetadataRoute } from "next";

/** "Add to Home screen": opens like an app, sideways and without the browser's bars (on an iPhone the only way to get that). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "টক্কর · Tokkor", short_name: "টক্কর", description: "Dhaka's hero shooter: 75-second duels with friends.",
    id: "/", start_url: "/", scope: "/", display: "fullscreen", display_override: ["fullscreen", "standalone"], orientation: "landscape",
    background_color: "#080b10", theme_color: "#080b10", categories: ["games"],
    icons: [
      { src: "/ui/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/ui/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/ui/app-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
