import { describe, expect, it } from "vitest";
import { loadCorpus } from "../domain/corpus";
import { newUploadedLecture } from "../domain/lecture-commands";
import { lectureId, seconds, type Lecture, type Transcript } from "../domain/types";
import { formatVerseRange } from "../domain/verses";
import { synth } from "../matcher/synth";
import { MAX_TRANSCRIPT_BYTES } from "./scribe";
import { importTranscript, parseTranscriptFile } from "./transcript-import";

const corpus = loadCorpus();

const { transcript, durationSec } = synth(corpus, [
  { kind: "filler", language: "ha", wordCount: 30 },
  { kind: "verse", key: "2:255" },
  { kind: "filler", language: "ha", wordCount: 30 },
]);

function scribeJson(t: Transcript): string {
  return JSON.stringify({
    language_code: t.languageCode,
    words: t.words.map((w) => ({ text: w.text, start: w.time.start, end: w.time.end, type: "word" })),
  });
}

function lecture(duration = durationSec): Lecture {
  return newUploadedLecture(lectureId("lec-import"), { kind: "none" }, {
    title: "T",
    speaker: "S",
    language: "ha",
    recordedOn: "2026-12-01",
    durationSec: seconds(duration),
  });
}

describe("importTranscript", () => {
  it("adds unreviewed matcher sections for the verses in the transcript", () => {
    const res = importTranscript(lecture(), scribeJson(transcript), corpus);
    if (!res.ok) throw new Error(res.error);
    expect(res.value.transcription).toMatchObject({ kind: "done", transcript });
    expect(res.value.sections.map((s) => [formatVerseRange(s.verses), s.origin.kind, s.review.kind])).toEqual([
      ["2:255", "matcher", "awaiting_draft"],
    ]);
  });

  it("returns the same lecture when the same transcript is attached again", () => {
    const once = importTranscript(lecture(), scribeJson(transcript), corpus);
    if (!once.ok) throw new Error(once.error);
    const twice = importTranscript(once.value, scribeJson(transcript), corpus);
    expect(twice.ok && twice.value).toBe(once.value);
  });

  it("keeps an explanation pass beside the Arabic one, and refuses a bad one", () => {
    const explanation = { language_code: "ha", words: [{ text: "Bayani", start: 1, end: 1.5, type: "word" }] };
    const withExplanation = JSON.stringify({ ...JSON.parse(scribeJson(transcript)), explanation });
    const res = importTranscript(lecture(), withExplanation, corpus);
    if (!res.ok) throw new Error(res.error);
    expect(res.value.transcription).toMatchObject({
      kind: "done",
      transcript,
      explanation: { languageCode: "ha", words: [{ text: "Bayani", time: { start: 1, end: 1.5 } }] },
    });
    expect(importTranscript(res.value, withExplanation, corpus)).toEqual({ ok: true, value: res.value });
    expect(importTranscript(res.value, scribeJson(transcript), corpus)).toEqual({
      ok: false,
      error: "this lecture already has a different transcript",
    });

    const late = JSON.stringify({ ...JSON.parse(scribeJson(transcript)), explanation: { ...explanation, words: [{ ...explanation.words[0], start: 9999, end: 9999 }] } });
    expect(importTranscript(lecture(), late, corpus)).toMatchObject({ ok: false, error: expect.stringMatching(/^the explanation transcript has words at/) });
  });

  it.each([
    ["malformed JSON", "{\"language_code\": \"ar\", \"words\": [", /not valid JSON/],
    ["a wrong shape", JSON.stringify({ language_code: "ar", words: [null] }), /every word needs a text string/],
    ["bad timings", JSON.stringify({ language_code: "ar", words: [{ text: "x", start: 3, end: 1, type: "word" }] }), /timing/],
    ["no words", JSON.stringify({ language_code: "ar", words: [] }), /no words/],
    ["a file over the cap", " ".repeat(MAX_TRANSCRIPT_BYTES + 1), /larger than 4 MB/],
  ])("refuses %s with a readable reason", (_name, text, reason) => {
    const res = importTranscript(lecture(), text, corpus);
    expect(res.ok === false && res.error).toMatch(reason);
  });

  it("refuses a transcript with words past the end of the recording", () => {
    const res = parseTranscriptFile(scribeJson(transcript), seconds(30));
    expect(res.ok === false && res.error).toMatch(/words at 0:\d\d but the recording is 0:30 long/);
  });

  it("accepts a last word that ends a moment after the measured length", () => {
    const last = transcript.words.at(-1)!.time.end;
    expect(parseTranscriptFile(scribeJson(transcript), seconds(last - 1)).ok).toBe(true);
  });
});
