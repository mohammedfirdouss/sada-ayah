import { io } from "next/cache";
import { loadCorpus } from "../domain/corpus";
import type { VerseKey } from "../domain/types";
import { chapterOf, keyToOrdinal, verseOrdinal } from "../domain/verses";
import { normalizeArabicText, normalizeArabicWord } from "../matcher/normalize";

export const QAF_SEARCH_URL = "https://api.qaf.ai/v1/search";
const QAF_PASSAGE_URL_RE = /^https:\/\/qaf\.ai\//;

export const PASSAGES_SHOWN = 3;
export const EXCERPT_CHARS = 320;
const DEFAULT_TIMEOUT_MS = 5000;
const ANCHOR_WORDS = 8;
const MIN_ANCHOR_WORDS = 3;

export type PrintedPage = { readonly vol: string | null; readonly page: number | null };

export type ClassicalPassage = {
  readonly id: string;
  /** Arabic text as printed, shortened to an excerpt with "…" where text is left out. */
  readonly excerpt: string;
  readonly book: { readonly id: string; readonly title: string; readonly titleArabic: string };
  readonly author: { readonly name: string; readonly nameArabic: string };
  readonly pages: readonly PrintedPage[];
  /** The passage on qaf.ai, which Qaf asks every citation to link to. */
  readonly url: string;
};

export type QafDeps = {
  readonly apiKey: string | undefined;
  readonly fetch: typeof fetch;
  readonly timeoutMs: number;
};

function defaultDeps(): QafDeps {
  return { apiKey: process.env.QAF_API_KEY, fetch: globalThis.fetch, timeoutMs: DEFAULT_TIMEOUT_MS };
}

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function parsePages(value: unknown): PrintedPage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((p: unknown) => {
    const { vol, page } = obj(p) ?? {};
    if (vol === undefined && page === undefined) return [];
    return [{ vol: str(vol), page: typeof page === "number" && Number.isFinite(page) ? page : null }];
  });
}

export function excerpt(text: string, max = EXCERPT_CHARS): string {
  const cleaned = text
    .replace(/^#+\s*/gm, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (cleaned.length <= max) return cleaned;
  const cut = cleaned.slice(0, max);
  const lastSpace = cut.search(/\s\S*$/);
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()} …`;
}

function parsePassage(raw: unknown, ordinal: number): ClassicalPassage | null {
  const r = obj(raw);
  const book = obj(r?.book);
  const author = obj(r?.author);
  if (!r || !book || !author) return null;
  const id = str(r.id);
  const url = str(r.url);
  const text = str(r.text);
  if (!id || !url || !QAF_PASSAGE_URL_RE.test(url) || !text) return null;
  const bookId = str(book.id);
  const title = str(book.title);
  const titleArabic = str(book.titleArabic);
  const name = str(author.name);
  const nameArabic = str(author.nameArabic);
  if (!bookId || !(title || titleArabic) || !(name || nameArabic)) return null;
  return {
    id,
    excerpt: excerptAfterQuote(text, ordinal),
    book: { id: bookId, title: title ?? titleArabic!, titleArabic: titleArabic ?? "" },
    author: { name: name ?? nameArabic!, nameArabic: nameArabic ?? "" },
    pages: parsePages(r.pages),
    url,
  };
}

/** Arabic letters only, normalized and with spaces dropped, so "يَاأَيُّهَا" and "يا ايها" compare equal. */
function compact(text: string): string {
  return normalizeArabicText(text).join("");
}

/**
 * What a passage must quote to count as commentary on this verse: the verse's opening words (`anchor`),
 * and none of `rivals`, the other verses whose text also contains that opening (27:30 holds all of 1:1).
 * Null when no passage could be tied to the verse: under 3 words, or repeated word for word elsewhere (55:13).
 */
export type VerseMatch = { readonly ordinal: number; readonly anchor: string; readonly rivals: readonly string[] };

let compactCorpus: readonly string[] | null = null;

export function verseMatch(key: VerseKey): VerseMatch | null {
  compactCorpus ??= loadCorpus().map((v) => compact(v.text));
  const index = keyToOrdinal(key) - 1;
  const words = normalizeArabicText(loadCorpus()[index].text);
  if (words.length < MIN_ANCHOR_WORDS) return null;
  const anchor = words.slice(0, ANCHOR_WORDS).join("");
  const rivals = compactCorpus.filter((t, i) => i !== index && t.includes(anchor));
  return rivals.includes(anchor) ? null : { ordinal: index + 1, anchor, rivals };
}

/** The passage's Arabic letters, normalized as `compact` does, and for each the index just past it in the text. */
function lettersWithEnds(text: string): { letters: string; ends: number[] } {
  let letters = "";
  const ends: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const letter = normalizeArabicWord(text[i]);
    if (!letter) continue;
    letters += letter;
    ends.push(i + 1);
  }
  return { letters, ends };
}

const QUOTE_OPENS_WITHIN = 40;
const QUOTE_TAIL_WORDS = 2;
const MIN_REST_CHARS = 40;
const NEIGHBOURS_BEFORE = 2;
// Spaces, punctuation, verse numbers and stars, and bracketed references such as "[الإخلاص: ١ - ٤]".
const LEADING_DEBRIS_RE = /^(?:\[[^\]\n]*\p{N}[^\]\n]*\]|[\s\p{M}\p{P}\p{N}\u06DD*﴾﴿])+/u;

function opening(ordinal: number, words = ANCHOR_WORDS): string {
  return normalizeArabicText(loadCorpus()[ordinal - 1].text).slice(0, words).join("");
}

/** Letters before a passage's opening quote, not counting heading lines or the basmala. */
function preambleLength(before: string): number {
  return compact(before.replace(/^#.*$/gm, "")).replaceAll(compact(loadCorpus()[0].text), "").length;
}

/** Letter index just past whole verses quoted back to back from `from`, the first being `ordinal`; -1 when none is. */
function quotedRunEnd(letters: string, from: number, ordinal: number): number {
  compactCorpus ??= loadCorpus().map((v) => compact(v.text));
  const corpus = loadCorpus();
  let cut = -1;
  for (let ord = ordinal; ord <= corpus.length; ord++) {
    const tail = normalizeArabicText(corpus[ord - 1].text).slice(-QUOTE_TAIL_WORDS).join("");
    const end = letters.indexOf(tail, from);
    if (end < 0 || end - from > compactCorpus[ord - 1].length * 2) break;
    cut = end + tail.length;
    if (!corpus[ord] || !letters.startsWith(opening(ord + 1, MIN_ANCHOR_WORDS), cut)) break;
    from = cut;
  }
  return cut;
}

/**
 * Most passages open by quoting the verse, which the reader has just seen at the top of the page, and some
 * quote the verse or two before it first. This drops every run of quoted verses at the start, then any
 * verse number or reference left after them, and marks the cut with "…". The text is only ever cut at its
 * start. A passage that does not open with a quote, or would keep almost nothing, is returned whole.
 */
export function afterVerseQuote(text: string, ordinal: number): string {
  const chapter = chapterOf(verseOrdinal(ordinal));
  const quoted: number[] = [];
  for (let ord = Math.max(1, ordinal - NEIGHBOURS_BEFORE); ord <= ordinal; ord++) {
    const isNeighbour = ord !== ordinal;
    if (chapterOf(verseOrdinal(ord)) !== chapter) continue;
    if (isNeighbour && normalizeArabicText(loadCorpus()[ord - 1].text).length < MIN_ANCHOR_WORDS) continue;
    quoted.push(ord);
  }
  const { letters, ends } = lettersWithEnds(text);

  const starts = quoted
    .map((ord) => ({ ord, at: letters.indexOf(opening(ord)) }))
    .filter(({ at }) => at >= 0 && preambleLength(text.slice(0, at === 0 ? 0 : ends[at - 1])) <= QUOTE_OPENS_WITHIN)
    .sort((a, b) => a.at - b.at);
  if (starts.length === 0) return text;
  let cut = quotedRunEnd(letters, starts[0].at, starts[0].ord);
  if (cut < 0) return text;
  for (;;) {
    const again = quoted.find((ord) => letters.startsWith(opening(ord), cut));
    const next = again === undefined ? -1 : quotedRunEnd(letters, cut, again);
    if (next <= cut) break;
    cut = next;
  }
  const rest = text.slice(ends[cut - 1]).replace(LEADING_DEBRIS_RE, "");
  return rest.length < MIN_REST_CHARS ? text : `… ${rest}`;
}

function excerptAfterQuote(text: string, ordinal: number): string {
  const rest = afterVerseQuote(text, ordinal);
  return rest === text ? excerpt(text) : `… ${excerpt(rest.slice(2), EXCERPT_CHARS - 2)}`;
}

const IBN_KATHIR_RE = /ibn kath[iī]r|ابن كثير/i;

export function quotesVerse(passageText: string, match: VerseMatch): boolean {
  const text = compact(passageText);
  return text.includes(match.anchor) && !match.rivals.some((r) => text.includes(r));
}

/** Parses a POST /v1/search body. Drops malformed results, repeat books and passages not tied to the verse; throws only when `results` is missing. */
export function parseSearchResponse(json: unknown, match: VerseMatch, limit = PASSAGES_SHOWN): ClassicalPassage[] {
  const results = obj(json)?.results;
  if (!Array.isArray(results)) throw new Error("Qaf search response has no results array");
  const seenBooks = new Set<string>();
  const passages: ClassicalPassage[] = [];
  for (const raw of results) {
    const passage = parsePassage(raw, match.ordinal);
    if (!passage || seenBooks.has(passage.book.id) || !quotesVerse(String(obj(raw)?.text), match)) continue;
    seenBooks.add(passage.book.id);
    passages.push(passage);
  }
  // Ibn Kathir is the tafsir Nigerian scholars cite most, and the reader may already know it in English.
  const isIbnKathir = (p: ClassicalPassage) => IBN_KATHIR_RE.test(`${p.book.title} ${p.book.titleArabic}`);
  return passages.sort((a, b) => Number(isIbnKathir(b)) - Number(isIbnKathir(a))).slice(0, limit);
}

/** "vol. 2, pp. 52–53", "vol. 1, p. 86", "p. 12", or "" when Qaf gives no printed page. */
export function formatPages(pages: readonly PrintedPage[]): string {
  const first = pages.find((p) => p.page !== null);
  if (!first) return "";
  const last = [...pages].reverse().find((p) => p.page !== null)!;
  const at = (p: PrintedPage) => (p.vol ? `vol. ${p.vol}, p. ${p.page}` : `p. ${p.page}`);
  if (last.vol !== first.vol) return `${at(first)} – ${at(last)}`;
  if (last.page === first.page) return at(first);
  return first.vol ? `vol. ${first.vol}, pp. ${first.page}–${last.page}` : `pp. ${first.page}–${last.page}`;
}

export function searchBody(verseText: string) {
  return {
    query: verseText,
    filters: { genres: ["quran-commentary"], deathYearAH: { lt: 1400 } },
    limit: 10,
    locale: "en",
  } as const;
}

/**
 * Classical commentary passages that quote the verse, from Qaf's search over its library.
 * Returns null when Qaf is unavailable (no key, HTTP error, timeout, bad body), so callers can hide.
 */
export async function classicalPassagesForVerse(
  key: VerseKey,
  deps: QafDeps = defaultDeps()
): Promise<readonly ClassicalPassage[] | null> {
  const apiKey = deps.apiKey?.trim();
  if (!apiKey) return null;
  // The timeout below reads the clock, so keep this out of any prerender.
  await io();
  const match = verseMatch(key);
  if (!match) return [];
  const verseText = loadCorpus()[keyToOrdinal(key) - 1].text;
  try {
    const res = await deps.fetch(QAF_SEARCH_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(searchBody(verseText)),
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    if (!res.ok) {
      console.warn(`Qaf search for ${key} failed with HTTP ${res.status}`);
      return null;
    }
    return parseSearchResponse(await res.json(), match);
  } catch (err) {
    console.warn(`Qaf search for ${key} failed: ${err instanceof Error ? err.name : "unknown error"}`);
    return null;
  }
}
