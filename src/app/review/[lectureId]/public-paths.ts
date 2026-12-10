import type { PublicationDiff } from "@/domain/review";
import type { LectureId } from "@/domain/types";
import { ordinalToChapterVerse } from "@/domain/verses";

export const MAX_VERSE_PATHS = 20;

export type RevalidationTarget = { readonly path: string; readonly type?: "page" };

/** Public pages to revalidate after a save. Above 20 verses one route pattern replaces the per-verse paths. */
export function pathsToRevalidate(id: LectureId, diff: PublicationDiff): RevalidationTarget[] {
  if (!diff.changed) return [];
  const verses: RevalidationTarget[] =
    diff.verses.length > MAX_VERSE_PATHS
      ? [{ path: "/verse/[chapter]/[verse]", type: "page" }]
      : diff.verses.map((ordinal) => {
          const { chapter, verse } = ordinalToChapterVerse(ordinal);
          return { path: `/verse/${chapter}/${verse}` };
        });
  return [{ path: "/" }, { path: `/lecture/${id}` }, ...verses];
}
