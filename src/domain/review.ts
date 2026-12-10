import type { Approval, Draft, Lecture, Localized, PublishedSection, ReviewState } from "./types";

export type ReviewEvent =
  | { readonly kind: "draft_ready"; readonly draft: Draft }
  | { readonly kind: "approve"; readonly approval: Approval }
  | {
      readonly kind: "reject";
      readonly reason: string;
      readonly by: string;
      readonly at: string;
    }
  | { readonly kind: "reopen" };

export type ReviewResult =
  | { readonly ok: true; readonly state: ReviewState }
  | { readonly ok: false; readonly reason: string };

function sameLocalized(a: Localized, b: Localized): boolean {
  return a.en === b.en && a.ha === b.ha;
}

export function review(state: ReviewState, event: ReviewEvent): ReviewResult {
  switch (state.kind) {
    case "awaiting_draft": {
      if (event.kind === "draft_ready") {
        return { ok: true, state: { kind: "drafted", draft: event.draft } };
      }
      if (event.kind === "approve") {
        return { ok: true, state: { kind: "approved", draft: null, approval: event.approval } };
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
  if (lecture.stage.kind !== "segmented") {
    return [];
  }

  const out: PublishedSection[] = [];
  for (const section of lecture.stage.sections) {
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
