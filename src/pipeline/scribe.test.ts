import { describe, expect, it } from "vitest";
import { parseScribe, type ScribeResponse } from "./scribe";

describe("parseScribe", () => {
  it("converts Scribe words into a Transcript and drops spacing tokens", () => {
    const raw: ScribeResponse = {
      language_code: "hau",
      words: [
        { text: "يا", start: 0.0, end: 0.4, type: "word" },
        { text: " ", start: 0.4, end: 0.45, type: "spacing" },
        { text: "أيها", start: 0.45, end: 0.9, type: "word" },
        { text: " ", start: 0.9, end: 1.0, type: "spacing" },
        { text: "  Azumi  ", start: 1.0, end: 1.5, type: "word" },
      ],
    };

    const transcript = parseScribe(raw);
    expect(transcript.languageCode).toBe("hau");
    expect(transcript.words).toEqual([
      { text: "يا", time: { start: 0, end: 0.4 } },
      { text: "أيها", time: { start: 0.45, end: 0.9 } },
      { text: "Azumi", time: { start: 1.0, end: 1.5 } },
    ]);
  });

  it("drops whitespace-only word tokens", () => {
    const raw: ScribeResponse = {
      language_code: "eng",
      words: [
        { text: "   ", start: 0, end: 0.1, type: "word" },
        { text: "fasting", start: 0.1, end: 0.5, type: "word" },
      ],
    };
    const transcript = parseScribe(raw);
    expect(transcript.words).toHaveLength(1);
    expect(transcript.words[0].text).toBe("fasting");
  });

  it("rejects empty language_code or invalid timings", () => {
    expect(() => parseScribe({ language_code: "  ", words: [] })).toThrow(/language_code/);
    expect(() =>
      parseScribe({
        language_code: "hau",
        words: [{ text: "bad", start: 2.0, end: 1.0, type: "word" }],
      })
    ).toThrow(/Invalid Scribe word timing/);
    expect(() =>
      parseScribe({
        language_code: "hau",
        words: [{ text: "neg", start: -1, end: 1, type: "word" }],
      })
    ).toThrow(/Invalid Scribe word timing/);
  });
});
