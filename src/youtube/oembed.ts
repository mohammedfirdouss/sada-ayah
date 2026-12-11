import { MAX_SPEAKER_CHARS, MAX_TITLE_CHARS } from "@/domain/lecture-commands";
import type { YouTubeChannel, YouTubeVideoId } from "@/domain/types";
import { youtubeWatchUrl } from "@/domain/youtube";

export type OEmbedResult =
  | { readonly kind: "found"; readonly title: string; readonly channel: YouTubeChannel | null }
  | { readonly kind: "not_found" }
  /** Private, or the owner turned embedding off, so the app could not play it. */
  | { readonly kind: "not_embeddable" }
  /** YouTube did not answer usefully. The video may well exist. */
  | { readonly kind: "unavailable" };

const TIMEOUT_MS = 5000;
const MAX_BODY_CHARS = 64 * 1024;

/**
 * Title and channel from YouTube's keyless oEmbed endpoint. The request URL is rebuilt from the
 * parsed id, never the pasted link, and the answer is untrusted: it is cleaned and capped here.
 */
export async function fetchOEmbed(id: YouTubeVideoId): Promise<OEmbedResult> {
  const endpoint = `https://www.youtube.com/oembed?${new URLSearchParams({ url: youtubeWatchUrl(id), format: "json" })}`;
  let body: string;
  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error", cache: "no-store" });
    if (res.status === 400 || res.status === 404) return { kind: "not_found" };
    if (res.status === 401 || res.status === 403) return { kind: "not_embeddable" };
    if (!res.ok) return { kind: "unavailable" };
    body = await res.text();
  } catch {
    return { kind: "unavailable" };
  }
  if (body.length > MAX_BODY_CHARS) return { kind: "unavailable" };
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object") return { kind: "unavailable" };
    data = parsed as Record<string, unknown>;
  } catch {
    return { kind: "unavailable" };
  }
  const name = cleanText(data.author_name, MAX_SPEAKER_CHARS);
  const url = channelUrl(data.author_url);
  return {
    kind: "found",
    title: cleanText(data.title, MAX_TITLE_CHARS),
    channel: name && url ? { name, url } : null,
  };
}

/** Drops control and bidi-override characters, collapses whitespace, and caps at `max` UTF-16 units (what the form checks) without splitting a character. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let out = "";
  for (const char of cleaned) {
    if (out.length + char.length > max) break;
    out += char;
  }
  return out.trim();
}

/** Only an https channel page on youtube.com, rebuilt so nothing but its path is kept. */
function channelUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || (host !== "www.youtube.com" && host !== "youtube.com")) return null;
    if (!/^\/(@|channel\/|c\/|user\/)[^/]+$/.test(url.pathname)) return null;
    return `https://www.youtube.com${url.pathname}`;
  } catch {
    return null;
  }
}
