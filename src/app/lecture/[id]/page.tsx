import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { publishedSections } from "@/domain/review";
import { lectureId } from "@/domain/types";
import { getLecture } from "@/store";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { formatTime } from "@/app/_components/format";
import { SectionCard } from "@/app/_components/SectionCard";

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
        <div className="card-header">
          <h1>{lecture.title}</h1>
          {lecture.sample && <span className="badge badge-sample">Sample</span>}
        </div>
        <div className="meta-row">
          <span>{lecture.speaker}</span>
          <span>{LANGUAGE_LABELS[lecture.language]}</span>
          <span>Recorded {lecture.recordedOn}</span>
          <span>{formatTime(lecture.durationSec)}</span>
        </div>
      </header>

      <section className="section-block" aria-labelledby="sections-heading">
        <h2 id="sections-heading" className="section-heading">
          Approved sections ({approved.length})
        </h2>
        {approved.length === 0 ? (
          <p className="empty-state">
            This lecture has no approved sections published yet.
          </p>
        ) : (
          <div className="card-list">
            {approved.map((section) => (
              <SectionCard
                key={section.sectionId}
                section={section}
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
