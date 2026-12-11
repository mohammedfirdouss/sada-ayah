import { describe, expect, it } from "vitest";
import { scholarProfile, speakerSlug } from "./speaker";
import { lectureId, seconds, type PublishedLecture, type SectionId } from "./types";
import { verseOrdinal, verseRange } from "./verses";

describe("speakerSlug", () => {
  it("lowercases, folds accents and joins words with hyphens", () => {
    expect(speakerSlug("Shaykh Ja'far Maḥmūd Adam")).toBe("shaykh-ja-far-mahmud-adam");
    expect(speakerSlug("  Sample Speaker A (fictional) ")).toBe("sample-speaker-a-fictional");
  });

  it("keeps Hausa hooked letters and Arabic script so no name slugs to nothing", () => {
    expect(speakerSlug("Malam Ɗanladi Ƙofar Mata")).toBe("malam-ɗanladi-ƙofar-mata");
    expect(speakerSlug("الشيخ أبوبكر")).not.toBe("");
  });

  it("gives the same slug to spellings that differ only in case, spacing or accents", () => {
    expect(speakerSlug("Sheikh  Isa Ali Pantami")).toBe(speakerSlug("sheikh isa ali pantamí"));
  });
});

describe("scholarProfile", () => {
  const section = (id: string, from: number, to: number) => ({
    lectureId: lectureId(`lec-${id}`),
    lectureTitle: "T",
    speaker: "x",
    sample: false,
    sectionId: id as SectionId,
    verses: verseRange(verseOrdinal(from), verseOrdinal(to)),
    media: { kind: "none" } as const,
    language: "ha" as const,
    recordedOn: "2026-12-01",
    time: { start: seconds(0), end: seconds(1) },
    summary: { en: "x" },
    approvedAt: "2026-12-01T00:00:00Z",
  });
  const lecture = (id: string, speaker: string, sections: PublishedLecture["sections"]): PublishedLecture => ({
    id: lectureId(id),
    title: `Lecture ${id}`,
    speaker,
    language: "ha",
    recordedOn: "2026-12-01",
    durationSec: seconds(3600),
    sample: false,
    sections,
  });

  it("gathers every lecture by the speaker, however the name was typed, and counts sections and distinct verses", () => {
    const profile = scholarProfile(
      [
        lecture("new", "Malam Musa Ƙofar", [section("a", 10, 12)]),
        lecture("other", "Ustadha Aisha", [section("b", 1, 7)]),
        lecture("old", "malam  musa ƙofar", [section("c", 12, 13), section("d", 20, 20)]),
      ],
      speakerSlug("Malam Musa Ƙofar")
    );
    expect(profile).toMatchObject({ name: "Malam Musa Ƙofar", sectionCount: 3, verseCount: 5 });
    expect(profile?.lectures.map((l) => l.id)).toEqual(["new", "old"]);
  });

  it("is null for a slug with no published lecture", () => {
    expect(scholarProfile([lecture("x", "Someone", [section("a", 1, 1)])], "nobody")).toBeNull();
  });
});
