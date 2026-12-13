import { Language } from "@quranjs/api";
import { createServerClient } from "@quranjs/api/server";
import { cacheLife, io } from "next/cache";
import { loadCorpus } from "../domain/corpus";
import { SURAH_SPELLINGS } from "../domain/surah-names";
import type { VerseKey } from "../domain/types";
import { SURAH_COUNT, keyToOrdinal, splitVerseKey, surahLength } from "../domain/verses";

export const TRANSLATION_RESOURCES = [
  { language: "ha", resourceId: 115, name: "Abubakar Mahmood Jummi (Hausa)" },
  { language: "en", resourceId: 20, name: "Saheeh International (English)" },
  { language: "yo", resourceId: 125, name: "Shaykh Abu Rahimah Mikael Aykyuni (Yoruba)" },
] as const;

export const TAFSIR_RESOURCE = {
  resourceId: 169,
  name: "Ibn Kathir (Abridged)",
} as const;

/** Verse-by-verse recitations offered on the verse page, default first. QF has no Warsh recitation. */
export const RECITERS = [
  { id: 7, name: "Mishary Alafasy" },
  { id: 6, name: "Mahmoud Khalil Al-Husary" },
  { id: 2, name: "AbdulBaset AbdulSamad (Murattal)" },
] as const;

export const PRELIVE_URLS = {
  authBaseUrl: "https://prelive-oauth2.quran.foundation",
  contentBaseUrl: "https://apis-prelive.quran.foundation/content",
} as const;

/** Each request to QF gives up after this, so a hung socket cannot hold a page open. */
export const QF_FETCH_TIMEOUT_MS = 5000;
/** A page stops waiting for QF after this; the SDK retries its token request with seconds of backoff. */
export const QF_PAGE_DEADLINE_MS = 6000;

export type QfEnv = "production" | "prelive";

export type QfConfig = {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly env: QfEnv;
};

export type VerseTranslation = {
  readonly language: "ha" | "en" | "yo";
  readonly resourceId: number;
  readonly name: string;
  readonly text: string;
};

export type TafsirBlock =
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string };

export type VerseTafsir = {
  readonly resourceId: number;
  readonly name: string;
  readonly blocks: readonly TafsirBlock[];
};

/** One Arabic word of the verse with QF's English word-by-word gloss. */
export type VerseWord = {
  readonly position: number;
  readonly arabic: string;
  readonly transliteration: string | null;
  readonly gloss: string | null;
};

export type VerseContent = {
  readonly key: VerseKey;
  readonly chapter: number;
  readonly verse: number;
  readonly surahName: string;
  readonly surahArabicName: string;
  readonly arabicUthmani: string;
  readonly translations: readonly VerseTranslation[];
  readonly tafsir: VerseTafsir | null;
  readonly words: readonly VerseWord[];
};

type RawWord = {
  readonly position?: number;
  readonly charTypeName?: string;
  readonly textUthmani?: string;
  readonly textQpcHafs?: string;
  readonly translation?: { readonly text?: string | null };
  readonly transliteration?: { readonly text?: string | null };
};

type RawVerseResponse = {
  readonly verseKey?: string;
  readonly textUthmani?: string;
  readonly textQpcHafs?: string;
  readonly words?: readonly RawWord[];
  readonly translations?: ReadonlyArray<{
    readonly resourceId?: number;
    readonly text?: string;
  }>;
  readonly tafsirs?: ReadonlyArray<{
    readonly resourceId?: number;
    readonly text?: string;
  }>;
};

type RawRecitationFile = {
  readonly verseKey?: string;
  readonly url?: string;
};

export type VerseRecitation = {
  readonly reciterId: number;
  readonly name: string;
  readonly audioUrl: string;
};

type RawChapterResponse = {
  readonly id?: number;
  readonly nameSimple?: string;
  readonly nameArabic?: string;
  readonly versesCount?: number;
  readonly revelationPlace?: string;
  readonly translatedName?: { readonly name?: string };
};

type RawChapterInfo = { readonly text?: string; readonly source?: string };

export type SurahMeta = {
  readonly chapter: number;
  readonly name: string;
  readonly arabicName: string;
  /** The name's meaning in English, e.g. "The Cow". */
  readonly meaning: string;
  readonly versesCount: number;
  readonly revelationPlace: "Makkan" | "Madinan" | null;
};

export type SurahVerse = {
  readonly verse: number;
  readonly arabicUthmani: string;
  readonly translations: readonly VerseTranslation[];
};

export type SurahText = {
  readonly meta: SurahMeta;
  /** A short English introduction from QF chapter info, with its source. */
  readonly info: { readonly summary: string; readonly source: string } | null;
  readonly verses: readonly SurahVerse[];
};

/** The surah page reads Hausa and English beside every verse; the verse page has all three. */
const SURAH_TRANSLATIONS = TRANSLATION_RESOURCES.filter((r) => r.language !== "yo");

export interface QuranApiClient {
  findVerseByKey(
    key: VerseKey,
    options: {
      readonly translationIds: readonly number[];
      readonly tafsirIds: readonly number[];
    }
  ): Promise<RawVerseResponse>;
  findChapterById(chapter: number): Promise<RawChapterResponse>;
  findChapterRecitations(chapter: number, recitationId: number): Promise<readonly RawRecitationFile[]>;
  listChapters(): Promise<readonly RawChapterResponse[]>;
  findChapterInfo(chapter: number): Promise<RawChapterInfo | null>;
  findChapterVerses(chapter: number, translationIds: readonly number[]): Promise<readonly RawVerseResponse[]>;
}

export function readQfConfig(
  env: Readonly<Record<string, string | undefined>> = process.env
): QfConfig {
  const clientId = env.QF_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.QF_CLIENT_SECRET?.trim() ?? "";
  const rawEnv = (env.QF_ENV?.trim() || "production").toLowerCase();

  if (!clientId && !clientSecret) {
    throw new Error(
      "Missing Quran Foundation credentials: set QF_CLIENT_ID and QF_CLIENT_SECRET in server environment variables."
    );
  }
  if (!clientId) {
    throw new Error(
      "Incomplete Quran Foundation credentials: QF_CLIENT_SECRET is set but QF_CLIENT_ID is missing."
    );
  }
  if (!clientSecret) {
    throw new Error(
      "Incomplete Quran Foundation credentials: QF_CLIENT_ID is set but QF_CLIENT_SECRET is missing."
    );
  }
  if (rawEnv !== "production" && rawEnv !== "prelive") {
    throw new Error(`Invalid QF_ENV "${rawEnv}". Expected "production" or "prelive".`);
  }

  return { clientId, clientSecret, env: rawEnv };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

export function stripTranslationHtml(raw: string): string {
  const withoutFootnotes = raw.replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, "");
  const withoutTags = withoutFootnotes.replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

export function parseTafsirHtml(raw: string): TafsirBlock[] {
  const blocks: TafsirBlock[] = [];
  const blockRe = /<(h[1-6]|p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(raw)) !== null) {
    const tag = match[1].toLowerCase();
    const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    blocks.push({
      kind: tag.startsWith("h") ? "heading" : "paragraph",
      text,
    });
  }

  if (blocks.length === 0) {
    const plain = decodeHtmlEntities(raw.replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    if (plain) {
      blocks.push({ kind: "paragraph", text: plain });
    }
  }

  return blocks;
}

/**
 * QF lists the verse-end marker as a word too; only real words get a gloss. The QPC Hafs text matches
 * the Madani font the verse itself is set in, with Uthmani as the fallback.
 */
export function parseVerseWords(raw: readonly RawWord[] | undefined): VerseWord[] {
  const words: VerseWord[] = [];
  for (const word of raw ?? []) {
    const arabic = (word.textQpcHafs ?? word.textUthmani)?.trim();
    if (word.charTypeName !== "word" || !arabic || typeof word.position !== "number") continue;
    words.push({
      position: word.position,
      arabic,
      transliteration: word.transliteration?.text?.trim() || null,
      gloss: word.translation?.text?.trim() || null,
    });
  }
  return words.sort((a, b) => a.position - b.position);
}

export function fetchWithTimeout(timeoutMs: number, base: typeof fetch = globalThis.fetch): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    return base(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  };
}

/** Rejects once `ms` pass; the work itself keeps running, so a late answer still fills any cache behind it. */
export function withDeadline<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

export function createSdkQuranClient(config: QfConfig): QuranApiClient {
  const sdk = createServerClient({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    contentScopeMode: "granular",
    fetch: fetchWithTimeout(QF_FETCH_TIMEOUT_MS),
    ...(config.env === "prelive" ? { services: PRELIVE_URLS } : {}),
  });

  return {
    async findVerseByKey(key, options) {
      return sdk.verses.findByKey(key as Parameters<typeof sdk.verses.findByKey>[0], {
        fields: { textUthmani: true, textQpcHafs: true },
        words: true,
        wordFields: { textUthmani: true, textQpcHafs: true },
        translations: [...options.translationIds],
        tafsirs: [...options.tafsirIds],
      });
    },
    async findChapterById(chapter) {
      return sdk.chapters.findById(
        chapter as Parameters<typeof sdk.chapters.findById>[0]
      );
    },
    async findChapterRecitations(chapter, recitationId) {
      const res = await sdk.audio.findVerseRecitationsByChapter(
        String(chapter) as Parameters<typeof sdk.audio.findVerseRecitationsByChapter>[0],
        String(recitationId),
        { perPage: 300 }
      );
      return res.audioFiles;
    },
    async listChapters() {
      return sdk.chapters.findAll({ language: Language.ENGLISH });
    },
    async findChapterInfo(chapter) {
      return sdk.chapters.findInfoById(
        String(chapter) as Parameters<typeof sdk.chapters.findInfoById>[0],
        { language: Language.ENGLISH }
      );
    },
    async findChapterVerses(chapter, translationIds) {
      return sdk.verses.findByChapter(String(chapter) as Parameters<typeof sdk.verses.findByChapter>[0], {
        perPage: 300,
        fields: { textUthmani: true },
        translations: [...translationIds],
      });
    },
  };
}

/**
 * The deadline sits inside the loader, not around a cached call to it: a "use cache" fill holds the
 * response open until it settles, and the SDK's token retries would otherwise run on for half a minute.
 */
export function createVerseContentLoader(
  client: Pick<QuranApiClient, "findVerseByKey" | "findChapterById">,
  deadlineMs: number = QF_PAGE_DEADLINE_MS
): (key: VerseKey) => Promise<VerseContent> {
  const chapterCache = new Map<number, Promise<RawChapterResponse>>();

  function getChapter(chapter: number): Promise<RawChapterResponse> {
    let cached = chapterCache.get(chapter);
    if (!cached) {
      cached = client.findChapterById(chapter).catch((err) => {
        chapterCache.delete(chapter);
        throw err;
      });
      chapterCache.set(chapter, cached);
    }
    return cached;
  }

  return async function loadVerseContent(key: VerseKey): Promise<VerseContent> {
    // The SDK reads Date.now() synchronously to check its token before any fetch, so a prerender
    // would capture the clock. io() stops prerendering here, as the store does before each query.
    await io();
    return withDeadline(fetchVerseContent(key), deadlineMs, `Quran Foundation verse ${key}`);
  };

  async function fetchVerseContent(key: VerseKey): Promise<VerseContent> {
    const { chapter, verse } = splitVerseKey(key);
    const [rawVerse, rawChapter] = await Promise.all([
      client.findVerseByKey(key, {
        translationIds: TRANSLATION_RESOURCES.map((r) => r.resourceId),
        tafsirIds: [TAFSIR_RESOURCE.resourceId],
      }),
      getChapter(chapter),
    ]);

    const arabicUthmani = (rawVerse.textQpcHafs ?? rawVerse.textUthmani)?.trim();
    if (!arabicUthmani) {
      throw new Error(`Quran Foundation API returned no Uthmani text for verse ${key}`);
    }

    const translations = translationsFor(rawVerse.translations, TRANSLATION_RESOURCES);

    const rawTafsir = (rawVerse.tafsirs ?? []).find(
      (t) => t.resourceId === TAFSIR_RESOURCE.resourceId && typeof t.text === "string"
    );
    const tafsirBlocks = rawTafsir?.text ? parseTafsirHtml(rawTafsir.text) : [];
    const tafsir: VerseTafsir | null =
      tafsirBlocks.length > 0
        ? {
            resourceId: TAFSIR_RESOURCE.resourceId,
            name: TAFSIR_RESOURCE.name,
            blocks: tafsirBlocks,
          }
        : null;

    return {
      key,
      chapter,
      verse,
      surahName: rawChapter.nameSimple?.trim() || `Surah ${chapter}`,
      surahArabicName: rawChapter.nameArabic?.trim() || "",
      arabicUthmani,
      translations,
      tafsir,
      words: parseVerseWords(rawVerse.words),
    };
  }
}

function translationsFor(
  raw: RawVerseResponse["translations"],
  resources: readonly (typeof TRANSLATION_RESOURCES)[number][]
): VerseTranslation[] {
  const byResourceId = new Map<number, string>();
  for (const item of raw ?? []) {
    if (typeof item.resourceId === "number" && typeof item.text === "string") {
      const cleaned = stripTranslationHtml(item.text);
      if (cleaned) byResourceId.set(item.resourceId, cleaned);
    }
  }
  const translations: VerseTranslation[] = [];
  for (const resource of resources) {
    const text = byResourceId.get(resource.resourceId);
    if (text) {
      translations.push({ language: resource.language, resourceId: resource.resourceId, name: resource.name, text });
    }
  }
  return translations;
}

/**
 * QF chapter info is a long HTML essay whose section labels ("Themes and purpose:", "Era:") are
 * bold, sometimes at the end of the paragraph before. The summary is the first paragraph once
 * the labels are removed.
 */
export function chapterInfoSummary(html: string): string | null {
  const withoutLabels = html.replace(/<strong\b[^>]*>[\s\S]*?<\/strong>/gi, "");
  const paragraph = parseTafsirHtml(withoutLabels).find((b) => b.kind === "paragraph");
  return paragraph?.text ?? null;
}

export function parseSurahMeta(raw: RawChapterResponse): SurahMeta | null {
  if (typeof raw.id !== "number" || raw.id < 1 || raw.id > SURAH_COUNT) return null;
  const place = raw.revelationPlace?.toLowerCase();
  return {
    chapter: raw.id,
    name: raw.nameSimple?.trim() || `Surah ${raw.id}`,
    arabicName: raw.nameArabic?.trim() || "",
    meaning: raw.translatedName?.name?.trim() || "",
    versesCount: surahLength(raw.id),
    revelationPlace: place === "makkah" ? "Makkan" : place === "madinah" ? "Madinan" : null,
  };
}

/** Whole surahs from QF, each fetched once per process. Failures are not kept. */
export function createSurahLoader(
  client: Pick<QuranApiClient, "listChapters" | "findChapterInfo" | "findChapterVerses">
) {
  let chapters: Promise<ReadonlyMap<number, SurahMeta>> | null = null;
  const texts = new Map<number, Promise<Omit<SurahText, "info">>>();
  const infos = new Map<number, SurahText["info"]>();

  /** The introduction is optional: a failure shows the surah without one and is asked again next time. */
  async function loadInfo(chapter: number): Promise<SurahText["info"]> {
    if (infos.has(chapter)) return infos.get(chapter) ?? null;
    try {
      const raw = await client.findChapterInfo(chapter);
      const summary = raw?.text ? chapterInfoSummary(raw.text) : null;
      const info = summary ? { summary, source: raw?.source?.trim() || "Quran Foundation" } : null;
      infos.set(chapter, info);
      return info;
    } catch {
      return null;
    }
  }

  function loadChapters(): Promise<ReadonlyMap<number, SurahMeta>> {
    chapters ??= client
      .listChapters()
      .then((raw) => {
        const byChapter = new Map<number, SurahMeta>();
        for (const item of raw) {
          const meta = parseSurahMeta(item);
          if (meta) byChapter.set(meta.chapter, meta);
        }
        return byChapter;
      })
      .catch((err) => {
        chapters = null;
        throw err;
      });
    return chapters;
  }

  async function fetchSurah(chapter: number): Promise<Omit<SurahText, "info">> {
    const [metas, rawVerses] = await Promise.all([
      loadChapters(),
      client.findChapterVerses(
        chapter,
        SURAH_TRANSLATIONS.map((r) => r.resourceId)
      ),
    ]);
    const meta = metas.get(chapter);
    if (!meta) throw new Error(`Quran Foundation API returned no chapter ${chapter}`);
    const verses: SurahVerse[] = [];
    for (const raw of rawVerses) {
      const verse = raw.verseKey ? Number(raw.verseKey.split(":")[1]) : NaN;
      const arabicUthmani = raw.textUthmani?.trim();
      if (!Number.isInteger(verse) || !arabicUthmani) continue;
      verses.push({ verse, arabicUthmani, translations: translationsFor(raw.translations, SURAH_TRANSLATIONS) });
    }
    if (verses.length !== meta.versesCount) {
      throw new Error(`Quran Foundation API returned ${verses.length} of ${meta.versesCount} verses for surah ${chapter}`);
    }
    return { meta, verses: verses.sort((a, b) => a.verse - b.verse) };
  }

  return {
    async surahList(): Promise<SurahMeta[]> {
      await io();
      return [...(await loadChapters()).values()].sort((a, b) => a.chapter - b.chapter);
    },
    async surahText(chapter: number): Promise<SurahText> {
      await io();
      let cached = texts.get(chapter);
      if (!cached) {
        cached = fetchSurah(chapter).catch((err) => {
          texts.delete(chapter);
          throw err;
        });
        texts.set(chapter, cached);
      }
      const [text, info] = await Promise.all([cached, loadInfo(chapter)]);
      return { ...text, info };
    },
  };
}

/**
 * QF returns a path relative to verses.quran.com for most reciters and a protocol-relative
 * mirror URL for others. The SDK's own audioUrl prefixes the mirror URL with verses.quran.com,
 * which 404s, so the absolute URL is built from `url` here.
 */
export function recitationAudioUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^[a-z]+:/i.test(trimmed)) return null;
  return `https://verses.quran.com/${trimmed.replace(/^\/+/, "")}`;
}

/** One QF call per reciter and surah, kept for the life of the process; failures are not kept. */
export function createRecitationLoader(
  client: Pick<QuranApiClient, "findChapterRecitations">
): (key: VerseKey) => Promise<VerseRecitation[]> {
  const byChapter = new Map<string, Promise<ReadonlyMap<string, string>>>();

  function chapterUrls(chapter: number, reciterId: number): Promise<ReadonlyMap<string, string>> {
    const cacheKey = `${reciterId}:${chapter}`;
    let cached = byChapter.get(cacheKey);
    if (!cached) {
      cached = client
        .findChapterRecitations(chapter, reciterId)
        .then((files) => {
          const urls = new Map<string, string>();
          for (const file of files) {
            const audioUrl = file.verseKey && file.url ? recitationAudioUrl(file.url) : null;
            if (file.verseKey && audioUrl) urls.set(file.verseKey, audioUrl);
          }
          return urls;
        })
        .catch((err) => {
          byChapter.delete(cacheKey);
          throw err;
        });
      byChapter.set(cacheKey, cached);
    }
    return cached;
  }

  return async function loadRecitations(key: VerseKey): Promise<VerseRecitation[]> {
    await io();
    const { chapter } = splitVerseKey(key);
    const loaded = await Promise.allSettled(RECITERS.map((r) => chapterUrls(chapter, r.id)));
    const recitations: VerseRecitation[] = [];
    loaded.forEach((result, i) => {
      const audioUrl = result.status === "fulfilled" ? result.value.get(key) : undefined;
      if (audioUrl) recitations.push({ reciterId: RECITERS[i].id, name: RECITERS[i].name, audioUrl });
    });
    return recitations;
  };
}

let defaultClient: QuranApiClient | null = null;

function getDefaultClient(): QuranApiClient {
  defaultClient ??= createSdkQuranClient(readQfConfig());
  return defaultClient;
}

let defaultLoader: ((key: VerseKey) => Promise<VerseContent>) | null = null;
let defaultRecitationLoader: ((key: VerseKey) => Promise<VerseRecitation[]>) | null = null;
let defaultSurahLoader: ReturnType<typeof createSurahLoader> | null = null;

/** All 114 surahs' names and lengths, from one QF call per process. */
export async function surahList(): Promise<SurahMeta[]> {
  defaultSurahLoader ??= createSurahLoader(getDefaultClient());
  await io();
  return withDeadline(defaultSurahLoader.surahList(), QF_PAGE_DEADLINE_MS, "Quran Foundation surah list");
}

/** One surah's verses with Hausa and English translations and a short introduction. */
export async function surahText(chapter: number): Promise<SurahText> {
  defaultSurahLoader ??= createSurahLoader(getDefaultClient());
  await io();
  return withDeadline(defaultSurahLoader.surahText(chapter), QF_PAGE_DEADLINE_MS, `Quran Foundation surah ${chapter}`);
}

/** Verse text, translations, words and tafsir never change, so each verse is asked of QF once per process. */
async function cachedVerseContent(key: VerseKey): Promise<VerseContent> {
  "use cache";
  cacheLife("max");
  defaultLoader ??= createVerseContentLoader(getDefaultClient());
  return defaultLoader(key);
}

export async function verseContent(key: VerseKey): Promise<VerseContent> {
  await io();
  return cachedVerseContent(key);
}

/**
 * The verse from the bundled corpus, for when QF cannot be reached: Arabic without diacritics, the
 * surah's common English name, and no translations, words or tafsir.
 */
export function offlineVerseContent(key: VerseKey): VerseContent {
  const { chapter, verse } = splitVerseKey(key);
  return {
    key,
    chapter,
    verse,
    surahName: SURAH_SPELLINGS[chapter - 1]?.[0] ?? `Surah ${chapter}`,
    surahArabicName: "",
    arabicUthmani: loadCorpus()[keyToOrdinal(key) - 1].text,
    translations: [],
    tafsir: null,
    words: [],
  };
}

/** The surah from the bundled corpus, for when QF cannot be reached: Arabic only, with no introduction. */
export function offlineSurahText(chapter: number): SurahText {
  const name = SURAH_SPELLINGS[chapter - 1]?.[0] ?? `Surah ${chapter}`;
  const versesCount = surahLength(chapter);
  const first = keyToOrdinal(`${chapter}:1` as VerseKey) - 1;
  return {
    meta: { chapter, name, arabicName: "", meaning: "", versesCount, revelationPlace: null },
    info: null,
    verses: loadCorpus()
      .slice(first, first + versesCount)
      .map((v, i) => ({ verse: i + 1, arabicUthmani: v.text, translations: [] })),
  };
}

/** The verse's audio from each of RECITERS that QF has it for; a reciter whose lookup fails is left out, and all are when QF is slow. */
export async function verseRecitations(key: VerseKey): Promise<VerseRecitation[]> {
  defaultRecitationLoader ??= createRecitationLoader(getDefaultClient());
  await io();
  return withDeadline(defaultRecitationLoader(key), QF_PAGE_DEADLINE_MS, `Quran Foundation recitations ${key}`).catch(
    () => []
  );
}
