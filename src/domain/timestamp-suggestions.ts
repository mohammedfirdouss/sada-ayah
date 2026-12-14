import { randomUUID } from "node:crypto";
import { applyCommand, sectionStamp, type Actor, type CommandError } from "./lecture-commands";
import { isWholeLesson } from "./review";
import type { Lecture, Result, Seconds, Section, SectionId, TimestampSuggestion, VerseOrdinal } from "./types";

/** Pending suggestions one lecture holds before new ones are refused, so spam cannot grow a document without bound. */
export const MAX_PENDING_PER_LECTURE = 30;

export type SuggestionInput = { readonly sectionId: SectionId; readonly verse: VerseOrdinal; readonly startSec: Seconds };

export function pendingSuggestions(lecture: Lecture): TimestampSuggestion[] {
  return (lecture.timestampSuggestions ?? []).filter((s) => s.status === "pending");
}

/** A visitor's suggestion, stored pending. Only a whole-lesson section takes one, for a verse it covers, at a time inside the video. */
export function suggestTimestamp(lecture: Lecture, input: SuggestionInput, at: string): Result<Lecture, string> {
  const section = lecture.sections.find((s) => s.id === input.sectionId);
  if (!section || !isWholeLesson(lecture, section)) return { ok: false, error: "This lesson no longer takes suggestions." };
  // The start moves for the whole section, so only its first verse can set it; a later verse would
  // make the earlier verses' clips start past their own explanation.
  if (input.verse !== section.verses.from) {
    return { ok: false, error: "Suggest where the lesson's first verse is explained." };
  }
  if (!(input.startSec > 0 && input.startSec < lecture.durationSec)) {
    return { ok: false, error: "Enter a time inside the video." };
  }
  const pending = pendingSuggestions(lecture);
  if (pending.some((s) => s.sectionId === input.sectionId && s.verse === input.verse && s.startSec === input.startSec)) {
    return { ok: true, value: lecture };
  }
  if (pending.length >= MAX_PENDING_PER_LECTURE) {
    return { ok: false, error: "This lesson has many suggestions waiting for a moderator. Try again later." };
  }
  const suggestion: TimestampSuggestion = { id: randomUUID(), ...input, createdAt: at, status: "pending" };
  return { ok: true, value: { ...lecture, timestampSuggestions: [...(lecture.timestampSuggestions ?? []), suggestion] } };
}

/**
 * Moves the whole-lesson section's start to the suggested time and keeps its published text:
 * reopen, edit_time, approve, so every command's checks apply. The end stays the end of the video.
 */
export function acceptSuggestion(lecture: Lecture, suggestionId: string, actor: Actor): Result<Lecture, CommandError> {
  const suggestion = pendingSuggestions(lecture).find((s) => s.id === suggestionId);
  if (!suggestion) return { ok: false, error: { kind: "invalid", reason: "This suggestion was already handled." } };
  const section = lecture.sections.find((s) => s.id === suggestion.sectionId);
  if (!section || section.review.kind !== "approved") {
    return { ok: false, error: { kind: "invalid", reason: "The section is no longer published, so the suggestion cannot apply." } };
  }
  // A moderator edit or an earlier accept has changed the section since: never overwrite it.
  if (!isWholeLesson(lecture, section) || suggestion.verse !== section.verses.from) {
    return { ok: false, error: { kind: "invalid", reason: "The section changed after this suggestion; dismiss it." } };
  }
  const summary = section.review.approval.summary;
  let next = lecture;
  const step = (build: (current: Section) => Parameters<typeof applyCommand>[1]): CommandError | null => {
    const current = next.sections.find((s) => s.id === section.id)!;
    const result = applyCommand(next, build(current), actor);
    if (!result.ok) return result.error;
    next = result.value;
    return null;
  };
  const error =
    step((s) => ({ kind: "reopen", sectionId: s.id, seen: sectionStamp(s) })) ??
    step((s) => ({ kind: "edit_time", sectionId: s.id, seen: sectionStamp(s), time: { start: suggestion.startSec, end: s.time.end } })) ??
    step((s) => ({ kind: "approve", sectionId: s.id, seen: sectionStamp(s), summary }));
  if (error) return { ok: false, error };
  return { ok: true, value: mark(next, suggestionId, "accepted") };
}

export function dismissSuggestion(lecture: Lecture, suggestionId: string): Result<Lecture, CommandError> {
  if (!pendingSuggestions(lecture).some((s) => s.id === suggestionId)) {
    return { ok: false, error: { kind: "invalid", reason: "This suggestion was already handled." } };
  }
  return { ok: true, value: mark(lecture, suggestionId, "dismissed") };
}

function mark(lecture: Lecture, id: string, status: TimestampSuggestion["status"]): Lecture {
  return {
    ...lecture,
    timestampSuggestions: (lecture.timestampSuggestions ?? []).map((s) => (s.id === id ? { ...s, status } : s)),
  };
}
