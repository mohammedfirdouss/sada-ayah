import { io } from "next/cache";
import { loadCorpus } from "../domain/corpus";
import type { VerseKey } from "../domain/types";
import { keyToOrdinal } from "../domain/verses";
import { normalizeArabicText } from "../matcher/normalize";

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

function parsePassage(raw: unknown): ClassicalPassage | null {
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
    excerpt: excerpt(text),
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
export type VerseMatch = { readonly anchor: string; readonly rivals: readonly string[] };

let compactCorpus: readonly string[] | null = null;

export function verseMatch(key: VerseKey): VerseMatch | null {
  compactCorpus ??= loadCorpus().map((v) => compact(v.text));
  const index = keyToOrdinal(key) - 1;
  const words = normalizeArabicText(loadCorpus()[index].text);
  if (words.length < MIN_ANCHOR_WORDS) return null;
  const anchor = words.slice(0, ANCHOR_WORDS).join("");
  const rivals = compactCorpus.filter((t, i) => i !== index && t.includes(anchor));
  return rivals.includes(anchor) ? null : { anchor, rivals };
}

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
    const passage = parsePassage(raw);
    if (!passage || seenBooks.has(passage.book.id) || !quotesVerse(String(obj(raw)?.text), match)) continue;
    seenBooks.add(passage.book.id);
    passages.push(passage);
    if (passages.length === limit) break;
  }
  return passages;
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
