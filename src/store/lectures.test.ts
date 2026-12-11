import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { review } from "../domain/review";
import {
  lectureId,
  seconds,
  staffName,
  type Lecture,
  type ReviewState,
  type Section,
} from "../domain/types";
import { deriveSectionId } from "../domain/section-id";
import { keyToOrdinal, verseKey, verseRange } from "../domain/verses";
import { createPgliteClient } from "./db";
import { createLectureStore, MAX_ATTEMPTS, type LectureStore } from "./lectures";
import type { SqlClient } from "./db";

/** Lets a rival writer bump the row's version just before each of our compare-and-swap updates. */
function withRivalWrite(inner: SqlClient, rivalWrites: number) {
  const state = {
    rivalWrites,
    client: {
      async query<T>(sql: string, params?: readonly unknown[]) {
        if (state.rivalWrites > 0 && sql.includes("where id = $1 and version = $3")) {
          state.rivalWrites--;
          await inner.query(
            `update lectures set version = version + 1, doc = jsonb_set(doc, '{title}', '"Rival"') where id = $1`,
            [params?.[0]]
          );
        }
        return inner.query<T>(sql, params);
      },
      close: () => inner.close(),
    } satisfies SqlClient,
  };
  return state;
}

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
    origin: { kind: "matcher" },
    review: reviewState,
  };
}

function approveState(en: string, ha: string, at: string): ReviewState {
  const res = review(
    { kind: "awaiting_draft" },
    { kind: "approve", approval: { summary: { en, ha }, by: staffName("mod-1"), at } }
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
    media: overrides.media ?? { kind: "none" },
    durationSec: overrides.durationSec ?? seconds(1200),
    sample: overrides.sample ?? true,
    transcription: overrides.transcription ?? { kind: "pending" },
    sections: overrides.sections ?? [],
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

    expect(await store.insertLecture(lecture)).toBe("inserted");
    expect(await store.insertLecture({ ...lecture, title: "Modified" })).toBe("exists");

    const loaded = await store.getLecture(lecture.id);
    expect(loaded?.version).toBe(1);
    expect(loaded?.lecture).toEqual(lecture);
  });

  it("returns null for an unknown lecture id", async () => {
    expect(await store.getLecture(lectureId("missing"))).toBeNull();
  });

  it("mutates through a pure change and reports saved, unchanged, refused and not_found", async () => {
    const lecture = makeLecture({ id: "lec-2", title: "Initial" });
    await store.insertLecture(lecture);

    const saved = await store.mutateLecture(lecture.id, (l) => ({ ok: true, value: { ...l, title: "Updated" } }));
    expect(saved).toMatchObject({ kind: "saved", version: 2, before: { title: "Initial" }, after: { title: "Updated" } });

    expect(await store.mutateLecture(lecture.id, (l) => ({ ok: true, value: l }))).toMatchObject({ kind: "unchanged" });
    expect(await store.mutateLecture(lecture.id, () => ({ ok: false, error: "nope" }))).toEqual({
      kind: "refused",
      error: "nope",
    });
    expect(await store.mutateLecture(lectureId("ghost"), (l) => ({ ok: true, value: l }))).toEqual({
      kind: "not_found",
    });
    expect((await store.getLecture(lecture.id))?.version).toBe(2);
  });

  it("re-runs the change on the latest doc after losing a version race", async () => {
    const client = await createPgliteClient();
    const racing = withRivalWrite(client, 1);
    const raced = createLectureStore(racing.client);
    try {
      const lecture = makeLecture({ id: "lec-race", title: "Base" });
      await raced.insertLecture(lecture);
      const seenTitles: string[] = [];
      const res = await raced.mutateLecture(lecture.id, (l) => {
        seenTitles.push(l.title);
        return { ok: true, value: { ...l, speaker: "Mine" } };
      });
      expect(seenTitles).toEqual(["Base", "Rival"]);
      expect(res).toMatchObject({ kind: "saved", version: 3 });
      const stored = await raced.getLecture(lecture.id);
      expect([stored?.lecture.title, stored?.lecture.speaker]).toEqual(["Rival", "Mine"]);
    } finally {
      await raced.close();
    }
  });

  it("gives up as contended after MAX_ATTEMPTS lost races, and a refusal on the fresh doc wins", async () => {
    const client = await createPgliteClient();
    const racing = withRivalWrite(client, Infinity);
    const raced = createLectureStore(racing.client);
    try {
      const lecture = makeLecture({ id: "lec-busy" });
      await raced.insertLecture(lecture);
      let calls = 0;
      const res = await raced.mutateLecture(lecture.id, (l) => {
        calls++;
        return { ok: true, value: { ...l, speaker: "Mine" } };
      });
      expect(res).toEqual({ kind: "contended" });
      expect(calls).toBe(MAX_ATTEMPTS);

      racing.rivalWrites = 1;
      const stale = await raced.mutateLecture(lecture.id, (l) =>
        l.title === "Rival" ? { ok: false, error: "stale" } : { ok: true, value: { ...l, speaker: "Mine" } }
      );
      expect(stale).toEqual({ kind: "refused", error: "stale" });
    } finally {
      await raced.close();
    }
  });

  it("queues lectures with no sections or open sections, oldest first, without loading transcripts", async () => {
    const approved = makeSection("q-done", [2, 255], [2, 255], 0, 60, approveState("a", "b", "2026-03-10T10:00:00Z"));
    const open = makeSection("q-open", [2, 255], [2, 255], 0, 60, { kind: "awaiting_draft" });
    const unpublished = makeSection("q-unpublished", [2, 255], [2, 255], 0, 60, {
      kind: "unpublished",
      draft: null,
      previous: { summary: { ha: "b" }, by: staffName("mod-1"), at: "2026-03-10T10:00:00Z" },
    });
    await store.insertLecture(makeLecture({ id: "q-empty", title: "Empty" }));
    await store.insertLecture(makeLecture({ id: "q-done", sections: [approved] }));
    await store.insertLecture(makeLecture({ id: "q-open", sections: [open, approved], sample: false, language: "yo" }));
    await store.insertLecture(makeLecture({ id: "q-unpublished", sections: [unpublished] }));

    const queue = await store.reviewQueue();
    expect(queue.map((q) => [q.id, q.transcription, q.counts])).toEqual([
      ["q-empty", "pending", { open: 0, approved: 0, rejected: 0 }],
      ["q-open", "pending", { open: 1, approved: 1, rejected: 0 }],
      ["q-unpublished", "pending", { open: 1, approved: 0, rejected: 0 }],
    ]);
    expect(queue[1]).toMatchObject({ language: "yo", sample: false, recordedOn: "2026-03-01" });
  });

  it("says a lecture is published only when it has an approved section", async () => {
    await store.insertLecture(makeLecture({
      id: "p-yes",
      sections: [makeSection("p-yes", [2, 255], [2, 255], 0, 60, approveState("a", "b", "2026-03-10T10:00:00Z"))],
    }));
    await store.insertLecture(makeLecture({
      id: "p-no",
      sections: [makeSection("p-no", [2, 255], [2, 255], 0, 60, { kind: "drafted", draft: { summary: { ha: "x" }, model: "m", createdAt: "t", source: { kind: "transcript" } } })],
    }));
    expect(await store.isLecturePublished("p-yes")).toBe(true);
    expect(await store.isLecturePublished("p-no")).toBe(false);
    expect(await store.isLecturePublished("p-missing")).toBe(false);
  });

  it("finds a clip only while its own section is published, even inside a published lecture", async () => {
    const approved = makeSection("c-1", [2, 186], [2, 186], 0, 60, approveState("Near", "Kusa", "2026-03-10T10:00:00Z"));
    const drafted = makeSection("c-1", [2, 187], [2, 187], 60, 120, {
      kind: "drafted",
      draft: { summary: { ha: "draft" }, model: "m", createdAt: "t", source: { kind: "transcript" } },
    });
    const reopened = makeSection("c-1", [2, 188], [2, 188], 120, 180, {
      kind: "unpublished",
      draft: null,
      previous: { summary: { ha: "was public" }, by: staffName("mod-1"), at: "2026-03-09T10:00:00Z" },
    });
    await store.insertLecture(makeLecture({ id: "c-1", title: "Azumi", recordedOn: "2026-03-02", sections: [approved, drafted, reopened] }));

    expect(await store.isSectionPublished(approved.id)).toBe(true);
    expect(await store.publishedSection(approved.id)).toMatchObject({
      sectionId: approved.id,
      lectureTitle: "Azumi",
      language: "ha",
      recordedOn: "2026-03-02",
      summary: { en: "Near", ha: "Kusa" },
    });
    for (const id of [drafted.id, reopened.id, "sec_missing"]) {
      expect(await store.isSectionPublished(id)).toBe(false);
      expect(await store.publishedSection(id)).toBeNull();
    }
  });

  it("lists only lectures with a published section, newest recording first", async () => {
    const published = (id: string, recordedOn: string) =>
      makeLecture({
        id,
        recordedOn,
        sections: [makeSection(id, [2, 255], [2, 255], 0, 60, approveState("a", "b", "2026-03-10T10:00:00Z"))],
      });
    await store.insertLecture(published("old", "2025-01-10"));
    await store.insertLecture(published("newest", "2026-04-02"));
    await store.insertLecture(published("mid", "2026-02-15"));
    await store.insertLecture(makeLecture({ id: "unreviewed", recordedOn: "2026-12-01" }));

    const topTwo = await store.recentPublishedLectures(2);
    expect(topTwo.map((item) => item.lecture.id)).toEqual(["newest", "mid"]);

    const all = await store.recentPublishedLectures(10);
    expect(all.map((item) => item.lecture.id)).toEqual(["newest", "mid", "old"]);
  });

  it("lists published lectures with only their approved sections and no transcript", async () => {
    const approved = makeSection("pub", [2, 255], [2, 255], 0, 60, approveState("a", "b", "2026-03-10T10:00:00Z"));
    const drafted = makeSection("pub", [2, 256], [2, 256], 60, 120, {
      kind: "drafted",
      draft: { summary: { ha: "x" }, model: "m", createdAt: "t", source: { kind: "transcript" } },
    });
    await store.insertLecture(makeLecture({
      id: "pub",
      speaker: "Malam Musa",
      transcription: { kind: "done", transcript: { languageCode: "ha", words: [] }, occurrences: [] },
      sections: [approved, drafted],
    }));
    await store.insertLecture(makeLecture({ id: "hidden", sections: [drafted] }));

    const lectures = await store.publishedLectures();
    expect(lectures.map((l) => l.id)).toEqual(["pub"]);
    expect(lectures[0].speaker).toBe("Malam Musa");
    expect(lectures[0].sections.map((s) => s.sectionId)).toEqual([approved.id]);
    expect(lectures[0]).not.toHaveProperty("transcription");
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
        source: { kind: "transcript" },
      },
    });
    const rejectedSection = makeSection("lec-fasting", [2, 186], [2, 186], 450, 600, {
      kind: "rejected",
      draft: null,
      reason: "Off topic",
      by: staffName("mod-1"),
      at: "2026-03-10T11:00:00Z",
    });
    const awaitingSection = makeSection("lec-fasting", [2, 184], [2, 184], 600, 700, {
      kind: "awaiting_draft",
    });

    const lectureA = makeLecture({
      id: "lec-fasting",
      title: "Ramadan Verses",
      transcription: { kind: "done", transcript: { languageCode: "ha", words: [] }, occurrences: [] },
      sections: [approvedFasting, draftedSection, rejectedSection, awaitingSection],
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
      transcription: { kind: "done", transcript: { languageCode: "en", words: [] }, occurrences: [] },
      sections: [approvedDua],
    });

    const unsegmented = makeLecture({
      id: "lec-raw",

    });

    await store.insertLecture(lectureA);
    await store.insertLecture(lectureB);
    await store.insertLecture(unsegmented);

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

describe("schema reshape of docs written before sections left the stage", () => {
  it("moves stage sections onto the lecture with origin matcher, once", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sada-reshape-"));
    const oldSegmented = {
      id: "old-1",
      title: "Old",
      stage: {
        kind: "segmented",
        transcript: { languageCode: "hau", words: [] },
        occurrences: [],
        sections: [
          { id: "sec_b", verses: { from: 5, to: 5 }, time: { start: 0, end: 5 }, review: { kind: "awaiting_draft" } },
          { id: "sec_a", verses: { from: 1, to: 2 }, time: { start: 5, end: 9 }, review: { kind: "awaiting_draft" } },
        ],
      },
    };
    const oldPending = { id: "old-2", stage: { kind: "awaiting_transcript" } };
    const oldFailed = { id: "old-3", stage: { kind: "transcription_failed", message: "timeout" } };
    try {
      const first = await createPgliteClient(dir);
      for (const doc of [oldSegmented, oldPending, oldFailed]) {
        await first.query("insert into lectures (id, version, doc) values ($1, 1, $2::jsonb)", [doc.id, JSON.stringify(doc)]);
      }
      await first.close();

      const read = async () => {
        const client = await createPgliteClient(dir);
        const rows = await client.query<{ id: string; version: number; doc: Record<string, unknown> }>(
          "select id, version, doc from lectures order by id"
        );
        await client.close();
        return rows.rows;
      };
      const migrated = await read();
      expect(migrated.map((r) => [r.id, r.version, "stage" in r.doc, r.doc.transcription])).toEqual([
        ["old-1", 2, false, { kind: "done", transcript: { languageCode: "hau", words: [] }, occurrences: [] }],
        ["old-2", 2, false, { kind: "pending" }],
        ["old-3", 2, false, { kind: "failed", message: "timeout" }],
      ]);
      expect(migrated[0].doc.sections).toEqual(
        oldSegmented.stage.sections.map((s) => ({ ...s, origin: { kind: "matcher" } }))
      );
      expect(migrated[1].doc.sections).toEqual([]);

      expect(await read()).toEqual(migrated);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("schema reshape of docs written before lecture media", () => {
  it("turns audioUrl into a media union, once", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sada-media-"));
    const audioId = "0b8f6a52-6f9e-4c1d-9a51-3f1f2a0c7e11";
    const docs = [
      { id: "m-1", title: "Uploaded", audioUrl: `/api/audio/${audioId}`, sections: [] },
      { id: "m-2", title: "Sample", audioUrl: "", sections: [] },
      { id: "m-3", title: "New", media: { kind: "youtube", videoId: "dQw4w9WgXcQ", channel: null }, sections: [] },
    ];
    try {
      const first = await createPgliteClient(dir);
      for (const doc of docs) {
        await first.query("insert into lectures (id, version, doc) values ($1, 1, $2::jsonb)", [doc.id, JSON.stringify(doc)]);
      }
      await first.close();

      const read = async () => {
        const client = await createPgliteClient(dir);
        const rows = await client.query<{ id: string; version: number; doc: Record<string, unknown> }>(
          "select id, version, doc from lectures order by id"
        );
        await client.close();
        return rows.rows;
      };
      const migrated = await read();
      expect(migrated.map((r) => [r.id, r.version, "audioUrl" in r.doc, r.doc.media])).toEqual([
        ["m-1", 2, false, { kind: "audio", audioId }],
        ["m-2", 2, false, { kind: "none" }],
        ["m-3", 1, false, { kind: "youtube", videoId: "dQw4w9WgXcQ", channel: null }],
      ]);
      expect(await read()).toEqual(migrated);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
