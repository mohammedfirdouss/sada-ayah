import { createServerClient } from "@quranjs/api/server";
import { io } from "next/cache";
import type { VerseKey } from "../domain/types";
import { splitVerseKey } from "../domain/verses";

export const TRANSLATION_RESOURCES = [
  { language: "ha", resourceId: 115, name: "Abubakar Mahmood Jummi (Hausa)" },
  { language: "en", resourceId: 20, name: "Saheeh International (English)" },
  { language: "yo", resourceId: 125, name: "Shaykh Abu Rahimah Mikael Aykyuni (Yoruba)" },
] as const;

export const TAFSIR_RESOURCE = {
  resourceId: 169,
  name: "Ibn Kathir (Abridged)",
} as const;

export const PRELIVE_URLS = {
  authBaseUrl: "https://prelive-oauth2.quran.foundation",
  contentBaseUrl: "https://apis-prelive.quran.foundation/content",
} as const;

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

export type VerseContent = {
  readonly key: VerseKey;
  readonly chapter: number;
  readonly verse: number;
  readonly surahName: string;
  readonly surahArabicName: string;
  readonly arabicUthmani: string;
  readonly translations: readonly VerseTranslation[];
  readonly tafsir: VerseTafsir | null;
};

type RawVerseResponse = {
  readonly verseKey?: string;
  readonly textUthmani?: string;
  readonly textQpcHafs?: string;
  readonly translations?: ReadonlyArray<{
    readonly resourceId?: number;
    readonly text?: string;
  }>;
  readonly tafsirs?: ReadonlyArray<{
    readonly resourceId?: number;
    readonly text?: string;
  }>;
};

type RawChapterResponse = {
  readonly nameSimple?: string;
  readonly nameArabic?: string;
};

export interface QuranApiClient {
  findVerseByKey(
    key: VerseKey,
    options: {
      readonly translationIds: readonly number[];
      readonly tafsirIds: readonly number[];
    }
  ): Promise<RawVerseResponse>;
  findChapterById(chapter: number): Promise<RawChapterResponse>;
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

export function createSdkQuranClient(config: QfConfig): QuranApiClient {
  const sdk = createServerClient({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    contentScopeMode: "granular",
    ...(config.env === "prelive" ? { services: PRELIVE_URLS } : {}),
  });

  return {
    async findVerseByKey(key, options) {
      return sdk.verses.findByKey(key as Parameters<typeof sdk.verses.findByKey>[0], {
        fields: { textUthmani: true, textQpcHafs: true },
        translations: [...options.translationIds],
        tafsirs: [...options.tafsirIds],
      });
    },
    async findChapterById(chapter) {
      return sdk.chapters.findById(
        chapter as Parameters<typeof sdk.chapters.findById>[0]
      );
    },
  };
}

export function createVerseContentLoader(
  client: QuranApiClient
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

    const byResourceId = new Map<number, string>();
    for (const item of rawVerse.translations ?? []) {
      if (typeof item.resourceId === "number" && typeof item.text === "string") {
        const cleaned = stripTranslationHtml(item.text);
        if (cleaned) {
          byResourceId.set(item.resourceId, cleaned);
        }
      }
    }

    const translations: VerseTranslation[] = [];
    for (const resource of TRANSLATION_RESOURCES) {
      const text = byResourceId.get(resource.resourceId);
      if (text) {
        translations.push({
          language: resource.language,
          resourceId: resource.resourceId,
          name: resource.name,
          text,
        });
      }
    }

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
    };
  };
}

let defaultLoader: ((key: VerseKey) => Promise<VerseContent>) | null = null;

function getDefaultLoader(): (key: VerseKey) => Promise<VerseContent> {
  if (!defaultLoader) {
    const config = readQfConfig();
    defaultLoader = createVerseContentLoader(createSdkQuranClient(config));
  }
  return defaultLoader;
}

export async function verseContent(key: VerseKey): Promise<VerseContent> {
  return getDefaultLoader()(key);
}
