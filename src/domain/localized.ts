import type { Language, Localized } from "./types";

export const LANGUAGES = ["ha", "yo", "en"] as const satisfies readonly Language[];

export const LANGUAGE_LABELS: Readonly<Record<Language, string>> = {
  ha: "Hausa",
  yo: "Yoruba",
  en: "English",
};

export const MAX_SUMMARY_CHARS = 4000;

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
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

/** The lecture's own language first, then the rest in LANGUAGES order. */
export function languagesFor(lectureLanguage: Language): readonly Language[] {
  return [lectureLanguage, ...LANGUAGES.filter((lang) => lang !== lectureLanguage)];
}
