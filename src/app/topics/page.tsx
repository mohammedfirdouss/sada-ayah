import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { allTopics, topicLabel } from "@/domain/topics";
import { loadExplanations } from "./explained";
import { QulCredit } from "./QulCredit";
import styles from "./topics.module.css";

export const metadata: Metadata = { title: "Topics · Sada Ayah" };

type TopicsRouteProps = { searchParams: Promise<{ q?: string | string[]; all?: string | string[] }> };

type TopicRow = { readonly slug: string; readonly label: string; readonly verses: number; readonly explained: number };

const MAX_MATCHES = 60;

/** "Ramaḍân" and "ramadan" match: accents and case are dropped on both sides. */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * QUL has over two thousand topics. A reader first sees only those a local scholar has explained, and
 * searches the rest on the server, so a phone never downloads the whole list unless asked to.
 */
async function TopicList({ searchParams }: TopicsRouteProps) {
  const params = await searchParams;
  const query = first(params.q).trim().slice(0, 100);
  const showAll = first(params.all) === "1";
  const explained = await loadExplanations();
  const rows: TopicRow[] = allTopics().map((topic) => ({
    slug: topic.slug,
    label: topicLabel(topic),
    verses: topic.verses.length,
    explained: topic.verses.filter((v) => explained.has(v)).length,
  }));
  rows.sort((a, b) => b.explained - a.explained || b.verses - a.verses || a.label.localeCompare(b.label));

  const withExplanations = rows.filter((t) => t.explained > 0);
  const needle = fold(query);
  const matches = needle ? rows.filter((t) => fold(t.label).includes(needle)) : [];
  const shown = needle ? matches.slice(0, MAX_MATCHES) : showAll || withExplanations.length === 0 ? rows : withExplanations;

  const summary = needle
    ? matches.length > MAX_MATCHES
      ? `First ${MAX_MATCHES} of ${matches.length} topics matching “${query}”`
      : `${plural(matches.length, "topic", "topics")} matching “${query}”`
    : showAll || withExplanations.length === 0
      ? `All ${rows.length} topics, those with local explanations first`
      : `${plural(withExplanations.length, "topic", "topics")} with local explanations`;

  return (
    <>
      <form className={styles.search} action="/topics" role="search">
        <label className="field-label" htmlFor="topic-search">
          Search all topics
        </label>
        <div className="button-row">
          <input
            id="topic-search"
            name="q"
            className="input"
            type="search"
            defaultValue={query}
            placeholder="fasting, patience, Musa…"
            autoComplete="off"
          />
          <button type="submit" className="button">
            Search
          </button>
        </div>
        <p className={styles.searchCount} aria-live="polite">
          {summary}
        </p>
      </form>
      {shown.length === 0 ? (
        <p className="empty-state">No topic matches “{query}”. Try a shorter word.</p>
      ) : (
        <ol className="index">
          {shown.map((t) => (
            <li key={t.slug}>
              <Link href={`/topics/${t.slug}`}>
                <span className="t">{t.label}</span>
                <span className="dots" aria-hidden="true" />
                <span className="c">
                  {plural(t.verses, "verse", "verses")}
                  {t.explained > 0 && <b className={styles.explainedCount}> · {t.explained} explained</b>}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      {!needle && !showAll && withExplanations.length > 0 && (
        <p className={styles.searchCount}>
          <Link href="/topics?all=1">Show all {rows.length} topics</Link>
        </p>
      )}
    </>
  );
}

export default function TopicsPage({ searchParams }: TopicsRouteProps) {
  return (
    <div className="wide">
      <section className="sec" aria-labelledby="topics-heading">
        <div className="sec-head">
          <span className="rub">Mawḍūʿāt · by topic</span>
          <h1 id="topics-heading" className={styles.title}>
            Browse the Quran by topic
          </h1>
          <p className={styles.lead}>
            Each topic lists the verses about it. Verses a local scholar has explained come first.
          </p>
          <QulCredit />
        </div>
        <Suspense fallback={<p className="loading-note">Loading topics…</p>}>
          <TopicList searchParams={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}
