import type {
  Draft,
  TimeRange,
  Transcript,
  TranscriptWord,
  VerseKey,
  VerseRange,
} from "../domain/types";
import { formatVerseRange } from "../domain/verses";

export type DraftPromptVerse = {
  readonly key: VerseKey;
  readonly text: string;
};

export type DraftPromptInput = {
  readonly lectureTitle: string;
  readonly speaker: string;
  readonly language: "ha" | "yo" | "en";
  readonly verses: VerseRange;
  readonly verseTexts: readonly DraftPromptVerse[];
  readonly sectionTime: TimeRange;
  readonly transcript: Transcript;
};

export type DraftPrompt = {
  readonly system: string;
  readonly user: string;
};

export type DraftSectionFn = (input: DraftPromptInput) => Promise<Draft>;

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

function formatTimestamp(sec: number): string {
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function buildDraftPrompt(input: DraftPromptInput): DraftPrompt {
  const rangeLabel = formatVerseRange(input.verses);
  const slice = sliceTranscriptForSection(input.transcript, input.sectionTime);
  const transcriptText = slice.map((w) => w.text).join(" ");

  const verseLines = input.verseTexts
    .map((v) => `- ${v.key}: ${v.text}`)
    .join("\n");

  const system = [
    "You draft concise, faithful summaries of Islamic tafsir lecture sections for moderator review.",
    "Summarize only what the scholar actually explained in the transcript excerpt.",
    "Do not invent rulings, anecdotes, or Quranic verses that are not present in the transcript.",
    'Respond with JSON only: {"en": "<English summary>", "ha": "<Hausa summary>"}.',
  ].join("\n");

  const user = [
    `Lecture: ${input.lectureTitle}`,
    `Speaker: ${input.speaker}`,
    `Language: ${input.language}`,
    `Verses: ${rangeLabel}`,
    `Clip: ${formatTimestamp(input.sectionTime.start)} - ${formatTimestamp(input.sectionTime.end)}`,
    "",
    "Recited verses:",
    verseLines || "(none provided)",
    "",
    "Transcript excerpt:",
    transcriptText || "(empty transcript slice)",
  ].join("\n");

  return { system, user };
}
