import { publishedSections } from "@/domain/review";
import { explanationsByVerse, type VerseExplanations } from "@/domain/topics";
import type { VerseKey } from "@/domain/types";
import { recentPublishedLectures } from "@/store";

/** Far above the lectures a mosque network will publish this season; past it the oldest drop out of the counts. */
const LECTURE_LIMIT = 2000;

export async function loadExplanations(): Promise<ReadonlyMap<VerseKey, VerseExplanations>> {
  const lectures = await recentPublishedLectures(LECTURE_LIMIT);
  return explanationsByVerse(lectures.flatMap(({ lecture }) => publishedSections(lecture)));
}
