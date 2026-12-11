"use client";

import { useActionState } from "react";
import { MAX_QUESTION_CHARS } from "@/ask/question";
import { useLanguage } from "@/app/_components/LanguageSwitcher";
import { SectionCard } from "@/app/_components/SectionCard";
import { ask, type AskState } from "./actions";

export function AskForm({ id }: { readonly id: string }) {
  const lang = useLanguage() ?? undefined;
  const [state, action, pending] = useActionState<AskState, FormData>(ask, { kind: "idle" });
  const question = state.kind === "idle" ? "" : state.question;
  const inputId = `${id}-question`;
  const errorId = `${id}-error`;
  const error = state.kind === "error" && !pending ? state.message : null;

  return (
    <div className="ask">
      <form action={action} className="form ask-form">
        <div className="field">
          <label htmlFor={inputId} className="field-label">
            Your question
          </label>
          <textarea
            key={question}
            id={inputId}
            name="question"
            className="input"
            rows={2}
            required
            maxLength={MAX_QUESTION_CHARS}
            defaultValue={question}
            placeholder="What did our scholars say about fasting? · Me malamai suka ce game da azumi?"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <p className="field-hint">In Hausa, Yoruba or English. Answers come only from moderator-approved explanations.</p>
        </div>
        <div className="button-row">
          <button type="submit" className="button" disabled={pending}>
            {pending ? "Reading the approved explanations…" : "Ask"}
          </button>
        </div>
      </form>

      <div className="ask-live" aria-live="polite">
        {error && (
          <p id={errorId} className="notice notice-error" role="alert">
            {error}
          </p>
        )}
        {state.kind === "answered" && !pending && (
          <section className="ask-answer" aria-label="Answer">
            <p className="rub">AI summary of approved explanations. Listen to the scholar.</p>
            <p className="ask-text" lang={state.language}>
              {state.answer}
            </p>
            {state.citations.length > 0 && (
              <div className="ask-cites">
                <h3>{state.covered ? "From the scholars" : "Related explanations"}</h3>
                {state.citations.map((section, i) => (
                  <SectionCard key={section.sectionId} section={section} n={i + 1} lang={lang} showVerseLinks />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
