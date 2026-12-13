import { describe, expect, it } from "vitest";
import {
  applyCommand,
  detailsStamp,
  latestToday,
  mergeTranscription,
  newUploadedLecture,
  parseUploadMeta,
  parseVerseRangeInput,
  sectionStamp,
  type Actor,
  type LectureCommand,
} from "./lecture-commands";
import { parseLocalized, sameLocalized, languagesFor } from "./localized";
import { publishedSections } from "./review";
import { deriveSectionId } from "./section-id";
import { lectureId, seconds, staffName, type Lecture, type Section } from "./types";
import { formatVerseRange, keyToOrdinal, verseKey } from "./verses";

const AMINA: Actor = { name: staffName("Amina"), at: "2026-12-11T10:00:00Z" };
const MUSA: Actor = { name: staffName("Musa"), at: "2026-12-11T10:05:00Z" };
const v = (c: number, n: number) => keyToOrdinal(verseKey(c, n));
const range = (c: number, a: number, b = a) => ({ from: v(c, a), to: v(c, b) });
const time = (start: number, end: number) => ({ start: seconds(start), end: seconds(end) });

const uploaded: Lecture = newUploadedLecture(lectureId("lec_a1"), { kind: "none" }, {
  title: "Tafsir",
  speaker: "Sheikh",
  language: "yo",
  recordedOn: "2026-12-01",
  durationSec: seconds(600),
});

function run(lecture: Lecture, command: LectureCommand, actor: Actor = AMINA): Lecture {
  const res = applyCommand(lecture, command, actor);
  if (!res.ok) throw new Error(`command refused: ${JSON.stringify(res.error)}`);
  return res.value;
}

function withSection(lecture: Lecture = uploaded): { lecture: Lecture; section: Section } {
  const next = run(lecture, { kind: "add_section", verses: range(2, 255), time: time(30, 90) });
  return { lecture: next, section: next.sections[0] };
}

describe("applyCommand: add_section", () => {
  it("adds a moderator section awaiting review, with a derived id", () => {
    const { section } = withSection();
    expect(section).toEqual({
      id: deriveSectionId(uploaded.id, range(2, 255), seconds(30)),
      verses: range(2, 255),
      time: time(30, 90),
      origin: { kind: "moderator", by: AMINA.name, at: AMINA.at },
      review: { kind: "awaiting_draft" },
    });
  });

  it("is a reference-equal no-op when repeated", () => {
    const { lecture } = withSection();
    const again = applyCommand(lecture, { kind: "add_section", verses: range(2, 255), time: time(30, 90) }, MUSA);
    expect(again.ok && again.value).toBe(lecture);
  });

  it("keeps sections sorted by start time", () => {
    const { lecture } = withSection();
    const next = run(lecture, { kind: "add_section", verses: range(1, 1, 7), time: time(0, 30) });
    expect(next.sections.map((s) => formatVerseRange(s.verses))).toEqual(["1:1-7", "2:255"]);
  });

  it("refuses times outside the recording or reversed", () => {
    for (const t of [time(90, 30), time(30, 30), time(500, 601)]) {
      const res = applyCommand(uploaded, { kind: "add_section", verses: range(2, 255), time: t }, AMINA);
      expect(res.ok === false && res.error.kind).toBe("invalid");
    }
  });
});

describe("applyCommand: review transitions", () => {
  it("approves an awaiting section and publishes it", () => {
    const { lecture, section } = withSection();
    const next = run(lecture, {
      kind: "approve",
      sectionId: section.id,
      seen: sectionStamp(section),
      summary: { yo: "Àlàyé" },
    });
    expect(next.sections[0].review).toEqual({
      kind: "approved",
      draft: null,
      approval: { summary: { yo: "Àlàyé" }, by: AMINA.name, at: AMINA.at },
    });
    expect(publishedSections(next)).toHaveLength(1);
  });

  it("rejects straight from awaiting_draft", () => {
    const { lecture, section } = withSection();
    const next = run(lecture, {
      kind: "reject",
      sectionId: section.id,
      seen: sectionStamp(section),
      reason: "Wrong verse",
    });
    expect(next.sections[0].review).toEqual({
      kind: "rejected",
      draft: null,
      reason: "Wrong verse",
      by: AMINA.name,
      at: AMINA.at,
    });
    expect(publishedSections(next)).toEqual([]);
  });

  it("edit = reopen + approve: an approved section takes new text in one step and stays public", () => {
    const { lecture, section } = withSection();
    const approved = run(lecture, {
      kind: "approve",
      sectionId: section.id,
      seen: sectionStamp(section),
      summary: { yo: "First" },
    });
    const s1 = approved.sections[0];
    const edited = run(
      approved,
      { kind: "approve", sectionId: s1.id, seen: sectionStamp(s1), summary: { yo: "Second", en: "Second" } },
      MUSA
    );
    expect(edited.sections[0].review).toEqual({
      kind: "approved",
      draft: null,
      approval: { summary: { yo: "Second", en: "Second" }, by: MUSA.name, at: MUSA.at },
    });
    expect(publishedSections(edited)[0].summary).toEqual({ yo: "Second", en: "Second" });
  });

  it("approving again with identical text is a reference-equal no-op", () => {
    const { lecture, section } = withSection();
    const approved = run(lecture, { kind: "approve", sectionId: section.id, seen: sectionStamp(section), summary: { en: "Same" } });
    const s1 = approved.sections[0];
    const res = applyCommand(approved, { kind: "approve", sectionId: s1.id, seen: sectionStamp(s1), summary: { en: "Same" } }, MUSA);
    expect(res.ok && res.value).toBe(approved);
  });

  it("reopen unpublishes an approved section and revives a rejected one", () => {
    const { lecture, section } = withSection();
    const approved = run(lecture, { kind: "approve", sectionId: section.id, seen: sectionStamp(section), summary: { en: "x" } });
    const reopened = run(approved, { kind: "reopen", sectionId: section.id, seen: sectionStamp(approved.sections[0]) });
    expect(reopened.sections[0].review).toMatchObject({ kind: "unpublished", draft: null, previous: { summary: { en: "x" } } });
    expect(publishedSections(reopened)).toEqual([]);

    const rejected = run(lecture, { kind: "reject", sectionId: section.id, seen: sectionStamp(section), reason: "no" });
    const revived = run(rejected, { kind: "reopen", sectionId: section.id, seen: sectionStamp(rejected.sections[0]) });
    expect(revived.sections[0].review).toEqual({ kind: "awaiting_draft" });
  });

  it("reopening an edited AI draft starts from the moderator's text, not the AI's", () => {
    const { lecture, section } = withSection();
    const draft = { summary: { yo: "AI text" }, model: "claude-opus-5-5", createdAt: AMINA.at, source: { kind: "transcript" } } as const;
    const drafted = run(lecture, { kind: "draft", sectionId: section.id, seen: sectionStamp(section), draft });
    const approved = run(drafted, {
      kind: "approve",
      sectionId: section.id,
      seen: sectionStamp(drafted.sections[0]),
      summary: { yo: "Moderator text" },
    });
    const reopened = run(approved, { kind: "reopen", sectionId: section.id, seen: sectionStamp(approved.sections[0]) }, MUSA);
    expect(reopened.sections[0].review).toEqual({
      kind: "unpublished",
      draft,
      previous: { summary: { yo: "Moderator text" }, by: AMINA.name, at: AMINA.at },
    });
    expect(publishedSections(reopened)).toEqual([]);

    const republished = run(reopened, {
      kind: "approve",
      sectionId: section.id,
      seen: sectionStamp(reopened.sections[0]),
      summary: { yo: "Moderator text" },
    }, MUSA);
    expect(republished.sections[0].review).toEqual({
      kind: "approved",
      draft,
      approval: { summary: { yo: "Moderator text" }, by: MUSA.name, at: MUSA.at },
    });
  });

  it("refuses illegal moves through review()", () => {
    const { lecture, section } = withSection();
    const approved = run(lecture, { kind: "approve", sectionId: section.id, seen: sectionStamp(section), summary: { en: "x" } });
    const res = applyCommand(
      approved,
      { kind: "reject", sectionId: section.id, seen: sectionStamp(approved.sections[0]), reason: "late" },
      MUSA
    );
    expect(res.ok === false && res.error.kind).toBe("illegal");
  });

  it("refuses a stale view of the section and returns the current one", () => {
    const { lecture, section } = withSection();
    const seenByMusa = sectionStamp(section);
    const approved = run(lecture, { kind: "approve", sectionId: section.id, seen: seenByMusa, summary: { en: "Amina's" } });
    const res = applyCommand(approved, { kind: "reject", sectionId: section.id, seen: seenByMusa, reason: "x" }, MUSA);
    expect(res).toEqual({ ok: false, error: { kind: "stale", current: approved.sections[0] } });
  });

  it("does not treat a change to another section as stale", () => {
    const { lecture, section } = withSection();
    const seen = sectionStamp(section);
    const other = run(lecture, { kind: "add_section", verses: range(2, 256), time: time(90, 200) }, MUSA);
    const res = applyCommand(other, { kind: "approve", sectionId: section.id, seen, summary: { en: "ok" } }, AMINA);
    expect(res.ok).toBe(true);
  });

  it("a draft lands on an open section, replaces an earlier draft, stays private, and approval keeps it", () => {
    const { lecture, section } = withSection();
    const draft = (en: string) => ({
      summary: { en },
      model: "claude-opus-5-5",
      createdAt: AMINA.at,
      source: { kind: "notes" as const, text: "notes", by: AMINA.name },
    });
    const drafted = run(lecture, { kind: "draft", sectionId: section.id, seen: sectionStamp(section), draft: draft("one") });
    expect(drafted.sections[0].review).toEqual({ kind: "drafted", draft: draft("one") });
    expect(publishedSections(drafted)).toEqual([]);

    const redrafted = run(drafted, { kind: "draft", sectionId: section.id, seen: sectionStamp(drafted.sections[0]), draft: draft("two") });
    expect(redrafted.sections[0].review).toEqual({ kind: "drafted", draft: draft("two") });

    const approved = run(redrafted, {
      kind: "approve",
      sectionId: section.id,
      seen: sectionStamp(redrafted.sections[0]),
      summary: { en: "edited" },
    });
    expect(approved.sections[0].review).toMatchObject({ kind: "approved", draft: draft("two"), approval: { summary: { en: "edited" } } });
    const late = applyCommand(approved, { kind: "draft", sectionId: section.id, seen: sectionStamp(approved.sections[0]), draft: draft("three") }, AMINA);
    expect(late.ok === false && late.error.kind).toBe("illegal");
    const stale = applyCommand(approved, { kind: "draft", sectionId: section.id, seen: sectionStamp(section), draft: draft("three") }, AMINA);
    expect(stale.ok === false && stale.error.kind).toBe("stale");
  });

  it("reports an unknown section", () => {
    const res = applyCommand(uploaded, { kind: "reopen", sectionId: "nope" as Section["id"], seen: "x" as never }, AMINA);
    expect(res).toEqual({ ok: false, error: { kind: "section_not_found" } });
  });
});

describe("applyCommand: edit_time", () => {
  const edit = (section: Section, t: ReturnType<typeof time>): LectureCommand => ({
    kind: "edit_time",
    sectionId: section.id,
    seen: sectionStamp(section),
    time: t,
  });

  it("moves an open section, keeps its id and review, and re-sorts", () => {
    const { lecture, section } = withSection();
    const two = run(lecture, { kind: "add_section", verses: range(2, 256), time: time(100, 160) });
    const next = run(two, edit(section, time(200, 260)));
    const moved = next.sections.find((s) => s.id === section.id)!;
    expect(moved).toEqual({ ...section, time: time(200, 260) });
    expect(next.sections.map((s) => s.time.start)).toEqual([100, 200]);
  });

  it("makes forms rendered before the edit stale", () => {
    const { lecture, section } = withSection();
    const next = run(lecture, edit(section, time(31, 90)));
    const res = applyCommand(next, { kind: "reopen", sectionId: section.id, seen: sectionStamp(section) }, MUSA);
    expect(res.ok === false && res.error.kind).toBe("stale");
  });

  it("is a reference-equal no-op for the same times", () => {
    const { lecture, section } = withSection();
    const res = applyCommand(lecture, edit(section, time(30, 90)), AMINA);
    expect(res.ok && res.value).toBe(lecture);
  });

  it("refuses reversed times and times past the recording", () => {
    const { lecture, section } = withSection();
    for (const t of [time(90, 30), time(60, 60), time(500, 601)]) {
      const res = applyCommand(lecture, edit(section, t), AMINA);
      expect(res.ok === false && res.error.kind).toBe("invalid");
    }
  });

  it("refuses a published or rejected section, so a public clip never moves unreviewed", () => {
    const { lecture, section } = withSection();
    const approved = run(lecture, { kind: "approve", sectionId: section.id, seen: sectionStamp(section), summary: { yo: "A" } });
    const rejected = run(lecture, { kind: "reject", sectionId: section.id, seen: sectionStamp(section), reason: "No" });
    for (const l of [approved, rejected]) {
      const res = applyCommand(l, edit(l.sections[0], time(40, 90)), AMINA);
      expect(res.ok === false && res.error.kind).toBe("invalid");
      expect(publishedSections(l).every((p) => p.time.start === 30)).toBe(true);
    }
  });

  it("refuses while a draft is running, and allows it once the job is stale", () => {
    const { lecture, section } = withSection();
    const started = run(lecture, {
      kind: "start_draft",
      sectionId: section.id,
      seen: sectionStamp(section),
      source: { kind: "transcript" },
    });
    const s = started.sections[0];
    const now = applyCommand(started, edit(s, time(40, 90)), MUSA);
    expect(now.ok === false && now.error.kind).toBe("invalid");
    const later = applyCommand(started, edit(s, time(40, 90)), { name: MUSA.name, at: "2026-12-11T10:30:00Z" });
    expect(later.ok).toBe(true);
  });
});

describe("applyCommand: edit_details", () => {
  const details = { title: "Tafsir Suratul Baqarah", speaker: "Sheikh Aminu", recordedOn: "2019-08-30" };
  const edit = (lecture: Lecture, fields: Partial<typeof details> = {}): Extract<LectureCommand, { kind: "edit_details" }> => ({
    kind: "edit_details",
    seen: detailsStamp(lecture),
    details: { ...details, ...fields },
  });

  it("corrects title, speaker and date, records who did it, and leaves sections alone", () => {
    const { lecture } = withSection();
    const next = run(lecture, edit(lecture, { title: "  Tafsir Suratul Baqarah  " }), MUSA);
    expect(next).toMatchObject({ ...details, detailsEdited: { by: "Musa", at: MUSA.at } });
    expect(next.sections).toBe(lecture.sections);
    expect(publishedSections(next)).toEqual(publishedSections(lecture));
  });

  it("is a reference-equal no-op when nothing changed", () => {
    const fields = { title: uploaded.title, speaker: uploaded.speaker, recordedOn: uploaded.recordedOn };
    const res = applyCommand(uploaded, edit(uploaded, fields), AMINA);
    expect(res.ok && res.value).toBe(uploaded);
  });

  it("refuses each invalid field with the upload form's message", () => {
    const cases: [Partial<typeof details>, string][] = [
      [{ title: "  " }, "Enter the lecture title."],
      [{ title: "x".repeat(201) }, "Keep the title under 200 characters."],
      [{ speaker: "" }, "Enter the speaker's name."],
      [{ speaker: "x".repeat(121) }, "Keep the name under 120 characters."],
      [{ recordedOn: "30/08/2019" }, "Enter the date it was recorded."],
      [{ recordedOn: "2019-02-30" }, "Enter the date it was recorded."],
      [{ recordedOn: "2026-12-13" }, "The recording date cannot be in the future."],
    ];
    for (const [fields, reason] of cases) {
      expect(applyCommand(uploaded, edit(uploaded, fields), AMINA)).toEqual({ ok: false, error: { kind: "invalid", reason } });
    }
  });

  it("allows a date that has started anywhere on Earth", () => {
    expect(latestToday("2026-12-11T10:00:00Z")).toBe("2026-12-12");
    expect(run(uploaded, edit(uploaded, { recordedOn: "2026-12-12" })).recordedOn).toBe("2026-12-12");
  });

  it("refuses a form rendered before another moderator's edit and names who made it", () => {
    const next = run(uploaded, edit(uploaded), MUSA);
    const res = applyCommand(next, edit(uploaded, { recordedOn: "2020-11-27" }), AMINA);
    expect(res).toEqual({ ok: false, error: { kind: "stale_details", edited: { by: "Musa", at: MUSA.at } } });
    expect(applyCommand(uploaded, { ...edit(uploaded), seen: detailsStamp({ ...uploaded, title: "Old" }) }, AMINA)).toEqual({
      ok: false,
      error: { kind: "stale_details", edited: null },
    });
  });
});

describe("sectionStamp", () => {
  it("does not depend on key order (jsonb reorders keys)", () => {
    const { section } = withSection();
    const reordered = JSON.parse(JSON.stringify({ review: section.review, origin: section.origin, time: { end: section.time.end, start: section.time.start }, verses: section.verses, id: section.id }));
    expect(sectionStamp(reordered)).toBe(sectionStamp(section));
  });
});

describe("mergeTranscription", () => {
  const transcript = { languageCode: "yor", words: [] };
  const matcherSection = (c: number, a: number, start: number, end: number): Section => ({
    id: deriveSectionId(uploaded.id, range(c, a), seconds(start)),
    verses: range(c, a),
    time: time(start, end),
    origin: { kind: "matcher" },
    review: { kind: "awaiting_draft" },
  });

  it("adds matcher sections, keeps stored review and hand placement, and is idempotent", () => {
    const { lecture, section } = withSection();
    const tombstone = matcherSection(1, 1, 0, 20);
    const rejected = run(
      { ...lecture, sections: [tombstone, ...lecture.sections] },
      { kind: "reject", sectionId: tombstone.id, seen: sectionStamp(tombstone), reason: "wrong" }
    );
    const matched = {
      occurrences: [],
      sections: [tombstone, matcherSection(2, 254, 25, 60), matcherSection(2, 256, 120, 600)],
    };
    const merged = mergeTranscription(rejected, transcript, matched);
    expect(merged.transcription).toEqual({ kind: "done", transcript, occurrences: [] });
    expect(merged.sections.map((s) => [formatVerseRange(s.verses), s.origin.kind, s.review.kind])).toEqual([
      ["1:1", "matcher", "rejected"],
      ["2:255", "moderator", "awaiting_draft"],
      ["2:256", "matcher", "awaiting_draft"],
    ]);
    expect(merged.sections[1]).toBe(section);
    expect(mergeTranscription(merged, transcript, matched)).toEqual(merged);
  });
});

describe("boundary parsers", () => {
  it("parses verse range input", () => {
    const f = (s: string) => {
      const r = parseVerseRangeInput(s);
      return r && formatVerseRange(r);
    };
    expect(f("2:255")).toBe("2:255");
    expect(f(" 2:183-185 ")).toBe("2:183-185");
    expect(f("2:183 – 2:185")).toBe("2:183-185");
    expect(f("2:185-183")).toBeNull();
    expect(f("1:7-2:1")).toBeNull();
    expect(f("2:287")).toBeNull();
    expect(f("2:1-2:51")).toBeNull();
    expect(f("abc")).toBeNull();
  });

  it("parses upload metadata", () => {
    const good = { title: " T ", speaker: "S", language: "ha", recordedOn: "2026-12-01", durationSec: 61.5 };
    expect(parseUploadMeta(good, "2026-12-11")).toEqual({
      ok: true,
      value: { title: "T", speaker: "S", language: "ha", recordedOn: "2026-12-01", durationSec: 61.5 },
    });
    const bad = parseUploadMeta(
      { title: "", speaker: "x".repeat(121), language: "fr", recordedOn: "2026-12-12", durationSec: 0 },
      "2026-12-11"
    );
    expect(bad.ok === false && Object.keys(bad.error).sort()).toEqual([
      "durationSec",
      "language",
      "recordedOn",
      "speaker",
      "title",
    ]);
    expect(parseUploadMeta({ ...good, recordedOn: "2026-02-30" }, "2026-12-11").ok).toBe(false);
    expect(parseUploadMeta({ ...good, language: "ig" }, "2026-12-11")).toMatchObject({ ok: true, value: { language: "ig" } });
  });

  it("parses localized summaries", () => {
    expect(parseLocalized({ ha: "  a ", yo: "", en: undefined })).toEqual({ ok: true, value: { ha: "a" } });
    expect(parseLocalized({ ha: " ", en: "" })).toEqual({ ok: false, error: "empty" });
    expect(parseLocalized({ en: "x".repeat(4001) })).toEqual({ ok: false, error: "too_long" });
    expect(sameLocalized({ en: "a" }, { en: "a", ha: "" })).toBe(true);
    expect(parseLocalized({ ig: " Igbo text ", en: "" })).toEqual({ ok: true, value: { ig: "Igbo text" } });
    expect(languagesFor("yo")).toEqual(["yo", "ha", "en", "ig"]);
  });
});
