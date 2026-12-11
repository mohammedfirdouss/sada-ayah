import { describe, expect, it } from "vitest";
import { lectureId, seconds, type PublishedSection, type SectionId } from "../domain/types";
import { keyToOrdinal, verseKey } from "../domain/verses";
import { askReplySchema, buildAskPrompt, describeAskFailure, parseAskReply } from "./answer";
import type { Question } from "./question";

function source(n: number, summary: PublishedSection["summary"]): PublishedSection {
  const o = keyToOrdinal(verseKey(2, 182 + n));
  return {
    lectureId: lectureId(`lec_${n}`),
    lectureTitle: `Lecture ${n}`,
    speaker: `Sheikh ${n}`,
    sample: true,
    sectionId: `sec_${n}` as SectionId,
    verses: { from: o, to: o },
    media: { kind: "none" },
    language: "ha",
    recordedOn: "2026-03-01",
    time: { start: seconds(62), end: seconds(120) },
    summary,
    approvedAt: "2026-12-01T00:00:00Z",
  };
}

const sources = [
  source(1, { en: "Fasting builds taqwa.", ha: "Azumi yana kawo tsoron Allah." }),
  source(2, { en: "Allah is near to those who call on Him." }),
];
const reply = (fields: Record<string, unknown>) =>
  JSON.stringify({ covered: true, language: "en", answer: "The scholar in Lecture 1 says fasting builds taqwa.", cited: ["S1"], ...fields });

describe("buildAskPrompt", () => {
  it("labels each source and sends every summary language with lecture, speaker, verses and clip", () => {
    const { user, system } = buildAskPrompt({ question: "Why fast?" as Question, sources });
    expect(user).toContain('<explanation id="S1">');
    expect(user).toContain('<explanation id="S2">');
    expect(user).toContain("Lecture: Lecture 1\nSpeaker: Sheikh 1\nVerses: 2:183\nClip: 1:02 - 2:00");
    expect(user).toContain("Hausa: Azumi yana kawo tsoron Allah.");
    expect(user).toContain("<question>\nWhy fast?\n</question>");
    for (const rule of ["only the explanations provided", "Never quote", "fatwa", "the scholar in <lecture title>"]) {
      expect(system).toContain(rule);
    }
  });

  it("limits cited ids to the labels sent", () => {
    const schema = askReplySchema(2) as { properties: { cited: { items: { enum: string[] } } } };
    expect(schema.properties.cited.items.enum).toEqual(["S1", "S2"]);
  });
});

describe("parseAskReply", () => {
  it("maps cited labels back to the sources, deduplicated, in citation order", () => {
    expect(parseAskReply(reply({ cited: ["S2", "S1", "S2"] }), sources, "claude-opus-5-5")).toEqual({
      kind: "answered",
      covered: true,
      language: "en",
      answer: "The scholar in Lecture 1 says fasting builds taqwa.",
      citations: [sources[1], sources[0]],
      model: "claude-opus-5-5",
    });
  });

  it("rejects a citation outside the sources it was given", () => {
    expect(parseAskReply(reply({ cited: ["S1", "S3"] }), sources, "m")).toEqual({ kind: "failed", failure: "invalid_reply" });
    expect(parseAskReply(reply({ cited: ["sec_1"] }), sources, "m")).toEqual({ kind: "failed", failure: "invalid_reply" });
  });

  it("requires a citation for a covered answer, but not for one that says the scholars do not cover it", () => {
    expect(parseAskReply(reply({ cited: [] }), sources, "m")).toEqual({ kind: "failed", failure: "invalid_reply" });
    expect(parseAskReply(reply({ covered: false, cited: [], answer: "Ba a yi bayani ba.", language: "ha" }), sources, "m")).toMatchObject({
      kind: "answered",
      covered: false,
      language: "ha",
      citations: [],
    });
  });

  it("refuses Arabic script, over-long answers and malformed replies", () => {
    expect(parseAskReply(reply({ answer: "The verse says بسم الله" }), sources, "m")).toEqual({ kind: "failed", failure: "quoted_arabic" });
    expect(parseAskReply(reply({ answer: "a".repeat(4001) }), sources, "m")).toEqual({ kind: "failed", failure: "too_long" });
    for (const bad of ["{", "null", reply({ language: "fr" }), reply({ answer: "  " }), reply({ cited: "S1" })]) {
      expect(parseAskReply(bad, sources, "m")).toEqual({ kind: "failed", failure: "invalid_reply" });
    }
  });
});

describe("describeAskFailure", () => {
  it("gives each failure a readable sentence", () => {
    expect(describeAskFailure({ kind: "refused" })).toMatch(/declined/);
    expect(describeAskFailure({ kind: "failed", failure: "timeout" })).toMatch(/too long/);
  });
});
