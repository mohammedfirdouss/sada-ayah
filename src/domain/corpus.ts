import rawCorpus from "../../data/quran-imlaei-simple.json";
import type { CorpusVerse, VerseKey, VerseOrdinal } from "./types";

let cachedCorpus: readonly CorpusVerse[] | null = null;

export function loadCorpus(): readonly CorpusVerse[] {
  if (!cachedCorpus) {
    cachedCorpus = (rawCorpus as Array<{ key: string; ordinal: number; text: string }>).map(
      (entry) => ({
        key: entry.key as VerseKey,
        ordinal: entry.ordinal as VerseOrdinal,
        text: entry.text,
      })
    );
  }
  return cachedCorpus;
}
