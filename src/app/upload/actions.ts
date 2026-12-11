"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { MAX_AUDIO_BYTES, parseAudioId } from "@/audio/bytes";
import { getDefaultAudioStore, type UploadPlan } from "@/audio/store";
import { requireStaff } from "@/auth/session";
import { can } from "@/auth/staff";
import { newUploadedLecture, parseUploadMeta, type FieldErrors } from "@/domain/lecture-commands";
import { importTranscript } from "@/pipeline/transcript-import";
import { getDefaultStore } from "@/store";
import { latestToday } from "./dates";

export type UploadInput = {
  readonly title: string;
  readonly speaker: string;
  readonly language: string;
  readonly recordedOn: string;
  readonly durationSec: number;
  readonly byteLength: number;
};

export type UploadErrors = FieldErrors & { readonly file?: string; readonly transcript?: string };

export type BeginUploadResult =
  | { readonly ok: true; readonly plan: UploadPlan }
  | { readonly ok: false; readonly errors: UploadErrors };

/** `restart`: the upload cannot be resumed, so the form unlocks for a fresh attempt. */
export type FinishUploadResult = { readonly ok: false; readonly message: string; readonly restart: boolean };

export async function beginUpload(input: UploadInput): Promise<BeginUploadResult> {
  const staff = await requireStaff("upload", "/upload");
  const meta = parseUploadMeta(input, latestToday());
  const fileError =
    !Number.isInteger(input.byteLength) || input.byteLength <= 0
      ? "Choose an audio file."
      : input.byteLength > MAX_AUDIO_BYTES
        ? `The file is larger than ${MAX_AUDIO_BYTES / 1024 / 1024} MB.`
        : undefined;
  if (!meta.ok || fileError) {
    return { ok: false, errors: { ...(meta.ok ? {} : meta.error), ...(fileError ? { file: fileError } : {}) } };
  }
  const plan = await (await getDefaultAudioStore()).begin({ byteLength: input.byteLength, uploadedBy: staff.name });
  if (!plan) return { ok: false, errors: { file: "Choose an audio file." } };
  return { ok: true, plan };
}

/**
 * Safe to call twice: completing is idempotent and the lecture id is derived from the audio id.
 * `transcript` is the JSON from scripts/transcribe.py. A bad one still saves the lecture, with
 * `transcription: failed` saying why, so the moderator can attach another or work by hand.
 */
export async function finishUpload(
  rawAudioId: string,
  input: UploadInput,
  transcript: string | null = null
): Promise<FinishUploadResult> {
  const staff = await requireStaff("upload", "/upload");
  const meta = parseUploadMeta(input, latestToday());
  const audioId = parseAudioId(rawAudioId);
  if (!meta.ok || !audioId) return { ok: false, message: "The upload details are no longer valid. Start again.", restart: true };

  const done = await (await getDefaultAudioStore()).complete(audioId);
  switch (done.kind) {
    case "unknown_upload":
      return { ok: false, message: "This upload expired. Start again.", restart: true };
    case "not_audio":
      return {
        ok: false,
        message: "That file is not an audio format we can play. Choose an MP3, M4A, WAV, Ogg or WebM file.",
        restart: true,
      };
    case "missing_parts":
      return {
        ok: false,
        message: `${done.missing.length} part(s) did not arrive. Press Retry to send them again.`,
        restart: false,
      };
    case "complete":
      break;
  }

  const lecture = newUploadedLecture(done.lectureId, { kind: "audio", audioId }, meta.value);
  const imported = typeof transcript === "string" ? importTranscript(lecture, transcript) : null;
  const store = await getDefaultStore();
  await store.insertLecture(
    !imported ? lecture : imported.ok ? imported.value : { ...lecture, transcription: { kind: "failed", message: imported.error } }
  );
  revalidatePath("/review");
  if (can(staff, "review")) redirect(`/review/${done.lectureId}`);
  redirect(imported && !imported.ok ? "/upload?uploaded=1&transcript=failed" : "/upload?uploaded=1");
}
