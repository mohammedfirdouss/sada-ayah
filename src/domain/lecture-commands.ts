import { createHash } from "node:crypto";
import { isLanguage, sameLocalized } from "./localized";
import { currentDraftJob, isOpen, review, type ReviewEvent } from "./review";
import { deriveSectionId } from "./section-id";
import type {
  Brand,
  DetailsEdit,
  Draft,
  DraftSource,
  Language,
  Lecture,
  LectureId,
  LectureMedia,
  Localized,
  Result,
  Seconds,
  Section,
  SectionId,
  StaffName,
  TimeRange,
  Transcript,
  VerseOccurrence,
  VerseRange,
} from "./types";
import { keyToOrdinal, parseVerseKey, splitVerseKey, verseRange } from "./verses";

/**
 * Fingerprint of what a moderator saw for one section. Forms carry this instead of the lecture
 * version: the lecture holds every section, so a version check would fail a moderator whenever
 * anyone (another moderator, the future drafting pipeline) touched a different section.
 */
export type SectionStamp = Brand<string, "SectionStamp">;

export function sectionStamp(section: Section): SectionStamp {
  const seen = canonicalJson({ verses: section.verses, time: section.time, review: section.review });
  return createHash("sha256").update(seen).digest("hex").slice(0, 16) as SectionStamp;
}

/** Fingerprint of the title, speaker and date a moderator saw, so an edit made from a stale tab is refused. */
export type DetailsStamp = Brand<string, "DetailsStamp">;

export function detailsStamp(lecture: Lecture): DetailsStamp {
  const seen = canonicalJson({ title: lecture.title, speaker: lecture.speaker, recordedOn: lecture.recordedOn });
  return createHash("sha256").update(seen).digest("hex").slice(0, 16) as DetailsStamp;
}

// jsonb does not keep key order, so the stamp must not depend on it.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export type LectureCommand =
  | { readonly kind: "add_section"; readonly verses: VerseRange; readonly time: TimeRange }
  /** Corrects the lecture's title, speaker or recording date. The fields are checked like an upload's. */
  | {
      readonly kind: "edit_details";
      readonly seen: DetailsStamp;
      readonly details: { readonly title: string; readonly speaker: string; readonly recordedOn: string };
    }
  /** On an approved section with different text this is an edit: reopen + approve in one save. */
  | {
      readonly kind: "approve";
      readonly sectionId: SectionId;
      readonly seen: SectionStamp;
      readonly summary: Localized;
    }
  | {
      readonly kind: "reject";
      readonly sectionId: SectionId;
      readonly seen: SectionStamp;
      readonly reason: string;
    }
  | { readonly kind: "reopen"; readonly sectionId: SectionId; readonly seen: SectionStamp }
  /** Moves an open section's start and end. Its id stays, so a matcher re-run still recognises it. */
  | {
      readonly kind: "edit_time";
      readonly sectionId: SectionId;
      readonly seen: SectionStamp;
      readonly time: TimeRange;
    }
  /** Records that the actor asked Claude for a draft. The call runs after the response. */
  | {
      readonly kind: "start_draft";
      readonly sectionId: SectionId;
      readonly seen: SectionStamp;
      readonly source: DraftSource;
    }
  /**
   * A draft or a failure lands only if the section is still exactly as start_draft left it, so a
   * late draft never overwrites an approval, a rejection or a newer request.
   */
  | {
      readonly kind: "draft";
      readonly sectionId: SectionId;
      readonly seen: SectionStamp;
      readonly draft: Draft;
    }
  | {
      readonly kind: "draft_failed";
      readonly sectionId: SectionId;
      readonly seen: SectionStamp;
      readonly message: string;
    };

export type CommandError =
  | { readonly kind: "section_not_found" }
  | { readonly kind: "stale"; readonly current: Section }
  | { readonly kind: "stale_details"; readonly edited: DetailsEdit | null }
  | { readonly kind: "illegal"; readonly reason: string }
  | { readonly kind: "invalid"; readonly reason: string };

export type Actor = { readonly name: StaffName; readonly at: string };

/**
 * Returns the same lecture object when the command changes nothing (a duplicate add_section, an
 * approve repeated with identical text), so the store can skip the write.
 */
export function applyCommand(
  lecture: Lecture,
  command: LectureCommand,
  actor: Actor
): Result<Lecture, CommandError> {
  if (command.kind === "edit_details") return editDetails(lecture, command, actor);
  if (command.kind === "add_section") {
    const { verses, time } = command;
    const timeError = invalidTime(lecture, time);
    if (timeError) return { ok: false, error: timeError };
    const id = deriveSectionId(lecture.id, verses, time.start);
    if (lecture.sections.some((s) => s.id === id)) return { ok: true, value: lecture };
    const section: Section = {
      id,
      verses,
      time,
      origin: { kind: "moderator", by: actor.name, at: actor.at },
      review: { kind: "awaiting_draft" },
    };
    return { ok: true, value: { ...lecture, sections: sortSections([...lecture.sections, section]) } };
  }

  const current = lecture.sections.find((s) => s.id === command.sectionId);
  if (!current) return { ok: false, error: { kind: "section_not_found" } };
  if (sectionStamp(current) !== command.seen) {
    return { ok: false, error: { kind: "stale", current } };
  }
  if (command.kind === "edit_time") return editTime(lecture, current, command.time, actor);

  let state = current.review;
  for (const event of eventsFor(command, current, actor)) {
    const next = review(state, event);
    if (!next.ok) return { ok: false, error: { kind: "illegal", reason: next.reason } };
    state = next.state;
  }
  if (state === current.review) return { ok: true, value: lecture };
  return {
    ok: true,
    value: {
      ...lecture,
      sections: lecture.sections.map((s) => (s.id === current.id ? { ...s, review: state } : s)),
    },
  };
}

function editDetails(
  lecture: Lecture,
  command: Extract<LectureCommand, { kind: "edit_details" }>,
  actor: Actor
): Result<Lecture, CommandError> {
  if (detailsStamp(lecture) !== command.seen) {
    return { ok: false, error: { kind: "stale_details", edited: lecture.detailsEdited ?? null } };
  }
  const parsed = parseLectureDetails(command.details, latestToday(actor.at));
  if (!parsed.ok) return { ok: false, error: { kind: "invalid", reason: Object.values(parsed.error).join(" ") } };
  const { title, speaker, recordedOn } = parsed.value;
  if (title === lecture.title && speaker === lecture.speaker && recordedOn === lecture.recordedOn) {
    return { ok: true, value: lecture };
  }
  return { ok: true, value: { ...lecture, title, speaker, recordedOn, detailsEdited: { by: actor.name, at: actor.at } } };
}

function invalidTime(lecture: Lecture, time: TimeRange): CommandError | null {
  if (time.start >= time.end) return { kind: "invalid", reason: "The section must end after it starts." };
  if (time.end > lecture.durationSec) return { kind: "invalid", reason: "The section ends after the recording ends." };
  return null;
}

/** Only open sections move: a published clip changes only after someone unpublishes it. */
function editTime(lecture: Lecture, current: Section, time: TimeRange, actor: Actor): Result<Lecture, CommandError> {
  const timeError = invalidTime(lecture, time);
  if (timeError) return { ok: false, error: timeError };
  if (!isOpen(current.review)) {
    const reason =
      current.review.kind === "approved"
        ? "Unpublish the section before changing its times."
        : "Reopen the section before changing its times.";
    return { ok: false, error: { kind: "invalid", reason } };
  }
  if (currentDraftJob(current.review, actor.at)?.kind === "running") {
    return { ok: false, error: { kind: "invalid", reason: "Claude is drafting this section. Change its times once the draft is in." } };
  }
  if (current.time.start === time.start && current.time.end === time.end) return { ok: true, value: lecture };
  const sections = lecture.sections.map((s) => (s.id === current.id ? { ...s, time } : s));
  return { ok: true, value: { ...lecture, sections: sortSections(sections) } };
}

function eventsFor(
  command: Exclude<LectureCommand, { kind: "add_section" | "edit_details" | "edit_time" }>,
  current: Section,
  actor: Actor
): readonly ReviewEvent[] {
  switch (command.kind) {
    case "approve": {
      const approve: ReviewEvent = {
        kind: "approve",
        approval: { summary: command.summary, by: actor.name, at: actor.at },
      };
      const isEdit =
        current.review.kind === "approved" &&
        !sameLocalized(current.review.approval.summary, command.summary);
      return isEdit ? [{ kind: "reopen" }, approve] : [approve];
    }
    case "reject":
      return [{ kind: "reject", reason: command.reason, by: actor.name, at: actor.at }];
    case "reopen":
      return [{ kind: "reopen" }];
    case "start_draft":
      return [{ kind: "draft_started", job: { kind: "running", by: actor.name, at: actor.at, source: command.source } }];
    case "draft":
      return [{ kind: "draft_ready", draft: command.draft }];
    case "draft_failed":
      return [{ kind: "draft_failed", message: command.message, at: actor.at }];
  }
}

function sortSections(sections: readonly Section[]): Section[] {
  return [...sections].sort(
    (a, b) => a.time.start - b.time.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export type UploadMeta = {
  readonly title: string;
  readonly speaker: string;
  readonly language: Language;
  readonly recordedOn: string;
  readonly durationSec: Seconds;
};

export type FieldErrors = Readonly<Partial<Record<keyof UploadMeta, string>>>;

export const MAX_TITLE_CHARS = 200;
export const MAX_SPEAKER_CHARS = 120;
export const MAX_DURATION_SEC = 4 * 3600;

export type LectureDetails = Pick<UploadMeta, "title" | "speaker" | "recordedOn">;

/** `today` is the latest date anywhere on Earth (see latestToday), so a date cannot be in the future. */
export function parseLectureDetails(
  input: Readonly<Record<string, unknown>>,
  today: string
): Result<LectureDetails, FieldErrors> {
  const errors: Partial<Record<keyof LectureDetails, string>> = {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const title = text(input.title);
  if (!title) errors.title = "Enter the lecture title.";
  else if (title.length > MAX_TITLE_CHARS) errors.title = `Keep the title under ${MAX_TITLE_CHARS} characters.`;

  const speaker = text(input.speaker);
  if (!speaker) errors.speaker = "Enter the speaker's name.";
  else if (speaker.length > MAX_SPEAKER_CHARS)
    errors.speaker = `Keep the name under ${MAX_SPEAKER_CHARS} characters.`;

  const recordedOn = text(input.recordedOn);
  if (!isIsoDate(recordedOn)) errors.recordedOn = "Enter the date it was recorded.";
  else if (recordedOn > today) errors.recordedOn = "The recording date cannot be in the future.";

  if (Object.keys(errors).length > 0) return { ok: false, error: errors };
  return { ok: true, value: { title, speaker, recordedOn } };
}

export function parseUploadMeta(
  input: Readonly<Record<string, unknown>>,
  today: string
): Result<UploadMeta, FieldErrors> {
  const details = parseLectureDetails(input, today);
  const errors: Partial<Record<keyof UploadMeta, string>> = details.ok ? {} : { ...details.error };

  const language = input.language;
  if (!isLanguage(language)) errors.language = "Choose the lecture's language.";

  const duration = typeof input.durationSec === "number" ? input.durationSec : Number.NaN;
  if (!Number.isFinite(duration) || duration < 1 || duration > MAX_DURATION_SEC) {
    errors.durationSec = "The recording must be between 1 second and 4 hours long.";
  }

  if (!details.ok || Object.keys(errors).length > 0 || !isLanguage(language)) return { ok: false, error: errors };
  return { ok: true, value: { ...details.value, language, durationSec: duration as Seconds } };
}

/**
 * A date is "not in the future" if it has started somewhere on Earth (UTC+14), so a volunteer in
 * Nigeria can enter a lecture recorded tonight whatever the server's timezone.
 */
export function latestToday(now: string): string {
  return new Date(Date.parse(now) + 14 * 3600 * 1000).toISOString().slice(0, 10);
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function newUploadedLecture(id: LectureId, media: LectureMedia, meta: UploadMeta): Lecture {
  return {
    id,
    ...meta,
    media,
    sample: false,
    transcription: { kind: "pending" },
    sections: [],
  };
}

/**
 * The speech-to-text plug-in point. Idempotent. Existing sections are never removed or edited:
 * a matcher section whose id already exists keeps its stored review (including a rejection),
 * and one that overlaps a moderator's section in time is skipped because hand placement wins.
 */
export function mergeTranscription(
  lecture: Lecture,
  transcript: Transcript,
  matched: { readonly occurrences: readonly VerseOccurrence[]; readonly sections: readonly Section[] },
  explanation?: Transcript
): Lecture {
  const ids = new Set(lecture.sections.map((s) => s.id));
  const handPlaced = lecture.sections.filter((s) => s.origin.kind === "moderator");
  const added = matched.sections.filter(
    (m) =>
      !ids.has(m.id) &&
      !handPlaced.some((h) => m.time.start < h.time.end && h.time.start < m.time.end)
  );
  return {
    ...lecture,
    transcription: {
      kind: "done",
      transcript,
      occurrences: matched.occurrences,
      ...(explanation ? { explanation } : {}),
    },
    sections: sortSections([...lecture.sections, ...added]),
  };
}

export const MAX_SECTION_VERSES = 50;

/** "2:183", "2:183-185" or "2:183-2:185". Null for bad keys, cross-surah ranges and over-long ranges. */
export function parseVerseRangeInput(input: string): VerseRange | null {
  const match = /^\s*(\d{1,3}):(\d{1,3})\s*(?:[-–]\s*(?:(\d{1,3}):)?(\d{1,3}))?\s*$/.exec(input);
  if (!match) return null;
  const fromKey = parseVerseKey(`${match[1]}:${match[2]}`);
  if (!fromKey) return null;
  if (match[4] === undefined) {
    const ordinal = keyToOrdinal(fromKey);
    return { from: ordinal, to: ordinal };
  }
  const toChapter = match[3] ?? String(splitVerseKey(fromKey).chapter);
  const toKey = parseVerseKey(`${toChapter}:${match[4]}`);
  if (!toKey) return null;
  const from = keyToOrdinal(fromKey);
  const to = keyToOrdinal(toKey);
  if (to < from || to - from + 1 > MAX_SECTION_VERSES) return null;
  try {
    return verseRange(from, to);
  } catch {
    return null;
  }
}
