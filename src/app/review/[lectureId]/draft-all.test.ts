import { describe, expect, it } from "vitest";
import { sectionId, staffName, type DraftJob, type Section } from "@/domain/types";
import { draftAllCandidates, draftProgress, inPool } from "./draft-all";

const by = staffName("Amina");
const running: DraftJob = { kind: "running", by, at: "2026-12-11T10:00:00Z", source: { kind: "transcript" } };
const failed = (at: string): DraftJob => ({ ...running, kind: "failed", at, message: "Too thin" });
const draft = { summary: { ha: "x" }, model: "m", createdAt: "t", source: { kind: "transcript" as const } };
const row = (id: string, review: Section["review"], job: DraftJob | null = null, transcriptWords = 40) => ({
  section: { id: sectionId(id), review },
  job,
  transcriptWords,
});

describe("draftAllCandidates", () => {
  it("takes awaiting sections with transcript words that are not already drafting", () => {
    const rows = [
      row("a", { kind: "awaiting_draft" }),
      row("b", { kind: "awaiting_draft" }, failed("2026-12-11T09:00:00Z")),
      row("c", { kind: "awaiting_draft" }, running),
      row("d", { kind: "awaiting_draft" }, null, 0),
      row("e", { kind: "drafted", draft }),
      row("f", { kind: "approved", draft: null, approval: { summary: { ha: "y" }, by, at: "t" } }),
    ];
    expect(draftAllCandidates(rows)).toEqual(["a", "b"]);
  });
});

describe("draftProgress", () => {
  it("is pending until the section leaves awaiting_draft or a new failure lands", () => {
    expect(draftProgress(row("a", { kind: "awaiting_draft" }), null)).toBe("pending");
    expect(draftProgress(row("a", { kind: "awaiting_draft" }, running), null)).toBe("pending");
    expect(draftProgress(row("a", { kind: "drafted", draft }), null)).toBe("drafted");
    expect(draftProgress(undefined, null)).toBe("drafted");
    expect(draftProgress(row("a", { kind: "awaiting_draft" }, failed("2026-12-11T10:01:00Z")), null)).toBe("failed");
  });

  it("does not count a failure left from before this run", () => {
    const old = "2026-12-11T09:00:00Z";
    expect(draftProgress(row("a", { kind: "awaiting_draft" }, failed(old)), old)).toBe("pending");
  });
});

describe("inPool", () => {
  it("runs every item, never more than the limit at once", async () => {
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    await inPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, n % 3));
      done.push(n);
      active--;
    });
    expect(peak).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
