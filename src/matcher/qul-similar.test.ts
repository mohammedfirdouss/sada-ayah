// QUL marks pairs as full matches both ways, but our normalised text differs for some
// (1:2 vs 37:182, 2:147 vs 3:60), so the pairs are classified here with our own
// normalisation rather than trusting QUL's label.

import { describe, expect, it } from "vitest";
import fixture from "../../data/qul-full-match-pairs.json";
import { loadCorpus } from "../domain/corpus";
import { lectureId, type VerseOccurrence, type VerseOrdinal } from "../domain/types";
import { chapterOf, keyToOrdinal, ordinalToKey, parseVerseKey, rangeContains } from "../domain/verses";
import { DEFAULT_MATCHER_CONFIG } from "./config";
import { segment } from "./matcher";
import { normalizeArabicText } from "./normalize";
import { synth, type NoiseOptions, type SynthSegment } from "./synth";

const corpus = loadCorpus();
const LEC = lectureId("lec-qul");
const MAX_CONTEXT = 6;
const STT_NOISE: NoiseOptions = { oneLetterErrorRate: 0.08, diacriticRate: 0.3, mergeRate: 0.03, splitRate: 0.03 };
const text = corpus.map((v) => normalizeArabicText(v.text).join(" "));
const textOf = (o: number) => text[o - 1];
const isLong = (o: number) => textOf(o).split(" ").length > DEFAULT_MATCHER_CONFIG.shortVerseMaxWords;

function toOrdinal(raw: string): VerseOrdinal {
  const key = parseVerseKey(raw);
  if (key === null) throw new Error(`Bad verse key in QUL fixture: ${raw}`);
  return keyToOrdinal(key);
}

function classify(pairs: ReadonlyArray<readonly string[]>) {
  const twins = new Map<VerseOrdinal, Set<VerseOrdinal>>();
  const near: Array<[VerseOrdinal, VerseOrdinal]> = [];
  for (const [ka, kb] of pairs) {
    const a = toOrdinal(ka);
    const b = toOrdinal(kb);
    if (textOf(a) === textOf(b)) {
      for (const [x, y] of [[a, b], [b, a]]) {
        if (!twins.has(x)) twins.set(x, new Set());
        twins.get(x)!.add(y);
      }
    } else {
      near.push([a, b], [b, a]);
    }
  }
  return { twins, near };
}

const pairId = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function corpusIdenticalPairs(): Set<string> {
  const groups = new Map<string, number[]>();
  corpus.forEach((v) => {
    const t = textOf(v.ordinal);
    groups.set(t, [...(groups.get(t) ?? []), v.ordinal]);
  });
  const out = new Set<string>();
  for (const g of groups.values()) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) out.add(pairId(g[i], g[j]));
  }
  return out;
}

const windowText = (lo: number, hi: number) => `${hi - lo}#${text.slice(lo - 1, hi).join(" ")}`;

const windowCounts = (() => {
  const counts = new Map<string, number>();
  for (let len = 2; len <= MAX_CONTEXT; len++) {
    for (let lo = 1; lo + len - 1 <= corpus.length; lo++) {
      const hi = lo + len - 1;
      if (chapterOf(lo as VerseOrdinal) !== chapterOf(hi as VerseOrdinal)) continue;
      const t = windowText(lo, hi);
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  return counts;
})();

/**
 * Smallest same-surah window around a (2..MAX_CONTEXT verses) whose text is unique in the
 * corpus and which holds a verse longer than shortVerseMaxWords, since short-verse gating
 * drops a window of only short verses (30:1 + 30:2). Tries a-first, then a-last, then a
 * in the middle.
 */
function contextWindow(a: VerseOrdinal): { lo: VerseOrdinal; hi: VerseOrdinal } | null {
  const surah = chapterOf(a);
  for (let len = 2; len <= MAX_CONTEXT; len++) {
    const starts = [a, a - len + 1, ...Array.from({ length: len - 2 }, (_, i) => a - 1 - i)];
    for (const lo of starts) {
      const hi = lo + len - 1;
      if (lo < 1 || hi > corpus.length) continue;
      if (chapterOf(lo as VerseOrdinal) !== surah || chapterOf(hi as VerseOrdinal) !== surah) continue;
      if (windowCounts.get(windowText(lo, hi)) !== 1) continue;
      let hasLong = false;
      for (let o = lo; o <= hi; o++) hasLong ||= isLong(o);
      if (hasLong) return { lo: lo as VerseOrdinal, hi: hi as VerseOrdinal };
    }
  }
  return null;
}

function run(from: number, to: number, noise?: NoiseOptions): readonly VerseOccurrence[] {
  const verses: SynthSegment[] = [];
  for (let o = from; o <= to; o++) verses.push({ kind: "verse", key: ordinalToKey(o as VerseOrdinal), noise });
  const { transcript, durationSec } = synth(
    corpus,
    [{ kind: "filler", language: "ha", wordCount: 12 }, ...verses, { kind: "filler", language: "ha", wordCount: 12 }],
    { seed: 7 }
  );
  return segment(LEC, transcript, durationSec, corpus).occurrences;
}

const covers = (o: VerseOccurrence, x: number) => rangeContains(o.verses, x as VerseOrdinal);

const { twins, near } = classify(fixture.pairs);
const twinVerses = [...twins.keys()].sort((x, y) => x - y);
const twinCases = twinVerses.map((o) => [ordinalToKey(o), o] as const);
const outsideTwins = (a: VerseOrdinal, w: { lo: number; hi: number }) =>
  [...twins.get(a)!].filter((b) => b < w.lo || b > w.hi);

describe("QUL Similar Ayah: word-identical verses", () => {
  it("QUL's word-identical pairs are exactly the corpus's identical-text groups", () => {
    const fromQul = new Set<string>();
    for (const [a, bs] of twins) for (const b of bs) fromQul.add(pairId(a, b));
    expect(fromQul.size).toBe(775);
    expect(near).toHaveLength(2 * 56);
    expect(fromQul).toEqual(corpusIdenticalPairs());
    expect(twinVerses).toHaveLength(280);
  });

  it("every twin verse has a disambiguating context window", () => {
    expect(twinVerses.filter((a) => contextWindow(a) === null).map((o) => ordinalToKey(o))).toEqual([]);
  });

  it.each(twinCases)("%s alone is dropped or returned with alternatives", (_key, a) => {
    const group = [a, ...twins.get(a)!];
    for (const o of run(a, a)) {
      if (!group.some((x) => covers(o, x))) continue;
      expect(o.alternatives ?? []).not.toEqual([]);
      const offered = [o.verses, ...(o.alternatives ?? [])];
      expect(offered.some((r) => rangeContains(r, a))).toBe(true);
    }
  });

  it.each(twinCases)("%s with its context resolves to itself", (_key, a) => {
    const w = contextWindow(a)!;
    const occ = run(w.lo, w.hi);
    expect(occ.some((o) => covers(o, a))).toBe(true);
    const outside = outsideTwins(a, w);
    expect(occ.filter((o) => outside.some((b) => covers(o, b)))).toEqual([]);
  });

  it.each(twinCases)("%s with its context under STT noise never picks a twin", (_key, a) => {
    const w = contextWindow(a)!;
    const outside = outsideTwins(a, w);
    const occ = run(w.lo, w.hi, STT_NOISE);
    expect(occ.filter((o) => outside.some((b) => covers(o, b)))).toEqual([]);
  });
});

describe("QUL Similar Ayah: near-identical verses (QUL full match, our text differs)", () => {
  it.each(near.map(([a, b]) => [ordinalToKey(a), ordinalToKey(b), a, b] as const))(
    "reciting %s alone never returns %s",
    (_ka, _kb, a, b) => {
      expect(run(a, a).filter((o) => covers(o, b) && !covers(o, a))).toEqual([]);
    }
  );
});
