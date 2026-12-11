"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { SectionStamp } from "@/domain/lecture-commands";
import { useYouTubePlayer } from "@/app/_components/useYouTubePlayer";
import type { DraftJob, Language, LectureId, Section, YouTubeVideoId } from "@/domain/types";
import { PlayerContext, type Player } from "./player";
import { SectionComposer, type SectionSuggestion } from "./SectionComposer";
import { SectionReviewCard } from "./SectionReviewCard";

export type ReviewLecture = {
  readonly id: LectureId;
  readonly audioUrl: string;
  readonly videoId: YouTubeVideoId | null;
  readonly durationSec: number;
  readonly language: Language;
  /** How drafts name the transcript they read, with any attribution its licence requires. */
  readonly transcriptName: string;
};

export type ReviewSection = {
  readonly section: Section;
  readonly stamp: SectionStamp;
  readonly job: DraftJob | null;
  readonly transcriptWords: number;
};

const DRAFT_POLL_MS = 3000;

/** Re-renders the server page while Claude drafts any section, so a finished draft appears by itself. */
function useRefreshWhileDrafting(drafting: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!drafting) return;
    const timer = setInterval(() => router.refresh(), DRAFT_POLL_MS);
    return () => clearInterval(timer);
  }, [drafting, router]);
}

export function ReviewWorkspace({
  lecture,
  sections,
  suggestions,
  aiConfigured,
}: {
  readonly lecture: ReviewLecture;
  readonly sections: readonly ReviewSection[];
  readonly suggestions: readonly SectionSuggestion[];
  readonly aiConfigured: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  useRefreshWhileDrafting(sections.some(({ job }) => job?.kind === "running"));
  const hasAudio = lecture.audioUrl.length > 0;
  const { ref: youtubeRef, state: youtubeState } = useYouTubePlayer(lecture.videoId);
  const youtubePlayer: Player | null =
    youtubeState.status === "ready"
      ? { hasAudio: true, currentTime: youtubeState.currentTime, playFrom: youtubeState.playFrom }
      : null;
  const player: Player = youtubePlayer ?? {
    hasAudio,
    currentTime: () => audio.current?.currentTime ?? null,
    playFrom: (seconds) => {
      if (!audio.current) return;
      audio.current.currentTime = seconds;
      void audio.current.play();
    },
  };

  return (
    <PlayerContext value={player}>
      <section className="card sticky-player" aria-label="Lecture recording">
        {lecture.videoId ? (
          <>
            <div ref={youtubeRef} className="yt-frame yt-review" />
            {youtubeState.status === "failed" && (
              <p className="notice notice-error">The YouTube player did not load. Check the video still plays on YouTube.</p>
            )}
          </>
        ) : hasAudio ? (
          <audio ref={audio} className="audio-player" controls preload="metadata" src={lecture.audioUrl}>
            Your browser cannot play this recording.
          </audio>
        ) : (
          <p className="meta-row">This sample has no recording. Type section times by hand.</p>
        )}
      </section>

      <SectionComposer lectureId={lecture.id} suggestions={suggestions} />

      <section className="section-block" aria-labelledby="sections-heading">
        <h2 id="sections-heading" className="section-heading">
          Sections ({sections.length})
        </h2>
        {sections.length === 0 ? (
          <p className="empty-state">No sections yet. Add the first one above.</p>
        ) : (
          <div className="card-list">
            {sections.map(({ section, stamp, job, transcriptWords }) => (
              <SectionReviewCard
                key={section.id}
                lectureId={lecture.id}
                lectureLanguage={lecture.language}
                section={section}
                stamp={stamp}
                job={job}
                aiConfigured={aiConfigured}
                transcriptWords={transcriptWords}
                transcriptName={lecture.transcriptName}
              />
            ))}
          </div>
        )}
      </section>
    </PlayerContext>
  );
}
