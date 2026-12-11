import type { TimeRange, YouTubeVideoId } from "./types";

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);

export function parseYouTubeVideoId(value: string): YouTubeVideoId | null {
  return VIDEO_ID_RE.test(value) ? (value as YouTubeVideoId) : null;
}

/** youtube.com/watch?v=, youtu.be/ and youtube.com/live/ links, with or without the scheme. */
export function parseYouTubeUrl(input: string): YouTubeVideoId | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 500) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/$/, "");

  let candidate: string | null = null;
  if (host === "youtu.be") {
    candidate = /^\/([^/]+)$/.exec(path)?.[1] ?? null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (path === "/watch") candidate = url.searchParams.get("v");
    else candidate = /^\/live\/([^/]+)$/.exec(path)?.[1] ?? null;
  }
  return candidate === null ? null : parseYouTubeVideoId(candidate);
}

export function youtubeWatchUrl(id: YouTubeVideoId, startSec = 0): string {
  const start = Math.floor(startSec);
  return `https://www.youtube.com/watch?v=${id}${start > 0 ? `&t=${start}s` : ""}`;
}

/** The privacy-enhanced player, starting and stopping on the section's own times. */
export function youtubeEmbedUrl(id: YouTubeVideoId, time: TimeRange): string {
  const params = new URLSearchParams({
    start: String(Math.floor(time.start)),
    end: String(Math.ceil(time.end)),
    autoplay: "1",
    rel: "0",
    playsinline: "1",
  });
  return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
}

/** 320x180, about 10 KB: the lightest thumbnail YouTube serves at 16:9. */
export function youtubeThumbnailUrl(id: YouTubeVideoId): string {
  return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
}
