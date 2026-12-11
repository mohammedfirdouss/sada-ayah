import rawTopicFile from "../../data/qul-topics.json";
import type { Brand, PublishedSection, VerseKey, VerseOrdinal, VerseRange } from "./types";
import { keyToOrdinal, ordinalToKey, parseVerseKey, rangeContains, verseKey, verseRange } from "./verses";

/** The committed data/qul-topics.json, as scripts/build-qul-topics.ts writes it. */
export type TopicFile = {
  readonly source: string;
  readonly sha256: Readonly<Record<string, string>>;
  readonly topics: ReadonlyArray<{
    readonly id: number;
    readonly slug: string;
    readonly name: string;
    readonly parent?: string;
    readonly description?: string;
    readonly verses: readonly string[];
  }>;
  /** [surah, first verse, last verse, theme]. */
  readonly themes: ReadonlyArray<readonly [number, number, number, string]>;
};

export type TopicSlug = Brand<string, "TopicSlug">;

export type Topic = {
  readonly id: number;
  readonly slug: TopicSlug;
  readonly name: string;
  /** The parent topic's name, for sub-topics whose own name is a fragment ("patience during"). */
  readonly parent?: string;
  readonly description?: string;
  /** In mushaf order. */
  readonly verses: readonly VerseKey[];
};

export type AyahTheme = { readonly theme: string; readonly verses: VerseRange };

export type TopicIndex = {
  readonly topics: readonly Topic[];
  readonly bySlug: ReadonlyMap<string, Topic>;
  readonly byVerse: ReadonlyMap<VerseKey, readonly Topic[]>;
  readonly themes: readonly AyahTheme[];
};

function parseKey(raw: string): VerseKey {
  const key = parseVerseKey(raw);
  if (key === null) throw new Error(`Unknown verse key in topic data: ${raw}`);
  return key;
}

export function createTopicIndex(file: TopicFile): TopicIndex {
  const topics: Topic[] = file.topics.map((t) => ({ ...t, slug: t.slug as TopicSlug, verses: t.verses.map(parseKey) }));
  const bySlug = new Map(topics.map((t) => [t.slug as string, t]));
  if (bySlug.size !== topics.length) throw new Error("Duplicate topic slug in topic data");

  const byVerse = new Map<VerseKey, Topic[]>();
  for (const topic of topics) {
    for (const key of topic.verses) {
      const list = byVerse.get(key) ?? [];
      list.push(topic);
      byVerse.set(key, list);
    }
  }
  // Narrow topics first: "Fasting" says more about 2:183 than "Allah" does.
  for (const list of byVerse.values()) {
    list.sort((a, b) => a.verses.length - b.verses.length || a.name.localeCompare(b.name));
  }

  const themes = file.themes.map(([surah, from, to, theme]) => ({
    theme,
    verses: verseRange(keyToOrdinal(verseKey(surah, from)), keyToOrdinal(verseKey(surah, to))),
  }));
  return { topics, bySlug, byVerse, themes };
}

let defaultIndex: TopicIndex | null = null;

function index(): TopicIndex {
  defaultIndex ??= createTopicIndex(rawTopicFile as unknown as TopicFile);
  return defaultIndex;
}

export function allTopics(): readonly Topic[] {
  return index().topics;
}

export function topicBySlug(slug: string): Topic | null {
  return index().bySlug.get(slug) ?? null;
}

/** QUL topics that mention the verse, narrowest first. */
export function topicsForVerse(key: VerseKey): readonly Topic[] {
  return index().byVerse.get(key) ?? [];
}

/** The verses QUL lists for a topic, in mushaf order; empty for an unknown slug. */
export function versesForTopic(slug: string): readonly VerseKey[] {
  return topicBySlug(slug)?.verses ?? [];
}

/** The QUL theme of the passage the verse sits in. */
export function themeForVerse(key: VerseKey): AyahTheme | null {
  const ordinal = keyToOrdinal(key);
  return index().themes.find((t) => rangeContains(t.verses, ordinal)) ?? null;
}

/** Ramadan's themes as QUL names them; QUL has no "Taqwa" topic, its "Piety" is the same idea. */
export const RAMADAN_TOPIC_NAMES = [
  "Fasting",
  "Ramadan",
  "Night of Decree",
  "Quran",
  "Prayer",
  "Patience",
  "Charity",
  "Piety",
  "Mercy",
  "Forgiveness",
  "Repentance",
  "Supplication",
] as const;

/** Each name's widest QUL topic, skipping names the data does not have. */
export function ramadanTopics(): readonly Topic[] {
  return RAMADAN_TOPIC_NAMES.flatMap((name) => {
    const matches = index().topics.filter((t) => t.name.toLowerCase() === name.toLowerCase());
    const widest = matches.sort((a, b) => b.verses.length - a.verses.length)[0];
    return widest ? [widest] : [];
  });
}

/** "hours of" under Fasting reads as "Fasting › hours of"; a capitalised name stands alone. */
export function topicLabel(topic: Topic): string {
  return topic.parent && /^[a-z]/.test(topic.name) ? `${topic.parent} › ${topic.name}` : topic.name;
}

/**
 * QUL tags a verse with every topic whose range touches it, some far from what a reader came for (2:183
 * is tagged "Bequests"). Topics a local scholar has explained come first, then sub-topics, then the
 * narrowest, so the few shown first are the likeliest to help.
 */
export function rankVerseTopics(topics: readonly Topic[], explained: (verse: VerseKey) => boolean): Topic[] {
  const score = (t: Topic) => [t.verses.some(explained) ? 0 : 1, t.parent ? 0 : 1, t.verses.length] as const;
  return [...topics].sort((a, b) => {
    const [x, y] = [score(a), score(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
}

export type VerseExplanations = { readonly speakers: readonly string[]; readonly clips: number };

/** Approved sections per verse: each section is one clip, and its lecture's speaker is the voice. */
export function explanationsByVerse(sections: readonly PublishedSection[]): ReadonlyMap<VerseKey, VerseExplanations> {
  const acc = new Map<VerseKey, { speakers: Set<string>; clips: number }>();
  for (const section of sections) {
    for (let ord: number = section.verses.from; ord <= section.verses.to; ord++) {
      const key = ordinalToKey(ord as VerseOrdinal);
      const entry = acc.get(key) ?? { speakers: new Set<string>(), clips: 0 };
      entry.speakers.add(section.speaker);
      entry.clips += 1;
      acc.set(key, entry);
    }
  }
  return new Map(
    [...acc].map(([key, { speakers, clips }]) => [key, { speakers: [...speakers].sort(), clips }])
  );
}
