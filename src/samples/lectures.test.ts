import { describe, expect, it } from "vitest";
import { publishedSections } from "../domain/review";
import { formatVerseRange, keyToOrdinal, verseKey } from "../domain/verses";
import { createLectureStore, createPgliteClient } from "../store";
import { seedSampleLectures } from "../../scripts/seed";
import { buildSampleLectures } from "./lectures";

describe("Sample lectures and idempotent seeding", () => {
  it("parses raw Scribe transcripts, runs the matcher, and approves expected verse ranges", () => {
    const lectures = buildSampleLectures();
    expect(lectures).toHaveLength(3);

    for (const lecture of lectures) {
      expect(lecture.sample).toBe(true);
      expect(lecture.speaker).toMatch(/fictional/i);
      expect(lecture.media).toEqual({ kind: "none" });
      expect(lecture.transcription.kind).toBe("done");
      expect(lecture.sections.every((s) => s.origin.kind === "matcher")).toBe(true);
    }

    const rangesById = Object.fromEntries(
      lectures.map((lec) => [
        lec.id,
        publishedSections(lec).map((sec) => formatVerseRange(sec.verses)),
      ])
    );

    expect(rangesById["sample-ramadan-fasting"]).toEqual(["2:183-185", "2:186"]);
    expect(rangesById["sample-al-fatihah"]).toEqual(["1:1-4", "1:5-7"]);
    expect(rangesById["sample-ayat-al-kursi"]).toEqual(["2:255", "2:256"]);
  });

  it("seeds idempotently and serves published sections by verse", async () => {
    const client = await createPgliteClient();
    const store = createLectureStore(client);

    try {
      const first = await seedSampleLectures(store);
      expect(first.inserted).toHaveLength(3);
      expect(first.skipped).toHaveLength(0);

      const second = await seedSampleLectures(store);
      expect(second.inserted).toHaveLength(0);
      expect(second.skipped).toHaveLength(3);

      const recent = await store.recentPublishedLectures(10);
      expect(recent).toHaveLength(3);

      const for2186 = await store.publishedForVerse(keyToOrdinal(verseKey(2, 186)));
      expect(for2186).toHaveLength(1);
      expect(for2186[0].sample).toBe(true);
      expect(for2186[0].media).toEqual({ kind: "none" });

      const for11 = await store.publishedForVerse(keyToOrdinal(verseKey(1, 1)));
      expect(for11).toHaveLength(1);
      expect(for11[0].lectureId).toBe("sample-al-fatihah");

      const for2255 = await store.publishedForVerse(keyToOrdinal(verseKey(2, 255)));
      expect(for2255).toHaveLength(1);
      expect(for2255[0].lectureId).toBe("sample-ayat-al-kursi");
    } finally {
      await store.close();
    }
  });
});
