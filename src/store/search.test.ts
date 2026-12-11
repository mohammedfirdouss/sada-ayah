import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchQuery, type Question } from "../ask/question";
import { applyCommand, newUploadedLecture } from "../domain/lecture-commands";
import { lectureId, seconds, staffName, type Lecture } from "../domain/types";
import { formatVerseRange, keyToOrdinal, verseKey } from "../domain/verses";
import { buildSampleLectures } from "../samples/lectures";
import { createPgliteClient } from "./db";
import { createLectureStore, type LectureStore } from "./lectures";

let store: LectureStore;
const search = async (question: string, limit = 12) =>
  (await store.searchPublished(searchQuery(question as Question), limit)).map((s) => formatVerseRange(s.verses));

beforeAll(async () => {
  store = createLectureStore(await createPgliteClient());
  for (const lecture of buildSampleLectures()) await store.insertLecture(lecture);
  const o = keyToOrdinal(verseKey(2, 187));
  const drafted = applyCommand(
    newUploadedLecture(lectureId("lec_unreviewed"), { kind: "none" }, {
      title: "Azumi azumi azumi",
      speaker: "Unreviewed",
      language: "ha",
      recordedOn: "2026-12-01",
      durationSec: seconds(600),
    }),
    { kind: "add_section", verses: { from: o, to: o }, time: { start: seconds(0), end: seconds(60) } },
    { name: staffName("Amina"), at: "2026-12-11T10:00:00Z" }
  );
  await store.insertLecture((drafted as { value: Lecture }).value);
});

afterAll(() => store.close());

describe("searchPublished", () => {
  it("ranks a Hausa question by prefix match on the Hausa summary", async () => {
    expect((await search("Me malamai suka ce game da azumi?"))[0]).toBe("2:183-185");
  });

  it("stems English questions against English summaries", async () => {
    expect((await search("What did scholars say about travellers?"))[0]).toBe("2:183-185");
    expect((await search("Tell me about mercy"))[0]).toBe("1:1-4");
  });

  it("boosts sections covering a verse key or surah the question names", async () => {
    expect((await search("What about 2:256?"))[0]).toBe("2:256");
    expect((await search("Explain Al-Fatihah")).slice(0, 2).sort()).toEqual(["1:1-4", "1:5-7"]);
  });

  it("fills with recent published sections when nothing matches, and never returns unapproved ones", async () => {
    const all = await search("zzzz");
    expect(all).toHaveLength(6);
    expect(all).not.toContain("2:187");
    expect(await search("azumi", 2)).toHaveLength(2);
  });

  it("projects through publishedSections, so callers get the approved summary", async () => {
    const [first] = await store.searchPublished(searchQuery("2:255" as Question), 1);
    expect(first).toMatchObject({ sample: true, summary: { en: expect.stringContaining("Ayat al-Kursi") } });
  });

  it("never fails on hostile or odd input, since tsquery syntax cannot reach the query", async () => {
    const alphabet = ["a", "ẹ", "ọ̀", "ƙ", "'", "&", "|", "!", "(", ")", ":", "*", "\\", "<->", " ", "2:255", "ب", "😀", "-"];
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let i = 0; i < 200; i++) {
      const text = Array.from({ length: 1 + Math.floor(next() * 30) }, () => alphabet[Math.floor(next() * alphabet.length)]).join("");
      const query = searchQuery(text as Question);
      expect(query.terms.every((t) => /^[\p{L}\p{M}]{3,}$/u.test(t))).toBe(true);
      expect(await store.searchPublished(query, 3)).toHaveLength(3);
    }
  });
});
