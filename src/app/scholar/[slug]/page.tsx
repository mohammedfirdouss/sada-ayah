import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { scholarProfile } from "@/domain/speaker";
import { publishedLectures } from "@/store";
import { formatDate, formatDuration } from "@/app/_components/format";
import { preferredLanguage } from "@/app/_components/language";
import { SectionCard } from "@/app/_components/SectionCard";


type ScholarRouteProps = {
  params: Promise<{ slug: string }>;
};

function decodeSlug(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function generateMetadata({ params }: ScholarRouteProps): Promise<Metadata> {
  const profile = scholarProfile(await publishedLectures(), decodeSlug((await params).slug));
  return { title: profile ? `${profile.name} · Sada Ayah` : "Scholar · Sada Ayah" };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

async function ScholarDetail({ params }: ScholarRouteProps) {
  const slug = decodeSlug((await params).slug);
  const profile = scholarProfile(await publishedLectures(), slug);
  if (!profile) {
    notFound();
  }
  const allSample = profile.lectures.every((l) => l.sample);
  const lang = await preferredLanguage();

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span>Scholar</span>
      </nav>

      <header className="hero">
        <span className="rub">Scholar · explanations approved by moderators</span>
        <h1>{profile.name}</h1>
        <div className="byline">
          {allSample && <span className="badge badge-sample">Sample</span>}
          <b>{plural(profile.lectures.length, "published lecture", "published lectures")}</b>
          <span>{plural(profile.sectionCount, "explanation", "explanations")}</span>
          <span>{plural(profile.verseCount, "verse explained", "verses explained")}</span>
        </div>
      </header>

      {profile.lectures.map((lecture) => (
        <section key={lecture.id} className="section-block" aria-labelledby={`lec-${lecture.id}`}>
          <div className="scholar-lecture">
            <div className="row">
              <span className="chip lang">{LANGUAGE_LABELS[lecture.language]}</span>
              {lecture.sample && <span className="badge badge-sample">Sample</span>}
            </div>
            <h2 id={`lec-${lecture.id}`} className="section-heading">
              <Link href={`/lecture/${lecture.id}`}>{lecture.title}</Link>
            </h2>
            <p className="byline">
              <span>Recorded {formatDate(lecture.recordedOn)}</span>
              <span className="nw">{formatDuration(lecture.durationSec)}</span>
              <span>{plural(lecture.sections.length, "approved section", "approved sections")}</span>
            </p>
          </div>
          {lecture.sections.map((section, i) => (
            <SectionCard key={section.sectionId} section={section} n={i + 1} lang={lang} showLectureLink={false} showVerseLinks />
          ))}
        </section>
      ))}
    </>
  );
}

export default function ScholarPage({ params }: ScholarRouteProps) {
  return (
    <Suspense fallback={<p className="loading-note">Loading scholar…</p>}>
      <ScholarDetail params={params} />
    </Suspense>
  );
}
