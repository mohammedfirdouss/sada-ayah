import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyCommand, newUploadedLecture, sectionStamp } from "@/domain/lecture-commands";
import { lectureId, seconds, staffName, type Lecture } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import type { DraftOutcome, DraftRequest, DraftSectionFn } from "@/pipeline/draft-prompt";
import { getDefaultStore } from "@/store";
import { RedirectSignal, revalidated, signInAs, staffEnv } from "@/test/next-mocks";
import { draftWithAi, type DraftActionState } from "./actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const drafter = vi.hoisted(() => ({ fn: null as DraftSectionFn | null }));
vi.mock("@/pipeline/claude-drafter", () => ({ drafterFromEnv: () => drafter.fn }));

const ID = lectureId("lec_draft_test");
const VERSE = keyToOrdinal(verseKey(2, 183));
const idle: DraftActionState = { kind: "idle" };
const current = async () => (await (await getDefaultStore()).getLecture(ID))!.lecture;
const section = async () => (await current()).sections[0];
const submit = async (fields: Record<string, string> = {}) => {
  const s = await section();
  const form = new FormData();
  for (const [k, v] of Object.entries({ lectureId: ID, sectionId: s.id, seen: sectionStamp(s), ...fields })) form.set(k, v);
  return draftWithAi(idle, form);
};

const requests: DraftRequest[] = [];
function answer(outcome: DraftOutcome) {
  drafter.fn = async (request) => {
    requests.push(request);
    return outcome;
  };
}

beforeAll(async () => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
  const store = await getDefaultStore();
  const lecture = newUploadedLecture(ID, "/api/audio/d", {
    title: "Tafsirin Azumi",
    speaker: "Sheikh",
    language: "ha",
    recordedOn: "2026-12-01",
    durationSec: seconds(600),
  });
  const added = applyCommand(
    lecture,
    { kind: "add_section", verses: { from: VERSE, to: VERSE }, time: { start: seconds(10), end: seconds(120) } },
    { name: staffName("Amina"), at: "2026-12-11T10:00:00Z" }
  );
  await store.insertLecture((added as { value: Lecture }).value);
});

beforeEach(() => {
  signInAs("Amina");
  drafter.fn = null;
  requests.length = 0;
  revalidated.length = 0;
});

describe("draftWithAi", () => {
  it("refuses anyone without the review capability before calling Claude", async () => {
    answer({ kind: "refused" });
    signInAs("Musa");
    await expect(submit({ notes: "x" })).rejects.toBeInstanceOf(RedirectSignal);
    expect(requests).toEqual([]);
  });

  it("says AI drafting is off when no key is configured, and keeps the notes", async () => {
    expect(await submit({ notes: "my notes" })).toEqual({
      kind: "error",
      message: "AI drafting is off: ANTHROPIC_API_KEY is not set on the server.",
      notes: "my notes",
    });
  });

  it("asks for notes when there is no transcript, without calling Claude", async () => {
    answer({ kind: "refused" });
    expect(await submit({ notes: "  " })).toMatchObject({ kind: "error", message: expect.stringMatching(/Paste the scholar's words/) });
    expect(requests).toEqual([]);
  });

  it.each([
    [{ kind: "refused" } as const, /Claude declined/],
    [{ kind: "too_thin", reason: "Only the recitation." } as const, /Not enough of the scholar's explanation to summarise: Only the recitation\./],
    [{ kind: "failed", failure: "timeout" } as const, /took too long/],
    [{ kind: "failed", failure: "api" } as const, /Could not reach Claude/],
  ])("reports %j as a readable message and leaves the section untouched", async (outcome, message) => {
    answer(outcome);
    const before = await section();
    expect(await submit({ notes: "Malam ya ce azumi farilla ne." })).toMatchObject({
      kind: "error",
      message: expect.stringMatching(message),
      notes: "Malam ya ce azumi farilla ne.",
    });
    expect(await section()).toEqual(before);
  });

  it("saves the draft as unreviewed, records the notes it came from, and publishes nothing", async () => {
    answer({ kind: "drafted", summary: { ha: "Bayani", en: "Explanation" }, model: "claude-opus-5-5" });
    expect(await submit({ notes: " Malam ya ce azumi farilla ne. " })).toEqual({
      kind: "done",
      message: "AI draft ready. Check it against the recording, edit it, then approve.",
    });
    expect(requests[0]).toMatchObject({
      languages: ["ha", "en"],
      source: { kind: "notes", text: "Malam ya ce azumi farilla ne." },
    });
    expect((await section()).review).toMatchObject({
      kind: "drafted",
      draft: {
        summary: { ha: "Bayani", en: "Explanation" },
        model: "claude-opus-5-5",
        source: { kind: "notes", text: "Malam ya ce azumi farilla ne.", by: "Amina" },
      },
    });
    expect(revalidated).toEqual(["/review", "refresh()"]);

    const store = await getDefaultStore();
    expect(await store.publishedForVerse(VERSE)).toEqual([]);
    expect((await store.recentPublishedLectures()).map((s) => s.lecture.id)).not.toContain(ID);
  });

  it("refuses a stale form before spending a call", async () => {
    answer({ kind: "refused" });
    expect(await submit({ seen: "old-stamp", notes: "n" })).toMatchObject({ kind: "conflict", notes: "n" });
    expect(requests).toEqual([]);
  });

  it("does not let a draft that finishes after an approval overwrite it", async () => {
    const before = await section();
    drafter.fn = async () => {
      const store = await getDefaultStore();
      await store.mutateLecture(ID, (l) =>
        applyCommand(
          l,
          { kind: "approve", sectionId: before.id, seen: sectionStamp(before), summary: { ha: "Moderator text" } },
          { name: staffName("Judge"), at: "2026-12-11T11:00:00Z" }
        )
      );
      return { kind: "drafted", summary: { ha: "Late draft" }, model: "claude-opus-5-5" };
    };
    expect(await submit({ notes: "n" })).toMatchObject({ kind: "conflict", message: expect.stringMatching(/^Judge approved/) });
    expect((await section()).review).toMatchObject({ kind: "approved", approval: { summary: { ha: "Moderator text" } } });
  });
});
