import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Disclosure } from "@/app/_components/Disclosure";
import { formatInstant, formatTime } from "@/app/_components/format";
import { latestToday } from "@/app/upload/dates";
import { audioUrlFor } from "@/audio/bytes";
import { requireStaff } from "@/auth/session";
import { detailsStamp, sectionStamp } from "@/domain/lecture-commands";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { currentDraftJob } from "@/domain/review";
import { lectureId, type Lecture, type Section } from "@/domain/types";
import { aiDraftingConfigured } from "@/pipeline/claude-drafter";
import { draftTranscript, HAUSA_ASR_ATTRIBUTION, sliceTranscriptForSection } from "@/pipeline/draft-prompt";
import { getLecture } from "@/store";
import { parseVerseRefs } from "@/domain/verse-refs";
import { formatVerseRange } from "@/domain/verses";
import { pendingSuggestions } from "@/domain/timestamp-suggestions";
import { formatVerseRange as verseLabel, ordinalToChapterVerse } from "@/domain/verses";
import { handleSuggestion } from "./actions";
import { AttachTranscriptForm } from "./AttachTranscriptForm";
import { LectureDetailsForm } from "./LectureDetailsForm";
import { ReviewWorkspace } from "./ReviewWorkspace";
import type { SectionSuggestion } from "./SectionComposer";
import type { SpokenWord } from "./transcript-view";

export const metadata: Metadata = { title: "Review lecture · Sada Ayah" };

function transcriptionNote(lecture: Lecture): string {
  if (lecture.media.kind === "youtube") {
    return "This lecture is the scholar's YouTube video. Play it, mark where the explanation of a verse starts and ends, and type the verses. Verses named in the title are offered below.";
  }
  switch (lecture.transcription.kind) {
    case "pending":
      return "Speech-to-text has not run on this lecture. Attach a transcript, or add sections by hand: play the recording, mark where the explanation of a verse starts and ends, and type the verses.";
    case "failed":
      return `Speech-to-text failed: ${lecture.transcription.message}. Attach another transcript or add sections by hand.`;
    case "done":
      return lecture.transcription.explanation
        ? `Sections found by the verse matcher are below. Add any it missed by hand. AI drafts read the Hausa transcript (N-ATLaS, ${HAUSA_ASR_ATTRIBUTION}).`
        : "Sections found by the verse matcher are below. Add any it missed by hand.";
  }
}

function transcriptWords(lecture: Lecture, section: Section): number {
  const transcript = draftTranscript(lecture);
  return transcript ? sliceTranscriptForSection(transcript, section.time).length : 0;
}

function titleSuggestions(lecture: Lecture): SectionSuggestion[] {
  const taken = new Set(lecture.sections.map((s) => formatVerseRange(s.verses)));
  return parseVerseRefs(lecture.title)
    .map(formatVerseRange)
    .filter((verses) => !taken.has(verses))
    .map((verses) => ({ verses, start: formatTime(0), end: formatTime(lecture.durationSec) }));
}

/** The words the moderator follows along with: the Hausa explanation transcript when attached, else the recited one. */
function spokenWords(lecture: Lecture, section: Section): SpokenWord[] {
  const transcript = draftTranscript(lecture);
  if (!transcript) return [];
  return sliceTranscriptForSection(transcript, section.time).map((w) => ({
    text: w.text,
    start: Math.round(w.time.start * 100) / 100,
    end: Math.round(w.time.end * 100) / 100,
  }));
}

/** Visitors' "this verse starts here" guesses. Only staff see them; accept moves the section's start. */
function Suggestions({ lecture }: { lecture: Lecture }) {
  const pending = pendingSuggestions(lecture);
  if (pending.length === 0) return null;
  const videoId = lecture.media.kind === "youtube" ? lecture.media.videoId : null;
  return (
    <section aria-labelledby="suggestions-heading" className="section-block">
      <h2 id="suggestions-heading" className="section-heading">
        Suggested start times ({pending.length})
      </h2>
      <ol className="jobs">
        {pending.map((s) => {
          const v = ordinalToChapterVerse(s.verse);
          const section = lecture.sections.find((x) => x.id === s.sectionId);
          const start = Math.floor(s.startSec);
          return (
            <li key={s.id} className="job leaf">
              <h3>
                {v.chapter}:{v.verse} starts at {formatTime(s.startSec)}
              </h3>
              <p className="meta-row">
                <span>Section {section ? verseLabel(section.verses) : "removed"}</span>
                <span>Sent {formatInstant(s.createdAt)}</span>
                {videoId && (
                  <a href={`https://www.youtube-nocookie.com/embed/${videoId}?start=${start}`} target="_blank" rel="noreferrer">
                    Play from here
                  </a>
                )}
              </p>
              <form action={handleSuggestion} className="meta-row">
                <input type="hidden" name="lectureId" value={lecture.id} />
                <input type="hidden" name="suggestionId" value={s.id} />
                <button className="btn" type="submit" name="intent" value="accept">
                  Accept: start the section here
                </button>
                <button className="btn line" type="submit" name="intent" value="dismiss">
                  Dismiss
                </button>
              </form>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

async function Workspace({ params }: PageProps<"/review/[lectureId]">) {
  const { lectureId: rawId } = await params;
  await requireStaff("review", `/review/${encodeURIComponent(rawId)}`);
  const stored = rawId.trim() ? await getLecture(lectureId(rawId)) : null;
  if (!stored) notFound();
  const { lecture } = stored;
  const now = new Date().toISOString();
  const counts = { open: 0, approved: 0, rejected: 0 };
  for (const s of lecture.sections) {
    if (s.review.kind === "approved") counts.approved++;
    else if (s.review.kind === "rejected") counts.rejected++;
    else counts.open++;
  }

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/review">Review queue</Link>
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
          {counts.approved > 0 && <Link href={`/lecture/${lecture.id}`}>Public page</Link>}
        </div>
        <Disclosure
          title="Edit details"
          meta={lecture.detailsEdited && `Changed by ${lecture.detailsEdited.by} at ${formatInstant(lecture.detailsEdited.at)}`}
        >
          <LectureDetailsForm
            lectureId={lecture.id}
            stamp={detailsStamp(lecture)}
            details={{ title: lecture.title, speaker: lecture.speaker, recordedOn: lecture.recordedOn }}
            today={latestToday()}
          />
        </Disclosure>
        <p>{transcriptionNote(lecture)}</p>
        <p className="meta-row">
          {counts.open} to review · {counts.approved} published · {counts.rejected} rejected
        </p>
      </header>
      <Suggestions lecture={lecture} />
      {lecture.media.kind === "audio" && lecture.transcription.kind !== "done" && <AttachTranscriptForm lectureId={lecture.id} />}
      <ReviewWorkspace
        lecture={{
          id: lecture.id,
          audioUrl: lecture.media.kind === "audio" ? audioUrlFor(lecture.media.audioId) : "",
          videoId: lecture.media.kind === "youtube" ? lecture.media.videoId : null,
          durationSec: lecture.durationSec,
          language: lecture.language,
          transcriptName:
            lecture.transcription.kind === "done" && lecture.transcription.explanation
              ? `the Hausa transcript (${HAUSA_ASR_ATTRIBUTION})`
              : "the transcript",
        }}
        sections={lecture.sections.map((section) => ({
          section,
          stamp: sectionStamp(section),
          job: currentDraftJob(section.review, now),
          transcriptWords: transcriptWords(lecture, section),
          words: spokenWords(lecture, section),
        }))}
        suggestions={titleSuggestions(lecture)}
        aiConfigured={aiDraftingConfigured(process.env)}
      />
    </>
  );
}

export default function ReviewLecturePage(props: PageProps<"/review/[lectureId]">) {
  return (
    <Suspense fallback={<p className="loading-note">Loading lecture…</p>}>
      <Workspace {...props} />
    </Suspense>
  );
}
