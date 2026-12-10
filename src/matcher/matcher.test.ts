import { describe, expect, it } from "vitest";
import { loadCorpus } from "../domain/corpus";
import { lectureId } from "../domain/types";
import { formatVerseRange, keyToOrdinal, verseKey } from "../domain/verses";
import { segment } from "./matcher";
import { createRng, synth, type SynthSegment } from "./synth";

const corpus = loadCorpus();
const LEC = lectureId("lec-test");

function verseWordCount(key: string): number {
  const [ch, v] = key.split(":").map(Number);
  return corpus[keyToOrdinal(verseKey(ch, v)) - 1].text.trim().split(/\s+/).length;
}

describe("verse matcher", () => {
  it("matches single long and medium verses amidst Hausa filler", () => {
    const { transcript, durationSec } = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 25 },
      { kind: "verse", key: "2:255" },
      { kind: "filler", language: "ha", wordCount: 40 },
      { kind: "verse", key: "2:186" },
      { kind: "filler", language: "ha", wordCount: 20 },
    ]);

    const result = segment(LEC, transcript, durationSec, corpus);
    expect(result.occurrences.map((o) => formatVerseRange(o.verses))).toEqual([
      "2:255",
      "2:186",
    ]);

    const v255Len = verseWordCount("2:255");
    const v186Len = verseWordCount("2:186");
    expect(result.occurrences[0].wordSpan).toEqual({ first: 25, last: 25 + v255Len - 1 });
    expect(result.occurrences[0].time).toEqual({
      start: transcript.words[25].time.start,
      end: transcript.words[25 + v255Len - 1].time.end,
    });
    const v186Start = 25 + v255Len + 40;
    expect(result.occurrences[1].wordSpan).toEqual({
      first: v186Start,
      last: v186Start + v186Len - 1,
    });
    expect(result.occurrences[1].time).toEqual({
      start: transcript.words[v186Start].time.start,
      end: transcript.words[v186Start + v186Len - 1].time.end,
    });

    expect(result.sections).toHaveLength(2);
    expect(result.sections[0].time.end).toBe(result.sections[1].time.start);
    expect(result.sections[1].time.end).toBe(durationSec);
    expect(result.sections[0].review).toEqual({ kind: "awaiting_draft" });
  });

  it("gates short verses (1..3 words): drops alone, accepts next to a neighbour", () => {
    const alone = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 15 },
      { kind: "verse", key: "2:1" }, // الم (1 word)
      { kind: "filler", language: "ha", wordCount: 20 },
      { kind: "verse", key: "93:1" }, // والضحى (1 word)
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const aloneRes = segment(LEC, alone.transcript, alone.durationSec, corpus);
    expect(aloneRes.occurrences).toHaveLength(0);

    const withNeighbour = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "2:1" },
      { kind: "filler", language: "ha", wordCount: 3 },
      { kind: "verse", key: "2:2" },
      { kind: "filler", language: "ha", wordCount: 20 },
    ]);
    const neighbourRes = segment(LEC, withNeighbour.transcript, withNeighbour.durationSec, corpus);
    expect(neighbourRes.occurrences.map((o) => formatVerseRange(o.verses))).toEqual([
      "2:1",
      "2:2",
    ]);
    expect(neighbourRes.occurrences[0].wordSpan).toEqual({ first: 10, last: 10 });
    expect(neighbourRes.occurrences[0].time).toEqual({
      start: withNeighbour.transcript.words[10].time.start,
      end: withNeighbour.transcript.words[10].time.end,
    });
    const v22Start = 10 + 1 + 3;
    const v22End = v22Start + verseWordCount("2:2") - 1;
    expect(neighbourRes.occurrences[1].wordSpan).toEqual({ first: v22Start, last: v22End });
    expect(neighbourRes.occurrences[1].time).toEqual({
      start: withNeighbour.transcript.words[v22Start].time.start,
      end: withNeighbour.transcript.words[v22End].time.end,
    });
  });

  it("merges consecutive verses into one section (both continuous and within short gap)", () => {
    const continuous = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 15 },
      { kind: "verse", key: "2:183" },
      { kind: "verse", key: "2:184" },
      { kind: "verse", key: "2:185" },
      { kind: "filler", language: "ha", wordCount: 30 },
    ]);
    const contRes = segment(LEC, continuous.transcript, continuous.durationSec, corpus);
    expect(contRes.occurrences).toHaveLength(1);
    expect(formatVerseRange(contRes.occurrences[0].verses)).toBe("2:183-185");
    const contEnd =
      15 + verseWordCount("2:183") + verseWordCount("2:184") + verseWordCount("2:185") - 1;
    expect(contRes.occurrences[0].wordSpan).toEqual({ first: 15, last: contEnd });
    expect(contRes.occurrences[0].time).toEqual({
      start: continuous.transcript.words[15].time.start,
      end: continuous.transcript.words[contEnd].time.end,
    });
    expect(contRes.sections).toHaveLength(1);
    expect(formatVerseRange(contRes.sections[0].verses)).toBe("2:183-185");

    // Short gap (<20s) between 2:183 and 2:184 extends the section; long gap (>20s) splits it.
    const gapped = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "2:183" },
      { kind: "filler", language: "ha", wordCount: 10 }, // ~5s
      { kind: "verse", key: "2:184" },
      { kind: "filler", language: "ha", wordCount: 70 }, // ~35s > 20s
      { kind: "verse", key: "2:185" },
      { kind: "filler", language: "ha", wordCount: 20 },
    ]);
    const gappedRes = segment(LEC, gapped.transcript, gapped.durationSec, corpus);
    expect(gappedRes.sections.map((s) => formatVerseRange(s.verses))).toEqual([
      "2:183-184",
      "2:185",
    ]);
  });

  it("detects partial recitations with coverage < 1", () => {
    const { transcript, durationSec } = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 15 },
      { kind: "verse", key: "2:255", startWord: 0, endWord: 14 },
      { kind: "filler", language: "ha", wordCount: 20 },
    ]);

    const res = segment(LEC, transcript, durationSec, corpus);
    expect(res.occurrences).toHaveLength(1);
    expect(formatVerseRange(res.occurrences[0].verses)).toBe("2:255");
    expect(res.occurrences[0].wordSpan).toEqual({ first: 15, last: 28 });
    expect(res.occurrences[0].time).toEqual({
      start: transcript.words[15].time.start,
      end: transcript.words[28].time.end,
    });
    expect(res.occurrences[0].coverage).toBeGreaterThan(0.15);
    expect(res.occurrences[0].coverage).toBeLessThan(0.5);
  });

  it("keeps repeats of the current range in the same section", () => {
    const { transcript, durationSec } = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 15 },
      { kind: "verse", key: "2:186" },
      { kind: "filler", language: "ha", wordCount: 50 }, // ~25s explanation
      { kind: "verse", key: "2:186", startWord: 0, endWord: 10 }, // re-recites part of 2:186
      { kind: "filler", language: "ha", wordCount: 30 },
    ]);

    const res = segment(LEC, transcript, durationSec, corpus);
    expect(res.occurrences).toHaveLength(2);
    expect(formatVerseRange(res.occurrences[0].verses)).toBe("2:186");
    expect(formatVerseRange(res.occurrences[1].verses)).toBe("2:186");
    const v186Len = verseWordCount("2:186");
    expect(res.occurrences[0].wordSpan).toEqual({ first: 15, last: 15 + v186Len - 1 });
    expect(res.occurrences[0].time).toEqual({
      start: transcript.words[15].time.start,
      end: transcript.words[15 + v186Len - 1].time.end,
    });
    const repStart = 15 + v186Len + 50;
    expect(res.occurrences[1].wordSpan).toEqual({ first: repStart, last: repStart + 9 });
    expect(res.occurrences[1].time).toEqual({
      start: transcript.words[repStart].time.start,
      end: transcript.words[repStart + 9].time.end,
    });
    expect(res.sections).toHaveLength(1);
    expect(formatVerseRange(res.sections[0].verses)).toBe("2:186");
  });

  it("masks ta'awwudh, sadaqallah, and standalone basmala, but keeps 1:1 when 1:2 follows", () => {
    const masked = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "raw", words: ["أعوذ", "بالله", "من", "الشيطان", "الرجيم"] },
      { kind: "raw", words: ["بسم", "الله", "الرحمن", "الرحيم"] },
      { kind: "verse", key: "2:186" },
      { kind: "raw", words: ["صدق", "الله", "العظيم"] },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const maskedRes = segment(LEC, masked.transcript, masked.durationSec, corpus);
    expect(maskedRes.occurrences.map((o) => formatVerseRange(o.verses))).toEqual(["2:186"]);

    const fatihah = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "raw", words: ["أعوذ", "بالله", "من", "الشيطان", "الرجيم"] },
      { kind: "verse", key: "1:1" },
      { kind: "verse", key: "1:2" },
      { kind: "verse", key: "1:3" },
      { kind: "verse", key: "1:4" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const fatihahRes = segment(LEC, fatihah.transcript, fatihah.durationSec, corpus);
    expect(fatihahRes.occurrences).toHaveLength(1);
    expect(formatVerseRange(fatihahRes.occurrences[0].verses)).toBe("1:1-4");
  });

  it("resolves identical-text verses with neighbours and drops them without neighbours", () => {
    // 55:13 appears 31 times in Surah 55. Alone -> dropped.
    const alone = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 15 },
      { kind: "verse", key: "55:13" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const aloneRes = segment(LEC, alone.transcript, alone.durationSec, corpus);
    expect(aloneRes.occurrences).toHaveLength(0);

    // 55:13 between 55:12 and 55:14 (with filler separating them) -> resolved to 55:13.
    const resolved = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "55:12" },
      { kind: "filler", language: "ha", wordCount: 8 },
      { kind: "verse", key: "55:13" },
      { kind: "filler", language: "ha", wordCount: 8 },
      { kind: "verse", key: "55:14" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const resolvedRes = segment(LEC, resolved.transcript, resolved.durationSec, corpus);
    const keys = resolvedRes.occurrences.map((o) => formatVerseRange(o.verses));
    expect(keys).toEqual(["55:12", "55:13", "55:14"]);
  });

  it("drops identical multi-verse spans without neighbours and resolves them with neighbours", () => {
    // 26:67-68 is identical to 26:8-9, 26:103-104, ..., 26:190-191. Alone -> must drop.
    const alone = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 15 },
      { kind: "verse", key: "26:67" },
      { kind: "verse", key: "26:68" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const aloneRes = segment(LEC, alone.transcript, alone.durationSec, corpus);
    expect(aloneRes.occurrences).toHaveLength(0);

    // 26:67-68 with neighbour 26:65-66 before it (separated by filler) -> resolves to 26:67-68.
    const withNeighbour67 = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "26:65" },
      { kind: "verse", key: "26:66" },
      { kind: "filler", language: "ha", wordCount: 12 },
      { kind: "verse", key: "26:67" },
      { kind: "verse", key: "26:68" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const res67 = segment(LEC, withNeighbour67.transcript, withNeighbour67.durationSec, corpus);
    expect(res67.occurrences.map((o) => formatVerseRange(o.verses))).toEqual([
      "26:65-66",
      "26:67-68",
    ]);

    // 26:190-191 with neighbour 26:189 before it -> resolves to 26:190-191.
    const withNeighbour190 = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "26:189" },
      { kind: "filler", language: "ha", wordCount: 12 },
      { kind: "verse", key: "26:190" },
      { kind: "verse", key: "26:191" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const res190 = segment(LEC, withNeighbour190.transcript, withNeighbour190.durationSec, corpus);
    expect(res190.occurrences.map((o) => formatVerseRange(o.verses))).toEqual([
      "26:189",
      "26:190-191",
    ]);
  });

  it("resolves re-recited identical-text verse to itself rather than jumping ahead", () => {
    // Recite 55:13-14, then ~30s of Hausa filler, then re-recite 55:13.
    const { transcript, durationSec } = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "55:13" },
      { kind: "verse", key: "55:14" },
      { kind: "filler", language: "ha", wordCount: 60 }, // ~30s
      { kind: "verse", key: "55:13" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const res = segment(LEC, transcript, durationSec, corpus);
    expect(res.occurrences.map((o) => formatVerseRange(o.verses))).toEqual([
      "55:13-14",
      "55:13",
    ]);
    expect(res.sections).toHaveLength(1);
    expect(formatVerseRange(res.sections[0].verses)).toBe("55:13-14");
  });

  it("ignores lecture openers (basmala + hamdala or hamdala + salawat) unless 1:3 follows", () => {
    // Basmala + hamdala without 1:3 -> dropped
    const basmalaHamdala = synth(corpus, [
      { kind: "raw", words: ["بسم", "الله", "الرحمن", "الرحيم"] },
      { kind: "raw", words: ["الحمد", "لله", "رب", "العالمين"] },
      { kind: "filler", language: "ha", wordCount: 20 },
      { kind: "verse", key: "2:186" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const bhRes = segment(LEC, basmalaHamdala.transcript, basmalaHamdala.durationSec, corpus);
    expect(bhRes.occurrences.map((o) => formatVerseRange(o.verses))).toEqual(["2:186"]);

    // Hamdala + salawat without 1:3 -> dropped
    const hamdalaSalawat = synth(corpus, [
      { kind: "raw", words: ["الحمد", "لله", "رب", "العالمين"] },
      { kind: "raw", words: ["والصلاة", "والسلام", "على", "رسول", "الله"] },
      { kind: "filler", language: "ha", wordCount: 20 },
      { kind: "verse", key: "2:255" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const hsRes = segment(LEC, hamdalaSalawat.transcript, hamdalaSalawat.durationSec, corpus);
    expect(hsRes.occurrences.map((o) => formatVerseRange(o.verses))).toEqual(["2:255"]);

    // 1:1-3 recited continuously -> accepted
    const fatihah13 = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "1:1" },
      { kind: "verse", key: "1:2" },
      { kind: "verse", key: "1:3" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const f13Res = segment(LEC, fatihah13.transcript, fatihah13.durationSec, corpus);
    expect(f13Res.occurrences.map((o) => formatVerseRange(o.verses))).toEqual(["1:1-3"]);

    // 1:1-2 followed by short pause (< sectionExtendMaxGapSec) and then 1:3 -> accepted
    const fatihahGapped = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "1:1" },
      { kind: "verse", key: "1:2" },
      { kind: "filler", language: "ha", wordCount: 8 }, // ~4s
      { kind: "verse", key: "1:3" },
      { kind: "verse", key: "1:4" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const fgRes = segment(LEC, fatihahGapped.transcript, fatihahGapped.durationSec, corpus);
    expect(fgRes.occurrences.map((o) => formatVerseRange(o.verses))).toEqual(["1:1-2", "1:3-4"]);
  });

  it("ignores Arabic-script formulae inside Hausa and shuffled Quran words", () => {
    const formulae = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 12 },
      { kind: "raw", words: ["صلى", "الله", "عليه", "وسلم"] },
      { kind: "filler", language: "ha", wordCount: 12 },
      { kind: "raw", words: ["ان", "شاء", "الله"] },
      { kind: "filler", language: "ha", wordCount: 12 },
      { kind: "raw", words: ["ما", "شاء", "الله"] },
      { kind: "filler", language: "ha", wordCount: 12 },
      { kind: "raw", words: ["الحمد", "لله"] },
      { kind: "filler", language: "ha", wordCount: 12 },
      { kind: "raw", words: ["سبحان", "الله"] },
      { kind: "filler", language: "ha", wordCount: 12 },
    ]);
    const fRes = segment(LEC, formulae.transcript, formulae.durationSec, corpus);
    expect(fRes.occurrences).toHaveLength(0);

    // Shuffled words from 2:255 must not match.
    const ayatKursiWords = corpus[keyToOrdinal(verseKey(2, 255)) - 1].text.trim().split(/\s+/);
    const rng = createRng(123);
    const shuffled = [...ayatKursiWords];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const shuffledSynth = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 15 },
      { kind: "raw", words: shuffled },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);
    const sRes = segment(LEC, shuffledSynth.transcript, shuffledSynth.durationSec, corpus);
    expect(sRes.occurrences).toHaveLength(0);
  });

  it("never crosses a surah boundary during cross-surah recitation", () => {
    const { transcript, durationSec } = synth(corpus, [
      { kind: "filler", language: "ha", wordCount: 10 },
      { kind: "verse", key: "112:1" },
      { kind: "verse", key: "112:2" },
      { kind: "verse", key: "112:3" },
      { kind: "verse", key: "112:4" },
      { kind: "verse", key: "113:1" },
      { kind: "verse", key: "113:2" },
      { kind: "verse", key: "113:3" },
      { kind: "filler", language: "ha", wordCount: 15 },
    ]);

    const res = segment(LEC, transcript, durationSec, corpus);
    expect(res.occurrences.map((o) => formatVerseRange(o.verses))).toEqual([
      "112:1-4",
      "113:1-3",
    ]);
    expect(res.sections.map((s) => formatVerseRange(s.verses))).toEqual([
      "112:1-4",
      "113:1-3",
    ]);
  });

  it("tolerates STT noise: diacritics, one-letter errors, merged and split words", () => {
    const { transcript, durationSec } = synth(
      corpus,
      [
        { kind: "filler", language: "ha", wordCount: 15 },
        {
          kind: "verse",
          key: "2:255",
          noise: {
            oneLetterErrorRate: 0.15,
            mergeRate: 0.08,
            splitRate: 0.08,
            diacriticRate: 0.5,
          },
        },
        { kind: "filler", language: "en", wordCount: 20 },
        {
          kind: "verse",
          key: "3:185",
          noise: {
            oneLetterErrorRate: 0.12,
            mergeRate: 0.05,
            splitRate: 0.05,
            diacriticRate: 0.4,
          },
        },
        { kind: "filler", language: "ha", wordCount: 15 },
      ],
      { seed: 101 }
    );

    const res = segment(LEC, transcript, durationSec, corpus);
    expect(res.occurrences.map((o) => formatVerseRange(o.verses))).toEqual([
      "2:255",
      "3:185",
    ]);
  });

  it("produces no false positives on Hausa, English, or Arabic-letter gibberish", () => {
    const { transcript, durationSec } = synth(
      corpus,
      [
        { kind: "filler", language: "ha", wordCount: 250 },
        { kind: "filler", language: "en", wordCount: 250 },
        { kind: "gibberish", wordCount: 250 },
      ],
      { seed: 7 }
    );

    const res = segment(LEC, transcript, durationSec, corpus);
    expect(res.occurrences).toHaveLength(0);
    expect(res.sections).toHaveLength(0);
  });

  it("is deterministic and ignores transcript.languageCode", () => {
    const { transcript, durationSec } = synth(
      corpus,
      [
        { kind: "filler", language: "ha", wordCount: 15 },
        { kind: "verse", key: "2:183" },
        { kind: "verse", key: "2:184" },
        { kind: "filler", language: "en", wordCount: 40 },
        { kind: "verse", key: "2:186" },
      ],
      { seed: 99, languageCode: "ha" }
    );

    const r1 = segment(LEC, transcript, durationSec, corpus);
    const r2 = segment(
      LEC,
      { ...transcript, languageCode: "en" },
      durationSec,
      corpus
    );
    expect(r2).toEqual(r1);
  });

  it("segments a 2-hour synthetic transcript in under 2 seconds", () => {
    const segments: SynthSegment[] = [];
    // ~40 recitations spaced across ~7200 seconds (~14,000+ words total)
    const sampleKeys = [
      "2:183", "2:184", "2:185", "2:186", "2:255", "2:285", "2:286",
      "3:18", "3:19", "3:102", "3:103", "3:185", "4:1", "4:36", "5:3",
      "6:162", "7:156", "9:51", "10:62", "12:87", "13:28", "16:90",
      "17:23", "18:10", "20:114", "21:87", "23:1", "24:35", "25:63",
      "29:69", "31:13", "33:21", "36:1", "39:53", "40:60", "49:10",
      "49:13", "59:18", "65:2", "67:1",
    ];
    for (const key of sampleKeys) {
      segments.push({ kind: "filler", language: "ha", wordCount: 280 });
      segments.push({
        kind: "verse",
        key,
        noise: { oneLetterErrorRate: 0.05, diacriticRate: 0.2 },
      });
      segments.push({ kind: "filler", language: "en", wordCount: 60 });
    }

    const { transcript, durationSec } = synth(corpus, segments, { seed: 2026 });
    expect(durationSec).toBeGreaterThanOrEqual(7000);

    // Warm up corpus index once or include it — even cold, must be < 2000ms.
    const t0 = performance.now();
    const res = segment(LEC, transcript, durationSec, corpus);
    const elapsedMs = performance.now() - t0;

    console.log(
      `[benchmark] 2h transcript (${transcript.words.length} words, ${Math.round(durationSec)}s): ${elapsedMs.toFixed(1)}ms, ${res.occurrences.length} occurrences, ${res.sections.length} sections`
    );

    expect(elapsedMs).toBeLessThan(2000);
    // Should find the vast majority of the non-short, unambiguous verses (36:1 is short 1-word يس so gated)
    expect(res.occurrences.length).toBeGreaterThanOrEqual(35);
    expect(
      res.occurrences.some(
        (o) => o.verses.from === keyToOrdinal(verseKey(2, 255))
      )
    ).toBe(true);
  });
});
