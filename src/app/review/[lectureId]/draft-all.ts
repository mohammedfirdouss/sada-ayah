import type { DraftJob, Section, SectionId } from "@/domain/types";

export const DRAFT_ALL_CONCURRENCY = 3;

type Drafting = {
  readonly section: Pick<Section, "id" | "review">;
  readonly job: DraftJob | null;
  readonly transcriptWords: number;
};

/** Sections "Draft all" covers: awaiting a first draft, not already drafting, with transcript words to draft from. */
export function draftAllCandidates(sections: readonly Drafting[]): SectionId[] {
  return sections
    .filter((s) => s.section.review.kind === "awaiting_draft" && s.job?.kind !== "running" && s.transcriptWords > 0)
    .map((s) => s.section.id);
}

/**
 * Where one requested draft stands, from the page's latest render. `askedJobAt` is the section's job
 * stamp before asking, so a failure left from an earlier attempt is not taken for this one.
 */
export function draftProgress(current: Drafting | undefined, askedJobAt: string | null): "pending" | "drafted" | "failed" {
  if (!current || current.section.review.kind !== "awaiting_draft") return "drafted";
  if (current.job?.kind === "failed" && current.job.at !== askedJobAt) return "failed";
  return "pending";
}

/** Runs `task` over `items`, at most `limit` at a time, in order. */
export async function inPool<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
