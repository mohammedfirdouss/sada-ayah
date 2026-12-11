import { cacheLife } from "next/cache";
import type { VerseKey } from "@/domain/types";
import { classicalPassagesForVerse, formatPages } from "@/quran/qaf";
import styles from "./ClassicalPassages.module.css";

async function cachedPassages(key: VerseKey) {
  "use cache";
  const passages = await classicalPassagesForVerse(key);
  // A failed lookup is retried soon; a found one barely changes.
  if (passages === null) cacheLife("minutes");
  else cacheLife("weeks");
  return passages;
}

/** Classical commentary from Qaf, kept apart from the local scholars' glosses. Renders nothing when Qaf is unavailable. */
export async function ClassicalPassages({ verseKey }: { verseKey: VerseKey }) {
  const passages = await cachedPassages(verseKey);
  if (!passages || passages.length === 0) return null;

  return (
    <section className={styles.panel} aria-labelledby="classical-heading">
      <div className={styles.head}>
        <span className="rub">Kutub al-turāth</span>
        <h2 id="classical-heading">From the classical books, via Qaf</h2>
        <p>
          Excerpts from classical Arabic commentaries that quote this verse, as printed. They are not the words of the
          local scholars in the margin, and each is one scholar&apos;s reading.
        </p>
      </div>
      <ol className={styles.list}>
        {passages.map((p) => {
          const pages = formatPages(p.pages);
          return (
            <li key={p.id} className={styles.passage}>
              <blockquote className={styles.text} lang="ar" dir="rtl" cite={p.url}>
                {p.excerpt}
              </blockquote>
              <p className={styles.source}>
                {p.book.titleArabic && (
                  <span className={styles.bookAr} lang="ar" dir="rtl">
                    {p.book.titleArabic}
                  </span>
                )}
                <cite>{p.book.title}</cite>
                {" · "}
                {p.author.name}
                {pages && ` · ${pages}`}
                {" · "}
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  Read on Qaf<span className="visually-hidden"> (opens in a new tab)</span> ↗
                </a>
              </p>
            </li>
          );
        })}
      </ol>
      <p className={styles.credit}>
        Passages from the{" "}
        <a href="https://qaf.ai" target="_blank" rel="noopener noreferrer">
          Qaf
        </a>{" "}
        library, shortened where marked “…”.
      </p>
    </section>
  );
}
