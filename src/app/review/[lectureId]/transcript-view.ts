export type SpokenWord = { readonly text: string; readonly start: number; readonly end: number };
export type WordRun = { readonly arabic: boolean; readonly first: number; readonly words: readonly SpokenWord[] };

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

export function isArabic(text: string): boolean {
  return ARABIC.test(text);
}

/** Consecutive words in the same script, so a recited phrase reads right to left as one run. */
export function wordRuns(words: readonly SpokenWord[]): WordRun[] {
  const runs: { arabic: boolean; first: number; words: SpokenWord[] }[] = [];
  words.forEach((word, i) => {
    const arabic = isArabic(word.text);
    const last = runs.at(-1);
    if (last && last.arabic === arabic) last.words.push(word);
    else runs.push({ arabic, first: i, words: [word] });
  });
  return runs;
}

/** Media time is rounded and a seek lands a hair early, so a word counts as started this much before its stamp. */
const SEEK_SLACK_SEC = 0.03;

/** The word being spoken at `time`: the last one started, held through the pause after it. -1 outside the words. */
export function wordAt(words: readonly SpokenWord[], time: number): number {
  let lo = 0;
  let hi = words.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start <= time + SEEK_SLACK_SEC) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found >= 0 && found === words.length - 1 && time > words[found].end) return -1;
  return found;
}
