import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getRewrittenUrl, isRewrite } from "next/experimental/testing/server";
import { applyCommand, newUploadedLecture, sectionStamp } from "@/domain/lecture-commands";
import { lectureId, seconds, staffName, type Lecture } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import { allTopics } from "@/domain/topics";
import { getDefaultStore } from "@/store";
import { proxy } from "./proxy";

vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const AMINA = { name: staffName("Amina"), at: "2026-12-11T10:00:00Z" };
const v = keyToOrdinal(verseKey(2, 255));
const run = (lecture: Lecture, command: Parameters<typeof applyCommand>[1]) => {
  const res = applyCommand(lecture, command, AMINA);
  if (!res.ok) throw new Error("refused");
  return res.value;
};
const visit = (path: string) => proxy(new NextRequest(`http://localhost${path}`));

describe("proxy for /lecture/[id]", () => {
  it("lets a published lecture through and sends hidden or unknown ones to the 404 page", async () => {
    const store = await getDefaultStore();
    const meta = { title: "T", speaker: "S", language: "ha" as const, recordedOn: "2026-12-01", durationSec: seconds(600) };
    const hidden = run(newUploadedLecture(lectureId("lec_hidden"), { kind: "none" }, meta), {
      kind: "add_section",
      verses: { from: v, to: v },
      time: { start: seconds(0), end: seconds(60) },
    });
    const shown = { ...hidden, id: lectureId("lec_shown") };
    const s = shown.sections[0];
    await store.insertLecture(hidden);
    await store.insertLecture(run(shown, { kind: "approve", sectionId: s.id, seen: sectionStamp(s), summary: { ha: "Bayani" } }));

    const published = await visit("/lecture/lec_shown");
    expect(isRewrite(published)).toBe(false);

    for (const path of ["/lecture/lec_hidden", "/lecture/nope", "/lecture/%20"]) {
      const res = await visit(path);
      expect(isRewrite(res)).toBe(true);
      expect(new URL(getRewrittenUrl(res)!).pathname).toBe("/lecture-not-found");
    }
  });

  it("lets a published clip through and sends a hidden or unknown clip to the 404 page", async () => {
    const store = await getDefaultStore();
    const meta = { title: "T", speaker: "S", language: "ha" as const, recordedOn: "2026-12-01", durationSec: seconds(600) };
    const next = keyToOrdinal(verseKey(2, 256));
    const two = run(
      run(newUploadedLecture(lectureId("lec_clips"), { kind: "none" }, meta), {
        kind: "add_section",
        verses: { from: v, to: v },
        time: { start: seconds(0), end: seconds(60) },
      }),
      { kind: "add_section", verses: { from: next, to: next }, time: { start: seconds(60), end: seconds(120) } }
    );
    const [shown, hidden] = two.sections;
    await store.insertLecture(run(two, { kind: "approve", sectionId: shown.id, seen: sectionStamp(shown), summary: { ha: "Bayani" } }));

    expect(isRewrite(await visit(`/c/${shown.id}`))).toBe(false);
    for (const path of [`/c/${hidden.id}`, "/c/sec_nope", "/c/%20", `/c/%20${shown.id}`, "/c/%E0"]) {
      const res = await visit(path);
      expect(isRewrite(res)).toBe(true);
      expect(new URL(getRewrittenUrl(res)!).pathname).toBe("/clip-not-found");
    }
  });

  it("answers 404 for a topic, surah, verse or scholar that does not exist", async () => {
    const cases: Array<[string, string]> = [
      ["/topics/no-such-topic", "/topic-not-found"],
      ["/surah/115", "/surah-not-found"],
      ["/surah/02", "/surah-not-found"],
      ["/verse/999/1", "/verse-not-found"],
      ["/verse/2/999", "/verse-not-found"],
      ["/verse/0/1", "/verse-not-found"],
      ["/verse/abc/1", "/verse-not-found"],
      ["/scholar/nobody-here", "/scholar-not-found"],
    ];
    for (const [path, notFound] of cases) {
      const res = await visit(path);
      expect(isRewrite(res)).toBe(true);
      expect(new URL(getRewrittenUrl(res)!).pathname).toBe(notFound);
    }
    for (const path of [`/topics/${allTopics()[0].slug}`, "/surah/2", "/verse/2/255", "/verse/114/6", "/scholar/s"]) {
      expect(isRewrite(await visit(path))).toBe(false);
    }
  });
});
