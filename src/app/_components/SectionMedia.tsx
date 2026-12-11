import { audioUrlFor } from "@/audio/bytes";
import type { LectureMedia, TimeRange } from "@/domain/types";
import { youtubeWatchUrl } from "@/domain/youtube";
import { YouTubeClip } from "./YouTubeClip";

/** One section's clip, cut from the lecture's recording by the section's times. Null when there is no recording. */
export function SectionMedia({
  media,
  time,
  label,
}: {
  readonly media: LectureMedia;
  readonly time: TimeRange;
  readonly label: string;
}) {
  switch (media.kind) {
    case "none":
      return null;
    case "audio":
      return (
        <audio
          className="audio-player"
          controls
          preload="none"
          src={`${audioUrlFor(media.audioId)}#t=${Math.floor(time.start)},${Math.ceil(time.end)}`}
          aria-label={label}
        />
      );
    case "youtube":
      return (
        <>
          <YouTubeClip videoId={media.videoId} time={time} label={label} />
          <p className="yt-credit">
            {media.channel ? (
              <>
                Video by{" "}
                <a href={media.channel.url} target="_blank" rel="noopener noreferrer">
                  {media.channel.name}
                </a>
                {" · "}
              </>
            ) : null}
            <a href={youtubeWatchUrl(media.videoId, time.start)} target="_blank" rel="noopener noreferrer">
              Watch on YouTube
            </a>
          </p>
        </>
      );
  }
}
