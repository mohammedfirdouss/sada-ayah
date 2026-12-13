declare const brand: unique symbol;

export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type VerseKey = Brand<string, "VerseKey">;
export type VerseOrdinal = Brand<number, "VerseOrdinal">;
export type VerseRange = { readonly from: VerseOrdinal; readonly to: VerseOrdinal };

export type Seconds = Brand<number, "Seconds">;
export type TimeRange = { readonly start: Seconds; readonly end: Seconds };

export type Language = "ha" | "yo" | "en" | "ig";
/** The languages the site can be read in: Quran Foundation has translations for these, not for Igbo. */
export type ReaderLanguage = Exclude<Language, "ig">;
/** Every key optional so a Yoruba lecture needs no Hausa text; parseLocalized() requires at least one. */
export type Localized = { readonly [L in Language]?: string };

/** Minted from a verified staff session (or the seed), so an actor is never a free-typed string. */
export type StaffName = Brand<string, "StaffName">;

export type LectureId = Brand<string, "LectureId">;

export type AudioId = Brand<string, "AudioId">;
export type YouTubeVideoId = Brand<string, "YouTubeVideoId">;
export type YouTubeChannel = { readonly name: string; readonly url: string };

/**
 * Where a lecture's recording lives. YouTube media is the scholar's own public video, embedded and
 * never downloaded; its channel is null when YouTube's oEmbed did not answer at upload time.
 */
export type LectureMedia =
  | { readonly kind: "audio"; readonly audioId: AudioId }
  | { readonly kind: "youtube"; readonly videoId: YouTubeVideoId; readonly channel: YouTubeChannel | null }
  /** A seeded sample with no recording. */
  | { readonly kind: "none" };
export type SectionId = Brand<string, "SectionId">;

export type TranscriptWord = { readonly text: string; readonly time: TimeRange };
export type Transcript = {
  readonly languageCode: string;
  readonly words: readonly TranscriptWord[];
};

export type VerseOccurrence = {
  readonly verses: VerseRange;
  readonly time: TimeRange;
  readonly wordSpan: { readonly first: number; readonly last: number };
  readonly coverage: number;
  readonly score: number;
  readonly alternatives?: readonly VerseRange[];
};

/** What an AI draft summarised: the transcript words in the section's time span, or text a moderator pasted. */
export type DraftSource =
  | { readonly kind: "transcript" }
  | { readonly kind: "notes"; readonly text: string; readonly by: StaffName };

/** The `model` of a summary filled from the bulk import's fixed template, so it is never called an AI draft. */
export const TEMPLATE_MODEL = "import-template";

export type Draft = {
  readonly summary: Localized;
  readonly model: string;
  readonly createdAt: string;
  readonly source: DraftSource;
};

export type Approval = {
  readonly summary: Localized;
  readonly by: StaffName;
  readonly at: string;
};

/**
 * An AI draft request on an open section: still running, or how it failed. Only open states carry
 * one, so approving, rejecting or a landed draft ends it.
 */
export type DraftJob =
  | { readonly kind: "running"; readonly by: StaffName; readonly at: string; readonly source: DraftSource }
  | {
      readonly kind: "failed";
      readonly by: StaffName;
      readonly at: string;
      readonly source: DraftSource;
      readonly message: string;
    };

export type ReviewState =
  | { readonly kind: "awaiting_draft"; readonly job?: DraftJob }
  | { readonly kind: "drafted"; readonly draft: Draft; readonly job?: DraftJob }
  | { readonly kind: "approved"; readonly draft: Draft | null; readonly approval: Approval }
  /** Reopened after approval: `previous` holds the text that was public, which editing starts from. */
  | {
      readonly kind: "unpublished";
      readonly draft: Draft | null;
      readonly previous: Approval;
      readonly job?: DraftJob;
    }
  | {
      readonly kind: "rejected";
      readonly draft: Draft | null;
      readonly reason: string;
      readonly by: StaffName;
      readonly at: string;
    };

/** A rejected section of either origin is a tombstone: the matcher re-deriving its id keeps the rejection. */
export type SectionOrigin =
  | { readonly kind: "matcher" }
  | { readonly kind: "moderator"; readonly by: StaffName; readonly at: string };

export type Section = {
  readonly id: SectionId;
  readonly verses: VerseRange;
  readonly time: TimeRange;
  readonly origin: SectionOrigin;
  readonly review: ReviewState;
};

/** Only what speech-to-text has produced. Sections live beside it, so they can exist before or without a transcript. */
export type Transcription =
  | { readonly kind: "pending" }
  | { readonly kind: "failed"; readonly message: string }
  | {
      readonly kind: "done";
      /** Arabic-forced speech-to-text: what the verse matcher reads. */
      readonly transcript: Transcript;
      readonly occurrences: readonly VerseOccurrence[];
      /** A second pass in the lecture's own language, which AI drafts read when present. */
      readonly explanation?: Transcript;
    };

/** Who last corrected a lecture's title, speaker or recording date. */
export type DetailsEdit = { readonly by: StaffName; readonly at: string };

export type Lecture = {
  readonly id: LectureId;
  readonly title: string;
  readonly speaker: string;
  readonly language: Language;
  readonly recordedOn: string;
  /** Absent until a moderator corrects the details after upload. */
  readonly detailsEdited?: DetailsEdit;
  readonly media: LectureMedia;
  readonly durationSec: Seconds;
  readonly sample: boolean;
  readonly transcription: Transcription;
  /** Sorted by time.start. Only lecture-commands.ts changes it. */
  readonly sections: readonly Section[];
  /** Visitors' guesses at where a verse starts in a whole-lesson section. Never public. */
  readonly timestampSuggestions?: readonly TimestampSuggestion[];
};

export type TimestampSuggestion = {
  readonly id: string;
  readonly sectionId: SectionId;
  readonly verse: VerseOrdinal;
  readonly startSec: Seconds;
  readonly createdAt: string;
  readonly status: "pending" | "accepted" | "dismissed";
};

export type PublishedSection = {
  readonly lectureId: LectureId;
  readonly lectureTitle: string;
  readonly speaker: string;
  readonly language: Language;
  readonly recordedOn: string;
  readonly sample: boolean;
  readonly sectionId: SectionId;
  readonly verses: VerseRange;
  readonly media: LectureMedia;
  readonly time: TimeRange;
  readonly summary: Localized;
  readonly approvedAt: string;
  /** Set when the section is the import template's one span over the whole recording. */
  readonly wholeLesson?: { readonly durationSec: Seconds };
};

/** A lecture as the public sees it: its metadata and only its approved sections. */
export type PublishedLecture = {
  readonly id: LectureId;
  readonly title: string;
  readonly speaker: string;
  readonly language: Language;
  readonly recordedOn: string;
  readonly durationSec: Seconds;
  readonly sample: boolean;
  readonly sections: readonly PublishedSection[];
};

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type CorpusVerse = {
  readonly key: VerseKey;
  readonly ordinal: VerseOrdinal;
  readonly text: string;
};

export function seconds(value: number): Seconds {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Invalid seconds value: ${value}`);
  }
  return value as Seconds;
}

export function lectureId(value: string): LectureId {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("LectureId must be non-empty");
  }
  return trimmed as LectureId;
}

export function sectionId(value: string): SectionId {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("SectionId must be non-empty");
  }
  return trimmed as SectionId;
}

export function staffName(value: string): StaffName {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("StaffName must be non-empty");
  }
  return trimmed as StaffName;
}
