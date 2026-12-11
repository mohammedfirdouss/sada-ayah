"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import styles from "./topics.module.css";

export type TopicRow = {
  readonly slug: string;
  readonly label: string;
  readonly verses: number;
  readonly explained: number;
};

/** "Ramaḍân" and "ramadan" match: accents and case are dropped on both sides. */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

export function TopicSearch({ topics }: { readonly topics: readonly TopicRow[] }) {
  const [query, setQuery] = useState("");
  const needle = fold(useDeferredValue(query).trim());
  const shown = needle ? topics.filter((t) => fold(t.label).includes(needle)) : topics;

  return (
    <>
      <div className={styles.search}>
        <label className="field-label" htmlFor="topic-search">
          Search topics
        </label>
        <input
          id="topic-search"
          className="input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="fasting, patience, Musa…"
          autoComplete="off"
        />
        <p className={styles.searchCount} aria-live="polite">
          {shown.length === topics.length
            ? `${topics.length} topics, those with local explanations first`
            : `${shown.length} of ${topics.length} topics`}
        </p>
      </div>
      {shown.length === 0 ? (
        <p className="empty-state">No topic matches “{query.trim()}”.</p>
      ) : (
        <ol className="index">
          {shown.map((t) => (
            <li key={t.slug}>
              <Link href={`/topics/${t.slug}`}>
                <span className="t">{t.label}</span>
                <span className="dots" aria-hidden="true" />
                <span className="c">
                  {t.verses} {t.verses === 1 ? "verse" : "verses"}
                  {t.explained > 0 && <b className={styles.explainedCount}> · {t.explained} explained</b>}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
