import { seconds } from "../domain/types";
import type { CorpusVerse, Seconds, Transcript, TranscriptWord, VerseKey } from "../domain/types";
import { keyToOrdinal, parseVerseKey } from "../domain/verses";

export type NoiseOptions = {
  /** Probability (0..1) of mutating one letter in a word (len >= 4). */
  oneLetterErrorRate?: number;
  /** Probability (0..1) of merging two adjacent words into one token. */
  mergeRate?: number;
  /** Probability (0..1) of splitting a word (len >= 5) into two tokens. */
  splitRate?: number;
  /** Probability (0..1) of injecting Arabic diacritics / tatweel. */
  diacriticRate?: number;
};

export type SynthSegment =
  | { kind: "verse"; key: string; startWord?: number; endWord?: number; noise?: NoiseOptions }
  | { kind: "raw"; words: string[]; wordDurationSec?: number }
  | { kind: "filler"; language: "ha" | "en"; wordCount: number }
  | { kind: "gibberish"; wordCount: number }
  | { kind: "silence"; durationSec: number };

const HAUSA_WORDS = [
  "to", "jamaa", "assalamu", "alaikum", "yau", "za", "mu", "ci", "gaba", "da",
  "tafsirin", "wannan", "aya", "allah", "madaukakin", "sarki", "yana", "cewa",
  "cikin", "alkurani", "mai", "girma", "domin", "mu", "fahimci", "maana", "sosai",
  "ku", "lura", "abin", "da", "malamai", "suka", "fada", "game", "wannan", "batu",
  "saboda", "haka", "wajibi", "ne", "kan", "kowane", "musulmi", "ya", "koyi",
  "addini", "kuma", "aiki", "shi", "lokaci", "yayi", "kyau", "sosai", "hakika",
];

const ENGLISH_WORDS = [
  "today", "we", "continue", "our", "explanation", "of", "this", "passage",
  "notice", "how", "the", "scholars", "explain", "the", "context", "here",
  "and", "why", "it", "matters", "for", "every", "believer", "in", "daily",
  "life", "let", "us", "reflect", "carefully", "on", "the", "meaning", "before",
  "moving", "to", "the", "next", "section", "of", "the", "chapter",
];

const ARABIC_LETTERS = "ابتثجحخدذرزسشصضطظعغفقكلمنهوي";
const DIACRITICS = ["\u064E", "\u064F", "\u0650", "\u0651", "\u0652"];

/** Deterministic Mulberry32 PRNG. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function applyNoise(words: string[], noise: NoiseOptions | undefined, rng: () => number): string[] {
  if (!noise) return words;
  const {
    oneLetterErrorRate = 0,
    mergeRate = 0,
    splitRate = 0,
    diacriticRate = 0,
  } = noise;

  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    let w = words[i];

    if (mergeRate > 0 && i + 1 < words.length && rng() < mergeRate) {
      w = w + words[i + 1];
      i += 2;
    } else {
      i += 1;
    }

    if (oneLetterErrorRate > 0 && w.length >= 4 && rng() < oneLetterErrorRate) {
      const pos = 1 + Math.floor(rng() * (w.length - 2));
      const mode = rng();
      if (mode < 0.6) {
        const replacement = ARABIC_LETTERS[Math.floor(rng() * ARABIC_LETTERS.length)];
        w = w.slice(0, pos) + replacement + w.slice(pos + 1);
      } else if (mode < 0.8) {
        w = w.slice(0, pos) + w.slice(pos + 1);
      } else {
        const extra = ARABIC_LETTERS[Math.floor(rng() * ARABIC_LETTERS.length)];
        w = w.slice(0, pos) + extra + w.slice(pos);
      }
    }

    if (diacriticRate > 0 && rng() < diacriticRate) {
      let decorated = "";
      for (const ch of w) {
        decorated += ch;
        if (rng() < 0.45) {
          decorated += DIACRITICS[Math.floor(rng() * DIACRITICS.length)];
        }
        if (rng() < 0.1) {
          decorated += "\u0640";
        }
      }
      w = decorated;
    }

    if (splitRate > 0 && w.length >= 5 && rng() < splitRate) {
      const cut = 2 + Math.floor(rng() * (w.length - 3));
      out.push(w.slice(0, cut), w.slice(cut));
    } else {
      out.push(w);
    }
  }
  return out;
}

export function synth(
  corpus: readonly CorpusVerse[],
  segments: readonly SynthSegment[],
  options?: { seed?: number; languageCode?: string; wordDurationSec?: number }
): { transcript: Transcript; durationSec: Seconds } {
  const rng = createRng(options?.seed ?? 42);
  const defaultWordDur = options?.wordDurationSec ?? 0.45;
  const words: TranscriptWord[] = [];
  let t = 0;

  const pushWords = (tokens: readonly string[], dur: number) => {
    for (const token of tokens) {
      const start = t;
      const end = t + dur;
      words.push({ text: token, time: { start: seconds(start), end: seconds(end) } });
      t = end + 0.05;
    }
  };

  for (const seg of segments) {
    if (seg.kind === "silence") {
      t += seg.durationSec;
    } else if (seg.kind === "raw") {
      pushWords(seg.words, seg.wordDurationSec ?? defaultWordDur);
    } else if (seg.kind === "filler") {
      const vocab = seg.language === "ha" ? HAUSA_WORDS : ENGLISH_WORDS;
      const tokens: string[] = [];
      for (let i = 0; i < seg.wordCount; i++) {
        tokens.push(vocab[Math.floor(rng() * vocab.length)]);
      }
      pushWords(tokens, defaultWordDur);
    } else if (seg.kind === "gibberish") {
      const tokens: string[] = [];
      for (let i = 0; i < seg.wordCount; i++) {
        const len = 3 + Math.floor(rng() * 5);
        let word = "";
        for (let k = 0; k < len; k++) {
          word += ARABIC_LETTERS[Math.floor(rng() * ARABIC_LETTERS.length)];
        }
        tokens.push(word);
      }
      pushWords(tokens, defaultWordDur);
    } else if (seg.kind === "verse") {
      const key = parseVerseKey(seg.key) as VerseKey | null;
      if (!key) throw new Error(`Invalid verse key in synth(): ${seg.key}`);
      const ord = keyToOrdinal(key);
      const entry = corpus[ord - 1];
      const rawWords = entry.text.trim().split(/\s+/);
      const sliced = rawWords.slice(seg.startWord ?? 0, seg.endWord ?? rawWords.length);
      const noisy = applyNoise(sliced, seg.noise, rng);
      pushWords(noisy, defaultWordDur);
    }
  }

  return {
    transcript: {
      languageCode: options?.languageCode ?? "ha",
      words,
    },
    durationSec: seconds(Math.max(t, 1)),
  };
}
