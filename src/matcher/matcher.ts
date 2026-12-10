import { deriveSectionId } from "../domain/section-id";
import type {
  CorpusVerse,
  LectureId,
  Seconds,
  Section,
  Transcript,
  VerseOccurrence,
  VerseRange,
} from "../domain/types";
import { chapterOf, rangeOverlaps, verseOrdinal, verseRange } from "../domain/verses";
import { DEFAULT_MATCHER_CONFIG, type MatcherConfig } from "./config";
import { getCorpusIndex, type CorpusIndex } from "./corpus-index";
import { normalizeArabicWord, wordsFuzzyEqual } from "./normalize";

const UNCONDITIONAL_FORMULAE: readonly (readonly string[])[] = [
  ["اعوذ", "بالله", "السميع", "العليم", "من", "الشيطان", "الرجيم"],
  ["اعوذ", "بالله", "من", "الشيطان", "الرجيم"],
  ["صدق", "الله", "العلي", "العظيم"],
  ["صدق", "الله", "العظيم"],
];
const BASMALA = ["بسم", "الله", "الرحمن", "الرحيم"];
const FATIHAH_2_PREFIX = ["الحمد", "لله", "رب"];

const FATIHAH_1 = verseOrdinal(1);
const FATIHAH_2 = verseOrdinal(2);
const FATIHAH_3 = verseOrdinal(3);

type ArabicRun = {
  readonly start: number;
  readonly end: number; // inclusive transcript index
};

type Candidate = {
  readonly verses: VerseRange;
  readonly wordSpan: { readonly first: number; readonly last: number };
  readonly time: { readonly start: Seconds; readonly end: Seconds };
  readonly coverage: number;
  readonly score: number;
  readonly rawScore: number;
  readonly matchedWords: number;
  readonly isShort: boolean;
  readonly identicalGroup: readonly VerseRange[] | null;
};

function isLectureOpenerRange(range: VerseRange): boolean {
  return range.from >= FATIHAH_1 && range.to <= FATIHAH_2;
}

function toOccurrence(
  cand: Candidate,
  verses: VerseRange = cand.verses,
  alternatives?: VerseRange[]
): VerseOccurrence {
  return {
    verses,
    time: cand.time,
    wordSpan: cand.wordSpan,
    coverage: cand.coverage,
    score: cand.score,
    ...(alternatives && alternatives.length > 0 ? { alternatives } : {}),
  };
}

function matchesPatternAt(
  norm: readonly string[],
  startIdx: number,
  pattern: readonly string[]
): number[] | null {
  const matchedIndices: number[] = [];
  let idx = startIdx;
  for (let p = 0; p < pattern.length; p++) {
    while (
      idx < norm.length &&
      norm[idx] === "" &&
      matchedIndices.length > 0 &&
      idx - matchedIndices[matchedIndices.length - 1] <= 1
    ) {
      idx++;
    }
    if (idx >= norm.length || !wordsFuzzyEqual(norm[idx], pattern[p])) {
      return null;
    }
    matchedIndices.push(idx);
    idx++;
  }
  return matchedIndices;
}

function nextNonEmptyIndices(
  norm: readonly string[],
  fromIdx: number,
  count: number,
  maxSkip: number
): number[] {
  const result: number[] = [];
  let idx = fromIdx;
  let skipped = 0;
  while (idx < norm.length && result.length < count) {
    if (norm[idx] !== "") {
      result.push(idx);
      skipped = 0;
    } else {
      skipped++;
      if (skipped > maxSkip) break;
    }
    idx++;
  }
  return result;
}

function prevNonEmptyWord(norm: readonly string[], beforeIdx: number, maxSkip: number): string | null {
  let skipped = 0;
  for (let idx = beforeIdx - 1; idx >= 0; idx--) {
    if (norm[idx] !== "") return norm[idx];
    skipped++;
    if (skipped > maxSkip) return null;
  }
  return null;
}

function maskFormulae(norm: string[]): void {
  const n = norm.length;
  for (let i = 0; i < n; i++) {
    if (norm[i] === "") continue;

    let maskedEnd = -1;
    for (const pattern of UNCONDITIONAL_FORMULAE) {
      const matched = matchesPatternAt(norm, i, pattern);
      if (matched) {
        for (const idx of matched) norm[idx] = "";
        maskedEnd = matched[matched.length - 1];
        break;
      }
    }
    if (maskedEnd !== -1) {
      i = maskedEnd;
      continue;
    }

    // Mask standalone basmala unless it begins 1:1-2 or belongs to 27:30 ("وانه من سليمان").
    const basmala = matchesPatternAt(norm, i, BASMALA);
    if (basmala) {
      const prev = prevNonEmptyWord(norm, i, 1);
      const isPartOf2730 =
        prev !== null && (wordsFuzzyEqual(prev, "وانه") || wordsFuzzyEqual(prev, "سليمان"));
      if (!isPartOf2730) {
        const afterIdx = basmala[basmala.length - 1] + 1;
        const next3 = nextNonEmptyIndices(norm, afterIdx, 3, 2);
        const followedBy12 =
          next3.length >= 2 &&
          wordsFuzzyEqual(norm[next3[0]], FATIHAH_2_PREFIX[0]) &&
          wordsFuzzyEqual(norm[next3[1]], FATIHAH_2_PREFIX[1]);
        if (!followedBy12) {
          for (const idx of basmala) norm[idx] = "";
          i = basmala[basmala.length - 1];
        }
      }
    }
  }
}

function extractArabicRuns(
  norm: readonly string[],
  transcript: Transcript,
  config: MatcherConfig
): ArabicRun[] {
  const runs: ArabicRun[] = [];
  let runStart = -1;
  let lastArabicIdx = -1;
  let emptyGap = 0;

  for (let i = 0; i < norm.length; i++) {
    if (norm[i] !== "") {
      if (runStart === -1) {
        runStart = i;
        lastArabicIdx = i;
        emptyGap = 0;
      } else {
        const timeGap = transcript.words[i].time.start - transcript.words[lastArabicIdx].time.end;
        if (emptyGap > config.runMaxEmptyGap || timeGap > config.runMaxTimeGapSec) {
          runs.push({ start: runStart, end: lastArabicIdx });
          runStart = i;
        }
        lastArabicIdx = i;
        emptyGap = 0;
      }
    } else if (runStart !== -1) {
      emptyGap++;
      if (emptyGap > config.runMaxEmptyGap) {
        runs.push({ start: runStart, end: lastArabicIdx });
        runStart = -1;
        lastArabicIdx = -1;
        emptyGap = 0;
      }
    }
  }

  if (runStart !== -1) {
    runs.push({ start: runStart, end: lastArabicIdx });
  }
  return runs;
}

type SeedCluster = {
  readonly chapter: number;
  readonly diag: number;
  readonly weight: number;
  readonly tMin: number;
  readonly tMax: number;
  readonly qMin: number;
  readonly qMax: number;
};

function findIdenticalRangeGroup(
  index: CorpusIndex,
  firstV: number,
  lastV: number
): readonly VerseRange[] | null {
  const firstGroup = index.identicalVerseGroups.get(index.verseCanonicalText[firstV]);
  if (!firstGroup || firstGroup.length <= 1) return null;

  const spanLen = lastV - firstV + 1;
  const numVerses = index.verseChapter.length;
  const matches: VerseRange[] = [];

  for (const altFirst of firstGroup) {
    const altLast = altFirst + spanLen - 1;
    if (altLast >= numVerses) continue;
    if (index.verseChapter[altLast] !== index.verseChapter[altFirst]) continue;

    let allEqual = true;
    for (let k = 1; k < spanLen; k++) {
      if (index.verseCanonicalText[altFirst + k] !== index.verseCanonicalText[firstV + k]) {
        allEqual = false;
        break;
      }
    }
    if (allEqual) {
      matches.push(verseRange(verseOrdinal(altFirst + 1), verseOrdinal(altLast + 1)));
    }
  }

  return matches.length > 1 ? matches : null;
}

function findSeedClusters(
  run: ArabicRun,
  norm: readonly string[],
  index: CorpusIndex,
  config: MatcherConfig
): SeedCluster[] {
  // Bucket key packs chapter and shifted diagonal bin: ch * 1_000_000 + (bin + 200_000).
  const buckets = new Map<
    number,
    {
      chapter: number;
      bin: number;
      weight: number;
      diagSum: number;
      tMin: number;
      tMax: number;
      qMin: number;
      qMax: number;
    }
  >();

  const addVote = (t: number, q: number, w: number) => {
    const ch = index.verseChapter[index.wordToVerseIdx[q]];
    const diag = q - t;
    const bin = Math.floor(diag / config.diagBinSize);
    const key = ch * 1000000 + (bin + 200000);
    let b = buckets.get(key);
    if (!b) {
      b = {
        chapter: ch,
        bin,
        weight: 0,
        diagSum: 0,
        tMin: t,
        tMax: t,
        qMin: q,
        qMax: q,
      };
      buckets.set(key, b);
    }
    b.weight += w;
    b.diagSum += diag * w;
    if (t < b.tMin) b.tMin = t;
    if (t > b.tMax) b.tMax = t;
    if (q < b.qMin) b.qMin = q;
    if (q > b.qMax) b.qMax = q;
  };

  // Exact short-run lookup catches short verses made of common words (e.g. الم).
  const runWords: string[] = [];
  for (let t = run.start; t <= run.end; t++) {
    if (norm[t]) runWords.push(norm[t]);
  }
  if (runWords.length >= 1 && runWords.length <= config.exactLookupMaxWords) {
    const exactVerses = index.identicalVerseGroups.get(runWords.join(" "));
    if (exactVerses && exactVerses.length > 0) {
      const qStart = index.verseStart[exactVerses[0]];
      addVote(run.start, qStart, config.exactLookupSeedWeight);
    }
  }

  for (let t = run.start; t <= run.end; t++) {
    const w0 = norm[t];
    if (!w0) continue;

    const singlePos = index.wordPostings.get(w0);
    if (singlePos) {
      const weight =
        (index.wordWeight.get(w0) ?? config.defaultWordWeight) * config.singleWordSeedWeight;
      for (let k = 0; k < singlePos.length; k++) {
        addVote(t, singlePos[k], weight);
      }
    }

    if (t + 1 <= run.end && norm[t + 1]) {
      const bg = `${w0} ${norm[t + 1]}`;
      const bgPos = index.bigramPostings.get(bg);
      if (bgPos) {
        const weight =
          ((index.wordWeight.get(w0) ?? config.defaultWordWeight) +
            (index.wordWeight.get(norm[t + 1]) ?? config.defaultWordWeight)) *
          config.bigramSeedWeight;
        for (let k = 0; k < bgPos.length; k++) {
          addVote(t, bgPos[k], weight);
        }
      }

      if (t + 2 <= run.end && norm[t + 2]) {
        const tg = `${bg} ${norm[t + 2]}`;
        const tgPos = index.trigramPostings.get(tg);
        if (tgPos) {
          const weight =
            ((index.wordWeight.get(w0) ?? config.defaultWordWeight) +
              (index.wordWeight.get(norm[t + 1]) ?? config.defaultWordWeight) +
              (index.wordWeight.get(norm[t + 2]) ?? config.defaultWordWeight)) *
            config.trigramSeedWeight;
          for (let k = 0; k < tgPos.length; k++) {
            addVote(t, tgPos[k], weight);
          }
        }
      }
    }
  }

  if (buckets.size === 0) return [];

  const sorted = [...buckets.values()].sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    if (a.chapter !== b.chapter) return a.chapter - b.chapter;
    return a.qMin - b.qMin;
  });

  const selected: SeedCluster[] = [];
  const seenVerseText = new Set<string>();

  for (const b of sorted) {
    const diag = Math.round(b.diagSum / b.weight);
    const duplicate = selected.some(
      (s) =>
        s.chapter === b.chapter &&
        Math.abs(s.diag - diag) <= config.diagBinSize * 2 &&
        b.qMin <= s.qMax + config.clusterOverlapTolerance &&
        s.qMin <= b.qMax + config.clusterOverlapTolerance
    );
    if (duplicate) continue;

    // Only align one copy of an identical-text span; disambiguation expands all copies later.
    const vStart = index.wordToVerseIdx[b.qMin];
    const vEnd = index.wordToVerseIdx[b.qMax];
    if (vStart <= vEnd && index.verseChapter[vStart] === index.verseChapter[vEnd]) {
      const group = findIdenticalRangeGroup(index, vStart, vEnd);
      if (group) {
        let canon = index.verseCanonicalText[vStart];
        for (let v = vStart + 1; v <= vEnd; v++) {
          canon += "|" + index.verseCanonicalText[v];
        }
        const textKey = `${b.tMin}:${canon}`;
        if (seenVerseText.has(textKey)) continue;
        seenVerseText.add(textKey);
      }
    }

    selected.push({
      chapter: b.chapter,
      diag,
      weight: b.weight,
      tMin: b.tMin,
      tMax: b.tMax,
      qMin: b.qMin,
      qMax: b.qMax,
    });

    if (selected.length >= config.maxClustersPerRun) break;
  }

  return selected;
}

const OP_STOP = 0;
const OP_MATCH = 1;
const OP_MISMATCH = 2;
const OP_DEL_Q = 3;
const OP_INS_T = 4;
const OP_MERGE = 5; // 1 transcript word == 2 Quran words
const OP_SPLIT = 6; // 2 transcript words == 1 Quran word

function alignCluster(
  run: ArabicRun,
  cluster: SeedCluster,
  norm: readonly string[],
  transcript: Transcript,
  index: CorpusIndex,
  config: MatcherConfig
): Candidate | null {
  const chStart = index.chapterStartWord[cluster.chapter];
  const chEnd = index.chapterEndWord[cluster.chapter] - 1;
  if (chStart < 0 || chEnd < chStart) return null;

  const tStart = run.start;
  const tEnd = run.end;
  const m = tEnd - tStart + 1;

  const qStart = Math.max(
    chStart,
    Math.min(cluster.qMin, tStart + cluster.diag) - config.swMarginWords
  );
  const qEnd = Math.min(
    chEnd,
    Math.max(cluster.qMax, tEnd + cluster.diag) + config.swMarginWords
  );
  const n = qEnd - qStart + 1;
  if (n <= 0 || m <= 0) return null;

  const band = config.swBandWidth;
  const cols = n + 1;
  const H = new Float32Array((m + 1) * cols);
  const trace = new Uint8Array((m + 1) * cols);

  let bestScore = 0;
  let bestI = 0;
  let bestJ = 0;

  for (let i = 1; i <= m; i++) {
    const tIdx = tStart + i - 1;
    const tWord = norm[tIdx];
    const centerJ = tIdx + cluster.diag - qStart + 1;
    const jLo = Math.max(1, centerJ - band);
    const jHi = Math.min(n, centerJ + band);
    const rowOff = i * cols;
    const prevRowOff = (i - 1) * cols;

    for (let j = jLo; j <= jHi; j++) {
      const qIdx = qStart + j - 1;
      const qWord = index.stream[qIdx];
      const qw = index.streamWeight[qIdx];

      let best = 0;
      let op = OP_STOP;

      if (tWord !== "") {
        let diagScore: number;
        let diagOp: number;
        if (tWord === qWord) {
          diagScore = H[prevRowOff + (j - 1)] + config.swMatchScore * qw;
          diagOp = OP_MATCH;
        } else if (wordsFuzzyEqual(tWord, qWord)) {
          diagScore = H[prevRowOff + (j - 1)] + config.swMatchScore * config.swFuzzyRatio * qw;
          diagOp = OP_MATCH;
        } else {
          diagScore = H[prevRowOff + (j - 1)] - config.swMismatchPenalty * qw;
          diagOp = OP_MISMATCH;
        }
        if (diagScore > best) {
          best = diagScore;
          op = diagOp;
        }
      }

      const delScore = H[rowOff + (j - 1)] - config.swGapPenalty;
      if (delScore > best) {
        best = delScore;
        op = OP_DEL_Q;
      }

      const insPenalty =
        tWord === "" ? config.swGapPenalty * config.swEmptyGapMultiplier : config.swGapPenalty;
      const insScore = H[prevRowOff + j] - insPenalty;
      if (insScore > best) {
        best = insScore;
        op = OP_INS_T;
      }

      if (j >= 2 && tWord !== "" && tWord.length >= 4) {
        const qPrev = index.stream[qIdx - 1];
        if (Math.abs(tWord.length - (qPrev.length + qWord.length)) <= 1) {
          if (wordsFuzzyEqual(tWord, qPrev + qWord)) {
            const wSum = index.streamWeight[qIdx - 1] + qw;
            const mergeScore =
              H[prevRowOff + (j - 2)] + config.swMatchScore * config.swMergeSplitRatio * wSum;
            if (mergeScore > best) {
              best = mergeScore;
              op = OP_MERGE;
            }
          }
        }
      }

      if (i >= 2 && tWord !== "") {
        const tPrev = norm[tIdx - 1];
        if (tPrev !== "" && Math.abs(tPrev.length + tWord.length - qWord.length) <= 1) {
          if (wordsFuzzyEqual(tPrev + tWord, qWord)) {
            const splitScore =
              H[(i - 2) * cols + (j - 1)] + config.swMatchScore * config.swMergeSplitRatio * qw;
            if (splitScore > best) {
              best = splitScore;
              op = OP_SPLIT;
            }
          }
        }
      }

      H[rowOff + j] = best;
      trace[rowOff + j] = op;

      if (best > bestScore) {
        bestScore = best;
        bestI = i;
        bestJ = j;
      }
    }
  }

  if (bestScore <= 0) return null;

  let ci = bestI;
  let cj = bestJ;
  let tFirst = tStart + bestI - 1;
  const tLast = tStart + bestI - 1;
  let qFirst = qStart + bestJ - 1;
  const qLast = qStart + bestJ - 1;
  const matchedQPositions: number[] = [];

  while (ci > 0 && cj > 0) {
    const op = trace[ci * cols + cj];
    if (op === OP_STOP) break;

    const tIdx = tStart + ci - 1;
    const qIdx = qStart + cj - 1;

    if (op === OP_MATCH) {
      tFirst = tIdx;
      qFirst = qIdx;
      matchedQPositions.push(qIdx);
      ci--;
      cj--;
    } else if (op === OP_MISMATCH) {
      tFirst = tIdx;
      qFirst = qIdx;
      ci--;
      cj--;
    } else if (op === OP_DEL_Q) {
      qFirst = qIdx;
      cj--;
    } else if (op === OP_INS_T) {
      tFirst = tIdx;
      ci--;
    } else if (op === OP_MERGE) {
      tFirst = tIdx;
      qFirst = qIdx - 1;
      matchedQPositions.push(qIdx, qIdx - 1);
      ci -= 1;
      cj -= 2;
    } else if (op === OP_SPLIT) {
      tFirst = tIdx - 1;
      qFirst = qIdx;
      matchedQPositions.push(qIdx);
      ci -= 2;
      cj -= 1;
    } else {
      break;
    }
  }

  const matchedWords = matchedQPositions.length;
  if (matchedWords === 0) return null;

  let qSpanIdeal = 0;
  for (let p = qFirst; p <= qLast; p++) {
    qSpanIdeal += config.swMatchScore * index.streamWeight[p];
  }
  let tSpanIdeal = 0;
  for (let t = tFirst; t <= tLast; t++) {
    const w = norm[t];
    if (w !== "") {
      tSpanIdeal += config.swMatchScore * (index.wordWeight.get(w) ?? index.defaultWeight);
    }
  }
  const denom = Math.max(qSpanIdeal, tSpanIdeal, 1e-6);
  const normScore = Math.min(1, bestScore / denom);

  let firstV = index.wordToVerseIdx[qFirst];
  let lastV = index.wordToVerseIdx[qLast];

  const matchedPerVerse = new Map<number, number>();
  for (const qPos of matchedQPositions) {
    const v = index.wordToVerseIdx[qPos];
    matchedPerVerse.set(v, (matchedPerVerse.get(v) ?? 0) + 1);
  }

  while (firstV < lastV) {
    const vCount = index.verseWordCount[firstV];
    const vMatched = matchedPerVerse.get(firstV) ?? 0;
    if (vMatched / vCount < config.edgeVerseMinCoverage) {
      firstV++;
    } else {
      break;
    }
  }

  while (lastV > firstV) {
    const vCount = index.verseWordCount[lastV];
    const vMatched = matchedPerVerse.get(lastV) ?? 0;
    if (vMatched / vCount < config.edgeVerseMinCoverage) {
      lastV--;
    } else {
      break;
    }
  }

  let rangeTotalWords = 0;
  let rangeMatchedWords = 0;
  for (let v = firstV; v <= lastV; v++) {
    rangeTotalWords += index.verseWordCount[v];
    rangeMatchedWords += matchedPerVerse.get(v) ?? 0;
  }
  const coverage = Math.min(1, rangeMatchedWords / Math.max(rangeTotalWords, 1));
  const isShort = rangeTotalWords <= config.shortVerseMaxWords;

  if (isShort) {
    if (normScore < config.shortVerseMinScore || coverage < config.shortVerseMinCoverage) {
      return null;
    }
  } else {
    if (normScore < config.minScore) return null;
    const meetsLength =
      rangeMatchedWords >= config.minMatchedWords ||
      (rangeTotalWords === config.compactVerseWords &&
        coverage >= config.compactVerseMinCoverage);
    if (!meetsLength) return null;
    const meetsCoverage =
      coverage >= config.minCoverage || rangeMatchedWords >= config.minPartialMatchedWords;
    if (!meetsCoverage) return null;
  }

  const range = verseRange(verseOrdinal(firstV + 1), verseOrdinal(lastV + 1));
  const identicalGroup = findIdenticalRangeGroup(index, firstV, lastV);

  return {
    verses: range,
    wordSpan: { first: tFirst, last: tLast },
    time: {
      start: transcript.words[tFirst].time.start,
      end: transcript.words[tLast].time.end,
    },
    coverage,
    score: normScore,
    rawScore: bestScore,
    matchedWords: rangeMatchedWords,
    isShort,
    identicalGroup,
  };
}

function spansOverlap(
  a: { readonly first: number; readonly last: number },
  b: { readonly first: number; readonly last: number }
): boolean {
  return a.first <= b.last && b.first <= a.last;
}

function verseDistance(a: VerseRange, b: VerseRange): number {
  if (chapterOf(a.from) !== chapterOf(b.from)) return Infinity;
  if (rangeOverlaps(a, b)) return 0;
  if (a.to < b.from) return b.from - a.to;
  return a.from - b.to;
}

function timeGapSec(
  a: { readonly start: Seconds; readonly end: Seconds },
  b: { readonly start: Seconds; readonly end: Seconds }
): number {
  if (a.end < b.start) return b.start - a.end;
  if (b.end < a.start) return a.start - b.end;
  return 0;
}

function buildSections(
  lectureId: LectureId,
  occurrences: readonly VerseOccurrence[],
  durationSec: Seconds,
  config: MatcherConfig
): Section[] {
  if (occurrences.length === 0) return [];

  type MutableSection = {
    verses: VerseRange;
    start: Seconds;
    lastEnd: Seconds;
  };

  const raw: MutableSection[] = [];

  for (const occ of occurrences) {
    const current = raw[raw.length - 1];
    if (!current) {
      raw.push({
        verses: occ.verses,
        start: occ.time.start,
        lastEnd: occ.time.end,
      });
      continue;
    }

    const sameChapter = chapterOf(current.verses.from) === chapterOf(occ.verses.from);
    if (sameChapter && rangeOverlaps(current.verses, occ.verses)) {
      const mergedFrom = Math.min(current.verses.from, occ.verses.from);
      const mergedTo = Math.max(current.verses.to, occ.verses.to);
      current.verses = verseRange(verseOrdinal(mergedFrom), verseOrdinal(mergedTo));
      if (occ.time.end > current.lastEnd) {
        current.lastEnd = occ.time.end;
      }
      continue;
    }

    const gap = occ.time.start - current.lastEnd;
    if (
      sameChapter &&
      occ.verses.from === current.verses.to + 1 &&
      gap <= config.sectionExtendMaxGapSec
    ) {
      current.verses = verseRange(current.verses.from, occ.verses.to);
      current.lastEnd = occ.time.end;
      continue;
    }

    raw.push({
      verses: occ.verses,
      start: occ.time.start,
      lastEnd: occ.time.end,
    });
  }

  return raw.map((sec, idx) => {
    const end = idx + 1 < raw.length ? raw[idx + 1].start : durationSec;
    return {
      id: deriveSectionId(lectureId, sec.verses, sec.start),
      verses: sec.verses,
      time: { start: sec.start, end: end < sec.start ? sec.start : end },
      origin: { kind: "matcher" as const },
      review: { kind: "awaiting_draft" as const },
    };
  });
}

export function segment(
  lectureId: LectureId,
  transcript: Transcript,
  durationSec: Seconds,
  corpus: readonly CorpusVerse[],
  config: MatcherConfig = DEFAULT_MATCHER_CONFIG
): { occurrences: VerseOccurrence[]; sections: Section[] } {
  if (transcript.words.length === 0) {
    return { occurrences: [], sections: [] };
  }

  const index = getCorpusIndex(corpus, config);
  const norm = transcript.words.map((w) => normalizeArabicWord(w.text));
  maskFormulae(norm);

  const runs = extractArabicRuns(norm, transcript, config);
  const candidates: Candidate[] = [];

  for (const run of runs) {
    const clusters = findSeedClusters(run, norm, index, config);
    for (const cluster of clusters) {
      const cand = alignCluster(run, cluster, norm, transcript, index, config);
      if (cand) {
        candidates.push(cand);
      }
    }
  }

  candidates.sort((a, b) => {
    if (Math.abs(b.rawScore - a.rawScore) > 1e-4) return b.rawScore - a.rawScore;
    if (Math.abs(b.score - a.score) > 1e-4) return b.score - a.score;
    if (Math.abs(b.coverage - a.coverage) > 1e-4) return b.coverage - a.coverage;
    const aUnamb =
      a.identicalGroup === null && !a.isShort && !isLectureOpenerRange(a.verses) ? 1 : 0;
    const bUnamb =
      b.identicalGroup === null && !b.isShort && !isLectureOpenerRange(b.verses) ? 1 : 0;
    if (bUnamb !== aUnamb) return bUnamb - aUnamb;
    if (a.wordSpan.first !== b.wordSpan.first) return a.wordSpan.first - b.wordSpan.first;
    return a.verses.from - b.verses.from;
  });

  const nonOverlapping: Candidate[] = [];
  for (const cand of candidates) {
    if (nonOverlapping.some((kept) => spansOverlap(kept.wordSpan, cand.wordSpan))) {
      continue;
    }
    nonOverlapping.push(cand);
  }

  const accepted: VerseOccurrence[] = [];
  const pending: Candidate[] = [];

  for (const cand of nonOverlapping) {
    if (!cand.isShort && cand.identicalGroup === null && !isLectureOpenerRange(cand.verses)) {
      accepted.push(toOccurrence(cand));
    } else {
      pending.push(cand);
    }
  }

  let changed = true;
  let remaining = pending;
  while (changed && remaining.length > 0) {
    changed = false;
    const nextRemaining: Candidate[] = [];

    for (const cand of remaining) {
      if (isLectureOpenerRange(cand.verses)) {
        const followedBy13 = accepted.some(
          (anchor) =>
            anchor.verses.from <= FATIHAH_3 &&
            anchor.verses.to >= FATIHAH_3 &&
            anchor.time.start >= cand.time.start &&
            timeGapSec(cand.time, anchor.time) <= config.sectionExtendMaxGapSec
        );
        if (followedBy13) {
          accepted.push(toOccurrence(cand));
          changed = true;
        } else {
          nextRemaining.push(cand);
        }
        continue;
      }

      const maxGap = cand.isShort
        ? config.shortVerseNeighbourMaxGapSec
        : config.disambiguationMaxGapSec;

      if (cand.identicalGroup !== null) {
        let bestDist = Infinity;
        let bestChoices: VerseRange[] = [];

        for (const option of cand.identicalGroup) {
          let optionMinDist = Infinity;
          for (const anchor of accepted) {
            if (timeGapSec(cand.time, anchor.time) > maxGap) continue;
            const d = verseDistance(option, anchor.verses);
            if (d <= config.neighbourVerseDistance && d < optionMinDist) {
              optionMinDist = d;
            }
          }
          if (optionMinDist < bestDist) {
            bestDist = optionMinDist;
            bestChoices = [option];
          } else if (optionMinDist === bestDist && optionMinDist < Infinity) {
            bestChoices.push(option);
          }
        }

        if (bestChoices.length === 1) {
          accepted.push(toOccurrence(cand, bestChoices[0]));
          changed = true;
        } else if (bestChoices.length > 1) {
          bestChoices.sort((a, b) => a.from - b.from);
          accepted.push(toOccurrence(cand, bestChoices[0], bestChoices.slice(1)));
          changed = true;
        } else {
          nextRemaining.push(cand);
        }
      } else {
        const hasNeighbour = accepted.some(
          (anchor) =>
            timeGapSec(cand.time, anchor.time) <= maxGap &&
            verseDistance(cand.verses, anchor.verses) <= config.neighbourVerseDistance
        );
        if (hasNeighbour) {
          accepted.push(toOccurrence(cand));
          changed = true;
        } else {
          nextRemaining.push(cand);
        }
      }
    }

    remaining = nextRemaining;
  }

  accepted.sort((a, b) => {
    if (a.time.start !== b.time.start) return a.time.start - b.time.start;
    return a.wordSpan.first - b.wordSpan.first;
  });

  const sections = buildSections(lectureId, accepted, durationSec, config);
  return { occurrences: accepted, sections };
}
