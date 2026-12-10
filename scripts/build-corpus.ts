import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createServerClient } from "@quranjs/api/server";
import {
  SURAH_COUNT,
  TOTAL_VERSES,
  keyToOrdinal,
  ordinalToKey,
  parseVerseKey,
  surahLength,
  verseOrdinal,
} from "../src/domain/verses";

type CorpusEntry = {
  key: string;
  ordinal: number;
  text: string;
};

function createClientFromEnv() {
  const clientId = process.env.QF_CLIENT_ID?.trim();
  const clientSecret = process.env.QF_CLIENT_SECRET?.trim();
  const env = (process.env.QF_ENV?.trim() || "production").toLowerCase();

  if (!clientId || !clientSecret) {
    throw new Error(
      "Missing Quran Foundation credentials: both QF_CLIENT_ID and QF_CLIENT_SECRET must be set."
    );
  }

  if (env !== "production" && env !== "prelive") {
    throw new Error(`Invalid QF_ENV value "${env}". Expected "production" or "prelive".`);
  }

  return createServerClient({
    clientId,
    clientSecret,
    contentScopeMode: "granular",
    ...(env === "prelive"
      ? {
          services: {
            authBaseUrl: "https://prelive-oauth2.quran.foundation",
            contentBaseUrl: "https://apis-prelive.quran.foundation/content",
          },
        }
      : {}),
  });
}

async function fetchChapterVerses(
  client: ReturnType<typeof createClientFromEnv>,
  chapter: number
): Promise<CorpusEntry[]> {
  const expectedCount = surahLength(chapter);
  const perPage = 50;
  const totalPages = Math.ceil(expectedCount / perPage);
  const byOrdinal = new Map<number, CorpusEntry>();

  for (let page = 1; page <= totalPages; page++) {
    const verses = await client.verses.findByChapter(chapter as Parameters<typeof client.verses.findByChapter>[0], {
      page,
      perPage,
      words: false,
      fields: { textImlaeiSimple: true },
    });

    for (const v of verses) {
      const key = parseVerseKey(v.verseKey);
      if (!key) {
        throw new Error(`Unexpected verse key from API: ${v.verseKey}`);
      }
      const text = v.textImlaeiSimple?.trim();
      if (!text) {
        throw new Error(`Missing text_imlaei_simple for verse ${key}`);
      }
      const ordinal = keyToOrdinal(key);
      byOrdinal.set(ordinal, { key, ordinal, text });
    }
  }

  if (byOrdinal.size !== expectedCount) {
    throw new Error(
      `Chapter ${chapter}: expected ${expectedCount} verses, got ${byOrdinal.size}`
    );
  }

  return [...byOrdinal.values()].sort((a, b) => a.ordinal - b.ordinal);
}

async function main() {
  const client = createClientFromEnv();
  const allVerses: CorpusEntry[] = [];

  const concurrency = 4;
  const chapters = Array.from({ length: SURAH_COUNT }, (_, i) => i + 1);
  const results: CorpusEntry[][] = new Array(SURAH_COUNT);

  let nextIdx = 0;
  async function worker() {
    while (nextIdx < chapters.length) {
      const idx = nextIdx++;
      const chapter = chapters[idx];
      results[idx] = await fetchChapterVerses(client, chapter);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  for (const chapterVerses of results) {
    allVerses.push(...chapterVerses);
  }

  allVerses.sort((a, b) => a.ordinal - b.ordinal);

  if (allVerses.length !== TOTAL_VERSES) {
    throw new Error(`Expected ${TOTAL_VERSES} verses total, got ${allVerses.length}`);
  }

  for (let i = 0; i < TOTAL_VERSES; i++) {
    const expectedOrd = verseOrdinal(i + 1);
    const expectedKey = ordinalToKey(expectedOrd);
    const actual = allVerses[i];
    if (actual.ordinal !== expectedOrd || actual.key !== expectedKey) {
      throw new Error(
        `Corpus mismatch at index ${i}: expected ${expectedKey} (${expectedOrd}), got ${actual.key} (${actual.ordinal})`
      );
    }
  }

  const outPath = path.resolve(process.cwd(), "data/quran-imlaei-simple.json");
  await mkdir(path.dirname(outPath), { recursive: true });
  const lines = allVerses.map((v) => `  ${JSON.stringify(v)}`);
  const json = `[\n${lines.join(",\n")}\n]\n`;
  await writeFile(outPath, json, "utf8");

  console.log(`Wrote ${allVerses.length} verses to ${outPath}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
