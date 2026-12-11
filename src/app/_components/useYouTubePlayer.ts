"use client";

import { useEffect, useRef, useState } from "react";
import type { YouTubeVideoId } from "@/domain/types";

type YTPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  getPlayerState(): number;
  destroy(): void;
};

type YTNamespace = {
  Player: new (
    element: HTMLElement,
    options: {
      host: string;
      videoId: string;
      width: string;
      height: string;
      playerVars: Record<string, number>;
      events: { onReady: () => void; onError: () => void };
    }
  ) => YTPlayer;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<YTNamespace> | null = null;
/** YT.PlayerState.PLAYING */
const PLAYING = 1;

function loadIframeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  api ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT!);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      api = null;
      reject(new Error("The YouTube player could not load."));
    };
    document.head.append(script);
  });
  return api;
}

export type YouTubePlayerState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  /** `duration` is null while YouTube does not know it, as for a stream that is still live. */
  | {
      readonly status: "ready";
      readonly duration: number | null;
      currentTime(): number;
      playFrom(seconds: number): void;
      togglePlay(): void;
    };

/**
 * A YouTube IFrame API player on the privacy-enhanced domain, mounted inside `ref`. The API
 * replaces its target element, so the target is a child the hook owns, not React's div.
 */
export function useYouTubePlayer(videoId: YouTubeVideoId | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ videoId: YouTubeVideoId; value: YouTubePlayerState } | null>(null);

  useEffect(() => {
    const container = ref.current;
    if (!videoId || !container) return;
    let cancelled = false;
    let player: YTPlayer | null = null;
    const target = document.createElement("div");
    container.append(target);
    const set = (value: YouTubePlayerState) => {
      if (!cancelled) setState({ videoId, value });
    };
    loadIframeApi().then(
      (YT) => {
        if (cancelled) return;
        player = new YT.Player(target, {
          host: "https://www.youtube-nocookie.com",
          videoId,
          width: "100%",
          height: "100%",
          playerVars: { rel: 0, playsinline: 1 },
          events: {
            onReady: () => {
              const p = player!;
              set({
                status: "ready",
                duration: p.getDuration() > 0 ? p.getDuration() : null,
                currentTime: () => p.getCurrentTime(),
                playFrom: (seconds) => {
                  p.seekTo(seconds, true);
                  p.playVideo();
                },
                togglePlay: () => (p.getPlayerState() === PLAYING ? p.pauseVideo() : p.playVideo()),
              });
            },
            onError: () => set({ status: "failed" }),
          },
        });
      },
      () => set({ status: "failed" })
    );
    return () => {
      cancelled = true;
      player?.destroy();
      container.replaceChildren();
    };
  }, [videoId]);

  const value: YouTubePlayerState =
    state && state.videoId === videoId ? state.value : { status: "loading" };
  return { ref, state: value };
}
