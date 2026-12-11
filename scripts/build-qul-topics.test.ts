import { describe, expect, it } from "vitest";
import { buildTopicFile, plainDescription, type ThemeRow, type TopicRow } from "./build-qul-topics";

const row = (r: Partial<TopicRow> & Pick<TopicRow, "topic_id" | "name">): TopicRow => ({
  parent_id: null,
  thematic_parent_id: null,
  description: null,
  ayahs: null,
  ...r,
});

const theme = (surah_number: number, ayah_from: number, ayah_to: number, t: string): ThemeRow => ({
  theme: t,
  surah_number,
  ayah_from,
  ayah_to,
});

describe("buildTopicFile", () => {
  it("keeps topics with verses, in mushaf order without repeats", () => {
    const { topics } = buildTopicFile(
      [row({ topic_id: 1, name: "Fasting", ayahs: "2:187, 2:183,2:183" }), row({ topic_id: 2, name: "Empty", ayahs: "" })],
      []
    );
    expect(topics).toEqual([{ id: 1, slug: "fasting", name: "Fasting", verses: ["2:183", "2:187"] }]);
  });

  it("names a fragment sub-topic by its parent and keeps slugs unique", () => {
    const { topics } = buildTopicFile(
      [
        row({ topic_id: 1, name: "Fasting", ayahs: "2:183" }),
        row({ topic_id: 2, name: "Hajj", ayahs: "2:196" }),
        row({ topic_id: 3, name: "hours  of\n\t", parent_id: 1, ayahs: "2:187" }),
        row({ topic_id: 4, name: "hours of", thematic_parent_id: 2, ayahs: "2:196" }),
        row({ topic_id: 5, name: "hours of", parent_id: 2, ayahs: "2:197" }),
      ],
      []
    );
    expect(topics.map((t) => [t.slug, t.name, t.parent])).toEqual([
      ["fasting", "Fasting", undefined],
      ["hajj", "Hajj", undefined],
      ["hours-of", "hours of", "Fasting"],
      ["hajj-hours-of", "hours of", "Hajj"],
      ["hours-of-5", "hours of", "Hajj"],
    ]);
  });

  it("drops the Arabic name and markup from descriptions", () => {
    expect(
      plainDescription(
        '<b>Ramadan</b> (<span class="ar">رمضان</span>) is the month of <topic data-id="1">fasting</topic> &amp; prayer.'
      )
    ).toBe("Ramadan is the month of fasting & prayer.");
  });

  it("refuses to write Arabic text into the committed file", () => {
    expect(() => buildTopicFile([row({ topic_id: 1, name: "الصيام", ayahs: "2:183" })], [])).toThrow(/Arabic/);
    expect(buildTopicFile([], [theme(2, 1, 5, "Belief in the Prophet ﷺ")]).themes).toHaveLength(1);
  });

  it("fails on a verse key that does not exist", () => {
    expect(() => buildTopicFile([row({ topic_id: 9, name: "Bad", ayahs: "1:8" })], [])).toThrow(/1:8/);
  });

  it("drops duplicate theme rows and sorts by passage", () => {
    const { themes } = buildTopicFile(
      [],
      [theme(2, 183, 184, "Obligation of fasting"), theme(1, 1, 7, "Opening"), theme(2, 183, 184, "Obligation of fasting")]
    );
    expect(themes).toEqual([
      [1, 1, 7, "Opening"],
      [2, 183, 184, "Obligation of fasting"],
    ]);
  });
});
