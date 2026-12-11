import { MAX_SECTION_VERSES } from "./lecture-commands";
import { SURAH_SPELLINGS } from "./surah-names";
import type { VerseRange } from "./types";
import { SURAH_COUNT, keyToOrdinal, surahLength, verseKey, verseRange } from "./verses";

/**
 * Verse ranges a lecture title names, in the order they appear, for a moderator to confirm:
 * "Ep 02a {Q2vs186-187}", "Q2 v186", "Surah Al-Baqarah 183-186", "Suratul Baqara aya 183 zuwa 186",
 * "2:183-186", and "Ayah 186 to 200" when the title names the surah elsewhere. A range running into
 * the next surah ("2:285-3:5") becomes one range per surah. Anything out of bounds, backwards or
 * longer than a section may be is dropped: a missed proposal costs a moderator a few keystrokes,
 * a wrong one could be confirmed by mistake.
 */
export function parseVerseRefs(title: string): VerseRange[] {
  const tokens = tokenize(title);
  const mentions: Mention[] = [];
  for (let i = 0; i < tokens.length; ) {
    const found = qForm(tokens, i) ?? colonForm(tokens, i) ?? nameForm(tokens, i) ?? verseWordForm(tokens, i);
    if (found) {
      mentions.push(found.mention);
      i = found.next;
    } else {
      i++;
    }
  }

  const out: VerseRange[] = [];
  const seen = new Set<string>();
  mentions.forEach((m, index) => {
    if (m.kind !== "verses") return;
    const surah = m.surah ?? contextSurah(mentions, index);
    if (surah === null) return;
    for (const range of toRanges(surah, m.from, m.toSurah ?? surah, m.to)) {
      const key = `${range.from}-${range.to}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(range);
      }
    }
  });
  return out;
}

type Token = string;

/** A surah named without verses, or verses with or without their surah. */
type Mention =
  | { readonly kind: "surah"; readonly surah: number }
  | {
      readonly kind: "verses";
      readonly surah: number | null;
      readonly from: number;
      readonly toSurah: number | null;
      readonly to: number;
    };

type Found = { readonly mention: Mention; readonly next: number };

function tokenize(title: string): Token[] {
  const folded = title.normalize("NFKD").replace(/\p{M}/gu, "").replace(/ƙ/g, "k").replace(/ɗ/g, "d").replace(/ɓ/g, "b");
  return folded.toLowerCase().match(/[a-z'’ʿʾ`]+|\d+|[:\-–—]/g) ?? [];
}

const RANGE_SEPARATORS = new Set(["-", "–", "—", "to", "zuwa", "through", "thru", "till", "until"]);
const VERSE_WORDS = new Set([
  "v", "vs", "vv", "ver", "verse", "verses", "aya", "ayah", "ayat", "ayaat", "ayah's", "ayahs", "ayas", "ayoyi", "ayar",
]);
/** Hausa "aya ta 183", "ayoyi na 1 zuwa 5". */
const VERSE_FILLERS = new Set(["ta", "na", "no"]);
const SURAH_WORDS = new Set(["surah", "sura", "surat", "suratu", "suratul", "suratil", "suurah", "suurat", "soorah", "surah's"]);
const ARTICLES = new Set(["al", "el", "an", "ar", "as", "at", "ad", "adh", "ash", "az", "aj", "ul", "aal"]);
/** Surah names that are also everyday given names, so a bare "Yusuf 4" in a byline is not 12:4. */
const GIVEN_NAME_SURAHS = new Set([10, 11, 12, 14, 19, 31, 47, 71]);

const isNumber = (t: Token | undefined): t is Token => t !== undefined && /^\d{1,3}$/.test(t);

function foldName(words: readonly string[]): string {
  return words
    .join("")
    .replace(/[^a-z]/g, "")
    .replace(/q/g, "k")
    .replace(/oo|ou/g, "u")
    .replace(/ee/g, "i")
    .replace(/(.)\1+/g, "$1")
    .replace(/(.{3,})h$/, "$1");
}

const NAME_TO_SURAH: ReadonlyMap<string, number> = (() => {
  const map = new Map<string, number>();
  SURAH_SPELLINGS.forEach((spellings, index) => {
    for (const spelling of spellings) map.set(foldName(spelling.toLowerCase().split(/[\s-]+/)), index + 1);
  });
  return map;
})();

/** "186", "186-187", "186 to 200", "186 zuwa 200", optionally after "vs"/"aya ta". */
function versesAt(
  tokens: readonly Token[],
  start: number
): { from: number; toSurah: number | null; to: number; next: number } | null {
  let i = start;
  if (VERSE_WORDS.has(tokens[i])) {
    i++;
    if (VERSE_FILLERS.has(tokens[i])) i++;
  }
  if (!isNumber(tokens[i]) || tokens[i + 1] === ":") return null;
  const from = Number(tokens[i]);
  i++;
  if (!RANGE_SEPARATORS.has(tokens[i])) return { from, toSurah: null, to: from, next: i };
  let j = i + 1;
  let toSurah: number | null = null;
  if (tokens[j] === "q" && isNumber(tokens[j + 1])) {
    toSurah = Number(tokens[j + 1]);
    j += 2;
    if (tokens[j] === ":") j++;
  }
  if (VERSE_WORDS.has(tokens[j])) j++;
  if (!isNumber(tokens[j])) return { from, toSurah: null, to: from, next: i };
  return { from, toSurah, to: Number(tokens[j]), next: j + 1 };
}

/** "Q2vs186-187", "Q2 v186", "Q2:186", "Q2 - 93", "Q2vs284 - Q3vs5"; a bare "Q2" names the surah only. */
function qForm(tokens: readonly Token[], i: number): Found | null {
  if (tokens[i] !== "q" || !isNumber(tokens[i + 1])) return null;
  const surah = Number(tokens[i + 1]);
  let j = i + 2;
  if (tokens[j] === ":" || (tokens[j] === "-" && isNumber(tokens[j + 1]))) j++;
  const verses = versesAt(tokens, j);
  if (!verses) return { mention: { kind: "surah", surah }, next: i + 2 };
  return { mention: { kind: "verses", surah, ...verses }, next: verses.next };
}

/** "2:183", "2:183-186", "2:285-3:5". Not clock times: "1:23:45", "8:30pm" and "1:05" are left alone. */
function colonForm(tokens: readonly Token[], i: number): Found | null {
  if (!isNumber(tokens[i]) || tokens[i + 1] !== ":" || !isNumber(tokens[i + 2])) return null;
  if (tokens[i - 1] === ":" || tokens[i + 3] === ":" || isClockSuffix(tokens[i + 3])) return null;
  if (tokens[i + 2].startsWith("0")) return null;
  const surah = Number(tokens[i]);
  const from = Number(tokens[i + 2]);
  const sep = i + 3;
  if (RANGE_SEPARATORS.has(tokens[sep]) && isNumber(tokens[sep + 1])) {
    if (tokens[sep + 2] === ":" && isNumber(tokens[sep + 3])) {
      if (tokens[sep + 4] === ":" || isClockSuffix(tokens[sep + 4])) return null;
      const toSurah = Number(tokens[sep + 1]);
      return { mention: { kind: "verses", surah, from, toSurah, to: Number(tokens[sep + 3]) }, next: sep + 4 };
    }
    if (isClockSuffix(tokens[sep + 2])) return null;
    return { mention: { kind: "verses", surah, from, toSurah: null, to: Number(tokens[sep + 1]) }, next: sep + 2 };
  }
  return { mention: { kind: "verses", surah, from, toSurah: null, to: from }, next: sep };
}

const isClockSuffix = (t: Token | undefined) => t === "am" || t === "pm" || t === "h" || t === "hrs";

/** "Surah Al-Baqarah 183-186", "Suratul Baqara aya 183", "Surah 2 ayah 183", "Al-Kahf", "Ya-Sin 1-12". */
function nameForm(tokens: readonly Token[], i: number): Found | null {
  let j = i;
  const named = SURAH_WORDS.has(tokens[j]);
  if (named) j++;
  if (named && isNumber(tokens[j]) && tokens[j + 1] !== ":") {
    const surah = Number(tokens[j]);
    const verses = versesAt(tokens, j + 1);
    if (!verses) return { mention: { kind: "surah", surah }, next: j + 1 };
    return { mention: { kind: "verses", surah, ...verses }, next: verses.next };
  }
  const hasArticle = ARTICLES.has(tokens[j]);
  if (hasArticle) {
    j++;
    if (tokens[j] === "-") j++;
  }
  for (const length of [3, 2, 1]) {
    const words: string[] = [];
    let k = j;
    while (words.length < length && k < tokens.length && /^[a-z'’ʿʾ`]+$/.test(tokens[k])) {
      words.push(tokens[k]);
      k++;
      if (tokens[k] === "-" && words.length < length) k++;
    }
    if (words.length !== length) continue;
    const surah = NAME_TO_SURAH.get(foldName(words));
    if (surah === undefined) continue;
    const bare = !named && !hasArticle;
    if (bare && (GIVEN_NAME_SURAHS.has(surah) || foldName(words).length < 5)) continue;
    const after = tokens[k] === ":" ? k + 1 : k;
    const verses = versesAt(tokens, after);
    if (!verses) {
      if (bare) continue;
      return { mention: { kind: "surah", surah }, next: k };
    }
    return { mention: { kind: "verses", surah, ...verses }, next: verses.next };
  }
  return null;
}

/** "Ayah 186 to 200", whose surah comes from elsewhere in the title. */
function verseWordForm(tokens: readonly Token[], i: number): Found | null {
  if (!VERSE_WORDS.has(tokens[i]) || tokens[i] === "v") return null;
  const verses = versesAt(tokens, i);
  if (!verses || verses.toSurah !== null) return null;
  return { mention: { kind: "verses", surah: null, ...verses }, next: verses.next };
}

/** The nearest surah named before the verses, else the first one after them. */
function contextSurah(mentions: readonly Mention[], index: number): number | null {
  for (let k = index - 1; k >= 0; k--) {
    const m = mentions[k];
    if (m.surah !== null) return m.kind === "verses" && m.toSurah !== null ? m.toSurah : m.surah;
  }
  for (let k = index + 1; k < mentions.length; k++) {
    const m = mentions[k];
    if (m.surah !== null) return m.surah;
  }
  return null;
}

function toRanges(surah: number, from: number, toSurah: number, to: number): VerseRange[] {
  if (surah < 1 || surah > SURAH_COUNT || toSurah < 1 || toSurah > SURAH_COUNT) return [];
  if (from < 1 || to < 1 || from > surahLength(surah) || to > surahLength(toSurah)) return [];
  if (toSurah === surah) return to < from ? [] : capped([[surah, from, to]]);
  if (toSurah !== surah + 1) return [];
  return capped([
    [surah, from, surahLength(surah)],
    [toSurah, 1, to],
  ]);
}

function capped(parts: readonly (readonly [number, number, number])[]): VerseRange[] {
  if (parts.some(([, from, to]) => to - from + 1 > MAX_SECTION_VERSES)) return [];
  return parts.map(([chapter, from, to]) =>
    verseRange(keyToOrdinal(verseKey(chapter, from)), keyToOrdinal(verseKey(chapter, to)))
  );
}
