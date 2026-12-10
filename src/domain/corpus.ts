import rawCorpus from "../../data/quran-imlaei-simple.json";
import type { CorpusVerse } from "./types";
import { TOTAL_VERSES, keyToOrdinal, parseVerseKey, parseVerseOrdinal } from "./verses";

let cachedCorpus: readonly CorpusVerse[] | null = null;

export function loadCorpus(): readonly CorpusVerse[] {
  if (!cachedCorpus) {
    if (!Array.isArray(rawCorpus) || rawCorpus.length !== TOTAL_VERSES) {
      throw new Error(
        `Invalid Quran corpus: expected ${TOTAL_VERSES} entries, got ${Array.isArray(rawCorpus) ? rawCorpus.length : typeof rawCorpus}`
      );
    }

    cachedCorpus = rawCorpus.map((entry: unknown, index: number): CorpusVerse => {
      if (typeof entry !== "object" || entry === null) {
        throw new Error(`Invalid corpus entry at index ${index}`);
      }
      const { key: rawKey, ordinal: rawOrdinal, text } = entry as Record<string, unknown>;
      if (
        typeof rawKey !== "string" ||
        typeof rawOrdinal !== "number" ||
        typeof text !== "string"
      ) {
        throw new Error(`Invalid corpus entry shape at index ${index}`);
      }
      const key = parseVerseKey(rawKey);
      if (key === null) {
        throw new Error(`Invalid verse key "${rawKey}" at index ${index}`);
      }
      const ordinal = parseVerseOrdinal(rawOrdinal);
      if (ordinal === null || ordinal !== index + 1) {
        throw new Error(
          `Invalid verse ordinal ${rawOrdinal} at index ${index} (expected ${index + 1})`
        );
      }
      if (keyToOrdinal(key) !== ordinal) {
        throw new Error(
          `Mismatched corpus key "${key}" and ordinal ${ordinal} at index ${index}`
        );
      }
      return { key, ordinal, text };
    });
  }
  return cachedCorpus;
}
