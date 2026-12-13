import Link from "next/link";
import { cache, Suspense } from "react";
import { publishedSections } from "@/domain/review";
import type { Language, PublishedSection } from "@/domain/types";
import { TopicStrip } from "@/app/topics/TopicStrip";
import { formatVerseRange, verseKey } from "@/domain/verses";
import { LANGUAGE_LABELS, languagesFor } from "@/domain/localized";
import { verseContent, type VerseContent } from "@/quran/content";
import { recentPublishedLectures } from "@/store";
import { COPY } from "./_components/copy";
import { preferredLanguage } from "./_components/language";
import { SectionMedia } from "./_components/SectionMedia";
import { AskForm } from "./ask/AskForm";
import { expandVerseRange, formatDate, formatDuration, formatTime } from "./_components/format";
import { SpeakerLink } from "./_components/SpeakerLink";

/** Home shows extra Quran text only as decoration, so a Quran Foundation outage hides it instead of failing the page. */
const recentLectures = cache(async () =>
  (await recentPublishedLectures(20))
    .map(({ lecture }) => ({ lecture, approved: publishedSections(lecture) }))
    .filter(({ approved }) => approved.length > 0)
);

const RECENT_LECTURES_SHOWN = 4;

const tryVerse = cache(async (chapter: number, verse: number): Promise<VerseContent | null> => {
  try {
    return await verseContent(verseKey(chapter, verse));
  } catch {
    return null;
  }
});

/** A real recording beats a sample, and a sample with no audio still beats nothing. */
function pickFeatured(sections: readonly PublishedSection[]): PublishedSection | null {
  const score = (s: PublishedSection) => (s.media.kind === "none" ? 0 : 2) + (s.sample ? 0 : 1);
  return [...sections].sort((a, b) => score(b) - score(a))[0] ?? null;
}

async function Featured({ section, reader }: { section: PublishedSection; reader: Language }) {
  const first = expandVerseRange(section.verses)[0];
  const content = await tryVerse(first.chapter, first.verse);
  if (!content) return null;
  const translation =
    content.translations.find((t) => t.language === reader) ?? content.translations.find((t) => t.language === "en");
  const lang = languagesFor(reader).find((l) => section.summary[l]);

  return (
    <article className="folio leaf" aria-labelledby="featured-heading">
      <div className="rub">
        <span id="featured-heading">Hear a verse explained</span>
        <Link href={first.href}>{first.label}</Link>
      </div>
      <p className="ar" lang="ar" dir="rtl">
        {content.arabicUthmani}
      </p>
      {translation && (
        <p className="gloss-en" lang={translation.language}>
          “{translation.text}”
        </p>
      )}
      <div className="gloss">
        <div className="byline">
          <b>
            <SpeakerLink name={section.speaker} />
          </b>
          {lang && <span className="chip lang">{LANGUAGE_LABELS[lang]}</span>}
          {section.sample && <span className="badge badge-sample">Sample</span>}
        </div>
        {lang && (
          <p className="sum" lang={lang}>
            {section.summary[lang]}
          </p>
        )}
        <SectionMedia
          media={section.media}
          time={section.time}
          label={`Clip from ${section.lectureTitle} covering ${formatVerseRange(section.verses)}`}
        />
        <div className="times">
          <span>
            <b>{formatTime(section.time.start)}</b> – {formatTime(section.time.end)} in the lecture
          </span>
          <Link href={first.href} className="vref">
            Open {first.label}
          </Link>
        </div>
      </div>
    </article>
  );
}


async function NewestExplanation() {
  const [lectures, reader] = await Promise.all([recentLectures(), preferredLanguage()]);
  const featured = pickFeatured(lectures.flatMap(({ approved }) => approved));
  if (!featured) {
    return <p className="empty-state">No explanations yet. The first ones arrive after a moderator approves them.</p>;
  }
  return <Featured section={featured} reader={reader} />;
}

async function RecentLectures() {
  const lectures = (await recentLectures()).slice(0, RECENT_LECTURES_SHOWN);
  if (lectures.length === 0) return <p className="empty-state">No lectures yet.</p>;
  return (
    <div className="leaves">
      {lectures.map(({ lecture, approved }) => (
        <article key={lecture.id} className="lec leaf">
          <div className="row">
            <span className="chip lang">{LANGUAGE_LABELS[lecture.language]}</span>
            {lecture.sample && <span className="badge badge-sample">Sample</span>}
          </div>
          <h3>
            <Link href={`/lecture/${lecture.id}`}>{lecture.title}</Link>
          </h3>
          <p className="byline">
            <b>
              <SpeakerLink name={lecture.speaker} />
            </b>
            <span>{formatDate(lecture.recordedOn)}</span>
            <span className="nw">{formatDuration(lecture.durationSec)}</span>
          </p>
          <div className="row">
            {approved.map((sec) => (
              <Link key={sec.sectionId} href={expandVerseRange(sec.verses)[0].href} className="vref">
                {formatVerseRange(sec.verses)}
              </Link>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="wide">
      <div className="title-page">
        <section className="intro" aria-labelledby="home-heading">
          <div className="kicker">
            <span className="orn" aria-hidden="true" />
            <span className="rub">Local tafsir, kept verse by verse</span>
          </div>
          <h1 id="home-heading">
            Every verse, in the voice of <i>your own</i> scholar.
          </h1>
          <p className="lead">
            Hear what scholars at your mosque said about each verse, in Hausa, Yorùbá, Igbo or English.
          </p>
          <div className="actions">
            <Link className="btn" href="/quran">
              {COPY.actions.findVerse}
            </Link>
            <Link className="btn line" href="/topics">
              {COPY.actions.browseTopics}
            </Link>
          </div>
        </section>
        <Suspense fallback={<p className="loading-note">Loading the newest explanation…</p>}>
          <NewestExplanation />
        </Suspense>
      </div>

      <section className="sec ask-home" aria-labelledby="ask-home-heading">
        <div className="sec-head">
          <span className="rub">Ask Sada Ayah</span>
          <h2 id="ask-home-heading">Ask what our scholars said</h2>
        </div>
        <AskForm id="ask-home" />
      </section>

      <section className="sec sec-follow" aria-label="Topics">
        <TopicStrip />
      </section>

      <section className="sec" id="lectures" aria-labelledby="lectures-heading">
        <div className="sec-head">
          <span className="rub">Latest</span>
          <h2 id="lectures-heading">Recent lectures</h2>
        </div>
        <Suspense fallback={<p className="loading-note">Loading recent lectures…</p>}>
          <RecentLectures />
        </Suspense>
      </section>
    </div>
  );
}
