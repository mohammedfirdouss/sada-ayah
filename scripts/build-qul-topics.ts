// Run: npm run qul-topics -- "<QUL>/Topics and Concepts in Quran/topics.db/topics.db" "<QUL>/Ayah Theme/ayah-themes.db/ayah-themes.db"
// The QUL SQLite files (qul.tarteel.ai) are not committed, so CI cannot read them. We commit only
// topic names, short English descriptions, theme titles and verse keys (no Quran text) plus each
// source's sha256.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import type { TopicFile } from "../src/domain/topics";
import type { VerseKey } from "../src/domain/types";
import { keyToOrdinal, parseVerseKey, verseKey } from "../src/domain/verses";

export type TopicRow = {
  readonly topic_id: number;
  readonly name: string;
  readonly parent_id: number | null;
  readonly thematic_parent_id: number | null;
  readonly description: string | null;
  readonly ayahs: string | null;
};

export type ThemeRow = {
  readonly theme: string;
  readonly surah_number: number;
  readonly ayah_from: number;
  readonly ayah_to: number;
};

/** QUL theme titles use the \u{FDFA} honorific after the Prophet's name; any other Arabic letter is a leak. */
const ARABIC = /\p{Script=Arabic}/u;
const HONORIFIC = /\u{FDFA}/gu;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** QUL descriptions are HTML with the Arabic name in a span; we keep the English sentence only. */
export function plainDescription(html: string | null): string | undefined {
  if (!html) return undefined;
  const text = clean(
    html
      .replace(/\s*\(\s*<span class="ar">[\s\S]*?<\/span>\s*\)/g, "")
      .replace(/<span class="ar">[\s\S]*?<\/span>/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name])
  );
  return text || undefined;
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseKey(raw: string, topicId: number): VerseKey {
  const key = parseVerseKey(raw.trim());
  if (key === null) throw new Error(`Unknown verse key "${raw}" in QUL topic ${topicId}`);
  return key;
}

export function buildTopicFile(topicRows: readonly TopicRow[], themeRows: readonly ThemeRow[]) {
  const byId = new Map(topicRows.map((r) => [r.topic_id, r]));
  const taken = new Set<string>();
  const topics: Array<TopicFile["topics"][number]> = [];

  for (const row of [...topicRows].sort((a, b) => a.topic_id - b.topic_id)) {
    const verses = [...new Set((row.ayahs ?? "").split(",").filter((s) => s.trim()).map((s) => parseKey(s, row.topic_id)))];
    if (verses.length === 0) continue;
    verses.sort((a, b) => keyToOrdinal(a) - keyToOrdinal(b));

    const name = clean(row.name);
    const parentRow = byId.get(row.parent_id ?? row.thematic_parent_id ?? -1);
    const parentName = parentRow ? clean(parentRow.name) : undefined;
    const parent = parentName && parentName.toLowerCase() !== name.toLowerCase() ? parentName : undefined;

    const slug =
      [slugify(name), parent ? slugify(`${parent} ${name}`) : ""].find((s) => s && !taken.has(s)) ??
      `${slugify(name) || "topic"}-${row.topic_id}`;
    taken.add(slug);

    const description = plainDescription(row.description);
    topics.push({
      id: row.topic_id,
      slug,
      name,
      ...(parent && { parent }),
      ...(description && { description }),
      verses,
    });
  }

  const seen = new Set<string>();
  const themes: Array<[number, number, number, string]> = [];
  for (const row of themeRows) {
    verseKey(row.surah_number, row.ayah_from);
    verseKey(row.surah_number, row.ayah_to);
    const theme = clean(row.theme);
    const id = `${row.surah_number}:${row.ayah_from}-${row.ayah_to}|${theme}`;
    if (seen.has(id)) continue;
    seen.add(id);
    themes.push([row.surah_number, row.ayah_from, row.ayah_to, theme]);
  }
  themes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  for (const text of [...topics.flatMap((t) => [t.name, t.parent ?? "", t.description ?? ""]), ...themes.map((t) => t[3])]) {
    if (ARABIC.test(text.replace(HONORIFIC, ""))) throw new Error(`Arabic text would reach the committed file: ${text}`);
  }
  return { topics, themes };
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function main(): void {
  const [topicsDb, themesDb] = process.argv.slice(2);
  if (!topicsDb || !themesDb) throw new Error("usage: npm run qul-topics -- <topics.db> <ayah-themes.db>");

  const readAll = <T>(file: string, sql: string) => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return db.prepare(sql).all() as T[];
    } finally {
      db.close();
    }
  };
  const { topics, themes } = buildTopicFile(
    readAll<TopicRow>(topicsDb, "select topic_id, name, parent_id, thematic_parent_id, description, ayahs from topics"),
    readAll<ThemeRow>(themesDb, "select theme, surah_number, ayah_from, ayah_to from themes")
  );

  const json =
    `{\n  "source": "Tarteel QUL (qul.tarteel.ai): Topics and Concepts in Quran (topics.db), Ayah Theme (ayah-themes.db)",\n` +
    `  "sha256": ${JSON.stringify({ "topics.db": sha256(topicsDb), "ayah-themes.db": sha256(themesDb) })},\n` +
    `  "topics": [\n${topics.map((t) => `    ${JSON.stringify(t)}`).join(",\n")}\n  ],\n` +
    `  "themes": [\n${themes.map((t) => `    ${JSON.stringify(t)}`).join(",\n")}\n  ]\n}\n`;
  const outPath = path.resolve(process.cwd(), "data/qul-topics.json");
  writeFileSync(outPath, json, "utf8");
  console.log(`Wrote ${topics.length} topics and ${themes.length} themes to ${outPath}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
