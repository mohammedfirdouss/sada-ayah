import { sameLocalized } from "@/domain/localized";
import type { Localized, Section } from "@/domain/types";
import type { ReviewActionState } from "./actions";

/**
 * Remounts a card's text boxes when what they start from changes (a new draft, an approval, a
 * conflict), and not when only the section's times move, so a time edit never wipes typed text.
 */
export function textKey(section: Section): string {
  return JSON.stringify(section.review);
}

export function savedSummary(section: Section): Localized {
  switch (section.review.kind) {
    case "approved":
      return section.review.approval.summary;
    case "drafted":
      return section.review.draft.summary;
    case "unpublished":
      return section.review.previous.summary;
    case "rejected":
      return section.review.draft?.summary ?? {};
    case "awaiting_draft":
      return {};
  }
}

/**
 * What the summary boxes start with. A refused save keeps exactly what the moderator submitted,
 * cleared boxes included. After a conflict, the other moderator's saved text is returned apart as
 * `theirs`, for reference only.
 */
export function summaryFields(state: ReviewActionState, section: Section): { values: Localized; theirs: Localized | null } {
  const saved = savedSummary(section);
  if ((state.kind !== "conflict" && state.kind !== "error") || !state.values) return { values: saved, theirs: null };
  const theirs = state.kind === "conflict" && !sameLocalized(state.values, saved) ? saved : null;
  return { values: state.values, theirs };
}
