import type { PublishedLecture } from "./types";

/**
 * "Shaykh Ja'far Maḥmūd Adam" → "shaykh-ja-far-mahmud-adam". Accents fold to ASCII and
 * letters that do not decompose (Hausa ɓ ɗ ƙ, Arabic script) are kept, so every name slugs.
 */
export function speakerSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

export type ScholarProfile = {
  /** As written on the newest lecture. */
  readonly name: string;
  readonly lectures: readonly PublishedLecture[];
  readonly sectionCount: number;
  readonly verseCount: number;
};

/** The published lectures whose speaker slugs to `slug`, in the order given; null when there are none. */
export function scholarProfile(lectures: readonly PublishedLecture[], slug: string): ScholarProfile | null {
  const own = lectures.filter((l) => speakerSlug(l.speaker) === slug);
  if (own.length === 0) return null;
  const sections = own.flatMap((l) => l.sections);
  const verses = new Set<number>();
  for (const s of sections) {
    for (let ord: number = s.verses.from; ord <= s.verses.to; ord++) verses.add(ord);
  }
  return { name: own[0].speaker, lectures: own, sectionCount: sections.length, verseCount: verses.size };
}
