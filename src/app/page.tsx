import Link from "next/link";
import { Suspense } from "react";
import { publishedSections } from "@/domain/review";
import { formatVerseRange } from "@/domain/verses";
import { recentPublishedLectures } from "@/store";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { expandVerseRange, formatTime } from "./_components/format";

async function HomeContent() {
  const lectures = await recentPublishedLectures(20);

  const verseEntries = new Map<
    string,
    { label: string; href: string; sample: boolean; count: number }
  >();

  const lectureCards = lectures
    .map(({ lecture }) => {
      const approved = publishedSections(lecture);
      for (const sec of approved) {
        for (const v of expandVerseRange(sec.verses)) {
          const existing = verseEntries.get(v.label);
          if (existing) {
            existing.count += 1;
            existing.sample = existing.sample && sec.sample;
          } else {
            verseEntries.set(v.label, {
              label: v.label,
              href: v.href,
              sample: sec.sample,
              count: 1,
            });
          }
        }
      }
      return { lecture, approved };
    })
    .filter(({ approved }) => approved.length > 0);

  const recentVerses = [...verseEntries.values()];

  return (
    <>
      <section className="section-block" aria-labelledby="recent-verses-heading">
        <h2 id="recent-verses-heading" className="section-heading">
          Recently explained verses
        </h2>
        {recentVerses.length === 0 ? (
          <p className="empty-state">No approved verse explanations yet.</p>
        ) : (
          <nav className="pill-grid" aria-label="Recently explained verses">
            {recentVerses.map((v) => (
              <Link key={v.label} href={v.href} className="verse-pill">
                <span>{v.label}</span>
                {v.sample && <span className="badge badge-sample">Sample</span>}
              </Link>
            ))}
          </nav>
        )}
      </section>

      <section className="section-block" aria-labelledby="recent-lectures-heading">
        <h2 id="recent-lectures-heading" className="section-heading">
          Recent lectures
        </h2>
        {lectureCards.length === 0 ? (
          <p className="empty-state">No published lectures yet.</p>
        ) : (
          <div className="card-list">
            {lectureCards.map(({ lecture, approved }) => (
              <article key={lecture.id} className="card card-link">
                <div className="card-header">
                  <h3 className="card-title">
                    <Link href={`/lecture/${lecture.id}`} className="card-title-link">
                      {lecture.title}
                    </Link>
                  </h3>
                  {lecture.sample && <span className="badge badge-sample">Sample</span>}
                </div>
                <div className="meta-row">
                  <span>{lecture.speaker}</span>
                  <span>{LANGUAGE_LABELS[lecture.language]}</span>
                  <span>{lecture.recordedOn}</span>
                  <span>{formatTime(lecture.durationSec)}</span>
                  <span>
                    {approved.length} {approved.length === 1 ? "section" : "sections"}
                  </span>
                </div>
                <div className="pill-grid">
                  {approved.map((sec) => {
                    const first = expandVerseRange(sec.verses)[0];
                    return (
                      <Link
                        key={sec.sectionId}
                        href={first.href}
                        className="badge badge-range"
                      >
                        {formatVerseRange(sec.verses)}
                      </Link>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <h1>Local tafsir, verse by verse</h1>
        <p>
          Open any verse to read the Arabic text, Hausa, English, and Yoruba translations,
          and moderator-approved explanations from recorded lectures.
        </p>
      </section>
      <Suspense fallback={<p className="loading-note">Loading recent lectures and verses…</p>}>
        <HomeContent />
      </Suspense>
    </>
  );
}
