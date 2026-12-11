import { loadCorpus } from "../domain/corpus";
import { mergeTranscription } from "../domain/lecture-commands";
import { review } from "../domain/review";
import {
  lectureId,
  seconds,
  staffName,
  type CorpusVerse,
  type Language,
  type Lecture,
  type Localized,
  type Section,
} from "../domain/types";
import { formatVerseRange, keyToOrdinal, verseKey } from "../domain/verses";
import { segment } from "../matcher/matcher";
import { parseScribe, type ScribeResponse, type ScribeWord } from "../pipeline/scribe";

type SampleSegmentSpec = {
  readonly verseKeys: ReadonlyArray<readonly [number, number]>;
  readonly explanationWords: readonly string[];
  readonly explanationGapSec: number;
  readonly summary: Localized;
  readonly approvedAt: string;
};

type SampleLectureSpec = {
  readonly id: string;
  readonly title: string;
  readonly speaker: string;
  readonly language: Language;
  readonly languageCode: string;
  readonly recordedOn: string;
  readonly segments: readonly SampleSegmentSpec[];
};

const SAMPLE_SPECS: readonly SampleLectureSpec[] = [
  {
    id: "sample-ramadan-fasting",
    title: "Tafsirin Ayoyin Azumi (Surah Al-Baqarah)",
    speaker: "Sample Speaker A (fictional)",
    language: "ha",
    languageCode: "hau",
    recordedOn: "2026-03-05",
    segments: [
      {
        verseKeys: [
          [2, 183],
          [2, 184],
          [2, 185],
        ],
        explanationWords: [
          "Allah", "Madaukakin", "Sarki", "ya", "wajabta", "azumin", "watan", "Ramadan",
          "domin", "samun", "tsoron", "Allah", "da", "tarbiyyar", "zuciya.",
          "Kuma", "an", "yi", "sauki", "ga", "marasa", "lafiya", "da", "matafiya",
          "su", "rama", "a", "wasu", "kwanaki.",
        ],
        explanationGapSec: 45,
        summary: {
          en: "Explains the obligation of fasting in Ramadan to cultivate God-consciousness (taqwa), the concessions for the ill and travellers, and the honour of Ramadan as the month in which the Quran was revealed.",
          ha: "An yi bayanin farillancin azumin watan Ramadan domin samun tsoron Allah (taqwa), da saukin da aka yi wa mara lafiya da matafiyi, tare da falalar watan da aka saukar da Alkur'ani a cikinsa.",
        },
        approvedAt: "2026-03-06T09:00:00.000Z",
      },
      {
        verseKeys: [[2, 186]],
        explanationWords: [
          "Wannan", "aya", "tana", "nuna", "kusancin", "Allah", "ga", "bayinSa",
          "yayin", "da", "suka", "roke", "Shi", "ba", "tare", "da", "tsani", "ba.",
          "Don", "haka", "mai", "azumi", "ya", "yawaita", "addu'a", "da", "biyayya",
          "ga", "umarnin", "Allah.",
        ],
        explanationGapSec: 40,
        summary: {
          en: "Highlights Allah's immediate nearness to every believer who calls upon Him without intermediary, placed right in the midst of the fasting verses to encourage sincere supplication and obedience.",
          ha: "Ayar ta bayyana kusancin Allah ga kowane bawa da ya roke Shi kai tsaye ba tare da tsani ba, inda aka sanya ta a tsakiyar ayoyin azumi don kwadaitar da yawan addu'a da biyayya.",
        },
        approvedAt: "2026-03-06T09:15:00.000Z",
      },
    ],
  },
  {
    id: "sample-al-fatihah",
    title: "Foundations of Prayer: Surah Al-Fatihah",
    speaker: "Sample Speaker B (fictional)",
    language: "en",
    languageCode: "eng",
    recordedOn: "2026-02-20",
    segments: [
      {
        verseKeys: [
          [1, 1],
          [1, 2],
          [1, 3],
          [1, 4],
        ],
        explanationWords: [
          "Surah", "Al-Fatihah", "opens", "by", "grounding", "the", "believer", "in",
          "praise", "and", "gratitude", "to", "the", "Lord", "of", "all", "worlds.",
          "Mercy", "precedes", "accountability", "on", "the", "Day", "of", "Recompense,",
          "giving", "both", "hope", "and", "reverence", "in", "every", "prayer.",
        ],
        explanationGapSec: 40,
        summary: {
          en: "Covers the opening praise of Allah as Lord of the worlds, the encompassing nature of His mercy (Ar-Rahman and Ar-Rahim), and His sole sovereignty over the Day of Recompense.",
          ha: "An yi bayanin yabon Allah Ubangijin halittu, da yalwar rahamarSa (Ar-Rahman da Ar-Rahim), da mallakarSa ga ranar sakamako a matsayin tushen sallah.",
        },
        approvedAt: "2026-02-21T10:00:00.000Z",
      },
      {
        verseKeys: [
          [1, 5],
          [1, 6],
          [1, 7],
        ],
        explanationWords: [
          "Here", "the", "recitation", "shifts", "into", "direct", "address:", "we",
          "worship", "Allah", "alone", "and", "seek", "His", "help", "alone.",
          "Then", "comes", "the", "essential", "supplication", "for", "steady",
          "guidance", "along", "the", "straight", "path", "in", "knowledge", "and", "action.",
        ],
        explanationGapSec: 40,
        summary: {
          en: "Explains the covenant of exclusive worship and reliance upon Allah, followed by the daily prayer for steadfast guidance upon the straight path of those blessed with knowledge and sincere practice.",
          ha: "An bayyana alkawarin kadaita Allah da bauta da neman taimakonSa kadai, tare da addu'ar shiriya zuwa tafarki madaidaici na wadanda Allah ya yi wa ni'ima.",
        },
        approvedAt: "2026-02-21T10:20:00.000Z",
      },
    ],
  },
  {
    id: "sample-ayat-al-kursi",
    title: "Bayanin Ayatul Kursi da Rashin Tilastawa a Addini",
    speaker: "Sample Speaker C (fictional)",
    language: "ha",
    languageCode: "hau",
    recordedOn: "2026-02-10",
    segments: [
      {
        verseKeys: [[2, 255]],
        explanationWords: [
          "Ayatul", "Kursi", "ita", "ce", "mafi", "girman", "aya", "a", "cikin",
          "Alkur'ani", "domin", "ta", "tattara", "siffofin", "Allah", "na", "rayuwa",
          "da", "tsayuwa", "da", "ilimi", "da", "mulki.",
          "Babu", "gyangyadi", "ko", "barci", "da", "ke", "kama", "Shi.",
        ],
        explanationGapSec: 50,
        summary: {
          en: "Walks through the attributes of Allah affirmed in Ayat al-Kursi: His eternal life and self-subsistence, complete knowledge, absolute sovereignty over the heavens and earth, and tireless guardianship.",
          ha: "An yi bayanin siffofin Allah da suka zo a cikin Ayatul Kursi: rayuwarSa ta har abada, tsayuwarSa ga al'amuran halittu, cikakken iliminSa, da mulkinSa marar iyaka.",
        },
        approvedAt: "2026-02-11T08:30:00.000Z",
      },
      {
        verseKeys: [[2, 256]],
        explanationWords: [
          "Bayan", "bayyana", "girman", "Allah,", "aya", "ta", "gaba", "ta",
          "tabbatar", "da", "cewa", "babu", "tilastawa", "a", "cikin", "addini.",
          "Shiriya", "ta", "bayyana", "fili", "daga", "bata,", "kuma", "wanda",
          "ya", "yi", "imani", "ya", "kama", "igiya", "mai", "karfi.",
        ],
        explanationGapSec: 45,
        summary: {
          en: "Connects Ayat al-Kursi to the clarity of truth in 2:256: faith is never coerced because guidance stands clear from error, and sincere belief in Allah is the firmest handhold.",
          ha: "An danganta Ayatul Kursi da ayar da ta biyo baya: babu tilastawa a addini domin shiriya ta fito fili daga bata, kuma imani da Allah shi ne riko da igiya mai karfi.",
        },
        approvedAt: "2026-02-11T08:50:00.000Z",
      },
    ],
  },
];

function buildScribeFromSpec(
  spec: SampleLectureSpec,
  corpusByOrdinal: Map<number, CorpusVerse>
): { scribe: ScribeResponse; durationSec: number } {
  const words: ScribeWord[] = [];
  let cursor = 1.0;

  function appendWord(text: string, duration: number) {
    const start = Math.round(cursor * 100) / 100;
    const end = Math.round((cursor + duration) * 100) / 100;
    words.push({ text, start, end, type: "word" });
    cursor = end;
    const spaceEnd = Math.round((cursor + 0.08) * 100) / 100;
    words.push({ text: " ", start: end, end: spaceEnd, type: "spacing" });
    cursor = spaceEnd;
  }

  for (const seg of spec.segments) {
    for (const [chapter, verse] of seg.verseKeys) {
      const ordinal = keyToOrdinal(verseKey(chapter, verse));
      const entry = corpusByOrdinal.get(ordinal);
      if (!entry) {
        throw new Error(`Missing corpus verse ${chapter}:${verse}`);
      }
      for (const token of entry.text.split(/\s+/)) {
        if (token) {
          appendWord(token, 0.45);
        }
      }
      cursor += 0.5;
    }

    cursor += 1.0;
    const perExplanationWord = seg.explanationGapSec / Math.max(seg.explanationWords.length, 1);
    for (const token of seg.explanationWords) {
      appendWord(token, Math.max(0.35, Math.min(1.2, perExplanationWord - 0.1)));
      if (perExplanationWord > 1.3) {
        cursor += perExplanationWord - 1.28;
      }
    }
    cursor += 2.0;
  }

  return {
    scribe: {
      language_code: spec.languageCode,
      words,
    },
    durationSec: Math.ceil(cursor),
  };
}

const SEED_MODERATOR = staffName("seed-moderator");

export function buildSampleLectures(
  corpus: readonly CorpusVerse[] = loadCorpus()
): Lecture[] {
  const corpusByOrdinal = new Map<number, CorpusVerse>();
  for (const v of corpus) {
    corpusByOrdinal.set(v.ordinal, v);
  }

  return SAMPLE_SPECS.map((spec) => {
    const id = lectureId(spec.id);
    const { scribe, durationSec } = buildScribeFromSpec(spec, corpusByOrdinal);
    const transcript = parseScribe(scribe);
    const matched = segment(id, transcript, seconds(durationSec), corpus);

    if (matched.sections.length !== spec.segments.length) {
      throw new Error(
        `Sample lecture ${spec.id}: matcher produced ${matched.sections.length} sections (${matched.sections
          .map((s) => formatVerseRange(s.verses))
          .join(", ")}), expected ${spec.segments.length}`
      );
    }

    const merged = mergeTranscription(
      {
        id,
        title: spec.title,
        speaker: spec.speaker,
        language: spec.language,
        recordedOn: spec.recordedOn,
        media: { kind: "none" },
        durationSec: seconds(durationSec),
        sample: true,
        transcription: { kind: "pending" },
        sections: [],
      },
      transcript,
      matched
    );

    const approvedSections: Section[] = merged.sections.map((section, idx) => {
      const segSpec = spec.segments[idx];
      const result = review(section.review, {
        kind: "approve",
        approval: {
          summary: segSpec.summary,
          by: SEED_MODERATOR,
          at: segSpec.approvedAt,
        },
      });
      if (!result.ok) {
        throw new Error(`Failed to approve sample section ${section.id}: ${result.reason}`);
      }
      return { ...section, review: result.state };
    });

    return { ...merged, sections: approvedSections };
  });
}
