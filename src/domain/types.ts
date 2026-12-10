declare const brand: unique symbol;

export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type VerseKey = Brand<string, "VerseKey">;
export type VerseOrdinal = Brand<number, "VerseOrdinal">;
export type VerseRange = { readonly from: VerseOrdinal; readonly to: VerseOrdinal };

export type Seconds = Brand<number, "Seconds">;
export type TimeRange = { readonly start: Seconds; readonly end: Seconds };
export type Localized = { readonly en: string; readonly ha: string };

export type LectureId = Brand<string, "LectureId">;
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

export type Draft = {
  readonly summary: Localized;
  readonly model: string;
  readonly createdAt: string;
};

export type Approval = {
  readonly summary: Localized;
  readonly by: string;
  readonly at: string;
};

export type ReviewState =
  | { readonly kind: "awaiting_draft" }
  | { readonly kind: "drafted"; readonly draft: Draft }
  | { readonly kind: "approved"; readonly draft: Draft | null; readonly approval: Approval }
  | {
      readonly kind: "rejected";
      readonly draft: Draft | null;
      readonly reason: string;
      readonly by: string;
      readonly at: string;
    };

export type Section = {
  readonly id: SectionId;
  readonly verses: VerseRange;
  readonly time: TimeRange;
  readonly review: ReviewState;
};

export type LectureStage =
  | { readonly kind: "awaiting_transcript" }
  | { readonly kind: "transcription_failed"; readonly message: string }
  | {
      readonly kind: "segmented";
      readonly transcript: Transcript;
      readonly occurrences: readonly VerseOccurrence[];
      readonly sections: readonly Section[];
    };

export type Lecture = {
  readonly id: LectureId;
  readonly title: string;
  readonly speaker: string;
  readonly language: "ha" | "yo" | "en";
  readonly recordedOn: string;
  readonly audioUrl: string;
  readonly durationSec: Seconds;
  readonly sample: boolean;
  readonly stage: LectureStage;
};

export type PublishedSection = {
  readonly lectureId: LectureId;
  readonly lectureTitle: string;
  readonly speaker: string;
  readonly sample: boolean;
  readonly sectionId: SectionId;
  readonly verses: VerseRange;
  readonly audioUrl: string;
  readonly time: TimeRange;
  readonly summary: Localized;
  readonly approvedAt: string;
};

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
