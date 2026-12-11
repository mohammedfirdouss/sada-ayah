"use client";

import type { SyntheticEvent } from "react";

type ClipPlayerProps = {
  readonly src: string;
  readonly start: number;
  readonly end: number;
  readonly label: string;
};

/**
 * Plays one section of a lecture. The media fragment seeks to the start; the handlers stop at the
 * end and send a replay back to the start, which browsers do not all do for a fragment.
 */
export function ClipPlayer({ src, start, end, label }: ClipPlayerProps) {
  const onPlay = (e: SyntheticEvent<HTMLAudioElement>) => {
    const audio = e.currentTarget;
    if (audio.currentTime < start - 1 || audio.currentTime >= end) audio.currentTime = start;
  };
  const onTimeUpdate = (e: SyntheticEvent<HTMLAudioElement>) => {
    const audio = e.currentTarget;
    if (!audio.paused && audio.currentTime >= end) audio.pause();
  };

  return (
    <audio
      className="audio-player"
      controls
      preload="metadata"
      src={`${src}#t=${Math.floor(start)},${Math.ceil(end)}`}
      aria-label={label}
      onPlay={onPlay}
      onTimeUpdate={onTimeUpdate}
    />
  );
}
