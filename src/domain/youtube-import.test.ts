import { describe, expect, it } from "vitest";
import { publishedSections } from "./review";
import { type StaffName, TEMPLATE_MODEL } from "./types";
import { parseReviewForm } from "@/app/review/[lectureId]/form";
import { applyCommand, sectionStamp } from "./lecture-commands";
import { importedLecture, MAX_IMPORT_ITEMS, parseImport, templateSummary } from "./youtube-import";

const TODAY = "2026-12-13";
const good = {
  videoId: "dQw4w9WgXcQ",
  url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  title: "Tafsir Suratul Baqara aya 183 zuwa 186",
  channel: "Tafsir Channel",
  speaker: "Malam Sani",
  language: "ha",
  uploadDate: "2026-03-02",
  durationSec: 3600,
  surah: 2,
  fromVerse: 183,
  toVerse: 186,
  verseSource: "title",
  evidence: "Suratul Baqara aya 183 zuwa 186",
};

const parse = (items: unknown) => parseImport(JSON.stringify(items), TODAY);

describe("parseImport", () => {
  it("accepts a good item, taking recordedOn from uploadDate when absent", () => {
    const res = parse([good]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.skipped).toEqual([]);
    expect(res.value.items[0]).toMatchObject({ id: "yt_dQw4w9WgXcQ", recordedOn: "2026-03-02", language: "ha" });
    const withDate = parse([{ ...good, recordedOn: "2026-01-05" }]);
    expect(withDate.ok && withDate.value.items[0].recordedOn).toBe("2026-01-05");
  });

  it("skips bad verses, bad ids and duplicates, and reports why", () => {
    const res = parse([
      { ...good, toVerse: 300 },
      { ...good, fromVerse: 10, toVerse: 5 },
      { ...good, videoId: "short" },
      { ...good, videoId: "dQw4w9WgXc!" },
      good,
      good,
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.items).toHaveLength(1);
    expect(res.value.skipped.map((s) => s.reason)).toEqual([
      "Invalid verse range.",
      "Invalid verse range.",
      expect.stringContaining("Invalid videoId"),
      expect.stringContaining("Invalid videoId"),
      "Listed twice in this file.",
    ]);
  });

  it("accepts Igbo and Yoruba, and skips languages it does not know", () => {
    const res = parse([
      { ...good, language: "ig" },
      { ...good, videoId: "bbbbbbbbbbb", language: "yo" },
      { ...good, videoId: "aaaaaaaaaaa", language: "ar" },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.items.map((i) => i.language)).toEqual(["ig", "yo"]);
    expect(res.value.skipped).toEqual([{ label: "aaaaaaaaaaa", reason: 'language must be "ha", "yo", "en" or "ig".' }]);
  });

  it("refuses more than 50 items, and anything that is not a JSON array", () => {
    const many = Array.from({ length: MAX_IMPORT_ITEMS + 1 }, () => good);
    expect(parse(many)).toEqual({ ok: false, reason: expect.stringContaining("at most 50") });
    expect(parse(Array.from({ length: MAX_IMPORT_ITEMS }, () => good)).ok).toBe(true);
    expect(parseImport("{", TODAY).ok).toBe(false);
    expect(parse(good).ok).toBe(false);
  });
});

describe("templateSummary", () => {
  it("writes Hausa and English for a range", () => {
    const res = parse([good]);
    if (!res.ok) throw new Error();
    expect(templateSummary("ha", "Malam Sani", res.value.items[0].verses)).toEqual({
      ha: "A wannan darasi, Malam Sani ya yi bayanin Al-Baqarah aya ta 183 zuwa ta 186. Ku saurari darasin domin jin cikakken bayaninsa.",
      en: "In this lesson, Malam Sani explains Al-Baqarah 2:183–186. Listen to the lesson for the full explanation.",
    });
  });

  it("writes one verse as a single verse, and English only for English lectures", () => {
    const res = parse([{ ...good, fromVerse: 255, toVerse: 255 }]);
    if (!res.ok) throw new Error();
    const verses = res.value.items[0].verses;
    expect(templateSummary("ha", "Malam Sani", verses).ha).toBe(
      "A wannan darasi, Malam Sani ya yi bayanin Al-Baqarah aya ta 255. Ku saurari darasin domin jin cikakken bayaninsa."
    );
    expect(templateSummary("en", "Sheikh Ali", verses)).toEqual({
      en: "In this lesson, Sheikh Ali explains Al-Baqarah 2:255. Listen to the lesson for the full explanation.",
    });
    expect(templateSummary("ig", "Sheikh Obi", verses)).toEqual({
      en: "In this lesson, Sheikh Obi explains Al-Baqarah 2:255. Listen to the lesson for the full explanation.",
    });
    expect(templateSummary("yo", "Sheikh Adam", verses)).toEqual({
      en: "In this lesson, Sheikh Adam explains Al-Baqarah 2:255. Listen to the lesson for the full explanation.",
    });
  });
});

describe("importedLecture", () => {
  it("adds one whole-recording section, drafted from the template and not public", () => {
    const res = parse([good]);
    if (!res.ok) throw new Error();
    const lecture = importedLecture(res.value.items[0], null, { name: "Amina" as StaffName, at: "2026-12-13T10:00:00Z" });
    expect(lecture.media).toEqual({ kind: "youtube", videoId: "dQw4w9WgXcQ", channel: null });
    expect(lecture.sections).toHaveLength(1);
    const [section] = lecture.sections;
    expect(section.time).toEqual({ start: 0, end: 3600 });
    expect(section.review.kind).toBe("drafted");
    if (section.review.kind !== "drafted") return;
    expect(section.review.draft.model).toBe(TEMPLATE_MODEL);
    expect(section.review.draft.source).toEqual({
      kind: "notes",
      text: "From the video title: Suratul Baqara aya 183 zuwa 186",
      by: "Amina",
    });
    expect(publishedSections(lecture)).toEqual([]);
  });

  it("lets a moderator approve an imported Yoruba lecture with only the English template", () => {
    const res = parse([{ ...good, language: "yo", speaker: "Sheikh Adam" }]);
    if (!res.ok) throw new Error();
    const at = "2026-12-13T10:00:00Z";
    const lecture = importedLecture(res.value.items[0], null, { name: "Amina" as StaffName, at });
    const [section] = lecture.sections;
    if (section.review.kind !== "drafted") throw new Error(section.review.kind);
    expect(Object.keys(section.review.draft.summary)).toEqual(["en"]);

    const form = new FormData();
    for (const [k, v] of Object.entries({ lectureId: lecture.id, intent: "approve", sectionId: section.id, seen: sectionStamp(section) })) {
      form.set(k, v);
    }
    form.set("summary_yo", "");
    form.set("summary_en", section.review.draft.summary.en ?? "");
    const parsed = parseReviewForm(form);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    const approved = applyCommand(lecture, parsed.value.command, { name: "Musa" as StaffName, at });
    if (!approved.ok) throw new Error(approved.error.kind);
    expect(approved.value.sections[0].review.kind).toBe("approved");
    expect(publishedSections(approved.value)).toHaveLength(1);
  });
});
