import { sameLocalized } from "./localized";
import type {
  Approval,
  Draft,
  DraftJob,
  Lecture,
  PublishedLecture,
  PublishedSection,
  ReviewState,
  Section,
  StaffName,
  VerseOrdinal,
} from "./types";
import { TEMPLATE_MODEL } from "./types";

export type ReviewEvent =
  | { readonly kind: "draft_started"; readonly job: Extract<DraftJob, { kind: "running" }> }
  | { readonly kind: "draft_failed"; readonly message: string; readonly at: string }
  | { readonly kind: "draft_ready"; readonly draft: Draft }
  | { readonly kind: "approve"; readonly approval: Approval }
  | {
      readonly kind: "reject";
      readonly reason: string;
      readonly by: StaffName;
      readonly at: string;
    }
  | { readonly kind: "reopen" };

export type ReviewResult =
  | { readonly ok: true; readonly state: ReviewState }
  | { readonly ok: false; readonly reason: string };

/** States a moderator can still draft, approve or reject. None of them is public. */
export type OpenReviewState = Extract<ReviewState, { kind: "awaiting_draft" | "drafted" | "unpublished" }>;

export function isOpen(state: ReviewState): state is OpenReviewState {
  return state.kind === "awaiting_draft" || state.kind === "drafted" || state.kind === "unpublished";
}

/**
 * Longer than one Claude call can take (120 s, retries included), so a job still running after this
 * died with its server. It then reads as failed and drafting can start again.
 */
export const DRAFT_JOB_STALE_MS = 5 * 60_000;

export function currentDraftJob(state: ReviewState, now: string): DraftJob | null {
  if (!isOpen(state) || !state.job) return null;
  const job = state.job;
  if (job.kind === "running" && Date.parse(now) - Date.parse(job.at) > DRAFT_JOB_STALE_MS) {
    return { ...job, kind: "failed", message: "The AI draft did not finish, so it was dropped. Try again." };
  }
  return job;
}

function illegal(state: ReviewState, event: ReviewEvent): ReviewResult {
  return { ok: false, reason: `Cannot apply "${event.kind}" when section is ${state.kind}` };
}

export function review(state: ReviewState, event: ReviewEvent): ReviewResult {
  if (isOpen(state)) {
    const draft = state.kind === "awaiting_draft" ? null : state.draft;
    switch (event.kind) {
      case "draft_started":
        return currentDraftJob(state, event.job.at)?.kind === "running"
          ? { ok: false, reason: "An AI draft is already running for this section" }
          : { ok: true, state: { ...state, job: event.job } };
      case "draft_failed":
        return state.job?.kind === "running"
          ? { ok: true, state: { ...state, job: { ...state.job, kind: "failed", at: event.at, message: event.message } } }
          : illegal(state, event);
      case "draft_ready":
        return { ok: true, state: { kind: "drafted", draft: event.draft } };
      case "approve":
        return { ok: true, state: { kind: "approved", draft, approval: event.approval } };
      case "reject":
        return {
          ok: true,
          state: { kind: "rejected", draft, reason: event.reason, by: event.by, at: event.at },
        };
      case "reopen":
        return illegal(state, event);
    }
  }

  switch (state.kind) {
    case "approved":
      if (event.kind === "reopen") {
        return { ok: true, state: { kind: "unpublished", draft: state.draft, previous: state.approval } };
      }
      if (event.kind === "approve") {
        return sameLocalized(state.approval.summary, event.approval.summary)
          ? { ok: true, state }
          : { ok: false, reason: "Cannot re-approve an already approved section with a different summary" };
      }
      return illegal(state, event);

    case "rejected":
      if (event.kind === "reopen") {
        return {
          ok: true,
          state: state.draft ? { kind: "drafted", draft: state.draft } : { kind: "awaiting_draft" },
        };
      }
      return illegal(state, event);
  }
}

/** The bulk import's single span over the whole recording, still at 0:00 and still the template's text. */
export function isWholeLesson(lecture: Pick<Lecture, "durationSec">, section: Section): boolean {
  return (
    section.review.kind === "approved" &&
    section.review.draft?.model === TEMPLATE_MODEL &&
    section.time.start === 0 &&
    section.time.end === lecture.durationSec
  );
}

type PublicLectureFields = Omit<Lecture, "transcription">;

export function publishedSections(lecture: PublicLectureFields): PublishedSection[] {
  const out: PublishedSection[] = [];
  for (const section of lecture.sections) {
    if (section.review.kind !== "approved") continue;
    out.push({
      lectureId: lecture.id,
      lectureTitle: lecture.title,
      speaker: lecture.speaker,
      language: lecture.language,
      recordedOn: lecture.recordedOn,
      sample: lecture.sample,
      sectionId: section.id,
      verses: section.verses,
      media: lecture.media,
      time: section.time,
      summary: section.review.approval.summary,
      approvedAt: section.review.approval.at,
      ...(isWholeLesson(lecture, section) ? { wholeLesson: { durationSec: lecture.durationSec } } : {}),
    });
  }
  return out;
}

/** Null until the lecture has an approved section, so an unreviewed upload never appears. */
export function publishedLecture(lecture: PublicLectureFields): PublishedLecture | null {
  const sections = publishedSections(lecture);
  if (sections.length === 0) return null;
  const { id, title, speaker, language, recordedOn, durationSec, sample } = lecture;
  return { id, title, speaker, language, recordedOn, durationSec, sample, sections };
}

export type PublicationDiff = {
  readonly changed: boolean;
  /** Sorted, deduplicated ordinals covered by any changed section, before or after. */
  readonly verses: readonly VerseOrdinal[];
};

/** Derived from publishedSections() on both sides, so cache invalidation cannot disagree with what is public. */
export function publicationDiff(before: Lecture | null, after: Lecture): PublicationDiff {
  const fingerprint = (s: PublishedSection) =>
    JSON.stringify([s.verses, s.time, s.summary, s.approvedAt, s.lectureTitle, s.speaker, s.recordedOn]);
  const beforeById = new Map((before ? publishedSections(before) : []).map((s) => [s.sectionId, s]));
  const afterById = new Map(publishedSections(after).map((s) => [s.sectionId, s]));

  const ordinals = new Set<number>();
  const touch = (s: PublishedSection | undefined) => {
    if (!s) return;
    for (let o: number = s.verses.from; o <= s.verses.to; o++) ordinals.add(o);
  };
  for (const id of new Set([...beforeById.keys(), ...afterById.keys()])) {
    const b = beforeById.get(id);
    const a = afterById.get(id);
    if (b && a && fingerprint(b) === fingerprint(a)) continue;
    touch(b);
    touch(a);
  }
  const verses = [...ordinals].sort((x, y) => x - y) as VerseOrdinal[];
  return { changed: verses.length > 0, verses };
}
