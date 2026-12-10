export type MatcherConfig = {
  /** Max corpus frequency for a single word to generate a seed. */
  readonly maxSingleWordFreq: number;
  /** Max corpus frequency for a bigram to generate a seed. */
  readonly maxBigramFreq: number;
  /** Max corpus frequency for a trigram to generate a seed. */
  readonly maxTrigramFreq: number;
  /** Diagonal bucket width when clustering seeds. */
  readonly diagBinSize: number;
  /** Maximum top seed clusters aligned per Arabic run. */
  readonly maxClustersPerRun: number;
  /** Maximum empty tokens bridged inside a single Arabic run. */
  readonly runMaxEmptyGap: number;
  /** Maximum silence (seconds) bridged inside a single Arabic run. */
  readonly runMaxTimeGapSec: number;
  /** Band half-width for banded word-level Smith-Waterman. */
  readonly swBandWidth: number;
  /** Extra Quran words allowed before/after seed cluster in SW window. */
  readonly swMarginWords: number;
  /** Base score for an exact word match (multiplied by IDF weight). */
  readonly swMatchScore: number;
  /** Score multiplier for fuzzy 1-edit word match. */
  readonly swFuzzyRatio: number;
  /** Score multiplier for merged (1-to-2) or split (2-to-1) word match. */
  readonly swMergeSplitRatio: number;
  /** Penalty for a word mismatch (multiplied by IDF weight). */
  readonly swMismatchPenalty: number;
  /** Penalty for an insertion or deletion gap. */
  readonly swGapPenalty: number;
  /** Minimum normalized alignment score (0..1) for standard verses. */
  readonly minScore: number;
  /** Minimum matched words for standard verses (unless high-coverage 4-word verse). */
  readonly minMatchedWords: number;
  /** Minimum verse coverage (0..1) unless matchedWords >= minPartialMatchedWords. */
  readonly minCoverage: number;
  /** Minimum matched words to accept a partial recitation of a long verse. */
  readonly minPartialMatchedWords: number;
  /** Verses with <= this many words require a nearby accepted neighbour. */
  readonly shortVerseMaxWords: number;
  /** Minimum score for short verses (1..shortVerseMaxWords words). */
  readonly shortVerseMinScore: number;
  /** Minimum coverage for short verses. */
  readonly shortVerseMinCoverage: number;
  /** Max time gap (seconds) between a short verse and its confirming neighbour. */
  readonly shortVerseNeighbourMaxGapSec: number;
  /** Max time gap (seconds) between an ambiguous verse and its disambiguating neighbour. */
  readonly disambiguationMaxGapSec: number;
  /** Max verse distance (in same surah) considered a neighbour. */
  readonly neighbourVerseDistance: number;
  /** Edge verse in a multi-verse span is trimmed if its coverage is below this. */
  readonly edgeVerseMinCoverage: number;
  /** Max gap (seconds) to extend a section when the next consecutive verse is recited. */
  readonly sectionExtendMaxGapSec: number;
};

export const DEFAULT_MATCHER_CONFIG: MatcherConfig = {
  maxSingleWordFreq: 25,
  maxBigramFreq: 80,
  maxTrigramFreq: 80,
  diagBinSize: 4,
  maxClustersPerRun: 14,
  runMaxEmptyGap: 1,
  runMaxTimeGapSec: 4,
  swBandWidth: 8,
  swMarginWords: 12,
  swMatchScore: 2.0,
  swFuzzyRatio: 0.78,
  swMergeSplitRatio: 0.75,
  swMismatchPenalty: 1.4,
  swGapPenalty: 1.5,
  minScore: 0.62,
  minMatchedWords: 3,
  minCoverage: 0.35,
  minPartialMatchedWords: 5,
  shortVerseMaxWords: 3,
  shortVerseMinScore: 0.8,
  shortVerseMinCoverage: 0.66,
  shortVerseNeighbourMaxGapSec: 30,
  disambiguationMaxGapSec: 60,
  neighbourVerseDistance: 2,
  edgeVerseMinCoverage: 0.35,
  sectionExtendMaxGapSec: 20,
};
