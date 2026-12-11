import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PART_SIZE } from "@/audio/bytes";
import { getDefaultAudioStore } from "@/audio/store";
import { loadCorpus } from "@/domain/corpus";
import { formatVerseRange } from "@/domain/verses";
import { synth } from "@/matcher/synth";
import { getDefaultStore } from "@/store";
import { RedirectSignal, revalidated, signInAs, staffEnv } from "@/test/next-mocks";
import { beginUpload, finishUpload, type UploadInput } from "./actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const file = new Uint8Array(PART_SIZE + 10).map((_, i) => i % 251);
file.set([0x49, 0x44, 0x33]);
const input: UploadInput = {
  title: "Tafsir Suratul Baqara",
  speaker: "Malam Sani",
  language: "ha",
  recordedOn: "2026-12-01",
  durationSec: 3600,
  byteLength: file.byteLength,
};

async function redirectOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof RedirectSignal) return err.url;
    throw err;
  }
  throw new Error("expected a redirect");
}

beforeAll(() => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
});
beforeEach(() => signInAs(null));

describe("upload actions", () => {
  it("lets the volunteer start again after a file that is not audio", async () => {
    signInAs("Musa");
    const text = new TextEncoder().encode("just some notes, not a recording");
    const begun = await beginUpload({ ...input, byteLength: text.byteLength });
    if (!begun.ok) throw new Error("begin failed");
    await (await getDefaultAudioStore()).putPart(begun.plan.audioId, 0, text);
    const finish = () => finishUpload(begun.plan.audioId, { ...input, byteLength: text.byteLength });
    expect(await finish()).toMatchObject({ ok: false, restart: true, message: expect.stringMatching(/not an audio format/) });
    expect(await finish()).toEqual({ ok: false, message: "This upload expired. Start again.", restart: true });
  });

  it("send signed-out and review-only staff to sign in", async () => {
    expect(await redirectOf(beginUpload(input))).toBe("/signin?next=%2Fupload&need=upload");
    signInAs("Amina");
    expect(await redirectOf(finishUpload("x", input))).toBe("/signin?next=%2Fupload&need=upload");
  });

  it("returns field errors before any bytes move", async () => {
    signInAs("Musa");
    const res = await beginUpload({ ...input, title: " ", language: "fr", byteLength: 0 });
    expect(res.ok === false && Object.keys(res.errors).sort()).toEqual(["file", "language", "title"]);
  });

  it("creates one lecture however many times the upload is finished", async () => {
    signInAs("Judge");
    const begun = await beginUpload(input);
    if (!begun.ok) throw new Error(JSON.stringify(begun.errors));
    const { audioId, lectureId } = begun.plan;

    expect(await finishUpload(audioId, input)).toEqual({
      ok: false,
      message: "2 part(s) did not arrive. Press Retry to send them again.",
      restart: false,
    });

    const audio = await getDefaultAudioStore();
    await audio.putPart(audioId, 0, file.subarray(0, PART_SIZE));
    await audio.putPart(audioId, 1, file.subarray(PART_SIZE));
    expect(await redirectOf(finishUpload(audioId, input))).toBe(`/review/${lectureId}`);
    expect(await redirectOf(finishUpload(audioId, { ...input, title: "Changed" }))).toBe(`/review/${lectureId}`);
    expect(revalidated).toContain("/review");

    const stored = await (await getDefaultStore()).getLecture(lectureId);
    expect(stored?.version).toBe(1);
    expect(stored?.lecture).toMatchObject({
      title: input.title,
      media: { kind: "audio", audioId },
      sample: false,
      transcription: { kind: "pending" },
      sections: [],
    });
  });

  it("sends uploaders who cannot review to a thank-you notice", async () => {
    signInAs("Musa");
    const begun = await beginUpload({ ...input, byteLength: 100 });
    if (!begun.ok) throw new Error("begin failed");
    await (await getDefaultAudioStore()).putPart(begun.plan.audioId, 0, file.subarray(0, 100));
    expect(await redirectOf(finishUpload(begun.plan.audioId, { ...input, byteLength: 100 }))).toBe("/upload?uploaded=1");
  });

  it("finds verse sections from a transcript uploaded with the audio, or keeps the audio when it is bad", async () => {
    const { transcript } = synth(loadCorpus(), [
      { kind: "filler", language: "ha", wordCount: 20 },
      { kind: "verse", key: "2:255" },
      { kind: "filler", language: "ha", wordCount: 20 },
    ]);
    const good = JSON.stringify({
      language_code: "ar",
      words: transcript.words.map((w) => ({ text: w.text, start: w.time.start, end: w.time.end, type: "word" })),
    });
    signInAs("Judge");
    for (const [json, expected] of [
      [good, { kind: "done" }],
      ["not json", { kind: "failed", message: "the transcript file is not valid JSON" }],
    ] as const) {
      const begun = await beginUpload({ ...input, byteLength: 100 });
      if (!begun.ok) throw new Error("begin failed");
      await (await getDefaultAudioStore()).putPart(begun.plan.audioId, 0, file.subarray(0, 100));
      expect(await redirectOf(finishUpload(begun.plan.audioId, { ...input, byteLength: 100 }, json))).toBe(
        `/review/${begun.plan.lectureId}`
      );
      const { lecture } = (await (await getDefaultStore()).getLecture(begun.plan.lectureId))!;
      expect(lecture.transcription).toMatchObject(expected);
      expect(lecture.sections.map((s) => [formatVerseRange(s.verses), s.origin.kind, s.review.kind])).toEqual(
        expected.kind === "done" ? [["2:255", "matcher", "awaiting_draft"]] : []
      );
    }
  });

  it("tells an upload-only volunteer when their transcript could not be read", async () => {
    signInAs("Musa");
    const begun = await beginUpload({ ...input, byteLength: 100 });
    if (!begun.ok) throw new Error("begin failed");
    await (await getDefaultAudioStore()).putPart(begun.plan.audioId, 0, file.subarray(0, 100));
    expect(await redirectOf(finishUpload(begun.plan.audioId, { ...input, byteLength: 100 }, "{}"))).toBe(
      "/upload?uploaded=1&transcript=failed"
    );
  });
});
