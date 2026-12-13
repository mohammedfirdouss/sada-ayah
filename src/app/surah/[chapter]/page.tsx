import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { surahExplanations } from "@/domain/coverage";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { parseChapter, SURAH_COUNT } from "@/domain/verses";
import { offlineSurahText, surahText, type SurahText } from "@/quran/content";
import { publishedLectures } from "@/store";
import { arabicNumber } from "@/app/_components/format";
import { SpeakerLink } from "@/app/_components/SpeakerLink";

/** A Quran Foundation outage or slow answer still shows the surah, from the bundled Arabic text. */
async function loadSurah(chapter: number): Promise<{ surah: SurahText; offline: boolean }> {
  // A prerender stops at io() and rejects it once done; that must reach React, not the fallback below.
  await io();
  try {
    return { surah: await surahText(chapter), offline: false };
  } catch (err) {
    console.warn(`Surah ${chapter} shown offline: ${err instanceof Error ? err.message : "unknown error"}`);
    return { surah: offlineSurahText(chapter), offline: true };
  }
}

type SurahRouteProps = {
  params: Promise<{ chapter: string }>;
};

export async function generateMetadata({ params }: SurahRouteProps): Promise<Metadata> {
  const chapter = parseChapter((await params).chapter);
  if (chapter === null) return { title: "Surah · Sada Ayah" };
  try {
    const { meta } = await surahText(chapter);
    return { title: `${meta.name} (Surah ${chapter}) · Sada Ayah` };
  } catch {
    return { title: `Surah ${chapter} · Sada Ayah` };
  }
}

async function SurahDetail({ params }: SurahRouteProps) {
  const chapter = parseChapter((await params).chapter);
  if (chapter === null) {
    notFound();
  }

  const [{ surah, offline }, lectures] = await Promise.all([loadSurah(chapter), publishedLectures()]);
  const explained = surahExplanations(
    lectures.flatMap((l) => l.sections),
    chapter
  );
  const { meta } = surah;

  return (
    <div className="wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/quran">← All surahs</Link>
        <span className="pager" aria-label="Adjacent surahs">
          {chapter > 1 && (
            <Link href={`/surah/${chapter - 1}`} aria-label={`Previous surah, ${chapter - 1}`}>
              ‹ Surah {chapter - 1}
            </Link>
          )}
          {chapter < SURAH_COUNT && (
            <Link href={`/surah/${chapter + 1}`} aria-label={`Next surah, ${chapter + 1}`}>
              Surah {chapter + 1} ›
            </Link>
          )}
        </span>
      </nav>

      <article className="text-block leaf surah" aria-labelledby="surah-heading">
        <div className="head">
          <span className="rub">
            Surah {chapter}
            {meta.revelationPlace && ` · ${meta.revelationPlace}`} · {meta.versesCount} verses
          </span>
          <h1 id="surah-heading">
            {meta.name}
            {meta.arabicName && (
              <>
                {" · "}
                <span className="ar" lang="ar" dir="rtl">
                  {meta.arabicName}
                </span>
              </>
            )}
          </h1>
          {meta.meaning && <p className="meaning">{meta.meaning}</p>}
          <span className="orn" aria-hidden="true" style={{ marginTop: 6 }} />
        </div>

        {offline && (
          <p className="loading-note" role="status">
            Translations could not be loaded from Quran Foundation just now. Reload the page to try again.
          </p>
        )}
        {surah.info && (
          <div className="surah-info">
            <p>{surah.info.summary}</p>
            <cite>{surah.info.source} · Quran Foundation</cite>
          </div>
        )}

        <p className="coverage-line">
          {explained.size === 0
            ? "No verse of this surah has an approved local explanation yet."
            : `${explained.size} of ${meta.versesCount} verses explained by local scholars.`}
        </p>
        {explained.size > 0 && explained.size < meta.versesCount && (
          <nav className="jump" aria-label="Explained verses">
            {[...explained.keys()]
              .sort((a, b) => a - b)
              .map((verse) => (
                <a key={verse} href={`#v${verse}`} className="vref">
                  {chapter}:{verse}
                </a>
              ))}
          </nav>
        )}

        <ol className="surah-verses">
          {surah.verses.map((v) => {
            const explanation = explained.get(v.verse);
            const href = `/verse/${chapter}/${v.verse}`;
            return (
              <li key={v.verse} id={`v${v.verse}`} className={explanation ? "explained" : "quiet"}>
                <p className="ar" lang="ar" dir="rtl">
                  {v.arabicUthmani}{" "}
                  <span className="num" aria-hidden="true">
                    {arabicNumber(v.verse)}
                  </span>
                </p>
                {v.translations.map((tr) => (
                  <p key={tr.resourceId} className="tr" lang={tr.language}>
                    <span className="rub">{LANGUAGE_LABELS[tr.language]}</span> {tr.text}
                  </p>
                ))}
                <div className="verse-foot">
                  <Link href={href} className="vref">
                    {chapter}:{v.verse}
                  </Link>
                  {explanation ? (
                    <>
                      <span className="explainers">
                        Explained by{" "}
                        {explanation.speakers.map((sp, i) => (
                          <span key={sp.slug}>
                            {i > 0 && ", "}
                            <b>
                              <SpeakerLink name={sp.name} />
                            </b>
                          </span>
                        ))}{" "}
                        · {explanation.clips} {explanation.clips === 1 ? "explanation" : "explanations"}
                      </span>
                      {explanation.sample && <span className="badge badge-sample">Sample</span>}
                    </>
                  ) : (
                    <span className="explainers">Not yet explained</span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </article>
    </div>
  );
}

export default function SurahPage({ params }: SurahRouteProps) {
  return (
    <Suspense fallback={<p className="loading-note">Loading surah…</p>}>
      <SurahDetail params={params} />
    </Suspense>
  );
}
