import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { publishedSections } from "@/domain/review";
import { lectureId } from "@/domain/types";
import { getLecture } from "@/store";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { formatDate, formatDuration } from "@/app/_components/format";
import { SectionCard } from "@/app/_components/SectionCard";
import { preferredLanguage } from "@/app/_components/language";
import { SpeakerLink } from "@/app/_components/SpeakerLink";

type LectureRouteProps = {
  params: Promise<{ id: string }>;
};

async function LectureDetail({ params }: LectureRouteProps) {
  const { id: rawId } = await params;
  const trimmed = rawId.trim();
  if (!trimmed) {
    notFound();
  }

  const stored = await getLecture(lectureId(trimmed));
  if (!stored) {
    notFound();
  }

  const { lecture } = stored;
  const approved = publishedSections(lecture);
  const lang = await preferredLanguage();
  if (approved.length === 0) {
    notFound();
  }

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span>Lecture</span>
      </nav>

      <header className="hero">
        <span className="rub">Lecture</span>
        <h1>{lecture.title}</h1>
        <div className="byline">
          <span className="chip lang">{LANGUAGE_LABELS[lecture.language]}</span>
          {lecture.sample && <span className="badge badge-sample">Sample</span>}
          <b>
            <SpeakerLink name={lecture.speaker} />
          </b>
          <span>Recorded {formatDate(lecture.recordedOn)}</span>
          <span className="nw">{formatDuration(lecture.durationSec)}</span>
        </div>
      </header>

      <section className="section-block" aria-labelledby="sections-heading">
        <h2 id="sections-heading" className="section-heading">
          Explanations ({approved.length})
        </h2>
        {approved.length === 0 ? (
          <p className="empty-state">
            No explanations from this lecture are approved yet.
          </p>
        ) : (
          <div>
            {approved.map((section, i) => (
              <SectionCard
                key={section.sectionId}
                section={section}
                n={i + 1}
                lang={lang}
                showLectureLink={false}
                showVerseLinks
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export default function LecturePage({ params }: LectureRouteProps) {
  return (
    <Suspense fallback={<p className="loading-note">Loading lecture…</p>}>
      <LectureDetail params={params} />
    </Suspense>
  );
}
