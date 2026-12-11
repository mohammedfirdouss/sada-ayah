import { describe, expect, it } from "vitest";
import { seconds, sectionId, staffName, type Section } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import { summaryFields, textKey } from "./summary-fields";

const v = keyToOrdinal(verseKey(2, 255));
const approvedBy = (summary: { ha?: string; en?: string }): Section => ({
  id: sectionId("s"),
  verses: { from: v, to: v },
  time: { start: seconds(0), end: seconds(60) },
  origin: { kind: "matcher" },
  review: { kind: "approved", draft: null, approval: { summary, by: staffName("Judge"), at: "2026-12-11T10:00:00Z" } },
});

describe("summaryFields", () => {
  it("starts from the saved text when nothing was submitted", () => {
    expect(summaryFields({ kind: "idle" }, approvedBy({ ha: "Saved" }))).toEqual({ values: { ha: "Saved" }, theirs: null });
  });

  it("after a conflict keeps exactly what the moderator submitted, a cleared box included, and shows the other version apart", () => {
    const theirs = { ha: "Judge's Hausa", en: "Judge's English" };
    const fields = summaryFields(
      { kind: "conflict", message: "Judge approved this section", values: { ha: "My Hausa", yo: "", en: "" } },
      approvedBy(theirs)
    );
    expect(fields).toEqual({ values: { ha: "My Hausa", yo: "", en: "" }, theirs });
  });

  it("shows no other version when it matches what the moderator submitted", () => {
    const fields = summaryFields(
      { kind: "conflict", message: "m", values: { ha: "Same", yo: "", en: "" } },
      approvedBy({ ha: "Same" })
    );
    expect(fields.theirs).toBeNull();
  });

  it("keeps the submitted text after a plain error", () => {
    const fields = summaryFields({ kind: "error", message: "m", values: { ha: "", yo: "", en: "Mine" } }, approvedBy({ ha: "Saved" }));
    expect(fields).toEqual({ values: { ha: "", yo: "", en: "Mine" }, theirs: null });
  });
});

describe("textKey", () => {
  it("ignores a time edit but changes with the review", () => {
    const section = approvedBy({ ha: "Saved" });
    expect(textKey({ ...section, time: { start: seconds(5), end: seconds(70) } })).toBe(textKey(section));
    expect(textKey(approvedBy({ ha: "Edited" }))).not.toBe(textKey(section));
  });
});
