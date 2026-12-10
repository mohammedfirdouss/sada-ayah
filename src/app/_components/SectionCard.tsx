import Link from "next/link";
import type { PublishedSection } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { expandVerseRange, formatTimeRange } from "./format";

type SectionCardProps = {
  readonly section: PublishedSection;
  readonly showLectureLink?: boolean;
  readonly showVerseLinks?: boolean;
};

export function SectionCard({
  section,
  showLectureLink = true,
  showVerseLinks = false,
}: SectionCardProps) {
  const rangeLabel = formatVerseRange(section.verses);
  const hasAudio = section.audioUrl.trim().length > 0;
  const clipSrc = hasAudio
    ? `${section.audioUrl}#t=${Math.floor(section.time.start)},${Math.ceil(section.time.end)}`
    : null;
  const verseLinks = showVerseLinks ? expandVerseRange(section.verses) : [];

  return (
    <article className="card">
      <div className="card-header">
        <div>
          {showLectureLink ? (
            <h3 className="card-title">
              <Link href={`/lecture/${section.lectureId}`} className="card-title-link">
                {section.lectureTitle}
              </Link>
            </h3>
          ) : (
            <h3 className="card-title">Verses {rangeLabel}</h3>
          )}
          <div className="meta-row">
            {showLectureLink && <span>{section.speaker}</span>}
            <span className="badge badge-range">{rangeLabel}</span>
            <span>{formatTimeRange(section.time)}</span>
          </div>
        </div>
        {section.sample && <span className="badge badge-sample">Sample</span>}
      </div>

      <div className="summary-grid">
        {section.summary.ha && (
          <div className="summary-block">
            <span className="summary-lang">Hausa</span>
            <p>{section.summary.ha}</p>
          </div>
        )}
        {section.summary.en && (
          <div className="summary-block">
            <span className="summary-lang">English</span>
            <p>{section.summary.en}</p>
          </div>
        )}
      </div>

      {clipSrc && (
        <audio
          className="audio-player"
          controls
          preload="none"
          src={clipSrc}
          aria-label={`Audio clip from ${section.lectureTitle} covering ${rangeLabel}`}
        />
      )}

      {showVerseLinks && verseLinks.length > 0 && (
        <nav className="pill-grid" aria-label={`Verses in ${rangeLabel}`}>
          {verseLinks.map((v) => (
            <Link key={v.label} href={v.href} className="verse-pill">
              Open {v.label}
            </Link>
          ))}
        </nav>
      )}
    </article>
  );
}
