import { speakerSlug } from "./speaker";
import type { PublishedSection } from "./types";
import { ordinalToChapterVerse, verseOrdinal } from "./verses";

export type Speaker = { readonly name: string; readonly slug: string };

/** What the surah page shows beside one verse: who explained it, in how many clips, and whether any is a sample. */
export type VerseExplanations = {
  readonly clips: number;
  readonly speakers: readonly Speaker[];
  readonly sample: boolean;
};

function eachVerse(section: PublishedSection): Array<{ chapter: number; verse: number }> {
  const verses: Array<{ chapter: number; verse: number }> = [];
  for (let ord = section.verses.from; ord <= section.verses.to; ord++) {
    verses.push(ordinalToChapterVerse(verseOrdinal(ord)));
  }
  return verses;
}

/** Surah number → how many distinct verses have at least one approved explanation. */
export function explainedVersesBySurah(sections: readonly PublishedSection[]): Map<number, number> {
  const verses = new Map<number, Set<number>>();
  for (const section of sections) {
    for (const { chapter, verse } of eachVerse(section)) {
      const set = verses.get(chapter) ?? new Set<number>();
      set.add(verse);
      verses.set(chapter, set);
    }
  }
  return new Map([...verses].map(([chapter, set]) => [chapter, set.size]));
}

/** Verse number → its clips and speakers, for the explained verses of one surah. */
export function surahExplanations(
  sections: readonly PublishedSection[],
  chapter: number
): Map<number, VerseExplanations> {
  const byVerse = new Map<number, { clips: number; speakers: Map<string, Speaker>; sample: boolean }>();
  for (const section of sections) {
    for (const v of eachVerse(section)) {
      if (v.chapter !== chapter) continue;
      const entry = byVerse.get(v.verse) ?? { clips: 0, speakers: new Map<string, Speaker>(), sample: false };
      entry.clips += 1;
      entry.sample ||= section.sample;
      const slug = speakerSlug(section.speaker);
      if (!entry.speakers.has(slug)) entry.speakers.set(slug, { name: section.speaker, slug });
      byVerse.set(v.verse, entry);
    }
  }
  return new Map(
    [...byVerse].map(([verse, entry]) => [verse, { clips: entry.clips, speakers: [...entry.speakers.values()], sample: entry.sample }])
  );
}
