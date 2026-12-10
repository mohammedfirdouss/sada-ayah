import { describe, expect, it } from "vitest";
import { seconds, type Transcript } from "../domain/types";
import { keyToOrdinal, verseKey, verseRange } from "../domain/verses";
import { buildDraftPrompt, sliceTranscriptForSection } from "./draft-prompt";

const sampleTranscript: Transcript = {
  languageCode: "hau",
  words: [
    { text: "Gabatarwa", time: { start: seconds(0), end: seconds(2) } },
    { text: "Azumi", time: { start: seconds(10), end: seconds(11) } },
    { text: "farilla", time: { start: seconds(11), end: seconds(12) } },
    { text: "ne", time: { start: seconds(12), end: seconds(13) } },
    { text: "Kashi", time: { start: seconds(30), end: seconds(31) } },
  ],
};

describe("sliceTranscriptForSection", () => {
  it("selects words within [start, end) without duplicating boundary words", () => {
    const first = sliceTranscriptForSection(sampleTranscript, {
      start: seconds(10),
      end: seconds(30),
    });
    const next = sliceTranscriptForSection(sampleTranscript, {
      start: seconds(30),
      end: seconds(60),
    });

    expect(first.map((w) => w.text)).toEqual(["Azumi", "farilla", "ne"]);
    expect(next.map((w) => w.text)).toEqual(["Kashi"]);
  });
});

describe("buildDraftPrompt", () => {
  it("builds a deterministic prompt with metadata, verse texts, and sliced transcript", () => {
    const range = verseRange(
      keyToOrdinal(verseKey(2, 183)),
      keyToOrdinal(verseKey(2, 184))
    );

    const input = {
      lectureTitle: "Tafsirin Azumi",
      speaker: "Sheikh Ibrahim",
      language: "ha" as const,
      verses: range,
      verseTexts: [
        { key: verseKey(2, 183), text: "يا أيها الذين آمنوا كتب عليكم الصيام" },
        { key: verseKey(2, 184), text: "أياما معدودات" },
      ],
      sectionTime: { start: seconds(10), end: seconds(30) },
      transcript: sampleTranscript,
    };

    const promptA = buildDraftPrompt(input);
    const promptB = buildDraftPrompt(input);
    expect(promptA).toEqual(promptB);

    expect(promptA.system).toContain('{"en": "<English summary>", "ha": "<Hausa summary>"}');
    expect(promptA.user).toContain("Lecture: Tafsirin Azumi");
    expect(promptA.user).toContain("Speaker: Sheikh Ibrahim");
    expect(promptA.user).toContain("Verses: 2:183-184");
    expect(promptA.user).toContain("Clip: 0:10 - 0:30");
    expect(promptA.user).toContain("- 2:183: يا أيها الذين آمنوا كتب عليكم الصيام");
    expect(promptA.user).toContain("Transcript excerpt:\nAzumi farilla ne");
    expect(promptA.user).not.toContain("Gabatarwa");
    expect(promptA.user).not.toContain("Kashi");
  });
});
