import { describe, expect, it } from "vitest";
import { lectureId, seconds, sectionId, staffName, type Section } from "@/domain/types";
import { formatVerseRange, keyToOrdinal, verseKey } from "@/domain/verses";
import { describeCommandError, describeDraftOutcome, parseClock, parseReviewForm } from "./form";
import { pathsToRevalidate } from "./public-paths";

const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return form;
};

describe("parseReviewForm", () => {
  it("parses a hand-added section", () => {
    const res = parseReviewForm(formOf({ lectureId: "lec_1", intent: "add_section", verses: "2:183-185", start: "1:05", end: "3:00.5" }));
    if (!res.ok) throw new Error(res.message);
    expect(res.value.lectureId).toBe("lec_1");
    expect(res.value.command.kind === "add_section" && [formatVerseRange(res.value.command.verses), res.value.command.time]).toEqual([
      "2:183-185",
      { start: 65, end: 180.5 },
    ]);
  });

  it("parses approve with the summary in any language", () => {
    const res = parseReviewForm(formOf({ lectureId: "l", intent: "approve", sectionId: "s", seen: "x", summary_yo: " Àlàyé ", summary_ha: "" }));
    expect(res.ok && res.value.command).toEqual({ kind: "approve", sectionId: "s", seen: "x", summary: { yo: "Àlàyé" } });
  });

  it("parses a time edit in plain seconds from the timeline", () => {
    const res = parseReviewForm(formOf({ lectureId: "l", intent: "edit_time", sectionId: "s", seen: "x", start: "61.25", end: "1:30" }));
    expect(res.ok && res.value.command).toEqual({ kind: "edit_time", sectionId: "s", seen: "x", time: { start: 61.25, end: 90 } });
  });

  it.each([
    [{ intent: "add_section", verses: "2:999", start: "0", end: "1" }, /Enter verses/],
    [{ intent: "add_section", verses: "2:1", start: "1:99", end: "2" }, /minutes:seconds/],
    [{ intent: "approve", sectionId: "s", seen: "x" }, /at least one language/],
    [{ intent: "reject", sectionId: "s", seen: "x", reason: " " }, /why/],
    [{ intent: "reopen", sectionId: "s" }, /missing its section/],
    [{ intent: "delete", sectionId: "s", seen: "x" }, /Choose an action/],
  ])("explains bad input %#", (fields, message) => {
    const res = parseReviewForm(formOf({ lectureId: "l", ...fields }));
    expect(res.ok === false && res.message).toMatch(message);
  });
});

it("parses clock times", () => {
  expect(["75", "1:15", "01:01:15", "1:15.5", "61", "1:60", "x", "1:2:3:4", ""].map(parseClock)).toEqual([
    75, 75, 3675, 75.5, 61, null, null, null, null,
  ]);
});

describe("describeDraftOutcome", () => {
  it("ends the model's reason as a sentence before the advice", () => {
    expect(describeDraftOutcome({ kind: "too_thin", reason: "Only recitation" })).toBe(
      "Not enough of the scholar's explanation to summarise: Only recitation. Paste fuller notes, or write the summary yourself."
    );
    expect(describeDraftOutcome({ kind: "too_thin", reason: "Only recitation." })).toContain("Only recitation. Paste");
  });

  it("does not tell the moderator to retry a request Claude rejected outright", () => {
    expect(describeDraftOutcome({ kind: "failed", failure: "rejected" })).toMatch(/trying again will not help/);
    expect(describeDraftOutcome({ kind: "failed", failure: "api" })).toMatch(/Try again in a minute/);
  });
});

describe("describeCommandError", () => {
  const verses = { from: keyToOrdinal(verseKey(2, 255)), to: keyToOrdinal(verseKey(2, 255)) };
  const base = { id: sectionId("s"), verses, time: { start: seconds(0), end: seconds(9) }, origin: { kind: "matcher" } } as const;

  it("names who changed a stale section and when", () => {
    const approved: Section = {
      ...base,
      review: { kind: "approved", draft: null, approval: { summary: { ha: "x" }, by: staffName("Amina"), at: "2026-12-11T14:02:30.000Z" } },
    };
    expect(describeCommandError({ kind: "stale", current: approved })).toBe(
      "Amina approved this section at 2026-12-11 14:02 UTC while you were editing. Your text is kept below. Check the section, then submit again."
    );
    const rejected: Section = { ...base, review: { kind: "rejected", draft: null, reason: "r", by: staffName("Musa"), at: "2026-12-11T09:00:00Z" } };
    expect(describeCommandError({ kind: "stale", current: rejected })).toMatch(/^Musa rejected this section at 2026-12-11 09:00 UTC/);
  });
});

describe("pathsToRevalidate", () => {
  const id = lectureId("lec_1");
  it("touches nothing public when nothing public changed", () => {
    expect(pathsToRevalidate(id, { changed: false, verses: [] })).toEqual([]);
  });

  it("lists home, the lecture and each verse page", () => {
    const verses = [keyToOrdinal(verseKey(2, 255)), keyToOrdinal(verseKey(2, 256))];
    expect(pathsToRevalidate(id, { changed: true, verses }).map((t) => t.path)).toEqual([
      "/",
      "/lecture/lec_1",
      "/verse/2/255",
      "/verse/2/256",
    ]);
  });

  it("falls back to the verse route pattern above 20 verses", () => {
    const verses = Array.from({ length: 21 }, (_, i) => keyToOrdinal(verseKey(2, i + 1)));
    expect(pathsToRevalidate(id, { changed: true, verses })).toEqual([
      { path: "/" },
      { path: "/lecture/lec_1" },
      { path: "/verse/[chapter]/[verse]", type: "page" },
    ]);
  });
});
