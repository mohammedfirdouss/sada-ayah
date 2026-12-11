"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/auth/session";
import { can } from "@/auth/staff";
import { newUploadedLecture, parseUploadMeta, type FieldErrors } from "@/domain/lecture-commands";
import { lectureId } from "@/domain/types";
import { parseYouTubeUrl } from "@/domain/youtube";
import { getDefaultStore } from "@/store";
import { fetchOEmbed, type OEmbedResult } from "@/youtube/oembed";
import { latestToday } from "../dates";

const PATH = "/upload?from=youtube";
const BAD_LINK = "Paste a YouTube link: youtube.com/watch?v=…, youtu.be/… or youtube.com/live/….";

export type YouTubeLookup =
  | { readonly ok: true; readonly title: string; readonly channelName: string | null; readonly note: string | null }
  | { readonly ok: false; readonly message: string };

export type YouTubeLectureInput = {
  readonly url: string;
  readonly title: string;
  readonly speaker: string;
  readonly language: string;
  readonly recordedOn: string;
  readonly durationSec: number;
};

export type YouTubeErrors = FieldErrors & { readonly url?: string };

function refusal(found: OEmbedResult): string | null {
  switch (found.kind) {
    case "not_found":
      return "YouTube has no public video at that link.";
    case "not_embeddable":
      return "That video is private or its owner does not allow embedding, so it cannot be shown here.";
    default:
      return null;
  }
}

/** Prefills the form. Safe to call as the link is typed: it only reads YouTube's public oEmbed. */
export async function lookUpYouTube(rawUrl: string): Promise<YouTubeLookup> {
  await requireStaff("upload", PATH);
  const id = parseYouTubeUrl(String(rawUrl));
  if (!id) return { ok: false, message: BAD_LINK };
  const found = await fetchOEmbed(id);
  const refused = refusal(found);
  if (refused) return { ok: false, message: refused };
  if (found.kind !== "found") {
    return { ok: true, title: "", channelName: null, note: "YouTube did not answer, so type the title yourself." };
  }
  return { ok: true, title: found.title, channelName: found.channel?.name ?? null, note: null };
}

/**
 * Links the scholar's video as a lecture. The id is derived from the video id, so a retried submit
 * lands on the one lecture, and adding a video someone already added says so instead of dropping
 * what was typed. The channel credit comes from YouTube here, never the form.
 */
export async function addYouTubeLecture(input: YouTubeLectureInput): Promise<{ readonly errors: YouTubeErrors }> {
  const staff = await requireStaff("upload", PATH);
  const meta = parseUploadMeta(input, latestToday());
  const videoId = parseYouTubeUrl(String(input.url));
  const found = videoId ? await fetchOEmbed(videoId) : null;
  const urlError = !videoId ? BAD_LINK : found ? refusal(found) : null;
  if (!meta.ok || !videoId || urlError) {
    return { errors: { ...(meta.ok ? {} : meta.error), ...(urlError ? { url: urlError } : {}) } };
  }

  const id = lectureId(`yt_${videoId}`);
  const channel = found?.kind === "found" ? found.channel : null;
  const store = await getDefaultStore();
  const inserted = await store.insertLecture(newUploadedLecture(id, { kind: "youtube", videoId, channel }, meta.value));
  if (inserted === "exists") {
    const existing = (await store.getLecture(id))?.lecture;
    const retry = existing?.title === meta.value.title && existing.speaker === meta.value.speaker;
    if (!retry) return { errors: { url: `That video was already added as “${existing?.title ?? "another lecture"}”.` } };
  }
  revalidatePath("/review");
  redirect(can(staff, "review") ? `/review/${id}` : "/upload?uploaded=1");
}
