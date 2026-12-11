import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyCommand, newUploadedLecture, sectionStamp } from "@/domain/lecture-commands";
import { DRAFT_JOB_STALE_MS } from "@/domain/review";
import { lectureId, seconds, staffName, type Lecture, type LectureId } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import type { DraftOutcome, DraftRequest, DraftSectionFn } from "@/pipeline/draft-prompt";
import { getDefaultStore } from "@/store";
import { RedirectSignal, revalidated, settleAfter, signInAs, staffEnv } from "@/test/next-mocks";
import { draftWithAi, type DraftActionState } from "./actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  ...(await import("@/test/next-mocks")).serverMock,
}));
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const drafter = vi.hoisted(() => ({ fn: null as DraftSectionFn | null }));
vi.mock("@/pipeline/claude-drafter", () => ({ drafterFromEnv: () => drafter.fn }));

const VERSE = keyToOrdinal(verseKey(2, 183));
const idle: DraftActionState = { kind: "idle" };
let ID: LectureId;
let n = 0;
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
/** A drafter that answers only when the test says so, standing in for a slow Claude call. */
function answerLater() {
  let release: (outcome: DraftOutcome) => void = () => {};
  drafter.fn = (request) => {
    requests.push(request);
    return new Promise((resolve) => (release = resolve));
  };
  return (outcome: DraftOutcome) => release(outcome);
}

beforeAll(() => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
});

beforeEach(async () => {
  ID = lectureId(`lec_draft_test_${++n}`);
  const lecture = newUploadedLecture(ID, { kind: "none" }, {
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
  await (await getDefaultStore()).insertLecture((added as { value: Lecture }).value);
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
    await settleAfter();
    expect(requests).toEqual([]);
  });

  it("says AI drafting is off when no key is configured, and keeps the notes", async () => {
    expect(await submit({ notes: "my notes" })).toEqual({
      kind: "error",
      message: "AI drafting is off: ANTHROPIC_API_KEY is not set on the server.",
      notes: "my notes",
    });
  });

  it("asks for notes when there is no transcript, without calling Claude or marking the section", async () => {
    answer({ kind: "refused" });
    expect(await submit({ notes: "  " })).toMatchObject({ kind: "error", message: expect.stringMatching(/Paste the scholar's words/) });
    await settleAfter();
    expect(requests).toEqual([]);
    expect((await section()).review).toEqual({ kind: "awaiting_draft" });
  });

  it("returns before Claude answers, with the request recorded on the section, then saves the draft", async () => {
    const release = answerLater();
    expect(await submit({ notes: " Malam ya ce azumi farilla ne. " })).toEqual({ kind: "started" });
    expect(revalidated).toEqual(["/review", "refresh()"]);
    expect((await section()).review).toEqual({
      kind: "awaiting_draft",
      job: {
        kind: "running",
        by: "Amina",
        at: expect.any(String),
        source: { kind: "notes", text: "Malam ya ce azumi farilla ne.", by: "Amina" },
      },
    });

    release({ kind: "drafted", summary: { ha: "Bayani", en: "Explanation" }, model: "claude-opus-5-5" });
    await settleAfter();
    expect(requests[0]).toMatchObject({ languages: ["ha", "en"], source: { kind: "notes", text: "Malam ya ce azumi farilla ne." } });
    expect((await section()).review).toEqual({
      kind: "drafted",
      draft: {
        summary: { ha: "Bayani", en: "Explanation" },
        model: "claude-opus-5-5",
        createdAt: expect.any(String),
        source: { kind: "notes", text: "Malam ya ce azumi farilla ne.", by: "Amina" },
      },
    });

    const store = await getDefaultStore();
    expect(await store.publishedForVerse(VERSE)).toEqual([]);
    expect((await store.recentPublishedLectures()).map((s) => s.lecture.id)).not.toContain(ID);
  });

  it.each([
    [{ kind: "refused" } as const, /Claude declined/],
    [{ kind: "too_thin", reason: "Only the recitation." } as const, /Not enough of the scholar's explanation to summarise: Only the recitation\./],
    [{ kind: "failed", failure: "timeout" } as const, /took too long/],
    [{ kind: "failed", failure: "api" } as const, /Could not reach Claude/],
  ])("records %j as a readable failure on the section, keeping the notes", async (outcome, message) => {
    answer(outcome);
    expect(await submit({ notes: "Malam ya ce azumi farilla ne." })).toEqual({ kind: "started" });
    await settleAfter();
    expect((await section()).review).toEqual({
      kind: "awaiting_draft",
      job: {
        kind: "failed",
        by: "Amina",
        at: expect.any(String),
        source: { kind: "notes", text: "Malam ya ce azumi farilla ne.", by: "Amina" },
        message: expect.stringMatching(message),
      },
    });
  });

  it("lets a failed draft be retried", async () => {
    answer({ kind: "failed", failure: "api" });
    await submit({ notes: "n" });
    await settleAfter();
    answer({ kind: "drafted", summary: { ha: "Bayani" }, model: "claude-opus-5-5" });
    expect(await submit({ notes: "n" })).toEqual({ kind: "started" });
    await settleAfter();
    expect((await section()).review).toMatchObject({ kind: "drafted", draft: { summary: { ha: "Bayani" } } });
  });

  it("refuses a second request while one is running, without a second call", async () => {
    const release = answerLater();
    await submit({ notes: "n" });
    expect(await submit({ notes: "n" })).toMatchObject({ kind: "error", message: expect.stringMatching(/already drafting/) });
    release({ kind: "refused" });
    await settleAfter();
    expect(requests).toHaveLength(1);
  });

  it("treats a running request older than the stale limit as failed, so drafting can start again", async () => {
    const s = await section();
    const longAgo = new Date(Date.now() - DRAFT_JOB_STALE_MS - 1000).toISOString();
    await (await getDefaultStore()).mutateLecture(ID, (l) =>
      applyCommand(l, { kind: "start_draft", sectionId: s.id, seen: sectionStamp(s), source: { kind: "transcript" } }, { name: staffName("Judge"), at: longAgo })
    );
    answer({ kind: "drafted", summary: { ha: "Bayani" }, model: "claude-opus-5-5" });
    expect(await submit({ notes: "n" })).toEqual({ kind: "started" });
    await settleAfter();
    expect((await section()).review).toMatchObject({ kind: "drafted", draft: { summary: { ha: "Bayani" } } });
  });

  it("refuses a stale form before spending a call", async () => {
    answer({ kind: "refused" });
    expect(await submit({ seen: "old-stamp", notes: "n" })).toMatchObject({ kind: "conflict", notes: "n" });
    await settleAfter();
    expect(requests).toEqual([]);
  });

  it("does not let a draft that finishes after an approval overwrite it", async () => {
    const release = answerLater();
    await submit({ notes: "n" });
    const drafting = await section();
    await (await getDefaultStore()).mutateLecture(ID, (l) =>
      applyCommand(
        l,
        { kind: "approve", sectionId: drafting.id, seen: sectionStamp(drafting), summary: { ha: "Moderator text" } },
        { name: staffName("Judge"), at: "2026-12-11T11:00:00Z" }
      )
    );
    release({ kind: "drafted", summary: { ha: "Late draft" }, model: "claude-opus-5-5" });
    await settleAfter();
    expect((await section()).review).toEqual({
      kind: "approved",
      draft: null,
      approval: { summary: { ha: "Moderator text" }, by: "Judge", at: "2026-12-11T11:00:00Z" },
    });
  });
});
