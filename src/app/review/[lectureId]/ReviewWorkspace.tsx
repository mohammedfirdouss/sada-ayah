"use client";

import { useRef } from "react";
import type { SectionStamp } from "@/domain/lecture-commands";
import type { Language, LectureId, Section } from "@/domain/types";
import { PlayerContext, type Player } from "./player";
import { SectionComposer } from "./SectionComposer";
import { SectionReviewCard } from "./SectionReviewCard";

export type ReviewLecture = {
  readonly id: LectureId;
  readonly audioUrl: string;
  readonly durationSec: number;
  readonly language: Language;
};

export type ReviewSection = {
  readonly section: Section;
  readonly stamp: SectionStamp;
  readonly transcriptWords: number;
};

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

  return (
    <PlayerContext value={player}>
      <section className="card sticky-player" aria-label="Lecture recording">
        {hasAudio ? (
          <audio ref={audio} className="audio-player" controls preload="metadata" src={lecture.audioUrl}>
            Your browser cannot play this recording.
          </audio>
        ) : (
          <p className="meta-row">This sample has no recording. Type section times by hand.</p>
        )}
      </section>

      <SectionComposer lectureId={lecture.id} />

      <section className="section-block" aria-labelledby="sections-heading">
        <h2 id="sections-heading" className="section-heading">
          Sections ({sections.length})
        </h2>
        {sections.length === 0 ? (
          <p className="empty-state">No sections yet. Add the first one above.</p>
        ) : (
          <div className="card-list">
            {sections.map(({ section, stamp, transcriptWords }) => (
              <SectionReviewCard
                key={section.id}
                lectureId={lecture.id}
                lectureLanguage={lecture.language}
                section={section}
                stamp={stamp}
                aiConfigured={aiConfigured}
                transcriptWords={transcriptWords}
              />
            ))}
          </div>
        )}
      </section>
    </PlayerContext>
  );
}
