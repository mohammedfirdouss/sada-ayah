import { sameLocalized } from "./localized";
import type {
  Approval,
  Draft,
  Lecture,
  PublishedSection,
  ReviewState,
  StaffName,
  VerseOrdinal,
} from "./types";

export type ReviewEvent =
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

export function review(state: ReviewState, event: ReviewEvent): ReviewResult {
  switch (state.kind) {
    case "awaiting_draft": {
      if (event.kind === "draft_ready") {
        return { ok: true, state: { kind: "drafted", draft: event.draft } };
      }
      if (event.kind === "approve") {
        return { ok: true, state: { kind: "approved", draft: null, approval: event.approval } };
      }
      if (event.kind === "reject") {
        return {
          ok: true,
          state: { kind: "rejected", draft: null, reason: event.reason, by: event.by, at: event.at },
        };
      }
      return {
        ok: false,
        reason: `Cannot apply "${event.kind}" when section is awaiting_draft`,
      };
    }

    case "drafted": {
      if (event.kind === "draft_ready") {
        return { ok: true, state: { kind: "drafted", draft: event.draft } };
      }
      if (event.kind === "approve") {
        return {
          ok: true,
          state: { kind: "approved", draft: state.draft, approval: event.approval },
        };
      }
      if (event.kind === "reject") {
        return {
          ok: true,
          state: {
            kind: "rejected",
            draft: state.draft,
            reason: event.reason,
            by: event.by,
            at: event.at,
          },
        };
      }
      return {
        ok: false,
        reason: `Cannot apply "${event.kind}" when section is drafted`,
      };
    }

    case "approved": {
      if (event.kind === "reopen") {
        return {
          ok: true,
          state: state.draft
            ? { kind: "drafted", draft: state.draft }
            : { kind: "awaiting_draft" },
        };
      }
      if (event.kind === "approve") {
        if (sameLocalized(state.approval.summary, event.approval.summary)) {
          return { ok: true, state };
        }
        return {
          ok: false,
          reason: "Cannot re-approve an already approved section with a different summary",
        };
      }
      return {
        ok: false,
        reason: `Cannot apply "${event.kind}" when section is approved`,
      };
    }

    case "rejected": {
      if (event.kind === "reopen") {
        return {
          ok: true,
          state: state.draft
            ? { kind: "drafted", draft: state.draft }
            : { kind: "awaiting_draft" },
        };
      }
      return {
        ok: false,
        reason: `Cannot apply "${event.kind}" when section is rejected`,
      };
    }
  }
}

export function publishedSections(lecture: Lecture): PublishedSection[] {
  const out: PublishedSection[] = [];
  for (const section of lecture.sections) {
    if (section.review.kind !== "approved") continue;
    out.push({
      lectureId: lecture.id,
      lectureTitle: lecture.title,
      speaker: lecture.speaker,
      sample: lecture.sample,
      sectionId: section.id,
      verses: section.verses,
      audioUrl: lecture.audioUrl,
      time: section.time,
      summary: section.review.approval.summary,
      approvedAt: section.review.approval.at,
    });
  }
  return out;
}

export type PublicationDiff = {
  readonly changed: boolean;
  /** Sorted, deduplicated ordinals covered by any changed section, before or after. */
  readonly verses: readonly VerseOrdinal[];
};

/** Derived from publishedSections() on both sides, so cache invalidation cannot disagree with what is public. */
export function publicationDiff(before: Lecture | null, after: Lecture): PublicationDiff {
  const fingerprint = (s: PublishedSection) =>
    JSON.stringify([s.verses, s.time, s.summary, s.approvedAt, s.lectureTitle, s.speaker]);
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
