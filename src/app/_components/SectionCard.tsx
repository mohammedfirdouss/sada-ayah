import Link from "next/link";
import { LANGUAGE_LABELS, languagesFor } from "@/domain/localized";
import type { Language, PublishedSection } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { SectionMedia } from "./SectionMedia";
import { arabicNumber, expandVerseRange, formatDate, formatTime } from "./format";
import { ShareActions } from "./ShareActions";
import { clipPath, shareMessage } from "./share";
import { SpeakerLink } from "./SpeakerLink";
import { SURAH_NAMES } from "@/ask/question";
import { ordinalToChapterVerse } from "@/domain/verses";
import type { ReactNode } from "react";

type SectionCardProps = {
  readonly section: PublishedSection;
  /** Position in the margin, shown as an Arabic numeral marker. */
  readonly n: number;
  /** On a verse page the gloss names its lecture; on a lecture page it names its verses. */
  readonly showLectureLink?: boolean;
  readonly showVerseLinks?: boolean;
  /** The reader's language, shown first. Without it, the lecture's own language leads. */
  readonly lang?: Language;
  /** Shown under a whole-lesson clip, such as the verse page's "Suggest where this verse starts". */
  readonly wholeLessonExtra?: ReactNode;
};

/** "Full lesson · covers Al-Baqarah 2:1–5 · 42 min": the clip starts at 0:00, not at the verse. */
export function wholeLessonLabel(section: PublishedSection, durationSec: number): string {
  const from = ordinalToChapterVerse(section.verses.from);
  const to = ordinalToChapterVerse(section.verses.to);
  const verses = from.verse === to.verse ? `${from.chapter}:${from.verse}` : `${from.chapter}:${from.verse}–${to.verse}`;
  return `Full lesson · covers ${SURAH_NAMES[from.chapter - 1]} ${verses} · ${Math.max(1, Math.round(durationSec / 60))} min`;
}

export function SectionCard({ section, n, showLectureLink = true, showVerseLinks = false, lang, wholeLessonExtra }: SectionCardProps) {
  const rangeLabel = formatVerseRange(section.verses);
  const verseLinks = showVerseLinks ? expandVerseRange(section.verses) : [];
  const times = section.wholeLesson ? (
    <div className="times">
      <span>{wholeLessonLabel(section, section.wholeLesson.durationSec)}</span>
    </div>
  ) : (
    <div className="times">
      <span>
        <b>{formatTime(section.time.start)}</b> → {formatTime(section.time.end)} in the lecture
      </span>
    </div>
  );
  const [first, ...others] = languagesFor(lang ?? section.language).filter((l) => section.summary[l]);
  const summary = (l: Language) => (
    <div key={l} className="summary-block">
      <span className="summary-lang">{LANGUAGE_LABELS[l]}</span>
      <p className="sum" lang={l}>
        {section.summary[l]}
      </p>
    </div>
  );

  return (
    <article className="gl">
      <span className="mk" aria-hidden="true">
        {arabicNumber(n)}
      </span>
      <div className="top">
        <div className="who">
          {showLectureLink ? (
            <>
              <b>
                <SpeakerLink name={section.speaker} />
              </b>
              <span>
                <Link href={`/lecture/${section.lectureId}`}>{section.lectureTitle}</Link>
              </span>
            </>
          ) : (
            <>
              <b>Verses {rangeLabel}</b>
              <span>
                <SpeakerLink name={section.speaker} />
              </span>
            </>
          )}
        </div>
        {section.sample && <span className="badge badge-sample">Sample</span>}
      </div>

      {section.media.kind === "none" ? (
        times
      ) : (
        <div className="clip">
          <SectionMedia
            media={section.media}
            time={section.time}
            label={`Clip from ${section.lectureTitle} covering ${rangeLabel}`}
          />
          {times}
        </div>
      )}

      {section.wholeLesson && wholeLessonExtra}
      {first && summary(first)}
      {others.length > 0 && (
        <details className="also-in">
          <summary>Also in {others.map((l) => LANGUAGE_LABELS[l]).join(" · ")}</summary>
          {others.map(summary)}
        </details>
      )}

      {verseLinks.length > 0 && (
        <nav className="verses" aria-label={`Verses in ${rangeLabel}`}>
          {verseLinks.map((v) => (
            <Link key={v.label} href={v.href} className="vref">
              {v.label}
            </Link>
          ))}
        </nav>
      )}

      <ShareActions
        path={clipPath(section.sectionId)}
        message={shareMessage(section)}
        label={`${section.speaker} on ${rangeLabel}`}
      />

      <div className="foot">
        <span>Approved by a moderator · {formatDate(section.approvedAt)}</span>
        {showLectureLink && <Link href={`/lecture/${section.lectureId}`}>Full lecture →</Link>}
      </div>
    </article>
  );
}
