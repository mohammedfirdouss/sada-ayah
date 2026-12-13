import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { explainedVersesBySurah } from "@/domain/coverage";
import { SURAH_COUNT, SURAH_LENGTHS } from "@/domain/verses";
import { surahList, type SurahMeta } from "@/quran/content";
import { publishedLectures } from "@/store";

export const metadata: Metadata = { title: "Quran coverage · Sada Ayah" };

/** The map is about local coverage, so a Quran Foundation outage costs only the surah names. */
async function trySurahList(): Promise<ReadonlyMap<number, SurahMeta>> {
  try {
    return new Map((await surahList()).map((s) => [s.chapter, s]));
  } catch {
    return new Map();
  }
}

async function CoverageMap() {
  const [lectures, metas] = await Promise.all([publishedLectures(), trySurahList()]);
  const explained = explainedVersesBySurah(lectures.flatMap((l) => l.sections));
  const totalVerses = [...explained.values()].reduce((sum, n) => sum + n, 0);
  const chapters = Array.from({ length: SURAH_COUNT }, (_, i) => i + 1);

  return (
    <>
      <p className="coverage-total">
        {totalVerses === 0
          ? "No verse has an approved local explanation yet. Every surah can still be read with Hausa and English translations."
          : `${totalVerses} ${totalVerses === 1 ? "verse" : "verses"} in ${explained.size} ${explained.size === 1 ? "surah" : "surahs"} have approved explanations from local scholars.`}
      </p>
      <ol className="surah-grid">
        {chapters.map((chapter) => {
          const meta = metas.get(chapter);
          const length = SURAH_LENGTHS[chapter - 1];
          const count = explained.get(chapter) ?? 0;
          return (
            <li key={chapter}>
              <Link href={`/surah/${chapter}`} className={count > 0 ? "tile" : "tile quiet"}>
                <span className="tile-top">
                  <span className="n">{chapter}</span>
                  {meta?.arabicName && (
                    <span className="ar" lang="ar" dir="rtl">
                      {meta.arabicName}
                    </span>
                  )}
                </span>
                <span className="t">{meta?.name ?? `Surah ${chapter}`}</span>
                {meta?.meaning && <span className="m">{meta.meaning}</span>}
                <span className="c">
                  {count > 0 ? `${count} of ${length} explained` : `${length} verses`}
                </span>
                {count > 0 && (
                  <span className="bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(4, (count / length) * 100)}%` }} />
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ol>
    </>
  );
}

export default function QuranPage() {
  return (
    <div className="wide">
      <section className="sec" aria-labelledby="quran-heading">
        <div className="sec-head">
          <span className="rub">
            Fihris · <span lang="ar" dir="rtl">فهرس</span>
          </span>
          <h1 id="quran-heading">The Quran, surah by surah</h1>
          <p className="lead-sm">
            Each surah shows how many of its verses local scholars have explained. Open one to read it with
            translations and find who explained each verse.
          </p>
        </div>
        <Suspense fallback={<p className="loading-note">Loading the surahs…</p>}>
          <CoverageMap />
        </Suspense>
      </section>
    </div>
  );
}
