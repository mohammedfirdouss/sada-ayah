import { describe, expect, it } from "vitest";
import { normalizeArabicText, normalizeArabicWord, wordsFuzzyEqual } from "./normalize";

describe("normalizeArabicWord", () => {
  it("strips diacritics and tatweel", () => {
    expect(normalizeArabicWord("بِسْمِ")).toBe("بسم");
    expect(normalizeArabicWord("ٱلرَّحْمَـٰنِ")).toBe("الرحمن");
    expect(normalizeArabicWord("الـرحـيـم")).toBe("الرحيم");
  });

  it("unifies alef, hamza, ta marbuta, and alef maqsura", () => {
    expect(normalizeArabicWord("أَعُوذُ")).toBe("اعوذ");
    expect(normalizeArabicWord("إِنَّ")).toBe("ان");
    expect(normalizeArabicWord("آمَنُوا")).toBe("امنوا");
    expect(normalizeArabicWord("مُؤْمِنُونَ")).toBe("مومنون");
    expect(normalizeArabicWord("أُولَئِكَ")).toBe("اوليك");
    expect(normalizeArabicWord("الصَّلَاةَ")).toBe("الصلاه");
    expect(normalizeArabicWord("هُدًى")).toBe("هدي");
  });

  it("drops verse-end markers, digits, and punctuation", () => {
    expect(normalizeArabicWord("العالمين۝٢")).toBe("العالمين");
    expect(normalizeArabicWord("(الرحيم)")).toBe("الرحيم");
    expect(normalizeArabicWord("١٢٣")).toBe("");
    expect(normalizeArabicWord("42")).toBe("");
  });

  it("normalises Latin-script words to empty string", () => {
    expect(normalizeArabicWord("Allah")).toBe("");
    expect(normalizeArabicWord("tafsir")).toBe("");
    expect(normalizeArabicWord("Alhamdulillah")).toBe("");
  });

  it("normalises full Arabic text into token array", () => {
    expect(normalizeArabicText("بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۝١")).toEqual([
      "بسم",
      "الله",
      "الرحمن",
      "الرحيم",
    ]);
  });
});

describe("wordsFuzzyEqual", () => {
  it("accepts exact matches and one-letter errors on words of length >= 4", () => {
    expect(wordsFuzzyEqual("العالمين", "العالمين")).toBe(true);
    expect(wordsFuzzyEqual("العالمين", "العالين")).toBe(true);
    expect(wordsFuzzyEqual("الرحمن", "الرحمان")).toBe(true);
    expect(wordsFuzzyEqual("العالمين", "العالمون")).toBe(true);
  });

  it("rejects two-letter errors and edits on very short words", () => {
    expect(wordsFuzzyEqual("العالمين", "العالون")).toBe(false);
    expect(wordsFuzzyEqual("من", "عن")).toBe(false);
    expect(wordsFuzzyEqual("في", "من")).toBe(false);
  });
});
