import { LANGUAGE_LABELS, parseLocalized } from "../domain/localized";
import type {
  Language,
  Lecture,
  Localized,
  Section,
  TimeRange,
  Transcript,
  TranscriptWord,
  VerseRange,
} from "../domain/types";
import { formatVerseRange } from "../domain/verses";

export const MAX_NOTES_CHARS = 30_000;

/** The text a draft summarises. Notes are what a moderator pasted; transcript is speech-to-text for the section's span. */
export type SourceText = { readonly kind: "transcript" | "notes"; readonly text: string };

export type DraftRequest = {
  readonly lectureTitle: string;
  readonly speaker: string;
  readonly language: Language;
  readonly verses: VerseRange;
  readonly time: TimeRange;
  readonly languages: readonly Language[];
  readonly source: SourceText;
};

/** `api` may pass on a retry; `rejected` (a 4xx such as a bad key or a bad request) will not. */
export type DraftFailure = "timeout" | "api" | "rejected" | "too_long" | "invalid_reply" | "quoted_arabic";

export type DraftOutcome =
  | { readonly kind: "drafted"; readonly summary: Localized; readonly model: string }
  | { readonly kind: "too_thin"; readonly reason: string }
  | { readonly kind: "refused" }
  | { readonly kind: "failed"; readonly failure: DraftFailure };

/** The network seam. Never throws: every way a call can go wrong is a DraftOutcome. */
export type DraftSectionFn = (request: DraftRequest) => Promise<DraftOutcome>;

/**
 * Readers are mostly Hausa and English speakers; a Yoruba lecture also gets Yoruba. Lecture language first.
 * An Igbo lecture gets English only: nobody checks Igbo drafts yet.
 */
export const DRAFT_LANGUAGES: Readonly<Record<Language, readonly Language[]>> = {
  ha: ["ha", "en"],
  en: ["en", "ha"],
  yo: ["yo", "en", "ha"],
  ig: ["en"],
};

export function sliceTranscriptForSection(
  transcript: Transcript,
  time: TimeRange
): TranscriptWord[] {
  return transcript.words.filter((word) => {
    if (time.start === time.end) {
      return word.time.start === time.start;
    }
    return word.time.start >= time.start && word.time.start < time.end;
  });
}

/** The N-ATLaS licence requires this wherever its Hausa transcript is used. */
export const HAUSA_ASR_ATTRIBUTION = "Powered by Awarri";

/** What a draft reads: the explanation-language transcript when there is one, else the Arabic-forced one. */
export function draftTranscript(lecture: Lecture): Transcript | null {
  if (lecture.transcription.kind !== "done") return null;
  return lecture.transcription.explanation ?? lecture.transcription.transcript;
}

/** Moderator notes win when given; otherwise the transcript words in the section's span. Null when there is neither. */
export function sourceTextFor(lecture: Lecture, section: Section, notes: string): SourceText | null {
  const typed = notes.trim();
  if (typed) return { kind: "notes", text: typed };
  const transcript = draftTranscript(lecture);
  if (!transcript) return null;
  const text = sliceTranscriptForSection(transcript, section.time)
    .map((w) => w.text)
    .join(" ")
    .trim();
  return text ? { kind: "transcript", text } : null;
}

export function draftRequestFor(lecture: Lecture, section: Section, source: SourceText): DraftRequest {
  return {
    lectureTitle: lecture.title,
    speaker: lecture.speaker,
    language: lecture.language,
    verses: section.verses,
    time: section.time,
    languages: DRAFT_LANGUAGES[lecture.language],
    source,
  };
}

function formatTimestamp(sec: number): string {
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

const SYSTEM = `You help moderators of Sada Ayah, a site that publishes what local scholars in Nigeria said about each Quran verse in recorded tafsir lectures. You write a draft summary of one section of one lecture. A moderator checks it against the recording, edits it, and only then publishes it.

Rules:
- Summarise only what this scholar said in the source text. Do not add classical tafsir, hadith, rulings, stories or opinions that are not in the source, even when you know them.
- Do not quote, translate or paraphrase the Quran verses themselves. Refer to a verse by its number (for example "verse 2:183"). The site shows the verse text from an authorised source.
- Do not write Arabic script. Write Hausa in Latin script (Boko).
- The source may be a rough speech-to-text transcript with errors, recited Arabic and filler, or a moderator's notes. Ignore the recitation itself and summarise the explanation.
- Write in the third person ("The scholar explains..."), in plain language, in two to five sentences per language. Each language says the same thing.
- If the source has too little explanation to summarise faithfully, set enough_source to false, give the reason in English, and leave every summary empty. Do not guess.`;

export function buildDraftPrompt(request: DraftRequest): { readonly system: string; readonly user: string } {
  const sourceLabel = request.source.kind === "notes" ? "Moderator's notes or rough transcript" : "Speech-to-text transcript";
  const user = [
    `Lecture: ${request.lectureTitle}`,
    `Speaker: ${request.speaker}`,
    `Lecture language: ${LANGUAGE_LABELS[request.language]}`,
    `Verses: ${formatVerseRange(request.verses)}`,
    `Clip: ${formatTimestamp(request.time.start)} - ${formatTimestamp(request.time.end)}`,
    `Write the summary in: ${request.languages.map((l) => LANGUAGE_LABELS[l]).join(", ")}`,
    "",
    `${sourceLabel}:`,
    "<source>",
    request.source.text,
    "</source>",
  ].join("\n");
  return { system: SYSTEM, user };
}

/** JSON schema for structured output. Only features structured outputs support: no length limits, additionalProperties false. */
export function draftReplySchema(languages: readonly Language[]): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: ["enough_source", "reason", "summary"],
    properties: {
      enough_source: { type: "boolean" },
      reason: { type: "string" },
      summary: {
        type: "object",
        additionalProperties: false,
        required: [...languages],
        properties: Object.fromEntries(languages.map((l) => [l, { type: "string" }])),
      },
    },
  };
}

export const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

/** The model's JSON text -> an outcome. Structured output makes a bad shape unlikely, not impossible, so it is checked here. */
export function parseDraftReply(text: string, languages: readonly Language[], model: string): DraftOutcome {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: "failed", failure: "invalid_reply" };
  }
  if (!raw || typeof raw !== "object") return { kind: "failed", failure: "invalid_reply" };
  const { enough_source, reason, summary } = raw as Record<string, unknown>;
  if (enough_source === false) {
    const why = typeof reason === "string" && reason.trim() ? reason.trim() : "The source has too little explanation.";
    return { kind: "too_thin", reason: why };
  }
  if (enough_source !== true || !summary || typeof summary !== "object") {
    return { kind: "failed", failure: "invalid_reply" };
  }
  const fields = summary as Partial<Record<Language, unknown>>;
  const parsed = parseLocalized(Object.fromEntries(languages.map((l) => [l, fields[l]])));
  if (!parsed.ok) return { kind: "failed", failure: parsed.error === "too_long" ? "too_long" : "invalid_reply" };
  if (Object.values(parsed.value).some((s) => ARABIC_SCRIPT.test(s))) {
    return { kind: "failed", failure: "quoted_arabic" };
  }
  return { kind: "drafted", summary: parsed.value, model };
}
