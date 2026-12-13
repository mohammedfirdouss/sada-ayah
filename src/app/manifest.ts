import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sada Ayah",
    short_name: "Sada Ayah",
    description: "Local tafsir in Hausa, Yoruba, Igbo and English, kept and shared verse by verse.",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f1e7",
    theme_color: "#4a2e1b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
