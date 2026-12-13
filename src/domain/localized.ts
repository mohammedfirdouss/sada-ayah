import type { Language, Localized, ReaderLanguage } from "./types";

/** Lecture and summary languages. */
export const LANGUAGES = ["ha", "yo", "en", "ig"] as const satisfies readonly Language[];

/** The language switcher's choices. Igbo is a lecture language only: there is no Igbo translation to show. */
export const READER_LANGUAGES = ["ha", "yo", "en"] as const satisfies readonly ReaderLanguage[];

export const LANGUAGE_LABELS: Readonly<Record<Language, string>> = {
  ha: "Hausa",
  yo: "Yorùbá",
  en: "English",
  ig: "Igbo",
};

export const MAX_SUMMARY_CHARS = 4000;

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

export function isReaderLanguage(value: unknown): value is ReaderLanguage {
  return typeof value === "string" && (READER_LANGUAGES as readonly string[]).includes(value);
}

/** The summary a moderator must write. We have no checked Igbo text, so an Igbo lecture is summarised in English. */
export function requiredSummaryLanguage(lecture: Language): Language {
  return lecture === "ig" ? "en" : lecture;
}

export type LocalizedError = "empty" | "too_long";

/** Trims each language and drops empty ones. An approval must say something in at least one language. */
export function parseLocalized(
  input: Partial<Record<Language, unknown>>
): { ok: true; value: Localized } | { ok: false; error: LocalizedError } {
  const out: { [L in Language]?: string } = {};
  for (const lang of LANGUAGES) {
    const raw = input[lang];
    const text = typeof raw === "string" ? raw.trim() : "";
    if (text.length > MAX_SUMMARY_CHARS) return { ok: false, error: "too_long" };
    if (text) out[lang] = text;
  }
  if (Object.keys(out).length === 0) return { ok: false, error: "empty" };
  return { ok: true, value: out };
}

export function sameLocalized(a: Localized, b: Localized): boolean {
  return LANGUAGES.every((lang) => (a[lang] ?? "") === (b[lang] ?? ""));
}

/** The given language first (a lecture's own, or the reader's choice), then the rest in LANGUAGES order. */
export function languagesFor(first: Language): readonly Language[] {
  return [first, ...LANGUAGES.filter((lang) => lang !== first)];
}

/** The reader's language choice, stored by the language switcher and read on server and client alike. */
export const LANGUAGE_COOKIE = "lang";

/**
 * A saved choice wins. Without one, the first device language we have text in ("ha-NG" counts as "ha"),
 * else English, the language of the site's own labels.
 */
export function pickLanguage(saved: string | undefined, deviceLanguages: readonly string[]): ReaderLanguage {
  if (isReaderLanguage(saved)) return saved;
  for (const tag of deviceLanguages) {
    const base = tag.trim().toLowerCase().split("-")[0];
    if (isReaderLanguage(base)) return base;
  }
  return "en";
}

/** "ha-NG,ha;q=0.9,en;q=0.8" → ["ha-NG", "ha", "en"]. Browsers already send it in preference order. */
export function parseAcceptLanguage(header: string | null): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.split(";")[0].trim())
    .filter(Boolean);
}
