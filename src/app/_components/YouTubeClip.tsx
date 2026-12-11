"use client";

import { useState } from "react";
import type { TimeRange, YouTubeVideoId } from "@/domain/types";
import { youtubeEmbedUrl, youtubeThumbnailUrl } from "@/domain/youtube";
import { formatTime } from "./format";

/**
 * A thumbnail button until pressed, so a page of clips loads no YouTube player and costs a reader
 * on mobile data only the small thumbnails.
 */
export function YouTubeClip({
  videoId,
  time,
  label,
}: {
  readonly videoId: YouTubeVideoId;
  readonly time: TimeRange;
  readonly label: string;
}) {
  const [playing, setPlaying] = useState(false);

  if (playing) {
    return (
      <div className="yt-frame">
        <iframe
          src={youtubeEmbedUrl(videoId, time)}
          title={label}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  }

  return (
    <button type="button" className="yt-facade" onClick={() => setPlaying(true)} aria-label={`Play ${label}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- next/image would download and re-host YouTube's thumbnail. */}
      <img src={youtubeThumbnailUrl(videoId)} alt="" width={320} height={180} loading="lazy" decoding="async" />
      <span className="yt-play" aria-hidden="true" />
      <span className="yt-from">Play from {formatTime(time.start)}</span>
    </button>
  );
}
