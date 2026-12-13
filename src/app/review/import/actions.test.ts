import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyCommand, detailsStamp } from "@/domain/lecture-commands";
import { publishedSections } from "@/domain/review";
import { lectureId, staffName } from "@/domain/types";
import { getDefaultStore } from "@/store";
import { RedirectSignal, revalidated, signInAs, staffEnv } from "@/test/next-mocks";
import { approveAllImported, importLectures } from "./actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const item = (videoId: string, extra: object = {}) => ({
  videoId,
  url: `https://youtu.be/${videoId}`,
  title: `Tafsir ${videoId}`,
  channel: "Tafsir Channel",
  speaker: "Malam Sani",
  language: "ha",
  uploadDate: "2026-03-02",
  durationSec: 1800,
  surah: 2,
  fromVerse: 1,
  toVerse: 5,
  verseSource: "title",
  evidence: "Q2 v1-5",
  ...extra,
});

const form = (items: unknown) => {
  const f = new FormData();
  f.set("json", JSON.stringify(items));
  return f;
};

const fetchMock = vi.fn<typeof fetch>();

beforeAll(() => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", fetchMock);
});
beforeEach(() => {
  signInAs(null);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () =>
    new Response(JSON.stringify({ title: "t", author_name: "Tafsir Channel", author_url: "https://www.youtube.com/@tafsir" }))
  );
});

async function redirectOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof RedirectSignal) return err.url;
    throw err;
  }
  throw new Error("expected a redirect");
}

describe("importLectures", () => {
  it("needs the review capability: signed-out and upload-only staff are sent to sign in", async () => {
    const want = "/signin?next=%2Freview%2Fimport&need=review";
    expect(await redirectOf(importLectures({ kind: "idle" }, form([item("imp00000001")])))).toBe(want);
    signInAs("Musa");
    expect(await redirectOf(importLectures({ kind: "idle" }, form([item("imp00000001")])))).toBe(want);
    expect(await (await getDefaultStore()).getLecture(lectureId("yt_imp00000001"))).toBeNull();
  });

  it("adds new lectures unpublished, skips bad and existing ones without touching them", async () => {
    signInAs("Amina");
    const first = await importLectures({ kind: "idle" }, form([item("imp00000002"), item("imp00000003", { toVerse: 400 })]));
    expect(first).toEqual({
      kind: "done",
      added: [{ id: "yt_imp00000002", title: "Tafsir imp00000002" }],
      skipped: [{ label: "imp00000003", reason: "Invalid verse range." }],
    });
    const store = await getDefaultStore();
    const stored = (await store.getLecture(lectureId("yt_imp00000002")))!;
    expect(stored.lecture.media).toMatchObject({ kind: "youtube", channel: { name: "Tafsir Channel" } });
    expect(stored.lecture.sections[0].review.kind).toBe("drafted");
    expect(publishedSections(stored.lecture)).toEqual([]);
    expect(await store.isLecturePublished("yt_imp00000002")).toBe(false);

    const again = await importLectures({ kind: "idle" }, form([item("imp00000002", { title: "Changed" })]));
    expect(again).toEqual({
      kind: "done",
      added: [],
      skipped: [{ label: "imp00000002", reason: "Already added; left unchanged." }],
    });
    const after = (await store.getLecture(lectureId("yt_imp00000002")))!;
    expect(after.lecture.title).toBe("Tafsir imp00000002");
    expect(after.version).toBe(stored.version);
  });

  it("refuses a file with more than 50 items, and skips videos YouTube does not have", async () => {
    signInAs("Judge");
    const many = Array.from({ length: 51 }, (_, i) => item(`imp${String(i).padStart(8, "0")}`));
    expect(await importLectures({ kind: "idle" }, form(many))).toEqual({
      kind: "refused",
      message: expect.stringContaining("at most 50"),
    });
    fetchMock.mockImplementation(async () => new Response("", { status: 404 }));
    const res = await importLectures({ kind: "idle" }, form([item("imp00000099")]));
    expect(res).toMatchObject({ kind: "done", added: [], skipped: [{ label: "imp00000099" }] });
  });
});

describe("approveAllImported", () => {
  const confirmed = () => {
    const f = new FormData();
    f.set("confirm", "on");
    return f;
  };
  const lecture = async (id: string) => (await (await getDefaultStore()).getLecture(lectureId(id)))!.lecture;

  it("needs the review capability: upload-only staff are sent to sign in and nothing is approved", async () => {
    signInAs("Judge");
    await importLectures({ kind: "idle" }, form([item("apr00000001")]));
    signInAs("Musa");
    expect(await redirectOf(approveAllImported({ kind: "idle" }, confirmed()))).toBe("/signin?next=%2Freview%2Fimport&need=review");
    expect(publishedSections(await lecture("yt_apr00000001"))).toEqual([]);
  });

  it("refuses without the confirmation tick", async () => {
    signInAs("Amina");
    expect(await approveAllImported({ kind: "idle" }, new FormData())).toMatchObject({ kind: "refused" });
    expect(publishedSections(await lecture("yt_apr00000001"))).toEqual([]);
  });

  it("publishes only unchanged import-template sections; edited and AI-drafted ones stay in review", async () => {
    signInAs("Amina");
    await importLectures({ kind: "idle" }, form([item("apr00000002"), item("apr00000003"), item("apr00000004")]));
    const store = await getDefaultStore();
    await store.mutateLecture(lectureId("yt_apr00000003"), (l) =>
      applyCommand(
        l,
        { kind: "edit_details", seen: detailsStamp(l), details: { title: l.title, speaker: "Malam Bello", recordedOn: l.recordedOn } },
        { name: staffName("Amina"), at: new Date().toISOString() }
      )
    );
    await store.mutateLecture(lectureId("yt_apr00000004"), (l) => {
      const [section] = l.sections;
      if (section.review.kind !== "drafted") throw new Error("expected drafted");
      const review = { ...section.review, draft: { ...section.review.draft, model: "claude-opus" } };
      return { ok: true, value: { ...l, sections: [{ ...section, review }] } };
    });
    revalidated.length = 0;

    const res = await approveAllImported({ kind: "idle" }, confirmed());
    expect(res).toMatchObject({ kind: "done", skipped: [] });

    const approved = await lecture("yt_apr00000002");
    expect(approved.sections[0].review).toMatchObject({ kind: "approved", approval: { by: "Amina" } });
    expect(publishedSections(approved)).toHaveLength(1);
    expect(publishedSections(await lecture("yt_apr00000001"))).toHaveLength(1);
    expect((await lecture("yt_apr00000003")).sections[0].review.kind).toBe("drafted");
    expect((await lecture("yt_apr00000004")).sections[0].review.kind).toBe("drafted");
    expect(revalidated).toEqual(expect.arrayContaining(["/", "/lecture/yt_apr00000002", "/verse/2/1", "/verse/2/5", "/review"]));

    expect(await approveAllImported({ kind: "idle" }, confirmed())).toEqual({ kind: "done", approved: 0, skipped: [] });
  });

  it("publishes imported Yorùbá sections, whose template is English only", async () => {
    signInAs("Amina");
    await importLectures({ kind: "idle" }, form([item("apr00000005", { language: "yo" })]));
    expect(await approveAllImported({ kind: "idle" }, confirmed())).toMatchObject({ kind: "done", approved: 1, skipped: [] });
    expect(publishedSections(await lecture("yt_apr00000005"))).toHaveLength(1);
  });
});
