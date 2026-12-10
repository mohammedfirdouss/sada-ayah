import { createHash } from "node:crypto";
import type {
  LectureId,
  Seconds,
  SectionId,
  VerseKey,
  VerseOrdinal,
  VerseRange,
} from "./types";

export const SURAH_LENGTHS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109,
  123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60,
  34, 30, 73, 54, 45, 83, 182, 88, 75, 85,
  54, 53, 89, 59, 37, 35, 38, 29, 18, 45,
  60, 49, 62, 55, 78, 96, 29, 22, 24, 13,
  14, 11, 11, 18, 12, 12, 30, 52, 52, 44,
  28, 28, 20, 56, 40, 31, 50, 40, 46, 42,
  29, 19, 36, 25, 22, 17, 19, 26, 30, 20,
  15, 21, 11, 8, 8, 19, 5, 8, 8, 11,
  11, 8, 3, 9, 5, 4, 7, 3, 6, 3,
  5, 4, 5, 6,
];

export const SURAH_COUNT = 114;
export const TOTAL_VERSES = 6236;

// Cumulative offset before each surah (0-indexed: SURAH_OFFSETS[0] = 0 for surah 1).
const SURAH_OFFSETS: readonly number[] = (() => {
  const offsets: number[] = [];
  let sum = 0;
  for (const len of SURAH_LENGTHS) {
    offsets.push(sum);
    sum += len;
  }
  return offsets;
})();

const VERSE_KEY_RE = /^([1-9]\d{0,2}):([1-9]\d{0,2})$/;

export function surahLength(chapter: number): number {
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > SURAH_COUNT) {
    throw new RangeError(`Invalid chapter number: ${chapter}`);
  }
  return SURAH_LENGTHS[chapter - 1];
}

export function parseVerseKey(input: string): VerseKey | null {
  const match = VERSE_KEY_RE.exec(input);
  if (!match) return null;
  const chapter = Number(match[1]);
  const verse = Number(match[2]);
  if (chapter < 1 || chapter > SURAH_COUNT) return null;
  if (verse < 1 || verse > SURAH_LENGTHS[chapter - 1]) return null;
  return `${chapter}:${verse}` as VerseKey;
}

export function verseKey(chapter: number, verse: number): VerseKey {
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > SURAH_COUNT) {
    throw new RangeError(`Invalid chapter: ${chapter}`);
  }
  const max = SURAH_LENGTHS[chapter - 1];
  if (!Number.isInteger(verse) || verse < 1 || verse > max) {
    throw new RangeError(`Invalid verse ${verse} for chapter ${chapter} (1..${max})`);
  }
  return `${chapter}:${verse}` as VerseKey;
}

export function splitVerseKey(key: VerseKey): { chapter: number; verse: number } {
  const sep = key.indexOf(":");
  return {
    chapter: Number(key.slice(0, sep)),
    verse: Number(key.slice(sep + 1)),
  };
}

export function parseVerseOrdinal(n: number): VerseOrdinal | null {
  if (!Number.isInteger(n) || n < 1 || n > TOTAL_VERSES) return null;
  return n as VerseOrdinal;
}

export function verseOrdinal(n: number): VerseOrdinal {
  const parsed = parseVerseOrdinal(n);
  if (parsed === null) {
    throw new RangeError(`Invalid verse ordinal: ${n} (expected 1..${TOTAL_VERSES})`);
  }
  return parsed;
}

export function keyToOrdinal(key: VerseKey): VerseOrdinal {
  const { chapter, verse } = splitVerseKey(key);
  return (SURAH_OFFSETS[chapter - 1] + verse) as VerseOrdinal;
}

export function ordinalToChapterVerse(ordinal: VerseOrdinal): { chapter: number; verse: number } {
  let lo = 0;
  let hi = SURAH_COUNT - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const start = SURAH_OFFSETS[mid] + 1;
    const end = SURAH_OFFSETS[mid] + SURAH_LENGTHS[mid];
    if (ordinal < start) {
      hi = mid - 1;
    } else if (ordinal > end) {
      lo = mid + 1;
    } else {
      return { chapter: mid + 1, verse: ordinal - SURAH_OFFSETS[mid] };
    }
  }
  throw new RangeError(`Ordinal out of bounds: ${ordinal}`);
}

export function ordinalToKey(ordinal: VerseOrdinal): VerseKey {
  const { chapter, verse } = ordinalToChapterVerse(ordinal);
  return `${chapter}:${verse}` as VerseKey;
}

export function chapterOf(ordinal: VerseOrdinal): number {
  return ordinalToChapterVerse(ordinal).chapter;
}

export function verseRange(from: VerseOrdinal, to: VerseOrdinal): VerseRange {
  if (from > to) {
    throw new RangeError(`VerseRange from (${from}) must be <= to (${to})`);
  }
  const fromChapter = chapterOf(from);
  const toChapter = chapterOf(to);
  if (fromChapter !== toChapter) {
    throw new RangeError(
      `VerseRange cannot cross surah boundary (${ordinalToKey(from)} to ${ordinalToKey(to)})`
    );
  }
  return { from, to };
}

export function rangeContains(range: VerseRange, ordinal: VerseOrdinal): boolean {
  return ordinal >= range.from && ordinal <= range.to;
}

export function rangeOverlaps(a: VerseRange, b: VerseRange): boolean {
  return a.from <= b.to && b.from <= a.to;
}

export function formatVerseRange(range: VerseRange): string {
  const start = ordinalToChapterVerse(range.from);
  if (range.from === range.to) {
    return `${start.chapter}:${start.verse}`;
  }
  const end = ordinalToChapterVerse(range.to);
  return `${start.chapter}:${start.verse}-${end.verse}`;
}

export function deriveSectionId(
  lecId: LectureId,
  verses: VerseRange,
  startSec: Seconds
): SectionId {
  const canonicalStart = Math.round(startSec * 100) / 100;
  const hash = createHash("sha256")
    .update(`${lecId}|${verses.from}-${verses.to}|${canonicalStart.toFixed(2)}`)
    .digest("hex")
    .slice(0, 16);
  return `sec_${hash}` as SectionId;
}
