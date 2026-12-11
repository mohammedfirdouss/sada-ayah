"use client";

import { useEffect, useEffectEvent, useState, type RefObject } from "react";
import { usePlayer } from "./player";

const YOUTUBE_POLL_MS = 200;

const rounded = (seconds: number) => Math.round(seconds * 20) / 20;

/**
 * The recording's current time, rounded to 50 ms. An audio element is read every animation frame while it
 * plays and on each seek. A YouTube video sends no time events to the page, so its player is polled instead.
 */
export function useMediaTime(media: RefObject<HTMLMediaElement | null>): number {
  const [time, setTime] = useState(0);
  const player = usePlayer();
  const readPlayer = useEffectEvent(() => player.currentTime());

  useEffect(() => {
    const el = media.current;
    if (el) return followElement(el, setTime);
    if (!player.hasAudio) return;
    const timer = setInterval(() => {
      const now = readPlayer();
      if (now !== null) setTime(rounded(now));
    }, YOUTUBE_POLL_MS);
    return () => clearInterval(timer);
  }, [media, player.hasAudio]);
  return time;
}

function followElement(el: HTMLMediaElement, setTime: (seconds: number) => void): () => void {
  let frame = 0;
  const read = () => setTime(rounded(el.currentTime));
  const loop = () => {
    read();
    frame = requestAnimationFrame(loop);
  };
  const play = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(loop);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    read();
  };
  el.addEventListener("play", play);
  el.addEventListener("pause", stop);
  el.addEventListener("ended", stop);
  el.addEventListener("seeked", read);
  el.addEventListener("loadedmetadata", read);
  if (!el.paused) play();
  return () => {
    cancelAnimationFrame(frame);
    el.removeEventListener("play", play);
    el.removeEventListener("pause", stop);
    el.removeEventListener("ended", stop);
    el.removeEventListener("seeked", read);
    el.removeEventListener("loadedmetadata", read);
  };
}
