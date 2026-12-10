import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { review } from "../domain/review";
import {
  lectureId,
  seconds,
  type Lecture,
  type ReviewState,
  type Section,
} from "../domain/types";
import { deriveSectionId } from "../domain/section-id";
import { keyToOrdinal, verseKey, verseRange } from "../domain/verses";
import { createPgliteClient } from "./db";
import { createLectureStore, type LectureStore } from "./lectures";

function makeSection(
  lecId: string,
  fromKey: [number, number],
  toKey: [number, number],
  startSec: number,
  endSec: number,
  reviewState: ReviewState
): Section {
  const range = verseRange(
    keyToOrdinal(verseKey(fromKey[0], fromKey[1])),
    keyToOrdinal(verseKey(toKey[0], toKey[1]))
  );
  return {
    id: deriveSectionId(lectureId(lecId), range, seconds(startSec)),
    verses: range,
    time: { start: seconds(startSec), end: seconds(endSec) },
    review: reviewState,
  };
}

function approveState(en: string, ha: string, at: string): ReviewState {
  const res = review(
    { kind: "awaiting_draft" },
    { kind: "approve", approval: { summary: { en, ha }, by: "mod-1", at } }
  );
  if (!res.ok) throw new Error(res.reason);
  return res.state;
}

function makeLecture(overrides: Omit<Partial<Lecture>, "id"> & { id: string }): Lecture {
  return {
    id: lectureId(overrides.id),
    title: overrides.title ?? "Tafsir Session",
    speaker: overrides.speaker ?? "Sheikh Ahmad",
    language: overrides.language ?? "ha",
    recordedOn: overrides.recordedOn ?? "2026-03-01",
    audioUrl: overrides.audioUrl ?? "",
    durationSec: overrides.durationSec ?? seconds(1200),
    sample: overrides.sample ?? true,
    stage: overrides.stage ?? { kind: "awaiting_transcript" },
  };
}

describe("LectureStore (PGlite in-memory)", () => {
  let store: LectureStore;

  beforeEach(async () => {
    const client = await createPgliteClient();
    store = createLectureStore(client);
  });

  afterEach(async () => {
    await store.close();
  });

  it("inserts a lecture at version 1 and returns exists on duplicate insert", async () => {
    const lecture = makeLecture({ id: "lec-1", title: "Surah Al-Fatiha" });

    const first = await store.saveLecture(lecture, 0);
    expect(first).toEqual({ kind: "saved", version: 1 });

    const duplicate = await store.saveLecture({ ...lecture, title: "Modified" }, 0);
    expect(duplicate).toEqual({ kind: "exists" });

    const loaded = await store.getLecture(lecture.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.version).toBe(1);
    expect(loaded?.lecture).toEqual(lecture);
  });

  it("returns null for an unknown lecture id", async () => {
    expect(await store.getLecture(lectureId("missing"))).toBeNull();
  });

  it("enforces optimistic concurrency on updates", async () => {
    const lecture = makeLecture({ id: "lec-2", title: "Initial" });
    await store.saveLecture(lecture, 0);

    const updated = await store.saveLecture({ ...lecture, title: "Updated" }, 1);
    expect(updated).toEqual({ kind: "saved", version: 2 });

    const stale = await store.saveLecture({ ...lecture, title: "Stale write" }, 1);
    expect(stale).toEqual({ kind: "conflict", actualVersion: 2 });

    const loaded = await store.getLecture(lecture.id);
    expect(loaded?.version).toBe(2);
    expect(loaded?.lecture.title).toBe("Updated");
  });

  it("returns conflict with null actualVersion when updating a nonexistent lecture", async () => {
    const lecture = makeLecture({ id: "does-not-exist" });
    const res = await store.saveLecture(lecture, 1);
    expect(res).toEqual({ kind: "conflict", actualVersion: null });
  });

  it("lists recent lectures ordered by recordedOn descending with limit", async () => {
    await store.saveLecture(makeLecture({ id: "old", recordedOn: "2025-01-10" }), 0);
    await store.saveLecture(makeLecture({ id: "newest", recordedOn: "2026-04-02" }), 0);
    await store.saveLecture(makeLecture({ id: "mid", recordedOn: "2026-02-15" }), 0);

    const topTwo = await store.recentLectures(2);
    expect(topTwo.map((item) => item.lecture.id)).toEqual(["newest", "mid"]);

    const all = await store.recentLectures(10);
    expect(all.map((item) => item.lecture.id)).toEqual(["newest", "mid", "old"]);
  });

  it("returns only approved sections covering the requested verse", async () => {
    const approvedFasting = makeSection(
      "lec-fasting",
      [2, 183],
      [2, 186],
      0,
      300,
      approveState("Fasting verses explained", "Bayanin azumi", "2026-03-10T10:00:00Z")
    );
    const draftedSection = makeSection("lec-fasting", [2, 185], [2, 185], 300, 450, {
      kind: "drafted",
      draft: {
        summary: { en: "Unapproved draft", ha: "Daftari" },
        model: "claude",
        createdAt: "2026-03-10T09:00:00Z",
      },
    });
    const rejectedSection = makeSection("lec-fasting", [2, 186], [2, 186], 450, 600, {
      kind: "rejected",
      draft: null,
      reason: "Off topic",
      by: "mod-1",
      at: "2026-03-10T11:00:00Z",
    });
    const awaitingSection = makeSection("lec-fasting", [2, 184], [2, 184], 600, 700, {
      kind: "awaiting_draft",
    });

    const lectureA = makeLecture({
      id: "lec-fasting",
      title: "Ramadan Verses",
      stage: {
        kind: "segmented",
        transcript: { languageCode: "ha", words: [] },
        occurrences: [],
        sections: [approvedFasting, draftedSection, rejectedSection, awaitingSection],
      },
    });

    const approvedDua = makeSection(
      "lec-dua",
      [2, 186],
      [2, 186],
      10,
      200,
      approveState("Supplication nearness", "Kusancin addu'a", "2026-03-12T10:00:00Z")
    );
    const lectureB = makeLecture({
      id: "lec-dua",
      title: "Calling Upon Allah",
      stage: {
        kind: "segmented",
        transcript: { languageCode: "en", words: [] },
        occurrences: [],
        sections: [approvedDua],
      },
    });

    const unsegmented = makeLecture({
      id: "lec-raw",
      stage: { kind: "awaiting_transcript" },
    });

    await store.saveLecture(lectureA, 0);
    await store.saveLecture(lectureB, 0);
    await store.saveLecture(unsegmented, 0);

    const for186 = await store.publishedForVerse(keyToOrdinal(verseKey(2, 186)));
    expect(for186).toHaveLength(2);
    expect(for186.map((s) => s.lectureId)).toEqual(["lec-dua", "lec-fasting"]);
    expect(for186[0].summary.en).toBe("Supplication nearness");

    const for184 = await store.publishedForVerse(keyToOrdinal(verseKey(2, 184)));
    expect(for184).toHaveLength(1);
    expect(for184[0].sectionId).toBe(approvedFasting.id);

    const for182 = await store.publishedForVerse(keyToOrdinal(verseKey(2, 182)));
    expect(for182).toHaveLength(0);

    const for187 = await store.publishedForVerse(keyToOrdinal(verseKey(2, 187)));
    expect(for187).toHaveLength(0);
  });
});
