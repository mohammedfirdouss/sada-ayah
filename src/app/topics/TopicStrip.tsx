import Link from "next/link";
import { ramadanTopics } from "@/domain/topics";
import { QulCredit } from "./QulCredit";
import styles from "./topics.module.css";

/** Six is a row or two on a phone; the rest are one tap away on /topics. */
const STRIP_TOPICS = 6;

export function TopicStrip() {
  return (
    <nav className={styles.strip} aria-labelledby="topic-strip-heading">
      <span className="rub" id="topic-strip-heading">
        Browse by topic · for Ramadan
      </span>
      <ul className={styles.chips}>
        {ramadanTopics().slice(0, STRIP_TOPICS).map((topic) => (
          <li key={topic.slug}>
            <Link className="chip" href={`/topics/${topic.slug}`}>
              {topic.name}
              <span className={styles.count}>{topic.verses.length}</span>
            </Link>
          </li>
        ))}
        <li>
          <Link className={`chip ${styles.allChip}`} href="/topics">
            All topics →
          </Link>
        </li>
      </ul>
      <QulCredit />
    </nav>
  );
}
