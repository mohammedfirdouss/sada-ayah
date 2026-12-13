import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { publishedSections } from "@/domain/review";
import { lectureId } from "@/domain/types";
import { getDefaultStore } from "@/store";
import { RedirectSignal, signInAs, staffEnv } from "@/test/next-mocks";
import { importLectures } from "./actions";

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
