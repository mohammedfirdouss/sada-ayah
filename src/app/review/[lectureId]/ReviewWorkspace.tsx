"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { formatTimeRange } from "@/app/_components/format";
import type { SectionStamp } from "@/domain/lecture-commands";
import { isOpen } from "@/domain/review";
import type { DraftJob, Language, LectureId, Section, SectionId } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { reviewLecture } from "./actions";
import { DraftAllButton } from "./DraftAllButton";
import { PlayerContext, type Player } from "./player";
import { SectionComposer } from "./SectionComposer";
import { SectionReviewCard } from "./SectionReviewCard";
import { Timeline, type TimelineSection } from "./Timeline";
import type { Span } from "./timeline-geometry";
import { TranscriptPanel } from "./TranscriptPanel";
import type { SpokenWord } from "./transcript-view";

export type ReviewLecture = {
  readonly id: LectureId;
  readonly audioUrl: string;
  readonly durationSec: number;
  readonly language: Language;
};

export type ReviewSection = {
  readonly section: Section;
  readonly stamp: SectionStamp;
  readonly job: DraftJob | null;
  readonly transcriptWords: number;
  readonly words: readonly SpokenWord[];
};

const DRAFT_POLL_MS = 3000;

const SEALS: Record<Section["review"]["kind"], { label: string; className: string }> = {
  awaiting_draft: { label: "Awaiting draft", className: "seal aw" },
  drafted: { label: "AI draft", className: "seal dr" },
  unpublished: { label: "Unpublished", className: "seal dr" },
  approved: { label: "Published", className: "seal ok" },
  rejected: { label: "Rejected", className: "seal rj" },
};

/** Re-renders the server page while Claude drafts any section, so a finished draft appears by itself. */
function useRefreshWhileDrafting(drafting: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!drafting) return;
    const timer = setInterval(() => router.refresh(), DRAFT_POLL_MS);
    return () => clearInterval(timer);
  }, [drafting, router]);
}

/** A time edit on its way to the server. It shows until the page re-renders with a new stamp for that section. */
type PendingTimes = { readonly id: SectionId; readonly stamp: SectionStamp; readonly time: Span };

export function ReviewWorkspace({
  lecture,
  sections,
  aiConfigured,
}: {
  readonly lecture: ReviewLecture;
  readonly sections: readonly ReviewSection[];
  readonly aiConfigured: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  useRefreshWhileDrafting(sections.some(({ job }) => job?.kind === "running"));
  const hasAudio = lecture.audioUrl.length > 0;
  const player: Player = {
    hasAudio,
    currentTime: () => audio.current?.currentTime ?? null,
    playFrom: (seconds) => {
      if (!audio.current) return;
      audio.current.currentTime = seconds;
      void audio.current.play();
    },
  };

  function seek(seconds: number) {
    if (audio.current) audio.current.currentTime = seconds;
  }

  const [chosenId, setChosenId] = useState<SectionId | null>(null);
  const focused =
    sections.find(({ section }) => section.id === chosenId) ??
    sections.find(({ section }) => isOpen(section.review)) ??
    sections[0] ??
    null;
  const focusedId = focused?.section.id ?? null;

  const [pending, setPending] = useState<PendingTimes | null>(null);
  const [timeStatus, setTimeStatus] = useState<string | null>(null);
  const [, startSaving] = useTransition();

  const timelineSections: TimelineSection[] = sections.map(({ section, stamp, job }) => ({
    id: section.id,
    section,
    time: pending?.id === section.id && pending.stamp === stamp ? pending.time : section.time,
    movable: isOpen(section.review) && job?.kind !== "running",
  }));

  function saveTimes(id: SectionId, time: Span) {
    const target = sections.find(({ section }) => section.id === id);
    if (!target) return;
    const form = new FormData();
    form.set("lectureId", lecture.id);
    form.set("intent", "edit_time");
    form.set("sectionId", id);
    form.set("seen", target.stamp);
    form.set("start", String(time.start));
    form.set("end", String(time.end));
    setPending({ id, stamp: target.stamp, time });
    setTimeStatus("Saving the new times…");
    startSaving(async () => {
      const result = await reviewLecture({ kind: "idle" }, form);
      if (result.kind !== "done") setPending(null);
      setTimeStatus(result.kind === "idle" ? null : result.message);
    });
  }

  return (
    <PlayerContext value={player}>
      <div className="review-studio">
        <section className="scroll leaf" aria-label="Lecture recording">
          {hasAudio ? (
            <audio ref={audio} className="audio-player" controls preload="metadata" src={lecture.audioUrl}>
              Your browser cannot play this recording.
            </audio>
          ) : (
            <p className="meta-row">This sample has no recording. Type section times by hand.</p>
          )}
          <Timeline
            audio={audio}
            onSeek={seek}
            audioUrl={lecture.audioUrl}
            durationSec={lecture.durationSec}
            sections={timelineSections}
            focusedId={focusedId}
            onFocus={(id) => {
              setChosenId(id);
              setTimeStatus(null);
            }}
            onMove={saveTimes}
            status={timeStatus}
          />
        </section>

        <div className="ledger-wrap">
          <section aria-labelledby="sections-heading" className="ledger-column">
            <h2 id="sections-heading" className="section-heading">
              Sections ({sections.length})
            </h2>
            <DraftAllButton lectureId={lecture.id} sections={sections} aiConfigured={aiConfigured} />
            {sections.length === 0 ? (
              <p className="empty-state">No sections yet. Add the first one below.</p>
            ) : (
              <ol className="ledger">
                {sections.map(({ section }) => (
                  <li key={section.id}>
                    <button
                      type="button"
                      className={`lrow${section.id === focusedId ? " sel" : ""}`}
                      aria-current={section.id === focusedId ? "true" : undefined}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setChosenId(section.id)}
                    >
                      <span className="lrow-title">Verses {formatVerseRange(section.verses)}</span>
                      <span className={SEALS[section.review.kind].className}>{SEALS[section.review.kind].label}</span>
                      <span className="meta">
                        {formatTimeRange(section.time)} ·{" "}
                        {section.origin.kind === "moderator" ? `added by ${section.origin.by}` : "verse matcher"}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <SectionComposer lectureId={lecture.id} />
          </section>

          <section className="editor-column" aria-label="Selected section">
            {focused && <TranscriptPanel key={focused.section.id} audio={audio} words={focused.words} onSeek={seek} />}
            {sections.map(({ section, stamp, job, transcriptWords }) => (
              <div key={section.id} hidden={section.id !== focusedId} data-section={section.id}>
                <SectionReviewCard
                  lectureId={lecture.id}
                  lectureLanguage={lecture.language}
                  section={section}
                  stamp={stamp}
                  job={job}
                  aiConfigured={aiConfigured}
                  transcriptWords={transcriptWords}
                />
              </div>
            ))}
          </section>
        </div>
      </div>
    </PlayerContext>
  );
}
