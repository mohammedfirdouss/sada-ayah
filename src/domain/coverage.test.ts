import { describe, expect, it } from "vitest";
import { explainedVersesBySurah, surahExplanations } from "./coverage";
import { lectureId, seconds, type PublishedSection, type SectionId } from "./types";
import { keyToOrdinal, verseKey, verseRange } from "./verses";

function section(
  speaker: string,
  from: [number, number],
  to: [number, number],
  id: string,
  sample = false
): PublishedSection {
  return {
    lectureId: lectureId(`lec-${id}`),
    lectureTitle: "Tafsir",
    speaker,
    sample,
    sectionId: id as SectionId,
    verses: verseRange(keyToOrdinal(verseKey(...from)), keyToOrdinal(verseKey(...to))),
    media: { kind: "none" } as const,
    language: "ha" as const,
    recordedOn: "2026-12-01",
    time: { start: seconds(0), end: seconds(60) },
    summary: { en: "x" },
    approvedAt: "2026-12-01T00:00:00Z",
  };
}

describe("explainedVersesBySurah", () => {
  it("counts distinct verses per surah, so overlapping sections count a verse once", () => {
    const counts = explainedVersesBySurah([
      section("A", [2, 183], [2, 186], "s1"),
      section("B", [2, 185], [2, 187], "s2"),
      section("A", [1, 1], [1, 7], "s3"),
      section("C", [114, 6], [114, 6], "s4"),
    ]);
    expect(Object.fromEntries(counts)).toEqual({ 1: 7, 2: 5, 114: 1 });
  });

  it("has no entry for a surah nobody explained", () => {
    expect(explainedVersesBySurah([]).size).toBe(0);
  });
});

describe("surahExplanations", () => {
  it("gives each explained verse its clip count and distinct speakers", () => {
    const byVerse = surahExplanations(
      [
        section("Malam Musa", [2, 183], [2, 184], "s1"),
        section("Malam Musa", [2, 184], [2, 184], "s2"),
        section("Ustadha Aisha", [2, 184], [2, 185], "s3", true),
        section("Other", [1, 2], [1, 2], "s4"),
      ],
      2
    );
    expect([...byVerse.keys()].sort((a, b) => a - b)).toEqual([183, 184, 185]);
    expect(byVerse.get(184)).toEqual({
      clips: 3,
      speakers: [
        { name: "Malam Musa", slug: "malam-musa" },
        { name: "Ustadha Aisha", slug: "ustadha-aisha" },
      ],
      sample: true,
    });
    expect(byVerse.get(183)).toEqual({
      clips: 1,
      speakers: [{ name: "Malam Musa", slug: "malam-musa" }],
      sample: false,
    });
  });
});
