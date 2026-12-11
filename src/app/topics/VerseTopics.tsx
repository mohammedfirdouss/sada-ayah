import Link from "next/link";
import { Disclosure } from "@/app/_components/Disclosure";
import { COPY } from "@/app/_components/copy";
import { rankVerseTopics, themeForVerse, topicLabel, topicsForVerse, type Topic } from "@/domain/topics";
import type { VerseKey } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { loadExplanations } from "./explained";
import { QulCredit } from "./QulCredit";
import styles from "./topics.module.css";

const SHOWN_FIRST = 3;

function Chips({ topics }: { readonly topics: readonly Topic[] }) {
  return (
    <ul className={styles.chips}>
      {topics.map((topic) => (
        <li key={topic.slug}>
          <Link className="chip" href={`/topics/${topic.slug}`}>
            {topicLabel(topic)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Folded on the verse page: QUL's tags are a starting point to browse, not part of the verse's meaning. */
export async function VerseTopics({ verse }: { readonly verse: VerseKey }) {
  const raw = topicsForVerse(verse);
  const theme = themeForVerse(verse);
  if (raw.length === 0 && !theme) return null;
  const explained = await loadExplanations();
  const topics = rankVerseTopics(raw, (key) => explained.has(key));
  const first = topics.slice(0, SHOWN_FIRST);
  const more = topics.slice(SHOWN_FIRST);

  return (
    <Disclosure
      id="topics"
      level={2}
      title={COPY.verse.topics}
      meta={topics.length > 0 ? `${topics.length} ${topics.length === 1 ? "topic" : "topics"}` : "Passage theme"}
    >
      <div className={styles.verseTopics}>
        {first.length > 0 && <Chips topics={first} />}
        {more.length > 0 && (
          <details className="also-in">
            <summary>More topics ({more.length})</summary>
            <Chips topics={more} />
          </details>
        )}
        {theme && (
          <p className={styles.theme}>
            <span className="rub">Passage theme · {formatVerseRange(theme.verses)}</span>
            <span className={styles.themeText}>{theme.theme}</span>
          </p>
        )}
        <QulCredit />
      </div>
    </Disclosure>
  );
}
