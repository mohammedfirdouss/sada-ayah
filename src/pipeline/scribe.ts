import { seconds, type Transcript, type TranscriptWord } from "../domain/types";

/** Kept here, away from the matcher and corpus, so the upload form can import it. */
export const MAX_TRANSCRIPT_BYTES = 4 * 1024 * 1024;

export type ScribeWord = {
  readonly text: string;
  readonly start?: number;
  readonly end?: number;
  readonly type: string;
};

export type ScribeResponse = {
  readonly language_code: string;
  readonly words: readonly ScribeWord[];
};

export type TranscribeAudioFn = (audioUrl: string) => Promise<ScribeResponse>;

export function parseScribe(raw: ScribeResponse): Transcript {
  if (!raw || typeof raw.language_code !== "string" || !Array.isArray(raw.words)) {
    throw new Error("Invalid Scribe response: expected language_code string and words array");
  }

  const languageCode = raw.language_code.trim();
  if (!languageCode) {
    throw new Error("Invalid Scribe response: language_code must be non-empty");
  }

  const words: TranscriptWord[] = [];

  for (const token of raw.words) {
    if (!token || typeof token !== "object" || typeof token.text !== "string") {
      throw new Error("Invalid Scribe response: every word needs a text string");
    }
    if (token.type === "spacing") continue;

    const text = token.text.trim();
    if (!text) continue;

    if (
      typeof token.start !== "number" ||
      typeof token.end !== "number" ||
      !Number.isFinite(token.start) ||
      !Number.isFinite(token.end) ||
      token.start < 0 ||
      token.end < token.start
    ) {
      throw new RangeError(
        `Invalid Scribe word timing for "${text}": start=${String(token.start)}, end=${String(token.end)}`
      );
    }

    words.push({
      text,
      time: {
        start: seconds(token.start),
        end: seconds(token.end),
      },
    });
  }

  return { languageCode, words };
}
