"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { formatTimeRange } from "@/app/_components/format";
import type { SectionStamp } from "@/domain/lecture-commands";
import { useYouTubePlayer } from "@/app/_components/useYouTubePlayer";
import { parseLocalized } from "@/domain/localized";
import { isOpen } from "@/domain/review";
import { type DraftJob, type Language, type LectureId, type Section, type SectionId, TEMPLATE_MODEL, type YouTubeVideoId } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { reviewLecture } from "./actions";
import { DraftAllButton } from "./DraftAllButton";
import { PlayerContext, type Player } from "./player";
import { SectionComposer, type SectionSuggestion } from "./SectionComposer";
import { SectionReviewCard } from "./SectionReviewCard";
import { Timeline, type TimelineSection } from "./Timeline";
import { SHORTCUT_HELP, shortcutFor } from "./shortcuts";
import { edgeAtPlayhead, type Edge, type Span } from "./timeline-geometry";
import { TranscriptPanel } from "./TranscriptPanel";
import type { SpokenWord } from "./transcript-view";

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
      ? {
          hasAudio: true,
          currentTime: youtubeState.currentTime,
          playFrom: youtubeState.playFrom,
          togglePlay: youtubeState.togglePlay,
        }
      : null;
  const player: Player = youtubePlayer ?? {
    hasAudio,
    currentTime: () => audio.current?.currentTime ?? null,
    playFrom: (seconds) => {
      if (!audio.current) return;
      audio.current.currentTime = seconds;
      void audio.current.play();
    },
    togglePlay: () => {
      if (audio.current) void (audio.current.paused ? audio.current.play() : audio.current.pause());
    },
  };

  /** Moves the recording without starting it. A YouTube player can only seek by playing from there. */
  function seek(seconds: number) {
    if (audio.current) audio.current.currentTime = seconds;
    else if (youtubePlayer) youtubePlayer.playFrom(seconds);
  }

  const [chosenId, setChosenId] = useState<SectionId | null>(null);
  const focused =
    sections.find(({ section }) => section.id === chosenId) ??
    sections.find(({ section }) => isOpen(section.review)) ??
    sections[0] ??
    null;
  const focusedId = focused?.section.id ?? null;

  const [pending, setPending] = useState<PendingTimes | null>(null);
  const [status, setStatus] = useState<string | null>(null);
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
    setStatus("Saving the new times…");
    startSaving(async () => {
      const result = await reviewLecture({ kind: "idle" }, form);
      if (result.kind !== "done") setPending(null);
      setStatus(result.kind === "idle" ? null : result.message);
    });
  }

  function selectSection(step: 1 | -1) {
    const index = sections.findIndex(({ section }) => section.id === focusedId);
    const next = sections[index + step];
    if (!next) return;
    setChosenId(next.section.id);
    setStatus(null);
    seek(next.section.time.start);
  }

  function approveFocused() {
    if (!focused || !isOpen(focused.section.review)) return;
    const card = document.querySelector(`[data-section="${focused.section.id}"]`);
    const button = card?.querySelector<HTMLButtonElement>('button[name="intent"][value="approve"]');
    if (!button?.form || button.disabled) return;
    const summary = Object.fromEntries(
      Array.from(button.form.querySelectorAll("textarea"))
        .filter((t) => t.name.startsWith("summary_"))
        .map((t) => [t.name.slice("summary_".length), t.value])
    );
    if (!parseLocalized(summary).ok) {
      setStatus("To approve, write a summary of up to 4000 characters in at least one language.");
      return;
    }
    button.form.requestSubmit(button);
  }

  function setEdgeAtPlayhead(edge: Edge) {
    const target = timelineSections.find((s) => s.id === focusedId);
    const playhead = player.currentTime();
    if (!target || playhead === null) return;
    if (!target.movable) {
      setStatus("Only an open section that is not drafting can change its times.");
      return;
    }
    const time = edgeAtPlayhead(target.time, edge, playhead);
    if (time) saveTimes(target.id, time);
    else setStatus(`The playhead is on the wrong side of the section's ${edge === "start" ? "end" : "start"}.`);
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const { key, ctrlKey, metaKey, altKey } = event;
    const shortcut = shortcutFor({ key, ctrlKey, metaKey, altKey, target });
    if (!shortcut) return;
    event.preventDefault();
    switch (shortcut) {
      case "play_pause":
        return player.togglePlay();
      case "prev_section":
        return selectSection(-1);
      case "next_section":
        return selectSection(1);
      case "approve":
        return approveFocused();
      case "set_start":
        return setEdgeAtPlayhead("start");
      case "set_end":
        return setEdgeAtPlayhead("end");
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <PlayerContext value={player}>
      <div className="review-studio">
        <section className="scroll leaf" aria-label="Lecture recording">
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
          <Timeline
            audio={audio}
            onSeek={seek}
            audioUrl={lecture.audioUrl}
            durationSec={lecture.durationSec}
            sections={timelineSections}
            focusedId={focusedId}
            onFocus={(id) => {
              setChosenId(id);
              setStatus(null);
            }}
            onMove={saveTimes}
            status={status}
          />
          <p className="shortcut-help">Keys: {SHORTCUT_HELP}</p>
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
                      <span className={SEALS[section.review.kind].className}>
                        {section.review.kind === "drafted" && section.review.draft.model === TEMPLATE_MODEL
                          ? "Imported"
                          : SEALS[section.review.kind].label}
                      </span>
                      <span className="meta">
                        {formatTimeRange(section.time)} ·{" "}
                        {section.origin.kind === "moderator" ? `added by ${section.origin.by}` : "verse matcher"}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <SectionComposer lectureId={lecture.id} suggestions={suggestions} />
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
                  transcriptName={lecture.transcriptName}
                />
              </div>
            ))}
          </section>
        </div>
      </div>
    </PlayerContext>
  );
}
