import { describe, expect, it } from "vitest";
import { loadCorpus } from "./corpus";
import { deriveSectionId } from "./section-id";
import { lectureId, seconds } from "./types";
import {
  SURAH_COUNT,
  SURAH_LENGTHS,
  TOTAL_VERSES,
  chapterOf,
  formatVerseRange,
  keyToOrdinal,
  ordinalToChapterVerse,
  ordinalToKey,
  parseVerseKey,
  parseVerseOrdinal,
  rangeContains,
  rangeOverlaps,
  splitVerseKey,
  surahLength,
  verseKey,
  verseOrdinal,
  verseRange,
} from "./verses";

describe("surah length table", () => {
  it("has 114 surahs summing to 6236 verses", () => {
    expect(SURAH_LENGTHS).toHaveLength(SURAH_COUNT);
    const total = SURAH_LENGTHS.reduce((acc, n) => acc + n, 0);
    expect(total).toBe(TOTAL_VERSES);
    expect(total).toBe(6236);
  });

  it("checks known surah lengths", () => {
    expect(surahLength(1)).toBe(7);
    expect(surahLength(2)).toBe(286);
    expect(surahLength(108)).toBe(3);
    expect(surahLength(114)).toBe(6);
    expect(() => surahLength(0)).toThrow();
    expect(() => surahLength(115)).toThrow();
  });
});

describe("verse key and ordinal conversions", () => {
  it("parses valid keys and rejects invalid ones", () => {
    expect(parseVerseKey("1:1")).toBe("1:1");
    expect(parseVerseKey("2:286")).toBe("2:286");
    expect(parseVerseKey("114:6")).toBe("114:6");

    expect(parseVerseKey("")).toBeNull();
    expect(parseVerseKey("0:1")).toBeNull();
    expect(parseVerseKey("1:0")).toBeNull();
    expect(parseVerseKey("1:8")).toBeNull();
    expect(parseVerseKey("115:1")).toBeNull();
    expect(parseVerseKey("01:1")).toBeNull();
    expect(parseVerseKey("2:186:1")).toBeNull();
    expect(parseVerseKey("abc")).toBeNull();
  });

  it("constructs and splits verse keys", () => {
    const k = verseKey(2, 186);
    expect(k).toBe("2:186");
    expect(splitVerseKey(k)).toEqual({ chapter: 2, verse: 186 });
    expect(() => verseKey(1, 8)).toThrow();
    expect(() => verseKey(0, 1)).toThrow();
  });

  it("round-trips every single verse across the entire Quran (1..6236)", () => {
    let expectedOrdinal = 1;
    for (let chapter = 1; chapter <= SURAH_COUNT; chapter++) {
      const len = surahLength(chapter);
      for (let verse = 1; verse <= len; verse++) {
        const key = verseKey(chapter, verse);
        const ord = keyToOrdinal(key);
        expect(ord).toBe(expectedOrdinal);
        expect(ordinalToKey(ord)).toBe(key);
        expect(ordinalToChapterVerse(ord)).toEqual({ chapter, verse });
        expect(chapterOf(ord)).toBe(chapter);
        expectedOrdinal++;
      }
    }
    expect(expectedOrdinal - 1).toBe(TOTAL_VERSES);
  });

  it("handles ordinal boundaries", () => {
    expect(parseVerseOrdinal(1)).toBe(1);
    expect(parseVerseOrdinal(6236)).toBe(6236);
    expect(parseVerseOrdinal(0)).toBeNull();
    expect(parseVerseOrdinal(6237)).toBeNull();
    expect(parseVerseOrdinal(1.5)).toBeNull();
    expect(() => verseOrdinal(0)).toThrow();
    expect(() => verseOrdinal(6237)).toThrow();

    expect(keyToOrdinal(verseKey(1, 1))).toBe(1);
    expect(keyToOrdinal(verseKey(1, 7))).toBe(7);
    expect(keyToOrdinal(verseKey(2, 1))).toBe(8);
    expect(keyToOrdinal(verseKey(114, 6))).toBe(6236);
  });
});

describe("verse ranges", () => {
  it("enforces ordering and single-surah invariant", () => {
    const a = keyToOrdinal(verseKey(2, 183));
    const b = keyToOrdinal(verseKey(2, 185));
    const r = verseRange(a, b);
    expect(r).toEqual({ from: a, to: b });
    expect(formatVerseRange(r)).toBe("2:183-185");
    expect(formatVerseRange(verseRange(a, a))).toBe("2:183");

    expect(() => verseRange(b, a)).toThrow();
    expect(() =>
      verseRange(keyToOrdinal(verseKey(1, 7)), keyToOrdinal(verseKey(2, 1)))
    ).toThrow(/surah/i);
  });

  it("checks containment and overlap", () => {
    const r1 = verseRange(keyToOrdinal(verseKey(2, 183)), keyToOrdinal(verseKey(2, 185)));
    const r2 = verseRange(keyToOrdinal(verseKey(2, 185)), keyToOrdinal(verseKey(2, 186)));
    const r3 = verseRange(keyToOrdinal(verseKey(2, 187)), keyToOrdinal(verseKey(2, 188)));

    expect(rangeContains(r1, keyToOrdinal(verseKey(2, 183)))).toBe(true);
    expect(rangeContains(r1, keyToOrdinal(verseKey(2, 184)))).toBe(true);
    expect(rangeContains(r1, keyToOrdinal(verseKey(2, 186)))).toBe(false);

    expect(rangeOverlaps(r1, r2)).toBe(true);
    expect(rangeOverlaps(r1, r3)).toBe(false);
  });
});

describe("deriveSectionId", () => {
  it("is deterministic for identical inputs and distinct when any input changes", () => {
    const lec = lectureId("lec-1");
    const r = verseRange(keyToOrdinal(verseKey(2, 183)), keyToOrdinal(verseKey(2, 185)));
    const id1 = deriveSectionId(lec, r, seconds(12.5));
    const id2 = deriveSectionId(lec, r, seconds(12.5));
    const id3 = deriveSectionId(lec, r, seconds(12.6));
    const id4 = deriveSectionId(lectureId("lec-2"), r, seconds(12.5));

    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
    expect(id1).not.toBe(id4);
  });
});

describe("committed Quran corpus", () => {
  it("contains all 6236 verses in mushaf order with non-empty text", () => {
    const corpus = loadCorpus();
    expect(corpus).toHaveLength(TOTAL_VERSES);
    for (let i = 0; i < TOTAL_VERSES; i++) {
      const entry = corpus[i];
      const expectedOrd = verseOrdinal(i + 1);
      expect(entry.ordinal).toBe(expectedOrd);
      expect(entry.key).toBe(ordinalToKey(expectedOrd));
      expect(entry.text.trim().length).toBeGreaterThan(0);
    }
  });
});

