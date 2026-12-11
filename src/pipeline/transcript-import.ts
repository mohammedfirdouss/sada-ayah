import { loadCorpus } from "../domain/corpus";
import { mergeTranscription } from "../domain/lecture-commands";
import type { CorpusVerse, Lecture, Result, Seconds, Transcript } from "../domain/types";
import { segment } from "../matcher/matcher";
import { MAX_TRANSCRIPT_BYTES, parseScribe, type ScribeResponse } from "./scribe";

/** Decoders and Whisper can disagree on a recording's length by a moment. */
const END_SLACK_SEC = 2;

function clock(sec: number): string {
  const total = Math.floor(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export type TranscriptFile = { readonly transcript: Transcript; readonly explanation: Transcript | null };

function parsePass(raw: unknown, name: string, durationSec: Seconds): Result<Transcript, string> {
  let transcript: Transcript;
  try {
    transcript = parseScribe(raw as ScribeResponse);
  } catch (error) {
    return { ok: false, error: `the ${name} is not in the expected format: ${(error as Error).message}` };
  }
  if (transcript.words.length === 0) return { ok: false, error: `the ${name} has no words` };
  const late = transcript.words.find((w) => w.time.end > durationSec + END_SLACK_SEC);
  if (late) {
    return {
      ok: false,
      error: `the ${name} has words at ${clock(late.time.start)} but the recording is ${clock(durationSec)} long, so it was made from a different file`,
    };
  }
  return { ok: true, value: transcript };
}

/**
 * Parses a transcript file (the JSON scripts/transcribe.py writes) for a recording of `durationSec`:
 * the Arabic-forced pass at the top level, and an optional `explanation` pass in the lecture's language.
 */
export function parseTranscriptFile(text: string, durationSec: Seconds): Result<TranscriptFile, string> {
  if (new TextEncoder().encode(text).length > MAX_TRANSCRIPT_BYTES) {
    return { ok: false, error: `the transcript file is larger than ${MAX_TRANSCRIPT_BYTES / 1024 / 1024} MB` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "the transcript file is not valid JSON" };
  }
  const transcript = parsePass(raw, "transcript", durationSec);
  if (!transcript.ok) return transcript;
  const rawExplanation = (raw as { explanation?: unknown }).explanation;
  if (rawExplanation === undefined || rawExplanation === null) {
    return { ok: true, value: { transcript: transcript.value, explanation: null } };
  }
  const explanation = parsePass(rawExplanation, "explanation transcript", durationSec);
  if (!explanation.ok) return explanation;
  return { ok: true, value: { transcript: transcript.value, explanation: explanation.value } };
}

// Field by field: a transcript read back from jsonb has its keys in a different order.
function sameTranscript(a: Transcript | undefined, b: Transcript | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.languageCode === b.languageCode &&
    a.words.length === b.words.length &&
    a.words.every((w, i) => {
      const o = b.words[i];
      return w.text === o.text && w.time.start === o.time.start && w.time.end === o.time.end;
    })
  );
}

/**
 * Runs the verse matcher on an uploaded transcript and merges its sections into the lecture.
 * Returns the same lecture when this transcript is already attached, so a repeat is a no-op. A
 * different one is refused: merging it would add a second copy of every matcher section.
 */
export function importTranscript(
  lecture: Lecture,
  text: string,
  corpus: readonly CorpusVerse[] = loadCorpus()
): Result<Lecture, string> {
  const parsed = parseTranscriptFile(text, lecture.durationSec);
  if (!parsed.ok) return parsed;
  const { transcript } = parsed.value;
  const explanation = parsed.value.explanation ?? undefined;
  const current = lecture.transcription;
  if (current.kind === "done") {
    return sameTranscript(current.transcript, transcript) && sameTranscript(current.explanation, explanation)
      ? { ok: true, value: lecture }
      : { ok: false, error: "this lecture already has a different transcript" };
  }
  const matched = segment(lecture.id, transcript, lecture.durationSec, corpus);
  return { ok: true, value: mergeTranscription(lecture, transcript, matched, explanation) };
}
