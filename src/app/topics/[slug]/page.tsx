import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { topicBySlug, topicLabel } from "@/domain/topics";
import type { VerseKey } from "@/domain/types";
import { splitVerseKey } from "@/domain/verses";
import { loadExplanations } from "../explained";
import { QulCredit } from "../QulCredit";
import styles from "../topics.module.css";

type TopicRouteProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: TopicRouteProps): Promise<Metadata> {
  const topic = topicBySlug((await params).slug);
  return { title: topic ? `${topicLabel(topic)} · Topics · Sada Ayah` : "Topic · Sada Ayah" };
}

function verseHref(key: VerseKey): string {
  const { chapter, verse } = splitVerseKey(key);
  return `/verse/${chapter}/${verse}`;
}

function bySurah(verses: readonly VerseKey[]): Array<[number, VerseKey[]]> {
  const groups = new Map<number, VerseKey[]>();
  for (const key of verses) {
    const { chapter } = splitVerseKey(key);
    groups.set(chapter, [...(groups.get(chapter) ?? []), key]);
  }
  return [...groups];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function TopicDetail({ params }: TopicRouteProps) {
  const { slug } = await params;
  const topic = topicBySlug(slug);
  if (!topic) {
    notFound();
  }

  const explained = await loadExplanations();
  const local = topic.verses.filter((v) => explained.has(v));

  return (
    <div className="wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/topics">← All topics</Link>
      </nav>

      <section className={styles.topicHead} aria-labelledby="topic-heading">
        <span className="rub">{topic.parent ? `${topic.parent} ›` : "Topic"}</span>
        <h1 id="topic-heading" className={styles.title}>
          {topic.name}
        </h1>
        {topic.description && <p className={styles.lead}>{topic.description}</p>}
        <p className={styles.meta}>
          {plural(topic.verses.length, "verse", "verses")} · {local.length} explained by local scholars
        </p>
        <QulCredit />
      </section>

      <section className={`leaf ${styles.local}`} aria-labelledby="local-heading">
        <h2 id="local-heading" className="rub">
          Explained by local scholars
        </h2>
        {local.length === 0 ? (
          <p className={styles.none}>
            No verse on this topic has a moderator-approved explanation yet. Every verse below links to its page.
          </p>
        ) : (
          <ul className={styles.localList}>
            {local.map((key) => {
              const { speakers, clips } = explained.get(key)!;
              return (
                <li key={key}>
                  <Link className="vref" href={verseHref(key)}>
                    {key}
                  </Link>
                  <span className="byline">
                    <b>{speakers.join(", ")}</b>
                    <span>{plural(clips, "explanation", "explanations")}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={styles.all} aria-labelledby="all-heading">
        <h2 id="all-heading">All verses, by surah</h2>
        {bySurah(topic.verses).map(([chapter, verses]) => (
          <div key={chapter} className={styles.surah}>
            <h3>Surah {chapter}</h3>
            <div>
              {verses.map((key) => (
                <Link
                  key={key}
                  className={explained.has(key) ? `vref ${styles.hasLocal}` : "vref"}
                  href={verseHref(key)}
                  aria-label={explained.has(key) ? `${key}, explained by a local scholar` : undefined}
                >
                  {key}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

export default function TopicPage({ params }: TopicRouteProps) {
  return (
    <Suspense fallback={<p className="loading-note">Loading topic…</p>}>
      <TopicDetail params={params} />
    </Suspense>
  );
}
