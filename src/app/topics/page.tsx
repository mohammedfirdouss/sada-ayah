import type { Metadata } from "next";
import { Suspense } from "react";
import { allTopics, topicLabel } from "@/domain/topics";
import { loadExplanations } from "./explained";
import { QulCredit } from "./QulCredit";
import { TopicSearch, type TopicRow } from "./TopicSearch";
import styles from "./topics.module.css";

export const metadata: Metadata = { title: "Topics · Sada Ayah" };

async function TopicList() {
  const explained = await loadExplanations();
  const rows: TopicRow[] = allTopics().map((topic) => ({
    slug: topic.slug,
    label: topicLabel(topic),
    verses: topic.verses.length,
    explained: topic.verses.filter((v) => explained.has(v)).length,
  }));
  rows.sort((a, b) => b.explained - a.explained || b.verses - a.verses || a.label.localeCompare(b.label));
  return <TopicSearch topics={rows} />;
}

export default function TopicsPage() {
  return (
    <div className="wide">
      <section className="sec" aria-labelledby="topics-heading">
        <div className="sec-head">
          <span className="rub">Mawḍūʿāt · by topic</span>
          <h1 id="topics-heading" className={styles.title}>
            Browse the Quran by topic
          </h1>
          <p className={styles.lead}>
            Every topic lists the verses that mention it. Verses a local scholar has explained, and a moderator
            approved, come first on each topic page.
          </p>
          <QulCredit />
        </div>
        <Suspense fallback={<p className="loading-note">Loading topics…</p>}>
          <TopicList />
        </Suspense>
      </section>
    </div>
  );
}
