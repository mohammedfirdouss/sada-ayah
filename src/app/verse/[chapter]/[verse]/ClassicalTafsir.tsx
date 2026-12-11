import { cacheLife } from "next/cache";
import { Disclosure } from "@/app/_components/Disclosure";
import { COPY } from "@/app/_components/copy";
import type { VerseKey } from "@/domain/types";
import type { TafsirBlock, VerseTafsir } from "@/quran/content";
import { classicalPassagesForVerse, formatPages, type ClassicalPassage } from "@/quran/qaf";
import styles from "./ClassicalTafsir.module.css";

async function cachedPassages(key: VerseKey) {
  "use cache";
  const passages = await classicalPassagesForVerse(key);
  // A failed lookup is retried soon; a found one barely changes.
  if (passages === null) cacheLife("minutes");
  else cacheLife("weeks");
  return passages;
}

/** Ibn Kathir runs to many pages on some verses; the opening is enough to decide whether to read on. */
const BLOCKS_FIRST = 3;

function renderBlock(block: TafsirBlock, idx: number) {
  return block.kind === "heading" ? <h4 key={idx}>{block.text}</h4> : <p key={idx}>{block.text}</p>;
}

function Passages({ passages }: { readonly passages: readonly ClassicalPassage[] }) {
  return (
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
  );
}

/**
 * The classical books, kept apart from the local scholars and folded last: Ibn Kathir in English from
 * Quran Foundation, then the original Arabic of several books via Qaf. Renders nothing when neither has text.
 */
export async function ClassicalTafsir({ verseKey, tafsir }: { verseKey: VerseKey; tafsir: VerseTafsir | null }) {
  const passages = (await cachedPassages(verseKey)) ?? [];
  if (!tafsir && passages.length === 0) return null;

  return (
    <Disclosure
      id="classical-tafsir"
      level={2}
      title={COPY.verse.classicalTafsir}
      meta={tafsir && passages.length > 0 ? "Ibn Kathir and more" : (tafsir?.name ?? "Arabic, via Qaf")}
    >
      <p className={styles.note}>
        One classical scholar&apos;s reading each. They are not the words of the local scholars above.
      </p>
      {tafsir && (
        <section className={styles.part} aria-labelledby="ibn-kathir-heading">
          <h3 id="ibn-kathir-heading" className="rub">
            {COPY.verse.ibnKathirEnglish}
          </h3>
          <div className={styles.english}>
            {tafsir.blocks.slice(0, BLOCKS_FIRST).map(renderBlock)}
            {tafsir.blocks.length > BLOCKS_FIRST && (
              <details className={`also-in ${styles.english}`}>
                <summary>Read the rest</summary>
                {tafsir.blocks.slice(BLOCKS_FIRST).map(renderBlock)}
              </details>
            )}
          </div>
          <p className={styles.source}>
            <cite>{tafsir.name}</cite> · Quran Foundation
          </p>
        </section>
      )}
      {passages.length > 0 && (
        <section className={styles.part} aria-labelledby="qaf-heading">
          <h3 id="qaf-heading" className="rub">
            {COPY.verse.originalArabic}
          </h3>
          <Passages passages={passages} />
          <p className={styles.source}>
            Passages from the{" "}
            <a href="https://qaf.ai" target="_blank" rel="noopener noreferrer">
              Qaf
            </a>{" "}
            library, shortened where marked “…”.
          </p>
        </section>
      )}
    </Disclosure>
  );
}
