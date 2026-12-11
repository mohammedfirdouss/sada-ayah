import { describe, expect, it } from "vitest";
import { keyToOrdinal, verseKey } from "../domain/verses";
import { MAX_QUESTION_CHARS, parseQuestion, searchQuery, type Question } from "./question";

const q = (text: string) => text as Question;
const ord = (c: number, v: number) => keyToOrdinal(verseKey(c, v));

describe("parseQuestion", () => {
  it("trims and collapses whitespace", () => {
    expect(parseQuestion("  Me malamai\n suka ce?  ")).toEqual({ ok: true, value: "Me malamai suka ce?" });
  });

  it("refuses empty, non-string and over-long questions", () => {
    expect(parseQuestion("   ")).toEqual({ ok: false, error: "empty" });
    expect(parseQuestion(null)).toEqual({ ok: false, error: "empty" });
    expect(parseQuestion("a".repeat(MAX_QUESTION_CHARS + 1))).toEqual({ ok: false, error: "too_long" });
  });
});

describe("searchQuery", () => {
  it("keeps topic words and drops question framing in each language", () => {
    expect(searchQuery(q("What did our scholars say about patience in hardship?")).terms).toEqual([
      "patience",
      "hardship",
    ]);
    expect(searchQuery(q("Me malamai suka ce game da azumi?")).terms).toEqual(["azumi"]);
    expect(searchQuery(q("Kí ni àwọn olùkọ́ sọ nípa sùúrù?")).terms).toContain("sùúrù");
  });

  it("turns verse keys and ranges into verse ranges", () => {
    expect(searchQuery(q("What about 2:255 and 2:183-185?")).verses).toEqual([
      { from: ord(2, 255), to: ord(2, 255) },
      { from: ord(2, 183), to: ord(2, 185) },
    ]);
    expect(searchQuery(q("verse 2:999")).verses).toEqual([]);
  });

  it("recognises surah names across common spellings", () => {
    const baqarah = [{ from: ord(2, 1), to: ord(2, 286) }];
    expect(searchQuery(q("What is in Al-Baqarah?")).verses).toEqual(baqarah);
    expect(searchQuery(q("Me aka ce a Suratul Bakara?")).verses).toEqual(baqarah);
    expect(searchQuery(q("Explain surah Fatiha")).verses).toEqual([{ from: ord(1, 1), to: ord(1, 7) }]);
    expect(searchQuery(q("Al-Imran and Aal-e-Imran")).verses).toEqual([{ from: ord(3, 1), to: ord(3, 200) }]);
    expect(searchQuery(q("Tafsirin Yasin")).verses).toEqual([{ from: ord(36, 1), to: ord(36, 83) }]);
  });

  it("needs the word surah before short names and prophets' names", () => {
    expect(searchQuery(q("I feel sad about Muhammad")).verses).toEqual([]);
    expect(searchQuery(q("What is in surah Hud?")).verses).toEqual([{ from: ord(11, 1), to: ord(11, 123) }]);
  });
});
