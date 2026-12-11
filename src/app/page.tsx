import Link from "next/link";
import { cache, Suspense } from "react";
import { publishedSections } from "@/domain/review";
import type { PublishedSection } from "@/domain/types";
import { TopicStrip } from "@/app/topics/TopicStrip";
import { formatVerseRange, verseKey } from "@/domain/verses";
import { LANGUAGE_LABELS, LANGUAGES } from "@/domain/localized";
import { verseContent, type VerseContent } from "@/quran/content";
import { recentPublishedLectures } from "@/store";
import { SectionMedia } from "./_components/SectionMedia";
import { AskForm } from "./ask/AskForm";
import { expandVerseRange, formatDate, formatDuration, formatTime } from "./_components/format";
import { SpeakerLink } from "./_components/SpeakerLink";

/** Home shows extra Quran text only as decoration, so a Quran Foundation outage hides it instead of failing the page. */
const tryVerse = cache(async (chapter: number, verse: number): Promise<VerseContent | null> => {
  try {
    return await verseContent(verseKey(chapter, verse));
  } catch {
    return null;
  }
});

type SurahEntry = { chapter: number; firstVerse: number; verses: Set<number> };

function surahIndex(sections: readonly PublishedSection[]): SurahEntry[] {
  const byChapter = new Map<number, SurahEntry>();
  for (const sec of sections) {
    for (const v of expandVerseRange(sec.verses)) {
      const entry = byChapter.get(v.chapter) ?? { chapter: v.chapter, firstVerse: v.verse, verses: new Set() };
      entry.verses.add(v.verse);
      entry.firstVerse = Math.min(entry.firstVerse, v.verse);
      byChapter.set(v.chapter, entry);
    }
  }
  return [...byChapter.values()].sort((a, b) => a.chapter - b.chapter);
}

/** A real recording beats a sample, and a sample with no audio still beats nothing. */
function pickFeatured(sections: readonly PublishedSection[]): PublishedSection | null {
  const score = (s: PublishedSection) => (s.media.kind === "none" ? 0 : 2) + (s.sample ? 0 : 1);
  return [...sections].sort((a, b) => score(b) - score(a))[0] ?? null;
}

async function Featured({ section }: { section: PublishedSection }) {
  const first = expandVerseRange(section.verses)[0];
  const content = await tryVerse(first.chapter, first.verse);
  if (!content) return null;
  const english = content.translations.find((t) => t.language === "en");
  const lang = LANGUAGES.find((l) => section.summary[l]);

  return (
    <article className="folio leaf" aria-labelledby="featured-heading">
      <div className="rub">
        <span id="featured-heading">Listen to a verse explained</span>
        <Link href={first.href}>{first.label}</Link>
      </div>
      <p className="ar" lang="ar" dir="rtl">
        {content.arabicUthmani}
      </p>
      {english && (
        <p className="gloss-en" lang="en">
          “{english.text}”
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

async function SurahRow({ entry }: { entry: SurahEntry }) {
  const content = await tryVerse(entry.chapter, entry.firstVerse);
  const count = entry.verses.size;
  return (
    <li>
      <Link href={`/verse/${entry.chapter}/${entry.firstVerse}`}>
        <span className="n">{entry.chapter}</span>
        <span className="t">{content?.surahName ?? `Surah ${entry.chapter}`}</span>
        <span className="dots" aria-hidden="true" />
        <span className="c">
          {count} {count === 1 ? "verse" : "verses"} explained
        </span>
        {content?.surahArabicName && (
          <span className="ar" lang="ar" dir="rtl">
            {content.surahArabicName}
          </span>
        )}
      </Link>
    </li>
  );
}

async function HomeContent() {
  const lectures = (await recentPublishedLectures(20))
    .map(({ lecture }) => ({ lecture, approved: publishedSections(lecture) }))
    .filter(({ approved }) => approved.length > 0);
  const allSections = lectures.flatMap(({ approved }) => approved);
  const featured = pickFeatured(allSections);
  const surahs = surahIndex(allSections);

  return (
    <>
      {featured && <Featured section={featured} />}
      <div className="index-and-lectures">
        <div className="rule" aria-hidden="true">
          <span className="orn" />
        </div>

        <section className="sec" id="index" aria-labelledby="index-heading">
          <div className="sec-head">
            <span className="rub">
              Fihris · <span lang="ar">فهرس</span>
            </span>
            <h2 id="index-heading">Index of explained surahs</h2>
          </div>
          {surahs.length === 0 ? (
            <p className="empty-state">No approved verse explanations yet.</p>
          ) : (
            <ol className="index">
              {surahs.map((entry) => (
                <SurahRow key={entry.chapter} entry={entry} />
              ))}
            </ol>
          )}
        </section>

        <section className="sec" id="lectures" aria-labelledby="lectures-heading" style={{ paddingTop: 12 }}>
          <div className="sec-head">
            <span className="rub">From the satchel</span>
            <h2 id="lectures-heading">Recent lectures</h2>
          </div>
          {lectures.length === 0 ? (
            <p className="empty-state">No published lectures yet.</p>
          ) : (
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
          )}
        </section>
      </div>
    </>
  );
}

const STEPS = [
  { title: "Record", text: "A mosque volunteer uploads the tafsir night, one or two hours long." },
  { title: "Verses found", text: "The recited Arabic is matched to the Quran and the lecture is cut verse by verse." },
  { title: "Moderator approves", text: "A trusted person checks each explanation against the audio. Nothing is public before that." },
  { title: "Verse page", text: "Readers open the verse and hear the scholar from that minute." },
];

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
            Mosques record their tafsir nights in Hausa, Yoruba and English. Sada Ayah finds each verse the
            scholar recites, a moderator approves the explanation, and the verse page opens the recording at
            that very minute, as a gloss sits beside the line it explains.
          </p>
          <div className="actions">
            <Link className="btn" href="#index">
              Browse explained verses
            </Link>
            <Link className="btn line" href="/upload">
              Upload your mosque&apos;s lecture
            </Link>
          </div>
          <TopicStrip />
        </section>
        <Suspense fallback={<p className="loading-note">Loading recent lectures and verses…</p>}>
          <HomeContent />
        </Suspense>
      </div>

      <section className="sec ask-home" aria-labelledby="ask-home-heading">
        <div className="sec-head">
          <span className="rub">Ask Sada Ayah</span>
          <h2 id="ask-home-heading">Ask what our scholars said</h2>
        </div>
        <AskForm id="ask-home" />
      </section>

      <section className="sec how" aria-labelledby="how-heading">
        <div className="sec-head">
          <span className="rub">How it works</span>
          <h2 id="how-heading">From a night&apos;s lecture to a verse page</h2>
        </div>
        <ol className="steps">
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <span className="num" lang="ar" aria-hidden="true">
                {"١٢٣٤"[i]}
              </span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
