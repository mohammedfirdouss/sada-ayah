import type { CorpusVerse } from "../domain/types";
import { chapterOf } from "../domain/verses";
import type { MatcherConfig } from "./config";
import { normalizeArabicText } from "./normalize";

export type CorpusIndex = {
  readonly stream: readonly string[];
  readonly streamWeight: Float32Array;
  readonly wordToVerseIdx: Uint16Array;
  readonly verseStart: Int32Array;
  readonly verseWordCount: Uint16Array;
  readonly verseChapter: Uint8Array;
  readonly chapterStartWord: Int32Array;
  readonly chapterEndWord: Int32Array;
  readonly wordWeight: ReadonlyMap<string, number>;
  readonly defaultWeight: number;
  readonly wordPostings: ReadonlyMap<string, Int32Array>;
  readonly bigramPostings: ReadonlyMap<string, Int32Array>;
  readonly trigramPostings: ReadonlyMap<string, Int32Array>;
  readonly verseCanonicalText: readonly string[];
  readonly identicalVerseGroups: ReadonlyMap<string, readonly number[]>;
};

const indexCache = new WeakMap<readonly CorpusVerse[], Map<string, CorpusIndex>>();

function cacheKey(config: MatcherConfig): string {
  return [
    config.maxSingleWordFreq,
    config.maxBigramFreq,
    config.maxTrigramFreq,
    config.idfBaseWeight,
    config.idfScaleWeight,
    config.defaultWordWeight,
  ].join(":");
}

export function getCorpusIndex(
  corpus: readonly CorpusVerse[],
  config: MatcherConfig
): CorpusIndex {
  let byConfig = indexCache.get(corpus);
  if (!byConfig) {
    byConfig = new Map();
    indexCache.set(corpus, byConfig);
  }
  const key = cacheKey(config);
  const cached = byConfig.get(key);
  if (cached) return cached;

  const built = buildCorpusIndex(corpus, config);
  byConfig.set(key, built);
  return built;
}

function buildCorpusIndex(
  corpus: readonly CorpusVerse[],
  config: MatcherConfig
): CorpusIndex {
  const numVerses = corpus.length;
  const stream: string[] = [];
  const verseStart = new Int32Array(numVerses + 1);
  const verseWordCount = new Uint16Array(numVerses);
  const verseChapter = new Uint8Array(numVerses);
  const chapterStartWord = new Int32Array(115);
  const chapterEndWord = new Int32Array(115);
  chapterStartWord.fill(-1);

  const verseCanonicalText: string[] = new Array(numVerses);
  const identicalVerseGroups = new Map<string, number[]>();

  for (let v = 0; v < numVerses; v++) {
    const entry = corpus[v];
    const ch = chapterOf(entry.ordinal);
    verseChapter[v] = ch;
    verseStart[v] = stream.length;
    if (chapterStartWord[ch] === -1) {
      chapterStartWord[ch] = stream.length;
    }

    const words = normalizeArabicText(entry.text);
    verseWordCount[v] = words.length;
    for (const w of words) {
      stream.push(w);
    }
    chapterEndWord[ch] = stream.length;

    const canonical = words.join(" ");
    verseCanonicalText[v] = canonical;
    let group = identicalVerseGroups.get(canonical);
    if (!group) {
      group = [];
      identicalVerseGroups.set(canonical, group);
    }
    group.push(v);
  }
  verseStart[numVerses] = stream.length;

  const totalWords = stream.length;
  const wordToVerseIdx = new Uint16Array(totalWords);
  for (let v = 0; v < numVerses; v++) {
    const start = verseStart[v];
    const end = verseStart[v + 1];
    for (let p = start; p < end; p++) {
      wordToVerseIdx[p] = v;
    }
  }

  // Count word frequencies and collect postings.
  const wordPosMap = new Map<string, number[]>();
  const bigramPosMap = new Map<string, number[]>();
  const trigramPosMap = new Map<string, number[]>();

  for (let p = 0; p < totalWords; p++) {
    const w0 = stream[p];
    let list = wordPosMap.get(w0);
    if (!list) {
      list = [];
      wordPosMap.set(w0, list);
    }
    list.push(p);

    const ch0 = verseChapter[wordToVerseIdx[p]];
    if (p + 1 < totalWords && verseChapter[wordToVerseIdx[p + 1]] === ch0) {
      const bg = `${w0} ${stream[p + 1]}`;
      let bList = bigramPosMap.get(bg);
      if (!bList) {
        bList = [];
        bigramPosMap.set(bg, bList);
      }
      bList.push(p);

      if (p + 2 < totalWords && verseChapter[wordToVerseIdx[p + 2]] === ch0) {
        const tg = `${bg} ${stream[p + 2]}`;
        let tList = trigramPosMap.get(tg);
        if (!tList) {
          tList = [];
          trigramPosMap.set(tg, tList);
        }
        tList.push(p);
      }
    }
  }

  const maxIdf = Math.log(totalWords + 1);
  const wordWeight = new Map<string, number>();
  const wordPostings = new Map<string, Int32Array>();

  for (const [w, positions] of wordPosMap) {
    const idf = Math.log((totalWords + 1) / (positions.length + 1));
    const weight = config.idfBaseWeight + config.idfScaleWeight * (idf / maxIdf);
    wordWeight.set(w, weight);
    if (positions.length <= config.maxSingleWordFreq) {
      wordPostings.set(w, Int32Array.from(positions));
    }
  }

  const streamWeight = new Float32Array(totalWords);
  for (let p = 0; p < totalWords; p++) {
    streamWeight[p] = wordWeight.get(stream[p]) ?? config.defaultWordWeight;
  }

  const bigramPostings = new Map<string, Int32Array>();
  for (const [bg, positions] of bigramPosMap) {
    if (positions.length <= config.maxBigramFreq) {
      bigramPostings.set(bg, Int32Array.from(positions));
    }
  }

  const trigramPostings = new Map<string, Int32Array>();
  for (const [tg, positions] of trigramPosMap) {
    if (positions.length <= config.maxTrigramFreq) {
      trigramPostings.set(tg, Int32Array.from(positions));
    }
  }

  return {
    stream,
    streamWeight,
    wordToVerseIdx,
    verseStart,
    verseWordCount,
    verseChapter,
    chapterStartWord,
    chapterEndWord,
    wordWeight,
    defaultWeight: config.defaultWordWeight,
    wordPostings,
    bigramPostings,
    trigramPostings,
    verseCanonicalText,
    identicalVerseGroups,
  };
}
