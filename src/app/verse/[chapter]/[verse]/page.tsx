import type { Metadata } from "next";
import { io } from "next/cache";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import type { VerseKey } from "@/domain/types";
import { keyToOrdinal, ordinalToKey, parseVerseKey, surahLength } from "@/domain/verses";
import { offlineVerseContent, verseContent, verseRecitations, type VerseContent } from "@/quran/content";
import { publishedForVerse } from "@/store";
import { VerseTopics } from "@/app/topics/VerseTopics";
import { COPY } from "@/app/_components/copy";
import { Disclosure } from "@/app/_components/Disclosure";
import { preferredLanguage } from "@/app/_components/language";
import { SectionCard } from "@/app/_components/SectionCard";
import { requestOrigin } from "@/app/_components/origin";
import { previewLine } from "@/app/_components/share";
import { ClassicalTafsir } from "./ClassicalTafsir";
import { RecitationPlayer } from "./RecitationPlayer";
import { SuggestStart } from "./SuggestStart";
import { TranslationTabs } from "./TranslationTabs";

/** Metadata and the page read the same explanations once per request. */
const loadSections = cache(publishedForVerse);

/** A Quran Foundation outage or slow answer still shows the verse, from the bundled Arabic text. */
async function loadVerse(key: VerseKey): Promise<{ content: VerseContent; offline: boolean }> {
  // A prerender stops at io() and rejects it once done; that must reach React, not the fallback below.
  await io();
  try {
    return { content: await verseContent(key), offline: false };
  } catch (err) {
    console.warn(`Verse ${key} shown offline: ${err instanceof Error ? err.message : "unknown error"}`);
    return { content: offlineVerseContent(key), offline: true };
  }
}

async function Recitations({ verseKey }: { verseKey: VerseKey }) {
  const recitations = await verseRecitations(verseKey);
  if (recitations.length === 0) return null;
  return (
    <div className="verse-tools">
      <RecitationPlayer verseLabel={verseKey} recitations={recitations} />
    </div>
  );
}

type VerseRouteProps = {
  params: Promise<{ chapter: string; verse: string }>;
};

export async function generateMetadata({ params }: VerseRouteProps): Promise<Metadata> {
  const { chapter, verse } = await params;
  const key = parseVerseKey(`${chapter}:${verse}`);
  if (!key) return {};
  const [section] = await loadSections(keyToOrdinal(key));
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

async function VerseDetail({ params }: VerseRouteProps) {
  const { chapter: rawChapter, verse: rawVerse } = await params;
  const key = parseVerseKey(`${rawChapter}:${rawVerse}`);
  if (!key) {
    notFound();
  }

  const ordinal = keyToOrdinal(key);
  const [{ content, offline }, sections, lang] = await Promise.all([
    loadVerse(key),
    loadSections(ordinal),
    preferredLanguage(),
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

          {offline ? (
            <p className="loading-note" role="status">
              Translations, recitations and word meanings could not be loaded from Quran Foundation just now.
              Reload the page to try again.
            </p>
          ) : (
            <Suspense fallback={null}>
              <Recitations verseKey={content.key} />
            </Suspense>
          )}

          {content.translations.length > 0 && <TranslationTabs key={lang} translations={content.translations} initial={lang} />}
        </article>

        <aside className="margin" aria-labelledby="explanations-heading">
          <div className="margin-head">
            <span className="rub">Hawāshī · in the margin</span>
            <h2 id="explanations-heading">{COPY.verse.explainedHeading}</h2>
            {sections.length > 0 && (
              <p>
                {sections.length} approved {sections.length === 1 ? "explanation" : "explanations"}. Clips play the moment
                in the lecture where it is said; full lessons play from the start.
              </p>
            )}
          </div>
          {sections.length === 0 ? (
            <p className="empty-state">
              {COPY.verse.noExplanations} <Link href="/contribute">{COPY.verse.shareOne}</Link>
            </p>
          ) : (
            sections.map((section, i) => (
              <SectionCard
                key={`${section.lectureId}-${section.sectionId}`}
                section={section}
                n={i + 1}
                lang={lang}
                showLectureLink
                wholeLessonExtra={<SuggestStart lectureId={section.lectureId} sectionId={section.sectionId} verse={ordinalToKey(section.verses.from)} />}
              />
            ))
          )}
        </aside>

        <div className="verse-extras">
          {content.words.length > 0 && (
            <Disclosure id="word-by-word" level={2} title={COPY.verse.wordByWord} meta={`${content.words.length} words`}>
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
              <p className="wbw-note">Word meanings in English from Quran Foundation. It has none in Hausa or Yorùbá yet.</p>
            </Disclosure>
          )}
          <Suspense fallback={null}>
            <VerseTopics verse={key} />
          </Suspense>
          <Suspense fallback={null}>
            <ClassicalTafsir verseKey={content.key} tafsir={content.tafsir} />
          </Suspense>
        </div>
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
