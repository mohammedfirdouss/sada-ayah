import Link from "next/link";
import { themeForVerse, topicLabel, topicsForVerse } from "@/domain/topics";
import type { VerseKey } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { QulCredit } from "./QulCredit";
import styles from "./topics.module.css";

export function VerseTopics({ verse }: { readonly verse: VerseKey }) {
  const topics = topicsForVerse(verse);
  const theme = themeForVerse(verse);
  if (topics.length === 0 && !theme) return null;

  return (
    <section className={styles.verseTopics} aria-label="Topics and passage theme">
      {theme && (
        <p className={styles.theme}>
          <span className="rub">Passage theme · {formatVerseRange(theme.verses)}</span>
          <span className={styles.themeText}>{theme.theme}</span>
        </p>
      )}
      {topics.length > 0 && (
        <>
          <h2 className="rub">
            Topics in this verse
          </h2>
          <ul className={styles.chips}>
            {topics.map((topic) => (
              <li key={topic.slug}>
                <Link className="chip" href={`/topics/${topic.slug}`}>
                  {topicLabel(topic)}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <QulCredit />
    </section>
  );
}
