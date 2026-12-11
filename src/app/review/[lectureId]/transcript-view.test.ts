import { describe, expect, it } from "vitest";
import { wordAt, wordRuns, type SpokenWord } from "./transcript-view";

const w = (text: string, start: number, end = start + 0.4): SpokenWord => ({ text, start, end });
const words = [w("Malam", 10), w("ya", 10.5), w("ce", 11), w("بسم", 12), w("الله", 12.5), w("wato", 14)];

describe("wordRuns", () => {
  it("groups consecutive Arabic words into one run and keeps their index", () => {
    expect(wordRuns(words).map((r) => [r.arabic, r.first, r.words.map((x) => x.text).join(" ")])).toEqual([
      [false, 0, "Malam ya ce"],
      [true, 3, "بسم الله"],
      [false, 5, "wato"],
    ]);
  });
});

describe("wordAt", () => {
  it("finds the word being spoken, held through the pause after it", () => {
    expect(wordAt(words, 10)).toBe(0);
    expect(wordAt(words, 10.7)).toBe(1);
    expect(wordAt(words, 13.5)).toBe(4);
  });

  it("lands on the clicked word when the seek or the clock rounds a little early", () => {
    expect(wordAt(words, 10.98)).toBe(2);
  });

  it("is -1 before the first word and after the last one ends", () => {
    expect(wordAt(words, 9.9)).toBe(-1);
    expect(wordAt(words, 14.3)).toBe(5);
    expect(wordAt(words, 15)).toBe(-1);
    expect(wordAt([], 1)).toBe(-1);
  });
});
