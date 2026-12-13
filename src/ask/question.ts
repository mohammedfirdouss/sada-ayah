import type { Result, VerseRange } from "../domain/types";
import { keyToOrdinal, parseVerseKey, surahLength, verseKey, verseRange } from "../domain/verses";

export const MAX_QUESTION_CHARS = 500;

export type Question = string & { readonly __brand: "Question" };

export function parseQuestion(raw: unknown): Result<Question, "empty" | "too_long"> {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!text) return { ok: false, error: "empty" };
  if (text.length > MAX_QUESTION_CHARS) return { ok: false, error: "too_long" };
  return { ok: true, value: text as Question };
}

/** What retrieval matches on: words for full-text search, and the verses the question names by key or surah. */
export type SearchQuery = { readonly terms: readonly string[]; readonly verses: readonly VerseRange[] };

const MAX_TERMS = 20;

/** Question framing in English, Hausa and Yoruba. It says nothing about the topic, so it only adds noise to ranking. */
const FRAMING = new Set([
  "what", "did", "does", "our", "the", "say", "said", "says", "about", "tell", "explain", "scholar", "scholars",
  "malam", "malamai", "suka", "game", "akan", "menene", "mene", "yaya", "fadi", "faɗi",
  "kini", "awon", "àwọn", "nipa", "nípa",
]);

export const SURAH_NAMES: readonly string[] = [
  "Al-Fatihah", "Al-Baqarah", "Ali 'Imran", "An-Nisa", "Al-Ma'idah", "Al-An'am", "Al-A'raf", "Al-Anfal", "At-Tawbah", "Yunus",
  "Hud", "Yusuf", "Ar-Ra'd", "Ibrahim", "Al-Hijr", "An-Nahl", "Al-Isra", "Al-Kahf", "Maryam", "Taha",
  "Al-Anbya", "Al-Hajj", "Al-Mu'minun", "An-Nur", "Al-Furqan", "Ash-Shu'ara", "An-Naml", "Al-Qasas", "Al-'Ankabut", "Ar-Rum",
  "Luqman", "As-Sajdah", "Al-Ahzab", "Saba", "Fatir", "Ya-Sin", "As-Saffat", "Sad", "Az-Zumar", "Ghafir",
  "Fussilat", "Ash-Shuraa", "Az-Zukhruf", "Ad-Dukhan", "Al-Jathiyah", "Al-Ahqaf", "Muhammad", "Al-Fath", "Al-Hujurat", "Qaf",
  "Adh-Dhariyat", "At-Tur", "An-Najm", "Al-Qamar", "Ar-Rahman", "Al-Waqi'ah", "Al-Hadid", "Al-Mujadila", "Al-Hashr", "Al-Mumtahanah",
  "As-Saf", "Al-Jumu'ah", "Al-Munafiqun", "At-Taghabun", "At-Talaq", "At-Tahrim", "Al-Mulk", "Al-Qalam", "Al-Haqqah", "Al-Ma'arij",
  "Nuh", "Al-Jinn", "Al-Muzzammil", "Al-Muddaththir", "Al-Qiyamah", "Al-Insan", "Al-Mursalat", "An-Naba", "An-Nazi'at", "'Abasa",
  "At-Takwir", "Al-Infitar", "Al-Mutaffifin", "Al-Inshiqaq", "Al-Buruj", "At-Tariq", "Al-A'la", "Al-Ghashiyah", "Al-Fajr", "Al-Balad",
  "Ash-Shams", "Al-Layl", "Ad-Duhaa", "Ash-Sharh", "At-Tin", "Al-'Alaq", "Al-Qadr", "Al-Bayyinah", "Az-Zalzalah", "Al-'Adiyat",
  "Al-Qari'ah", "At-Takathur", "Al-'Asr", "Al-Humazah", "Al-Fil", "Quraysh", "Al-Ma'un", "Al-Kawthar", "Al-Kafirun", "An-Nasr",
  "Al-Masad", "Al-Ikhlas", "Al-Falaq", "An-Nas",
];

const ARTICLES = new Set(["al", "an", "ar", "as", "at", "ad", "adh", "az", "ash", "ul"]);
const SURAH_WORDS = new Set(["surah", "sura", "surat", "suratul", "suratu"]);
/** Short names are ordinary words and some names are people the question may mean instead, so these count only after "surah". */
const NEEDS_SURAH_WORD = (key: string) =>
  key.length < 5 || ["muhamad", "ibrahim", "yusuf", "maryam", "yunus", "lukman"].includes(key);

/** One spelling for a transliterated word: "Baqarah", "baqara" and Hausa "Bakara" all become "bakara". */
function canonical(word: string): string {
  return word
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/q/g, "k")
    .replace(/(.)\1+/g, "$1")
    .replace(/([aiu])h$/, "$1");
}

function nameTokens(text: string): string[] {
  return text
    .split(/[^\p{L}]+/u)
    .map(canonical)
    .filter((w) => w && !ARTICLES.has(w));
}

const SURAH_BY_KEY = new Map([
  ...SURAH_NAMES.map((name, i) => [nameTokens(name).join(""), i + 1] as const),
  ["imran", 3] as const,
]);

function chapterRange(chapter: number): VerseRange {
  return verseRange(keyToOrdinal(verseKey(chapter, 1)), keyToOrdinal(verseKey(chapter, surahLength(chapter))));
}

function namedSurahs(question: string): number[] {
  const tokens = nameTokens(question);
  const found = new Set<number>();
  for (let i = 0; i < tokens.length; i++) {
    for (let n = 1; n <= 3 && i + n <= tokens.length; n++) {
      const key = tokens.slice(i, i + n).join("");
      const chapter = SURAH_BY_KEY.get(key);
      if (chapter && (!NEEDS_SURAH_WORD(key) || SURAH_WORDS.has(tokens[i - 1] ?? ""))) found.add(chapter);
    }
  }
  return [...found];
}

function namedVerses(question: string): VerseRange[] {
  const ranges: VerseRange[] = [];
  for (const m of question.matchAll(/(\d{1,3})\s*:\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?/g)) {
    const first = parseVerseKey(`${Number(m[1])}:${Number(m[2])}`);
    if (!first) continue;
    const last = m[3] ? parseVerseKey(`${Number(m[1])}:${Number(m[3])}`) : first;
    const from = keyToOrdinal(first);
    const to = last ? keyToOrdinal(last) : from;
    ranges.push(to >= from ? verseRange(from, to) : verseRange(from, from));
  }
  return ranges;
}

export function searchQuery(question: Question): SearchQuery {
  const terms = new Set<string>();
  for (const word of question.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}]+/u)) {
    if (word.length >= 3 && !FRAMING.has(word)) terms.add(word);
    if (terms.size === MAX_TERMS) break;
  }
  return {
    terms: [...terms],
    verses: [...namedSurahs(question).map(chapterRange), ...namedVerses(question)],
  };
}
