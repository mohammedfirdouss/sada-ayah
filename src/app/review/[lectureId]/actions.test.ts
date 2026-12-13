import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { detailsStamp, newUploadedLecture, sectionStamp } from "@/domain/lecture-commands";
import { lectureId, seconds } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import { getDefaultStore } from "@/store";
import { RedirectSignal, revalidated, signInAs, staffEnv } from "@/test/next-mocks";
import { loadCorpus } from "@/domain/corpus";
import { formatVerseRange } from "@/domain/verses";
import { synth } from "@/matcher/synth";
import { attachTranscript, reviewLecture, type ReviewActionState } from "./actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const ID = lectureId("lec_review_test");
const idle: ReviewActionState = { kind: "idle" };
const submit = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries({ lectureId: ID, ...fields })) form.set(k, v);
  return reviewLecture(idle, form);
};
const current = async () => (await (await getDefaultStore()).getLecture(ID))!.lecture;

beforeAll(async () => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
  await (await getDefaultStore()).insertLecture(
    newUploadedLecture(ID, { kind: "none" }, { title: "T", speaker: "S", language: "ha", recordedOn: "2026-12-01", durationSec: seconds(600) })
  );
});
beforeEach(() => {
  signInAs(null);
  revalidated.length = 0;
});

describe("reviewLecture", () => {
  it("refuses signed-out and upload-only staff before touching the lecture", async () => {
    for (const who of [null, "Musa"] as const) {
      signInAs(who);
      await expect(submit({ intent: "add_section", verses: "2:255", start: "0:10", end: "1:00" })).rejects.toEqual(
        new RedirectSignal(`/signin?next=${encodeURIComponent(`/review/${ID}`)}&need=review`)
      );
    }
    expect((await current()).sections).toEqual([]);
  });

  it("adds a section, publishes it, edits it and revalidates the public pages it touches", async () => {
    signInAs("Amina");
    expect(await submit({ intent: "add_section", verses: "2:255", start: "0:10", end: "1:00" })).toEqual({
      kind: "done",
      message: "Section added.",
    });
    expect(revalidated).toEqual(["/review", "refresh()"]);

    const added = (await current()).sections[0];
    expect(added).toMatchObject({ origin: { kind: "moderator", by: "Amina" }, review: { kind: "awaiting_draft" } });
    expect(added.verses.from).toBe(keyToOrdinal(verseKey(2, 255)));

    revalidated.length = 0;
    const approve = { intent: "approve", sectionId: added.id, seen: sectionStamp(added), summary_ha: "Bayani" };
    expect(await submit(approve)).toEqual({ kind: "done", message: "Saved and published." });
    expect(revalidated).toEqual(["/", `/lecture/${ID}`, "/verse/2/255", "/review", "refresh()"]);
    expect(await submit(approve)).toMatchObject({ kind: "conflict" });

    signInAs("Judge");
    const published = (await current()).sections[0];
    expect(await submit({ ...approve, seen: sectionStamp(published), summary_en: "Explanation" })).toEqual({
      kind: "done",
      message: "Saved and published.",
    });
    expect((await current()).sections[0].review).toMatchObject({
      kind: "approved",
      approval: { by: "Judge", summary: { ha: "Bayani", en: "Explanation" } },
    });
  });

  it("returns a conflict naming who changed the section, keeping the typed text", async () => {
    signInAs("Amina");
    const stale = (await current()).sections[0];
    const res = await submit({ intent: "reopen", sectionId: stale.id, seen: "old-stamp", summary_ha: "mine" });
    expect(res).toMatchObject({ kind: "conflict", values: { ha: "mine" } });
    expect(res.kind === "conflict" && res.message).toMatch(/^Judge approved this section at \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
  });

  it("reports parse errors without saving", async () => {
    signInAs("Amina");
    expect(await submit({ intent: "add_section", verses: "1:7-2:1", start: "0", end: "5" })).toMatchObject({ kind: "error" });
  });
});

describe("reviewLecture: edit_details", () => {
  const DETAILS_ID = lectureId("lec_details_test");
  const lecture = async () => (await (await getDefaultStore()).getLecture(DETAILS_ID))!.lecture;
  const editDetails = async (fields: Record<string, string>) => {
    const form = new FormData();
    const entries = { lectureId: DETAILS_ID, intent: "edit_details", seen: detailsStamp(await lecture()), ...fields };
    for (const [k, v] of Object.entries(entries)) form.set(k, v);
    return reviewLecture(idle, form);
  };
  const details = { title: "Tafsir", speaker: "Sheikh Aminu", recordedOn: "2019-08-30" };

  beforeAll(async () => {
    await (await getDefaultStore()).insertLecture(
      newUploadedLecture(DETAILS_ID, { kind: "none" }, { title: "T", speaker: "S", language: "ha", recordedOn: "2020-11-27", durationSec: seconds(600) })
    );
  });

  it("refuses signed-out and upload-only staff before touching the lecture", async () => {
    for (const who of [null, "Musa"] as const) {
      signInAs(who);
      await expect(editDetails(details)).rejects.toEqual(
        new RedirectSignal(`/signin?next=${encodeURIComponent(`/review/${DETAILS_ID}`)}&need=review`)
      );
    }
    expect(await lecture()).toMatchObject({ title: "T", speaker: "S", recordedOn: "2020-11-27" });
  });

  it("saves the details for a reviewer and records who changed them", async () => {
    signInAs("Amina");
    expect(await editDetails(details)).toEqual({ kind: "done", message: "Details saved." });
    expect(await lecture()).toMatchObject({ ...details, detailsEdited: { by: "Amina" } });
  });

  it("refuses a stale tab with a conflict and an invalid date with an error", async () => {
    signInAs("Judge");
    const stale = await editDetails({ ...details, seen: "old-stamp", title: "Mine" });
    expect(stale).toMatchObject({ kind: "conflict" });
    expect(stale.kind === "conflict" && stale.message).toMatch(/^Amina changed the lecture's details at /);
    expect(await editDetails({ ...details, recordedOn: "2999-01-01" })).toEqual({
      kind: "error",
      message: "The recording date cannot be in the future.",
      values: { ha: "", yo: "", en: "", ig: "" },
    });
    expect((await lecture()).title).toBe("Tafsir");
  });
});

describe("attachTranscript", () => {
  const { transcript } = synth(loadCorpus(), [
    { kind: "filler", language: "ha", wordCount: 20 },
    { kind: "verse", key: "2:255" },
    { kind: "filler", language: "ha", wordCount: 20 },
  ]);
  const json = JSON.stringify({
    language_code: "ar",
    words: transcript.words.map((w) => ({ text: w.text, start: w.time.start, end: w.time.end, type: "word" })),
  });
  const attach = (id: string, text: string) => {
    const form = new FormData();
    form.set("lectureId", id);
    form.set("transcript", new File([text], "t.json", { type: "application/json" }));
    return attachTranscript(idle, form);
  };
  const ATTACH_ID = lectureId("lec_attach_test");

  beforeAll(async () => {
    await (await getDefaultStore()).insertLecture(
      newUploadedLecture(ATTACH_ID, { kind: "none" }, { title: "T", speaker: "S", language: "ha", recordedOn: "2026-12-01", durationSec: seconds(600) })
    );
  });

  it("refuses signed-out and upload-only staff", async () => {
    for (const who of [null, "Musa"] as const) {
      signInAs(who);
      await expect(attach(ATTACH_ID, json)).rejects.toBeInstanceOf(RedirectSignal);
    }
  });

  it("refuses a bad file without touching the lecture", async () => {
    signInAs("Amina");
    expect(await attach(ATTACH_ID, "[1, 2")).toEqual({
      kind: "error",
      message: "Could not use this file: the transcript file is not valid JSON.",
    });
    const stored = (await (await getDefaultStore()).getLecture(ATTACH_ID))!;
    expect([stored.version, stored.lecture.transcription.kind]).toEqual([1, "pending"]);
  });

  it("adds unreviewed matcher sections once, however many times it is attached", async () => {
    signInAs("Amina");
    expect(await attach(ATTACH_ID, json)).toEqual({
      kind: "done",
      message: "Transcript attached. The verse matcher added 1 section to review.",
    });
    expect(revalidated).toEqual(["/review", "refresh()"]);
    expect(await attach(ATTACH_ID, json)).toEqual({ kind: "done", message: "This transcript is already attached." });
    const shifted = JSON.stringify({ ...JSON.parse(json), words: JSON.parse(json).words.map((w: { start: number; end: number }) => ({ ...w, start: w.start + 0.5, end: w.end + 0.5 })) });
    expect(await attach(ATTACH_ID, shifted)).toEqual({
      kind: "error",
      message: "Could not use this file: this lecture already has a different transcript.",
    });
    const stored = (await (await getDefaultStore()).getLecture(ATTACH_ID))!;
    expect(stored.version).toBe(2);
    expect(stored.lecture.sections.map((s) => [formatVerseRange(s.verses), s.origin.kind, s.review.kind])).toEqual([
      ["2:255", "matcher", "awaiting_draft"],
    ]);
  });
});
