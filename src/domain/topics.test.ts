import { describe, expect, it } from "vitest";
import file from "../../data/qul-topics.json";
import {
  allTopics,
  explanationsByVerse,
  ramadanTopics,
  rankVerseTopics,
  themeForVerse,
  topicBySlug,
  topicLabel,
  topicsForVerse,
  versesForTopic,
  type Topic,
  type TopicSlug,
} from "./topics";
import { lectureId, type PublishedSection, type SectionId, type VerseKey } from "./types";
import { keyToOrdinal, parseVerseKey, verseOrdinal, verseRange } from "./verses";

const key = (raw: string) => parseVerseKey(raw) as VerseKey;

describe("committed QUL topic data", () => {
  it("records both sources' sha256 and carries no Arabic text", () => {
    expect(Object.keys(file.sha256).sort()).toEqual(["ayah-themes.db", "topics.db"]);
    for (const hash of Object.values(file.sha256)) expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(file).replace(/\u{FDFA}/gu, "")).not.toMatch(/\p{Script=Arabic}/u);
  });

  it("gives each verse at most one passage theme", () => {
    const themes = [...file.themes].sort((a, b) => Number(a[0]) - Number(b[0]) || Number(a[1]) - Number(b[1]));
    for (let i = 1; i < themes.length; i++) {
      const [prevSurah, , prevTo] = themes[i - 1];
      const [surah, from] = themes[i];
      if (surah === prevSurah) expect(from, `theme at ${surah}:${from}`).toBeGreaterThan(Number(prevTo));
    }
    const covered = themes.reduce((sum, [, from, to]) => sum + Number(to) - Number(from) + 1, 0);
    expect(covered).toBeGreaterThan(6000);
  });
});

describe("topic lookups", () => {
  it("finds the fasting topics for 2:183, narrowest first", () => {
    const slugs = topicsForVerse(key("2:183")).map((t) => t.slug);
    expect(slugs).toContain("fasting");
    const sizes = topicsForVerse(key("2:183")).map((t) => t.verses.length);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  });

  it("lists a topic's verses in mushaf order and nothing for an unknown slug", () => {
    expect(versesForTopic("night-of-decree")).toEqual(["97:1", "97:2", "97:3", "97:4", "97:5"]);
    expect(versesForTopic("no-such-topic")).toEqual([]);
    for (const topic of allTopics()) {
      const ords = topic.verses.map(keyToOrdinal);
      expect(ords).toEqual([...ords].sort((a, b) => a - b));
    }
  });

  it("agrees in both directions", () => {
    for (const verse of versesForTopic("patience")) {
      expect(topicsForVerse(verse).map((t) => t.slug)).toContain("patience");
    }
  });

  it("returns the passage theme around a verse", () => {
    expect(themeForVerse(key("2:184"))).toEqual({
      theme: "Obligation of fasting",
      verses: verseRange(keyToOrdinal(key("2:183")), keyToOrdinal(key("2:184"))),
    });
  });

  it("matches the Ramadan strip by topic name", () => {
    const names = ramadanTopics().map((t) => t.name);
    expect(names.length).toBeGreaterThanOrEqual(8);
    expect(names.length).toBeLessThanOrEqual(12);
    expect(names).toEqual(expect.arrayContaining(["Fasting", "Patience", "Charity", "Prayer", "Piety", "Quran", "Mercy"]));
    for (const topic of ramadanTopics()) expect(topic.verses.length).toBeGreaterThan(0);
  });

  it("labels fragment sub-topics with their parent", () => {
    expect(topicLabel(allTopics().find((t) => t.id === 621)!)).toBe("Fasting › hours of");
    expect(topicLabel(topicBySlug("fasting")!)).toBe("Fasting");
  });
});

describe("explanationsByVerse", () => {
  const section = (speaker: string, from: string, to: string, id: string): PublishedSection => ({
    lectureId: lectureId(`lec-${id}`),
    lectureTitle: "t",
    speaker,
    sample: false,
    sectionId: id as SectionId,
    verses: verseRange(verseOrdinal(keyToOrdinal(key(from))), verseOrdinal(keyToOrdinal(key(to)))),
    media: { kind: "none" },
    language: "ha",
    recordedOn: "2026-03-01",
    time: { start: 0, end: 1 } as PublishedSection["time"],
    summary: { en: "s" },
    approvedAt: "2026-12-01T00:00:00Z",
  });

  it("counts clips and distinct speakers per verse", () => {
    const map = explanationsByVerse([
      section("Malam Aminu", "2:183", "2:185", "a"),
      section("Sheikh Bello", "2:184", "2:184", "b"),
      section("Malam Aminu", "2:184", "2:186", "c"),
    ]);
    expect(map.get(key("2:183"))).toEqual({ speakers: ["Malam Aminu"], clips: 1 });
    expect(map.get(key("2:184"))).toEqual({ speakers: ["Malam Aminu", "Sheikh Bello"], clips: 3 });
    expect(map.has(key("2:187"))).toBe(false);
  });
});

describe("rankVerseTopics", () => {
  it("puts topics a local scholar explained before stray tags, then sub-topics, then the narrowest", () => {
    const v = (k: string) => parseVerseKey(k)!;
    const topic = (name: string, verses: string[], parent?: string): Topic => ({
      id: name.length,
      slug: name as TopicSlug,
      name,
      ...(parent && { parent }),
      verses: verses.map(v),
    });
    const bequests = topic("optional bequests", ["2:180", "2:181", "2:182", "2:183"], "Bequests");
    const fasting = topic("Fasting", ["2:183", "2:184", "2:185", "2:187", "2:196"]);
    const ramadan = topic("in Ramadan", ["2:183", "2:185"], "Fasting");
    const belief = topic("Belief", ["2:183"]);
    const explained = new Set(["2:184", "2:185"]);
    const ranked = rankVerseTopics([bequests, belief, fasting, ramadan], (k) => explained.has(k));
    expect(ranked.map((t) => t.name)).toEqual(["in Ramadan", "Fasting", "optional bequests", "Belief"]);
  });
});
