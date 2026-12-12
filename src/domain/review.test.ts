import { describe, expect, it } from "vitest";
import { lectureId, seconds, sectionId, staffName } from "./types";
import type { Approval, Draft, Lecture, ReviewState, Section, YouTubeVideoId } from "./types";
import { keyToOrdinal, verseKey, verseRange } from "./verses";
import { currentDraftJob, DRAFT_JOB_STALE_MS, publicationDiff, publishedSections, review, type ReviewEvent } from "./review";

const MOD_1 = staffName("mod-1");
const MOD_2 = staffName("mod-2");

const DRAFT_1: Draft = {
  summary: { en: "Draft summary EN", ha: "Takaitaccen bayani HA" },
  model: "claude-opus-5-5",
  createdAt: "2026-12-10T10:00:00Z",
  source: { kind: "transcript" },
};

const DRAFT_2: Draft = {
  summary: { en: "Updated draft EN", ha: "Sabon bayani HA" },
  model: "claude-opus-5-5",
  createdAt: "2026-12-10T10:05:00Z",
  source: { kind: "transcript" },
};

const APPROVAL_1: Approval = {
  summary: { en: "Approved summary EN", ha: "Ingantaccen bayani HA" },
  by: MOD_1,
  at: "2026-12-10T11:00:00Z",
};

const APPROVAL_RETRY: Approval = {
  summary: { en: "Approved summary EN", ha: "Ingantaccen bayani HA" },
  by: MOD_1,
  at: "2026-12-10T11:01:00Z",
};

const APPROVAL_DIFFERENT: Approval = {
  summary: { en: "Different summary EN", ha: "Ingantaccen bayani HA" },
  by: MOD_2,
  at: "2026-12-10T11:02:00Z",
};

describe("review state machine — allowed transitions", () => {
  it("awaiting_draft + draft_ready -> drafted", () => {
    const res = review({ kind: "awaiting_draft" }, { kind: "draft_ready", draft: DRAFT_1 });
    expect(res).toEqual({ ok: true, state: { kind: "drafted", draft: DRAFT_1 } });
  });

  it("awaiting_draft + approve -> approved with null draft", () => {
    const res = review({ kind: "awaiting_draft" }, { kind: "approve", approval: APPROVAL_1 });
    expect(res).toEqual({
      ok: true,
      state: { kind: "approved", draft: null, approval: APPROVAL_1 },
    });
  });

  it("drafted + draft_ready -> drafted (redraft replaces draft)", () => {
    const res = review(
      { kind: "drafted", draft: DRAFT_1 },
      { kind: "draft_ready", draft: DRAFT_2 }
    );
    expect(res).toEqual({ ok: true, state: { kind: "drafted", draft: DRAFT_2 } });
  });

  it("drafted + approve -> approved preserving draft", () => {
    const res = review(
      { kind: "drafted", draft: DRAFT_1 },
      { kind: "approve", approval: APPROVAL_1 }
    );
    expect(res).toEqual({
      ok: true,
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
    });
  });

  it("drafted + reject -> rejected preserving draft", () => {
    const res = review(
      { kind: "drafted", draft: DRAFT_1 },
      { kind: "reject", reason: "Inaccurate translation", by: MOD_1, at: "2026-12-10T11:00:00Z" }
    );
    expect(res).toEqual({
      ok: true,
      state: {
        kind: "rejected",
        draft: DRAFT_1,
        reason: "Inaccurate translation",
        by: MOD_1,
        at: "2026-12-10T11:00:00Z",
      },
    });
  });

  it("approved + reopen -> unpublished, keeping the approved text and the draft as provenance", () => {
    const withDraft = review(
      { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      { kind: "reopen" }
    );
    expect(withDraft).toEqual({
      ok: true,
      state: { kind: "unpublished", draft: DRAFT_1, previous: APPROVAL_1 },
    });

    const withoutDraft = review(
      { kind: "approved", draft: null, approval: APPROVAL_1 },
      { kind: "reopen" }
    );
    expect(withoutDraft).toEqual({
      ok: true,
      state: { kind: "unpublished", draft: null, previous: APPROVAL_1 },
    });
  });

  it("unpublished + approve -> approved, still carrying the original draft", () => {
    const res = review(
      { kind: "unpublished", draft: DRAFT_1, previous: APPROVAL_1 },
      { kind: "approve", approval: APPROVAL_DIFFERENT }
    );
    expect(res).toEqual({
      ok: true,
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_DIFFERENT },
    });
  });

  it("unpublished + reject -> rejected preserving draft", () => {
    const res = review(
      { kind: "unpublished", draft: DRAFT_1, previous: APPROVAL_1 },
      { kind: "reject", reason: "Wrong verse", by: MOD_2, at: "2026-12-10T12:00:00Z" }
    );
    expect(res).toEqual({
      ok: true,
      state: { kind: "rejected", draft: DRAFT_1, reason: "Wrong verse", by: MOD_2, at: "2026-12-10T12:00:00Z" },
    });
  });

  it("unpublished + draft_ready -> drafted (a requested redraft replaces the text)", () => {
    const res = review(
      { kind: "unpublished", draft: DRAFT_1, previous: APPROVAL_1 },
      { kind: "draft_ready", draft: DRAFT_2 }
    );
    expect(res).toEqual({ ok: true, state: { kind: "drafted", draft: DRAFT_2 } });
  });

  it("rejected + reopen -> drafted when draft exists, awaiting_draft when draft is null", () => {
    const withDraft = review(
      { kind: "rejected", draft: DRAFT_1, reason: "Needs work", by: MOD_1, at: "2026-12-10T11:00:00Z" },
      { kind: "reopen" }
    );
    expect(withDraft).toEqual({ ok: true, state: { kind: "drafted", draft: DRAFT_1 } });

    const withoutDraft = review(
      { kind: "rejected", draft: null, reason: "Needs work", by: MOD_1, at: "2026-12-10T11:00:00Z" },
      { kind: "reopen" }
    );
    expect(withoutDraft).toEqual({ ok: true, state: { kind: "awaiting_draft" } });
  });

  it("awaiting_draft + reject -> rejected with no draft", () => {
    const res = review(
      { kind: "awaiting_draft" },
      { kind: "reject", reason: "Wrong verse", by: MOD_1, at: "2026-12-10T11:00:00Z" }
    );
    expect(res).toEqual({
      ok: true,
      state: { kind: "rejected", draft: null, reason: "Wrong verse", by: MOD_1, at: "2026-12-10T11:00:00Z" },
    });
  });

  it("approved + approve with identical summary -> approved (safe retry)", () => {
    const initial: ReviewState = { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 };
    const res = review(initial, { kind: "approve", approval: APPROVAL_RETRY });
    expect(res).toEqual({ ok: true, state: initial });
  });
});

describe("review state machine — disallowed transitions", () => {
  const disallowedCases: Array<{ name: string; state: ReviewState; event: ReviewEvent }> = [
    {
      name: "awaiting_draft + reopen",
      state: { kind: "awaiting_draft" },
      event: { kind: "reopen" },
    },
    {
      name: "drafted + reopen",
      state: { kind: "drafted", draft: DRAFT_1 },
      event: { kind: "reopen" },
    },
    {
      name: "unpublished + reopen",
      state: { kind: "unpublished", draft: DRAFT_1, previous: APPROVAL_1 },
      event: { kind: "reopen" },
    },
    {
      name: "approved + draft_ready",
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      event: { kind: "draft_ready", draft: DRAFT_2 },
    },
    {
      name: "approved + reject",
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      event: { kind: "reject", reason: "Too late", by: MOD_1, at: "2026-12-10T11:00:00Z" },
    },
    {
      name: "approved + approve with different summary",
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      event: { kind: "approve", approval: APPROVAL_DIFFERENT },
    },
    {
      name: "rejected + draft_ready",
      state: { kind: "rejected", draft: DRAFT_1, reason: "Bad", by: MOD_1, at: "2026-12-10T11:00:00Z" },
      event: { kind: "draft_ready", draft: DRAFT_2 },
    },
    {
      name: "rejected + approve",
      state: { kind: "rejected", draft: DRAFT_1, reason: "Bad", by: MOD_1, at: "2026-12-10T11:00:00Z" },
      event: { kind: "approve", approval: APPROVAL_1 },
    },
    {
      name: "rejected + reject",
      state: { kind: "rejected", draft: DRAFT_1, reason: "Bad", by: MOD_1, at: "2026-12-10T11:00:00Z" },
      event: { kind: "reject", reason: "Again", by: MOD_1, at: "2026-12-10T11:01:00Z" },
    },
  ];

  for (const tc of disallowedCases) {
    it(`rejects ${tc.name}`, () => {
      const res = review(tc.state, tc.event);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason.length).toBeGreaterThan(0);
      }
    });
  }
});

describe("review state machine — AI draft jobs", () => {
  const T0 = "2026-12-10T12:00:00.000Z";
  const later = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();
  const running = { kind: "running", by: MOD_1, at: T0, source: { kind: "transcript" } } as const;

  it("records a running job on an open section and keeps its text", () => {
    expect(review({ kind: "drafted", draft: DRAFT_1 }, { kind: "draft_started", job: running })).toEqual({
      ok: true,
      state: { kind: "drafted", draft: DRAFT_1, job: running },
    });
  });

  it("refuses a second job while one is live, allows one once it is stale", () => {
    const state: ReviewState = { kind: "awaiting_draft", job: running };
    expect(review(state, { kind: "draft_started", job: { ...running, by: MOD_2, at: later(60_000) } }).ok).toBe(false);
    const restart = { ...running, by: MOD_2, at: later(DRAFT_JOB_STALE_MS + 1) };
    expect(review(state, { kind: "draft_started", job: restart })).toEqual({ ok: true, state: { kind: "awaiting_draft", job: restart } });
  });

  it("reads a stale running job as failed", () => {
    const state: ReviewState = { kind: "awaiting_draft", job: running };
    expect(currentDraftJob(state, later(60_000))).toEqual(running);
    expect(currentDraftJob(state, later(DRAFT_JOB_STALE_MS + 1))).toMatchObject({ kind: "failed", by: MOD_1 });
  });

  it("records a failure only on a running job", () => {
    const failed = review({ kind: "awaiting_draft", job: running }, { kind: "draft_failed", message: "No", at: later(1000) });
    expect(failed).toEqual({
      ok: true,
      state: { kind: "awaiting_draft", job: { ...running, kind: "failed", at: later(1000), message: "No" } },
    });
    expect(review({ kind: "awaiting_draft" }, { kind: "draft_failed", message: "No", at: T0 }).ok).toBe(false);
  });

  it("ends the job when the draft lands or a moderator decides", () => {
    const state: ReviewState = { kind: "drafted", draft: DRAFT_1, job: running };
    expect(review(state, { kind: "draft_ready", draft: DRAFT_2 })).toEqual({ ok: true, state: { kind: "drafted", draft: DRAFT_2 } });
    expect(review(state, { kind: "approve", approval: APPROVAL_1 })).toEqual({
      ok: true,
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
    });
  });

  it("never starts a job on a published or rejected section", () => {
    expect(review({ kind: "approved", draft: null, approval: APPROVAL_1 }, { kind: "draft_started", job: running }).ok).toBe(false);
  });
});

describe("publishedSections", () => {
  const r1 = verseRange(keyToOrdinal(verseKey(2, 183)), keyToOrdinal(verseKey(2, 185)));
  const r2 = verseRange(keyToOrdinal(verseKey(2, 186)), keyToOrdinal(verseKey(2, 186)));
  const r3 = verseRange(keyToOrdinal(verseKey(2, 187)), keyToOrdinal(verseKey(2, 187)));
  const r4 = verseRange(keyToOrdinal(verseKey(2, 188)), keyToOrdinal(verseKey(2, 188)));

  function makeLecture(sections: readonly Section[]): Lecture {
    return {
      id: lectureId("lec-ramadan-1"),
      title: "Tafsir of Al-Baqarah",
      speaker: "Shaykh Ahmad",
      language: "ha",
      recordedOn: "2026-03-01",
      media: { kind: "youtube", videoId: "dQw4w9WgXcQ" as YouTubeVideoId, channel: null },
      durationSec: seconds(3600),
      sample: true,
      transcription: { kind: "pending" },
      sections,
    };
  }

  it("returns empty array when lecture has no sections", () => {
    expect(publishedSections(makeLecture([]))).toEqual([]);
  });

  it("projects only approved sections with approval summary and lecture metadata", () => {
    const sections: Section[] = [
      {
        id: sectionId("sec-1"),
        verses: r1,
        time: { start: seconds(10), end: seconds(300) },
        origin: { kind: "matcher" },
        review: { kind: "awaiting_draft" },
      },
      {
        id: sectionId("sec-2"),
        verses: r2,
        time: { start: seconds(300), end: seconds(600) },
        origin: { kind: "matcher" },
        review: { kind: "drafted", draft: DRAFT_1 },
      },
      {
        id: sectionId("sec-3"),
        verses: r3,
        time: { start: seconds(600), end: seconds(900) },
        origin: { kind: "matcher" },
        review: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      },
      {
        id: sectionId("sec-4"),
        verses: r4,
        time: { start: seconds(900), end: seconds(1200) },
        origin: { kind: "matcher" },
        review: {
          kind: "rejected",
          draft: DRAFT_1,
          reason: "Off topic",
          by: MOD_1,
          at: "2026-12-10T11:00:00Z",
        },
      },
    ];

    const lecture = makeLecture(sections);

    const published = publishedSections(lecture);
    expect(published).toEqual([
      {
        lectureId: lecture.id,
        lectureTitle: lecture.title,
        speaker: lecture.speaker,
        language: lecture.language,
        recordedOn: lecture.recordedOn,
        sample: true,
        sectionId: sectionId("sec-3"),
        verses: r3,
        media: lecture.media,
        time: { start: seconds(600), end: seconds(900) },
        summary: APPROVAL_1.summary,
        approvedAt: APPROVAL_1.at,
      },
    ]);
  });

  it("unpublishes a section once it is reopened", () => {
    const initial: ReviewState = { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 };
    const reopened = review(initial, { kind: "reopen" });
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;

    const lecture = makeLecture([
        {
          id: sectionId("sec-3"),
          verses: r3,
          time: { start: seconds(600), end: seconds(900) },
          origin: { kind: "matcher" },
          review: reopened.state,
        },
    ]);

    expect(publishedSections(lecture)).toEqual([]);
  });
});

describe("publicationDiff", () => {
  const r1 = verseRange(keyToOrdinal(verseKey(2, 183)), keyToOrdinal(verseKey(2, 185)));
  const r2 = verseRange(keyToOrdinal(verseKey(2, 255)), keyToOrdinal(verseKey(2, 255)));
  const base: Lecture = {
    id: lectureId("lec-diff"),
    title: "Diff",
    speaker: "S",
    language: "yo",
    recordedOn: "2026-03-01",
    media: { kind: "none" },
    durationSec: seconds(3600),
    sample: false,
    transcription: { kind: "pending" },
    sections: [
      { id: sectionId("a"), verses: r1, time: { start: seconds(0), end: seconds(60) }, origin: { kind: "matcher" }, review: { kind: "awaiting_draft" } },
      { id: sectionId("b"), verses: r2, time: { start: seconds(60), end: seconds(120) }, origin: { kind: "matcher" }, review: { kind: "approved", draft: null, approval: APPROVAL_1 } },
    ],
  };
  const withReview = (id: string, state: ReviewState): Lecture => ({
    ...base,
    sections: base.sections.map((s) => (s.id === id ? { ...s, review: state } : s)),
  });

  it("is unchanged when nothing public moved", () => {
    const rejected = withReview("a", { kind: "rejected", draft: null, reason: "x", by: MOD_1, at: "t" });
    expect(publicationDiff(base, rejected)).toEqual({ changed: false, verses: [] });
  });

  it("lists every verse of a newly published section", () => {
    const published = withReview("a", { kind: "approved", draft: null, approval: APPROVAL_1 });
    expect(publicationDiff(base, published)).toEqual({ changed: true, verses: [r1.from, r1.from + 1, r1.to] });
  });

  it("covers unpublish and edits", () => {
    expect(publicationDiff(base, withReview("b", { kind: "unpublished", draft: null, previous: APPROVAL_1 })).verses).toEqual([r2.from]);
    const edited = withReview("b", { kind: "approved", draft: null, approval: APPROVAL_DIFFERENT });
    expect(publicationDiff(base, edited).verses).toEqual([r2.from]);
  });

  it("covers corrected lecture details on published sections", () => {
    for (const fix of [{ title: "Fixed" }, { speaker: "Fixed" }, { recordedOn: "2019-08-30" }]) {
      expect(publicationDiff(base, { ...base, ...fix }).verses).toEqual([r2.from]);
    }
  });

  it("treats a new lecture as all published sections", () => {
    expect(publicationDiff(null, base).verses).toEqual([r2.from]);
  });
});
