import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { keyToOrdinal, parseVerseKey, surahLength } from "@/domain/verses";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { verseContent, verseRecitations } from "@/quran/content";
import { publishedForVerse } from "@/store";
import { VerseTopics } from "@/app/topics/VerseTopics";
import { SectionCard } from "@/app/_components/SectionCard";
import { requestOrigin } from "@/app/_components/origin";
import { previewLine } from "@/app/_components/share";
import { ClassicalPassages } from "./ClassicalPassages";
import { RecitationPlayer } from "./RecitationPlayer";

type VerseRouteProps = {
  params: Promise<{ chapter: string; verse: string }>;
};

export async function generateMetadata({ params }: VerseRouteProps): Promise<Metadata> {
  const { chapter, verse } = await params;
  const key = parseVerseKey(`${chapter}:${verse}`);
  if (!key) return {};
  const [section] = await publishedForVerse(keyToOrdinal(key));
  const title = `Quran ${key} explained by local scholars`;
  const description = section
    ? previewLine(section, 200)
    : "Hausa, English and Yoruba translations of this verse, with lecture explanations once a moderator approves them.";
  return {
    metadataBase: new URL(requestOrigin(await headers())),
    title: `${title} · Sada Ayah`,
    description,
    openGraph: { type: "website", siteName: "Sada Ayah", url: `/verse/${key.replace(":", "/")}`, title, description },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** "Abubakar Mahmood Jummi (Hausa)" → "Abubakar Mahmood Jummi": the language is already the row's rubric. */
function translator(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "");
}

async function VerseDetail({ params }: VerseRouteProps) {
  const { chapter: rawChapter, verse: rawVerse } = await params;
  const key = parseVerseKey(`${rawChapter}:${rawVerse}`);
  if (!key) {
    notFound();
  }

  const ordinal = keyToOrdinal(key);
  const [content, sections, recitations] = await Promise.all([
    verseContent(key),
    publishedForVerse(ordinal),
    verseRecitations(key),
  ]);

  const maxVerse = surahLength(content.chapter);
  const prevVerse = content.verse > 1 ? content.verse - 1 : null;
  const nextVerse = content.verse < maxVerse ? content.verse + 1 : null;
  // The QPC Hafs text ends with its own verse-number glyph; keep it on the line of the last word.
  const words = content.arabicUthmani.split(" ");
  const ending = words.splice(-2).join(" ");
  const leadingWords = words.join(" ");

  return (
    <div className="wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href={`/surah/${content.chapter}#v${content.verse}`}>← {content.surahName}</Link>
        <span className="pager" aria-label="Adjacent verses">
          {prevVerse && (
            <Link href={`/verse/${content.chapter}/${prevVerse}`} aria-label={`Previous verse ${content.chapter}:${prevVerse}`}>
              ‹ {content.chapter}:{prevVerse}
            </Link>
          )}
          {nextVerse && (
            <Link href={`/verse/${content.chapter}/${nextVerse}`} aria-label={`Next verse ${content.chapter}:${nextVerse}`}>
              {content.chapter}:{nextVerse} ›
            </Link>
          )}
        </span>
      </nav>

      <div className="manuscript">
        <article className="text-block leaf" aria-labelledby="verse-heading">
          <div className="head">
            <span className="rub">
              Surah {content.chapter} · Verse {content.verse} of {maxVerse}
            </span>
            <h1 id="verse-heading">
              {content.surahName}
              {content.surahArabicName && (
                <>
                  {" · "}
                  <span className="ar" lang="ar" dir="rtl">
                    {content.surahArabicName}
                  </span>
                </>
              )}
              <span className="visually-hidden"> {content.key}</span>
            </h1>
            <span className="orn" aria-hidden="true" style={{ marginTop: 6 }} />
          </div>
          <p className="verse-ar" dir="rtl" lang="ar">
            {leadingWords}{" "}
            <span className="nw">
              {ending}
            </span>
          </p>

          {recitations.length > 0 && (
            <div className="verse-tools">
              <RecitationPlayer verseLabel={content.key} recitations={recitations} />
            </div>
          )}

          {content.words.length > 0 && (
            <details className="wbw">
              <summary>Word by word</summary>
              <ol className="wbw-list" dir="rtl" aria-label={`Words of ${content.key} with English glosses`}>
                {content.words.map((word) => (
                  <li key={word.position}>
                    <span className="w-ar" lang="ar">
                      {word.arabic}
                    </span>
                    {word.transliteration && (
                      <span className="w-tl" dir="ltr">
                        {word.transliteration}
                      </span>
                    )}
                    {word.gloss && (
                      <span className="w-gl" lang="en" dir="ltr">
                        {word.gloss}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
              <p className="wbw-note">English word glosses from Quran Foundation, which has none in Hausa or Yoruba.</p>
            </details>
          )}

          <div className="interlinear">
            {content.translations.map((tr) => (
              <div key={tr.resourceId} className="il">
                <span className="rub">{LANGUAGE_LABELS[tr.language]}</span>
                <div>
                  <p lang={tr.language}>{tr.text}</p>
                  <cite>{translator(tr.name)} · Quran Foundation</cite>
                </div>
              </div>
            ))}
          </div>

          <Suspense fallback={null}>
            <ClassicalPassages verseKey={content.key} />
          </Suspense>

          {content.tafsir && (
            <details className="tafsir">
              <summary>
                Classical tafsir <span>{content.tafsir.name}</span>
              </summary>
              <div className="tafsir-body">
                {content.tafsir.blocks.map((block, idx) =>
                  block.kind === "heading" ? <h3 key={idx}>{block.text}</h3> : <p key={idx}>{block.text}</p>
                )}
              </div>
            </details>
          )}

          <VerseTopics verse={key} />
        </article>

        <aside className="margin" aria-labelledby="explanations-heading">
          <div className="margin-head">
            <span className="rub">Hawāshī · in the margin</span>
            <h2 id="explanations-heading">Explained by local scholars</h2>
            <p>
              {sections.length === 0
                ? "Each gloss is a moderator-approved summary with the moment in the lecture where it is said."
                : `${sections.length} moderator-approved ${sections.length === 1 ? "explanation" : "explanations"}, each with the moment in the lecture where it is said.`}
            </p>
          </div>
          {sections.length === 0 ? (
            <p className="empty-state">No approved lecture explanations cover {content.key} yet.</p>
          ) : (
            sections.map((section, i) => (
              <SectionCard key={`${section.lectureId}-${section.sectionId}`} section={section} n={i + 1} showLectureLink />
            ))
          )}
        </aside>
      </div>
    </div>
  );
}

export default function VersePage({ params }: VerseRouteProps) {
  return (
    <Suspense fallback={<p className="loading-note">Loading verse…</p>}>
      <VerseDetail params={params} />
    </Suspense>
  );
}
