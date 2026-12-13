import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { LANGUAGE_LABELS, languagesFor } from "@/domain/localized";
import type { PublishedSection } from "@/domain/types";
import { formatVerseRange, ordinalToChapterVerse, verseKey } from "@/domain/verses";
import { verseContent } from "@/quran/content";
import { publishedSection } from "@/store";
import { expandVerseRange, formatDate, formatTime } from "@/app/_components/format";
import { requestOrigin } from "@/app/_components/origin";
import { ShareActions } from "@/app/_components/ShareActions";
import { clipPath, previewLine, shareMessage } from "@/app/_components/share";
import { audioUrlFor } from "@/audio/bytes";
import { SectionMedia } from "@/app/_components/SectionMedia";
import { ClipPlayer } from "./ClipPlayer";

/** Metadata and the page read the same section once per request. */
const loadSection = cache(publishedSection);

type ClipRouteProps = {
  params: Promise<{ sectionId: string }>;
};

function clipTitle(section: PublishedSection): string {
  return `${section.speaker} explains ${formatVerseRange(section.verses)}`;
}

export async function generateMetadata({ params }: ClipRouteProps): Promise<Metadata> {
  const section = await loadSection((await params).sectionId);
  if (!section) return {};
  const origin = requestOrigin(await headers());
  const description = previewLine(section, 200);
  const title = clipTitle(section);
  const audio =
    section.media.kind === "audio"
      ? `${new URL(audioUrlFor(section.media.audioId), origin).href}#t=${Math.floor(section.time.start)},${Math.ceil(section.time.end)}`
      : null;
  return {
    metadataBase: new URL(origin),
    title: `${title} · Sada Ayah`,
    description,
    openGraph: {
      type: "website",
      siteName: "Sada Ayah",
      url: clipPath(section.sectionId),
      title,
      description,
      ...(audio && { audio: [{ url: audio }] }),
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** The surah name is a label here, so a Quran Foundation outage falls back to the number. */
async function surahName(chapter: number, verse: number): Promise<string> {
  try {
    return (await verseContent(verseKey(chapter, verse))).surahName;
  } catch {
    return `Surah ${chapter}`;
  }
}

async function ClipDetail({ params }: ClipRouteProps) {
  const section = await loadSection((await params).sectionId);
  if (!section) notFound();

  const first = ordinalToChapterVerse(section.verses.from);
  const surah = await surahName(first.chapter, first.verse);
  const rangeLabel = formatVerseRange(section.verses);
  const verses = expandVerseRange(section.verses);
  const languages = languagesFor(section.language).filter((lang) => section.summary[lang]);

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
        <Link href={verses[0].href}>Verse {verses[0].label}</Link>
        <span aria-hidden="true">/</span>
        <span>Explanation</span>
      </nav>

      <article className="clip-leaf leaf" aria-labelledby="clip-heading">
        <header className="hero">
          <span className="rub">
            {surah} · {verses.length === 1 ? "Verse" : "Verses"} {rangeLabel}
          </span>
          <h1 id="clip-heading">{clipTitle(section)}</h1>
          <div className="byline">
            <span>
              <Link href={`/lecture/${section.lectureId}`}>{section.lectureTitle}</Link>
            </span>
            <span className="nw">Recorded {formatDate(section.recordedOn)}</span>
            {section.sample && <span className="badge badge-sample">Sample</span>}
          </div>
        </header>

        <div className="clip">
          {section.media.kind === "audio" ? (
            <ClipPlayer
              src={audioUrlFor(section.media.audioId)}
              start={section.time.start}
              end={section.time.end}
              label={`Audio clip from ${section.lectureTitle} covering ${rangeLabel}`}
            />
          ) : section.media.kind === "youtube" ? (
            <SectionMedia media={section.media} time={section.time} label={`Video clip from ${section.lectureTitle} covering ${rangeLabel}`} />
          ) : (
            <p className="field-hint">This sample has no recording.</p>
          )}
          <div className="times">
            <span>
              <b>{formatTime(section.time.start)}</b> → {formatTime(section.time.end)} in the lecture
            </span>
          </div>
        </div>

        {languages.map((lang) => (
          <div key={lang} className="summary-block">
            <span className="summary-lang">{LANGUAGE_LABELS[lang]}</span>
            <p className="sum" lang={lang}>
              {section.summary[lang]}
            </p>
          </div>
        ))}

        <ShareActions path={clipPath(section.sectionId)} message={shareMessage(section)} label={clipTitle(section)} />

        <div className="clip-links">
          <nav className="verses" aria-label={`Verses in ${rangeLabel}`}>
            {verses.map((v) => (
              <Link key={v.label} href={v.href} className="vref">
                Read verse {v.label}
              </Link>
            ))}
          </nav>
          <Link href={`/lecture/${section.lectureId}`}>Full lecture →</Link>
        </div>

        <p className="clip-foot">Approved by a moderator · {formatDate(section.approvedAt)}</p>
      </article>
    </>
  );
}

export default function ClipPage({ params }: ClipRouteProps) {
  return (
    <Suspense fallback={<p className="loading-note">Loading explanation…</p>}>
      <ClipDetail params={params} />
    </Suspense>
  );
}
