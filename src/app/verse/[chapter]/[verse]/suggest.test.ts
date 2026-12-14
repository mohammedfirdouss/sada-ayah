import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { unchangedImportedSections } from "@/domain/approve-imported";
import { applyCommand } from "@/domain/lecture-commands";
import { publishedSections } from "@/domain/review";
import { pendingSuggestions } from "@/domain/timestamp-suggestions";
import { lectureId, seconds, staffName } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import { importedLecture } from "@/domain/youtube-import";
import { parseYouTubeVideoId } from "@/domain/youtube";
import { handleSuggestion } from "@/app/review/[lectureId]/actions";
import { getDefaultStore } from "@/store";
import { RedirectSignal, requestHeaders, signInAs, staffEnv } from "@/test/next-mocks";
import { suggestStart, type SuggestState } from "./suggest-actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("next/server", async () => (await import("@/test/next-mocks")).serverMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const ID = lectureId("yt_suggesttest");
const idle: SuggestState = { kind: "idle", message: "" };
let ip = 0;
const lecture = async () => (await (await getDefaultStore()).getLecture(ID))!.lecture;
const sectionOf = async () => (await lecture()).sections[0];

async function suggest(fields: Record<string, string>) {
  const form = new FormData();
  const s = await sectionOf();
  for (const [k, v] of Object.entries({ lectureId: ID, sectionId: s.id, verse: "2:1", ...fields })) form.set(k, v);
  return suggestStart(idle, form);
}
async function moderate(intent: "accept" | "dismiss", suggestionId: string) {
  const form = new FormData();
  form.set("lectureId", ID);
  form.set("suggestionId", suggestionId);
  form.set("intent", intent);
  return handleSuggestion(form);
}

beforeAll(async () => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
  const actor = { name: staffName("Amina"), at: "2026-12-01T00:00:00.000Z" };
  const imported = importedLecture(
    {
      id: ID,
      videoId: parseYouTubeVideoId("dQw4w9WgXcQ")!,
      title: "Tafsir Al-Baqarah 1-5",
      speaker: "Malam",
      language: "ha",
      recordedOn: "2026-11-01",
      durationSec: seconds(1200),
      verses: { from: keyToOrdinal(verseKey(2, 1)), to: keyToOrdinal(verseKey(2, 5)) },
      evidence: "Al-Baqarah 1-5",
    },
    null,
    actor
  );
  const [approval] = unchangedImportedSections(imported);
  const approved = applyCommand(imported, { kind: "approve", ...approval }, actor);
  if (!approved.ok) throw new Error("approve failed");
  await (await getDefaultStore()).insertLecture(approved.value);
});
beforeEach(() => {
  signInAs(null);
  requestHeaders.set("x-forwarded-for", `10.0.0.${++ip}`);
});

describe("timestamp suggestions", () => {
  it("labels the imported whole-lesson section as a full lesson", async () => {
    const [published] = publishedSections(await lecture());
    expect(published.wholeLesson).toEqual({ durationSec: 1200 });
  });

  it("refuses a time outside the video, a bad time and a verse the lesson does not cover", async () => {
    expect(await suggest({ time: "20:00" })).toMatchObject({ kind: "error", message: "Enter a time inside the video." });
    expect(await suggest({ time: "25:10" })).toMatchObject({ kind: "error" });
    expect(await suggest({ time: "abc" })).toMatchObject({ kind: "error" });
    expect(await suggest({ time: "1:00", verse: "2:6" })).toMatchObject({ kind: "error", message: "Suggest where the lesson's first verse is explained." });
    // A later verse would move the start for the earlier verses too.
    expect(await suggest({ time: "1:00", verse: "2:3" })).toMatchObject({ kind: "error", message: "Suggest where the lesson's first verse is explained." });
    expect(pendingSuggestions(await lecture())).toEqual([]);
  });

  it("drops honeypot submissions silently", async () => {
    expect(await suggest({ time: "1:00", website: "spam" })).toMatchObject({ kind: "done" });
    expect(pendingSuggestions(await lecture())).toEqual([]);
  });

  it("rate-limits one client after 5 suggestions in 10 minutes", async () => {
    const results = [];
    for (let i = 1; i <= 6; i++) results.push((await suggest({ time: `0:${10 + i}` })).kind);
    expect(results).toEqual(["done", "done", "done", "done", "done", "error"]);
  });

  it("keeps pending suggestions off the public projection", async () => {
    const l = await lecture();
    expect(pendingSuggestions(l).length).toBeGreaterThan(0);
    expect(JSON.stringify(publishedSections(l))).not.toContain("0:1");
    expect(publishedSections(l)[0].time.start).toBe(0);
    expect(Object.keys(publishedSections(l)[0])).not.toContain("timestampSuggestions");
  });

  it("dismiss needs staff and marks the suggestion dismissed", async () => {
    const [first] = pendingSuggestions(await lecture());
    await expect(moderate("dismiss", first.id)).rejects.toBeInstanceOf(RedirectSignal);
    signInAs("Amina");
    await moderate("dismiss", first.id);
    expect((await lecture()).timestampSuggestions!.find((s) => s.id === first.id)!.status).toBe("dismissed");
  });

  it("accept needs staff, then moves the published start through the commands", async () => {
    await suggest({ time: "7:30" });
    await suggest({ time: "15:00" });
    const target = pendingSuggestions(await lecture()).find((s) => s.startSec === 450)!;
    for (const who of [null, "Musa"] as const) {
      signInAs(who);
      await expect(moderate("accept", target.id)).rejects.toBeInstanceOf(RedirectSignal);
    }
    expect((await sectionOf()).time.start).toBe(0);

    signInAs("Amina");
    await moderate("accept", target.id);
    const s = await sectionOf();
    expect(s.time).toEqual({ start: 450, end: 1200 });
    expect(s.review).toMatchObject({ kind: "approved", approval: { by: "Amina" } });
    expect((await lecture()).timestampSuggestions!.find((x) => x.id === target.id)!.status).toBe("accepted");
    const [published] = publishedSections(await lecture());
    expect(published.time.start).toBe(450);
    expect(published.wholeLesson).toBeUndefined();
    expect(await suggest({ time: "1:00" })).toMatchObject({ kind: "error", message: "This lesson no longer takes suggestions." });

    // An older suggestion must not overwrite the accepted start.
    const stale = pendingSuggestions(await lecture()).find((x) => x.startSec === 900)!;
    await moderate("accept", stale.id);
    expect((await sectionOf()).time).toEqual({ start: 450, end: 1200 });
    expect((await lecture()).timestampSuggestions!.find((x) => x.id === stale.id)!.status).toBe("pending");
  });
});
