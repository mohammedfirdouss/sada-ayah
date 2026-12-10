import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { keyToOrdinal, parseVerseKey, surahLength } from "@/domain/verses";
import { verseContent } from "@/quran/content";
import { publishedForVerse } from "@/store";
import { SectionCard } from "@/app/_components/SectionCard";

type VerseRouteProps = {
  params: Promise<{ chapter: string; verse: string }>;
};

async function VerseDetail({ params }: VerseRouteProps) {
  const { chapter: rawChapter, verse: rawVerse } = await params;
  const key = parseVerseKey(`${rawChapter}:${rawVerse}`);
  if (!key) {
    notFound();
  }

  const ordinal = keyToOrdinal(key);
  const [content, sections] = await Promise.all([
    verseContent(key),
    publishedForVerse(ordinal),
  ]);

  const maxVerse = surahLength(content.chapter);
  const prevVerse = content.verse > 1 ? content.verse - 1 : null;
  const nextVerse = content.verse < maxVerse ? content.verse + 1 : null;

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span>
          {content.surahName} {content.key}
        </span>
      </nav>

      <section className="arabic-card" aria-labelledby="verse-heading">
        <div className="surah-header">
          <h1 id="verse-heading" className="surah-title">
            {content.surahName} · {content.key}
          </h1>
          {content.surahArabicName && (
            <span className="surah-arabic" dir="rtl" lang="ar">
              {content.surahArabicName}
            </span>
          )}
        </div>
        <p className="arabic-text" dir="rtl" lang="ar">
          {content.arabicUthmani}
        </p>
      </section>

      <nav className="verse-nav" aria-label="Adjacent verses">
        {prevVerse ? (
          <Link href={`/verse/${content.chapter}/${prevVerse}`}>
            ← {content.chapter}:{prevVerse}
          </Link>
        ) : (
          <span />
        )}
        {nextVerse ? (
          <Link href={`/verse/${content.chapter}/${nextVerse}`}>
            {content.chapter}:{nextVerse} →
          </Link>
        ) : (
          <span />
        )}
      </nav>

      <section className="section-block" aria-labelledby="translations-heading">
        <h2 id="translations-heading" className="section-heading">
          Translations
        </h2>
        <div className="card">
          {content.translations.map((tr) => (
            <div key={tr.resourceId} className="translation-item">
              <span className="translation-label">{tr.name}</span>
              <p className="translation-text" lang={tr.language}>
                {tr.text}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="section-block" aria-labelledby="explanations-heading">
        <h2 id="explanations-heading" className="section-heading">
          Approved lecture explanations ({sections.length})
        </h2>
        {sections.length === 0 ? (
          <p className="empty-state">
            No approved lecture explanations cover {content.key} yet.
          </p>
        ) : (
          <div className="card-list">
            {sections.map((section) => (
              <SectionCard
                key={`${section.lectureId}-${section.sectionId}`}
                section={section}
                showLectureLink
              />
            ))}
          </div>
        )}
      </section>

      {content.tafsir && (
        <section className="section-block" aria-labelledby="tafsir-heading">
          <h2 id="tafsir-heading" className="section-heading">
            Classical tafsir
          </h2>
          <details className="tafsir-details">
            <summary>{content.tafsir.name}</summary>
            <div className="tafsir-body">
              {content.tafsir.blocks.map((block, idx) =>
                block.kind === "heading" ? (
                  <h3 key={idx}>{block.text}</h3>
                ) : (
                  <p key={idx}>{block.text}</p>
                )
              )}
            </div>
          </details>
        </section>
      )}
    </>
  );
}

export default function VersePage({ params }: VerseRouteProps) {
  return (
    <Suspense fallback={<p className="loading-note">Loading verse…</p>}>
      <VerseDetail params={params} />
    </Suspense>
  );
}
