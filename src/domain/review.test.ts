import { describe, expect, it } from "vitest";
import { lectureId, seconds, sectionId } from "./types";
import type { Approval, Draft, Lecture, ReviewState, Section } from "./types";
import { keyToOrdinal, verseKey, verseRange } from "./verses";
import { publishedSections, review, type ReviewEvent } from "./review";

const DRAFT_1: Draft = {
  summary: { en: "Draft summary EN", ha: "Takaitaccen bayani HA" },
  model: "claude-opus-5-5",
  createdAt: "2026-12-10T10:00:00Z",
};

const DRAFT_2: Draft = {
  summary: { en: "Updated draft EN", ha: "Sabon bayani HA" },
  model: "claude-opus-5-5",
  createdAt: "2026-12-10T10:05:00Z",
};

const APPROVAL_1: Approval = {
  summary: { en: "Approved summary EN", ha: "Ingantaccen bayani HA" },
  by: "mod-1",
  at: "2026-12-10T11:00:00Z",
};

const APPROVAL_RETRY: Approval = {
  summary: { en: "Approved summary EN", ha: "Ingantaccen bayani HA" },
  by: "mod-1",
  at: "2026-12-10T11:01:00Z",
};

const APPROVAL_DIFFERENT: Approval = {
  summary: { en: "Different summary EN", ha: "Ingantaccen bayani HA" },
  by: "mod-2",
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
      { kind: "reject", reason: "Inaccurate translation", by: "mod-1", at: "2026-12-10T11:00:00Z" }
    );
    expect(res).toEqual({
      ok: true,
      state: {
        kind: "rejected",
        draft: DRAFT_1,
        reason: "Inaccurate translation",
        by: "mod-1",
        at: "2026-12-10T11:00:00Z",
      },
    });
  });

  it("approved + reopen -> drafted when draft exists, awaiting_draft when draft is null", () => {
    const withDraft = review(
      { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      { kind: "reopen" }
    );
    expect(withDraft).toEqual({ ok: true, state: { kind: "drafted", draft: DRAFT_1 } });

    const withoutDraft = review(
      { kind: "approved", draft: null, approval: APPROVAL_1 },
      { kind: "reopen" }
    );
    expect(withoutDraft).toEqual({ ok: true, state: { kind: "awaiting_draft" } });
  });

  it("rejected + reopen -> drafted when draft exists, awaiting_draft when draft is null", () => {
    const withDraft = review(
      { kind: "rejected", draft: DRAFT_1, reason: "Needs work", by: "mod-1", at: "2026-12-10T11:00:00Z" },
      { kind: "reopen" }
    );
    expect(withDraft).toEqual({ ok: true, state: { kind: "drafted", draft: DRAFT_1 } });

    const withoutDraft = review(
      { kind: "rejected", draft: null, reason: "Needs work", by: "mod-1", at: "2026-12-10T11:00:00Z" },
      { kind: "reopen" }
    );
    expect(withoutDraft).toEqual({ ok: true, state: { kind: "awaiting_draft" } });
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
      name: "awaiting_draft + reject",
      state: { kind: "awaiting_draft" },
      event: { kind: "reject", reason: "No draft", by: "mod-1", at: "2026-12-10T11:00:00Z" },
    },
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
      name: "approved + draft_ready",
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      event: { kind: "draft_ready", draft: DRAFT_2 },
    },
    {
      name: "approved + reject",
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      event: { kind: "reject", reason: "Too late", by: "mod-1", at: "2026-12-10T11:00:00Z" },
    },
    {
      name: "approved + approve with different summary",
      state: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      event: { kind: "approve", approval: APPROVAL_DIFFERENT },
    },
    {
      name: "rejected + draft_ready",
      state: { kind: "rejected", draft: DRAFT_1, reason: "Bad", by: "mod-1", at: "2026-12-10T11:00:00Z" },
      event: { kind: "draft_ready", draft: DRAFT_2 },
    },
    {
      name: "rejected + approve",
      state: { kind: "rejected", draft: DRAFT_1, reason: "Bad", by: "mod-1", at: "2026-12-10T11:00:00Z" },
      event: { kind: "approve", approval: APPROVAL_1 },
    },
    {
      name: "rejected + reject",
      state: { kind: "rejected", draft: DRAFT_1, reason: "Bad", by: "mod-1", at: "2026-12-10T11:00:00Z" },
      event: { kind: "reject", reason: "Again", by: "mod-1", at: "2026-12-10T11:01:00Z" },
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

describe("publishedSections", () => {
  const r1 = verseRange(keyToOrdinal(verseKey(2, 183)), keyToOrdinal(verseKey(2, 185)));
  const r2 = verseRange(keyToOrdinal(verseKey(2, 186)), keyToOrdinal(verseKey(2, 186)));
  const r3 = verseRange(keyToOrdinal(verseKey(2, 187)), keyToOrdinal(verseKey(2, 187)));
  const r4 = verseRange(keyToOrdinal(verseKey(2, 188)), keyToOrdinal(verseKey(2, 188)));

  function makeLecture(stage: Lecture["stage"]): Lecture {
    return {
      id: lectureId("lec-ramadan-1"),
      title: "Tafsir of Al-Baqarah",
      speaker: "Shaykh Ahmad",
      language: "ha",
      recordedOn: "2026-03-01",
      audioUrl: "https://example.com/audio.mp3",
      durationSec: seconds(3600),
      sample: true,
      stage,
    };
  }

  it("returns empty array when lecture is not segmented", () => {
    expect(publishedSections(makeLecture({ kind: "awaiting_transcript" }))).toEqual([]);
    expect(
      publishedSections(makeLecture({ kind: "transcription_failed", message: "timeout" }))
    ).toEqual([]);
  });

  it("projects only approved sections with approval summary and lecture metadata", () => {
    const sections: Section[] = [
      {
        id: sectionId("sec-1"),
        verses: r1,
        time: { start: seconds(10), end: seconds(300) },
        review: { kind: "awaiting_draft" },
      },
      {
        id: sectionId("sec-2"),
        verses: r2,
        time: { start: seconds(300), end: seconds(600) },
        review: { kind: "drafted", draft: DRAFT_1 },
      },
      {
        id: sectionId("sec-3"),
        verses: r3,
        time: { start: seconds(600), end: seconds(900) },
        review: { kind: "approved", draft: DRAFT_1, approval: APPROVAL_1 },
      },
      {
        id: sectionId("sec-4"),
        verses: r4,
        time: { start: seconds(900), end: seconds(1200) },
        review: {
          kind: "rejected",
          draft: DRAFT_1,
          reason: "Off topic",
          by: "mod-1",
          at: "2026-12-10T11:00:00Z",
        },
      },
    ];

    const lecture = makeLecture({
      kind: "segmented",
      transcript: { languageCode: "ha", words: [] },
      occurrences: [],
      sections,
    });

    const published = publishedSections(lecture);
    expect(published).toEqual([
      {
        lectureId: lecture.id,
        lectureTitle: lecture.title,
        speaker: lecture.speaker,
        sample: true,
        sectionId: sectionId("sec-3"),
        verses: r3,
        audioUrl: lecture.audioUrl,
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

    const lecture = makeLecture({
      kind: "segmented",
      transcript: { languageCode: "ha", words: [] },
      occurrences: [],
      sections: [
        {
          id: sectionId("sec-3"),
          verses: r3,
          time: { start: seconds(600), end: seconds(900) },
          review: reopened.state,
        },
      ],
    });

    expect(publishedSections(lecture)).toEqual([]);
  });
});
