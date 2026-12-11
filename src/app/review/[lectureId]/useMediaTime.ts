"use client";

import { useEffect, useState, type RefObject } from "react";

/** The element's current time, every animation frame while it plays and on each seek, rounded to 50 ms. */
export function useMediaTime(media: RefObject<HTMLMediaElement | null>): number {
  const [time, setTime] = useState(0);
  useEffect(() => {
    const el = media.current;
    if (!el) return;
    let frame = 0;
    const read = () => setTime(Math.round(el.currentTime * 20) / 20);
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
  }, [media]);
  return time;
}
