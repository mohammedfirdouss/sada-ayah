"use client";

import { useState } from "react";
import { LANGUAGE_LABELS } from "@/domain/localized";
import type { Language } from "@/domain/types";
import type { VerseTranslation } from "@/quran/content";
import { useSetLanguage } from "@/app/_components/LanguageSwitcher";

/** "Abubakar Mahmood Jummi (Hausa)" → "Abubakar Mahmood Jummi": the language is already the tab. */
function translator(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "");
}

/**
 * One translation at a time, in the reader's language, with the others one tap away. A tap also saves
 * the choice, so the explanations below and every later page follow it.
 */
export function TranslationTabs({
  translations,
  initial,
}: {
  readonly translations: readonly VerseTranslation[];
  readonly initial: Language;
}) {
  const [shown, setShown] = useState<Language>(
    translations.some((t) => t.language === initial) ? initial : translations[0].language
  );
  const setLanguage = useSetLanguage();
  const current = translations.find((t) => t.language === shown) ?? translations[0];

  return (
    <div className="translation">
      {translations.length > 1 && (
        <div className="lang-tabs" role="group" aria-label="Translation language">
          {translations.map((t) => (
            <button
              key={t.resourceId}
              type="button"
              lang={t.language}
              aria-pressed={t.language === shown}
              onClick={() => {
                setShown(t.language);
                setLanguage(t.language);
              }}
            >
              {LANGUAGE_LABELS[t.language]}
            </button>
          ))}
        </div>
      )}
      <p className="translation-text" lang={current.language}>
        {current.text}
      </p>
      <cite>{translator(current.name)} · Quran Foundation</cite>
    </div>
  );
}
