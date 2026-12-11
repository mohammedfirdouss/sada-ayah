"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { LANGUAGE_COOKIE, LANGUAGE_LABELS, LANGUAGES, pickLanguage } from "@/domain/localized";
import type { Language } from "@/domain/types";
import { COPY } from "./copy";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function savedLanguage(): string | undefined {
  const prefix = `${LANGUAGE_COOKIE}=`;
  return document.cookie
    .split("; ")
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

/**
 * The reader's language, or null while prerendering: the static shell cannot know it.
 * Server components use preferredLanguage(), which applies the same rule to the request.
 */
export function useLanguage(): Language | null {
  return useSyncExternalStore(
    subscribe,
    () => pickLanguage(savedLanguage(), navigator.languages),
    () => null
  );
}

/** Saves the choice for a year and re-renders server components that read it. */
export function useSetLanguage(): (lang: Language) => void {
  const router = useRouter();
  return (lang) => {
    document.cookie = `${LANGUAGE_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
    for (const listener of listeners) listener();
    router.refresh();
  };
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

/**
 * The header outlives client navigation, so an open list would cover the next page. Close it on a tap
 * or focus anywhere else (a tab-bar tap included) and on Escape.
 */
function useCloseWhenLeft() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const details = ref.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        details.open = false;
        details.querySelector("summary")?.focus();
        return;
      }
      if (event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return ref;
}

export function LanguageSwitcher() {
  const current = useLanguage();
  const setLanguage = useSetLanguage();
  const ref = useCloseWhenLeft();

  return (
    <details className="lang-switch" ref={ref}>
      <summary aria-label={`${COPY.language.button}: ${current ? LANGUAGE_LABELS[current] : "not chosen"}`}>
        <GlobeIcon />
        <span>{current ? LANGUAGE_LABELS[current] : COPY.language.button}</span>
      </summary>
      <div className="lang-list" role="group" aria-label={COPY.language.choose}>
        <span className="rub">{COPY.language.choose}</span>
        {LANGUAGES.map((lang) => (
          <button
            key={lang}
            type="button"
            lang={lang}
            aria-pressed={current === lang}
            onClick={() => {
              if (ref.current) ref.current.open = false;
              setLanguage(lang);
            }}
          >
            {LANGUAGE_LABELS[lang]}
          </button>
        ))}
      </div>
    </details>
  );
}
