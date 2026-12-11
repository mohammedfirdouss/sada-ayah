import Link from "next/link";
import { LANGUAGE_LABELS, LANGUAGES } from "@/domain/localized";
import type { PublishedSection } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { SectionMedia } from "./SectionMedia";
import { arabicNumber, expandVerseRange, formatDate, formatTime } from "./format";
import { ShareActions } from "./ShareActions";
import { clipPath, shareMessage } from "./share";
import { SpeakerLink } from "./SpeakerLink";

type SectionCardProps = {
  readonly section: PublishedSection;
  /** Position in the margin, shown as an Arabic numeral marker. */
  readonly n: number;
  /** On a verse page the gloss names its lecture; on a lecture page it names its verses. */
  readonly showLectureLink?: boolean;
  readonly showVerseLinks?: boolean;
};

export function SectionCard({ section, n, showLectureLink = true, showVerseLinks = false }: SectionCardProps) {
  const rangeLabel = formatVerseRange(section.verses);
  const verseLinks = showVerseLinks ? expandVerseRange(section.verses) : [];
  const times = (
    <div className="times">
      <span>
        <b>{formatTime(section.time.start)}</b> → {formatTime(section.time.end)} in the lecture
      </span>
    </div>
  );
  const languages = LANGUAGES.filter((lang) => section.summary[lang]);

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

      {languages.map((lang) => (
        <div key={lang} className="summary-block">
          <span className="summary-lang">{LANGUAGE_LABELS[lang]}</span>
          <p className="sum" lang={lang}>
            {section.summary[lang]}
          </p>
        </div>
      ))}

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
        <Link href={clipPath(section.sectionId)}>Clip page</Link>
        {showLectureLink && <Link href={`/lecture/${section.lectureId}`}>Full lecture →</Link>}
      </div>
    </article>
  );
}
