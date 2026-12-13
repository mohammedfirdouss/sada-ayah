import { describe, expect, it } from "vitest";
import { mergeTranscription, newUploadedLecture } from "../domain/lecture-commands";
import { lectureId, seconds, sectionId, type Lecture, type Section, type Transcript } from "../domain/types";
import { keyToOrdinal, verseKey, verseRange } from "../domain/verses";
import {
  buildDraftPrompt,
  draftReplySchema,
  draftRequestFor,
  parseDraftReply,
  sliceTranscriptForSection,
  sourceTextFor,
} from "./draft-prompt";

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

const fasting = verseRange(keyToOrdinal(verseKey(2, 183)), keyToOrdinal(verseKey(2, 184)));
const section: Section = {
  id: sectionId("sec_1"),
  verses: fasting,
  time: { start: seconds(10), end: seconds(30) },
  origin: { kind: "matcher" },
  review: { kind: "awaiting_draft" },
};
const pending: Lecture = {
  ...newUploadedLecture(lectureId("lec_1"), { kind: "none" }, {
    title: "Tafsirin Azumi",
    speaker: "Sheikh Ibrahim",
    language: "ha",
    recordedOn: "2026-12-01",
    durationSec: seconds(60),
  }),
  sections: [section],
};
const transcribed = mergeTranscription(pending, sampleTranscript, { occurrences: [], sections: [] });

describe("sliceTranscriptForSection", () => {
  it("selects words within [start, end) without duplicating boundary words", () => {
    const first = sliceTranscriptForSection(sampleTranscript, { start: seconds(10), end: seconds(30) });
    const next = sliceTranscriptForSection(sampleTranscript, { start: seconds(30), end: seconds(60) });
    expect(first.map((w) => w.text)).toEqual(["Azumi", "farilla", "ne"]);
    expect(next.map((w) => w.text)).toEqual(["Kashi"]);
  });
});

describe("sourceTextFor", () => {
  it("uses the transcript words in the section's span once speech-to-text is done", () => {
    expect(sourceTextFor(transcribed, section, "")).toEqual({ kind: "transcript", text: "Azumi farilla ne" });
  });

  it("reads the explanation-language pass instead of the Arabic one when there is one", () => {
    const arabic: Transcript = { languageCode: "ar", words: [{ text: "الصيام", time: { start: seconds(11), end: seconds(12) } }] };
    const both = mergeTranscription(pending, arabic, { occurrences: [], sections: [] }, sampleTranscript);
    expect(sourceTextFor(both, section, "")).toEqual({ kind: "transcript", text: "Azumi farilla ne" });
  });

  it("prefers the moderator's notes, trimmed, over the transcript", () => {
    expect(sourceTextFor(transcribed, section, "  Malam ya ce azumi farilla ne.  ")).toEqual({
      kind: "notes",
      text: "Malam ya ce azumi farilla ne.",
    });
  });

  it("has nothing to summarise before speech-to-text unless notes are given, or when the span is silent", () => {
    expect(sourceTextFor(pending, section, "   ")).toBeNull();
    expect(sourceTextFor(pending, section, "notes")).toEqual({ kind: "notes", text: "notes" });
    const silent = { ...section, time: { start: seconds(40), end: seconds(60) } };
    expect(sourceTextFor(transcribed, silent, "")).toBeNull();
  });
});

describe("buildDraftPrompt", () => {
  const request = draftRequestFor(transcribed, section, { kind: "transcript", text: "Azumi farilla ne" });

  it("asks for Hausa and English, and adds Yoruba for a Yoruba lecture", () => {
    expect(request.languages).toEqual(["ha", "en"]);
    expect(draftRequestFor({ ...transcribed, language: "yo" }, section, request.source).languages).toEqual(["yo", "en", "ha"]);
    expect(draftRequestFor({ ...transcribed, language: "en" }, section, request.source).languages).toEqual(["en", "ha"]);
    expect(draftRequestFor({ ...transcribed, language: "ig" }, section, request.source).languages).toEqual(["en"]);
  });

  it("is deterministic and carries the lecture, verses, clip and source", () => {
    const prompt = buildDraftPrompt(request);
    expect(buildDraftPrompt(request)).toEqual(prompt);
    expect(prompt.user).toContain("Lecture: Tafsirin Azumi");
    expect(prompt.user).toContain("Speaker: Sheikh Ibrahim");
    expect(prompt.user).toContain("Verses: 2:183-184");
    expect(prompt.user).toContain("Clip: 0:10 - 0:30");
    expect(prompt.user).toContain("Write the summary in: Hausa, English");
    expect(prompt.user).toContain("Speech-to-text transcript:\n<source>\nAzumi farilla ne\n</source>");
  });

  it("forbids adding outside tafsir or Quran text, and asks to say when the source is thin", () => {
    const { system } = buildDraftPrompt(request);
    expect(system).toContain("Summarise only what this scholar said");
    expect(system).toContain("Do not add classical tafsir, hadith, rulings");
    expect(system).toContain("Do not quote, translate or paraphrase the Quran verses");
    expect(system).toContain("set enough_source to false");
  });

  it("labels moderator notes as such", () => {
    const prompt = buildDraftPrompt({ ...request, source: { kind: "notes", text: "n" } });
    expect(prompt.user).toContain("Moderator's notes or rough transcript:\n<source>\nn\n</source>");
  });

  it("requires exactly the requested languages in the reply schema", () => {
    expect(draftReplySchema(["yo", "en", "ha"])).toMatchObject({
      additionalProperties: false,
      properties: { summary: { additionalProperties: false, required: ["yo", "en", "ha"] } },
    });
  });
});

describe("parseDraftReply", () => {
  const reply = (value: unknown) => parseDraftReply(JSON.stringify(value), ["ha", "en"], "claude-opus-5-5");

  it("returns trimmed summaries and the model that wrote them", () => {
    expect(reply({ enough_source: true, reason: "", summary: { ha: " Malam ya bayyana. ", en: "The scholar explains." } })).toEqual({
      kind: "drafted",
      summary: { ha: "Malam ya bayyana.", en: "The scholar explains." },
      model: "claude-opus-5-5",
    });
  });

  it("reports a thin source with the model's reason", () => {
    expect(reply({ enough_source: false, reason: "Only the recitation.", summary: { ha: "", en: "" } })).toEqual({
      kind: "too_thin",
      reason: "Only the recitation.",
    });
  });

  it("refuses broken JSON, a wrong shape, empty or over-long summaries, and Arabic script", () => {
    expect(parseDraftReply("{not json", ["en"], "m")).toEqual({ kind: "failed", failure: "invalid_reply" });
    expect(reply({ summary: { en: "x" } })).toEqual({ kind: "failed", failure: "invalid_reply" });
    expect(reply({ enough_source: true, reason: "", summary: { ha: " ", en: "" } })).toEqual({ kind: "failed", failure: "invalid_reply" });
    expect(reply({ enough_source: true, reason: "", summary: { en: "x".repeat(4001) } })).toEqual({ kind: "failed", failure: "too_long" });
    expect(reply({ enough_source: true, reason: "", summary: { en: "He recited كتب عليكم الصيام" } })).toEqual({
      kind: "failed",
      failure: "quoted_arabic",
    });
  });
});
