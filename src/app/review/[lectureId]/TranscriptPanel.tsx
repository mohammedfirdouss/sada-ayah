"use client";

import { useEffect, useRef, type RefObject } from "react";
import { wordAt, wordRuns, type SpokenWord } from "./transcript-view";
import { usePlayer } from "./player";
import { useMediaTime } from "./useMediaTime";

/** The selected section's transcript, following the recording word by word. Recited Arabic reads right to left. */
export function TranscriptPanel({
  audio,
  words,
  onSeek,
}: {
  readonly audio: RefObject<HTMLAudioElement | null>;
  readonly words: readonly SpokenWord[];
  readonly onSeek: (seconds: number) => void;
}) {
  const now = useMediaTime(audio);
  const player = usePlayer();
  const current = wordAt(words, now);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = box.current;
    const word = container?.querySelector<HTMLElement>(".word.now");
    if (!container || !word) return;
    const top = word.offsetTop - container.offsetTop;
    if (top < container.scrollTop || top > container.scrollTop + container.clientHeight - word.offsetHeight) {
      container.scrollTo({ top: top - container.clientHeight / 3, behavior: "smooth" });
    }
  }, [current]);

  if (words.length === 0) return null;
  return (
    <section className="transcript card" aria-labelledby="transcript-heading">
      <h3 id="transcript-heading" className="field-label">
        Transcript · {words.length} words
      </h3>
      {player.hasAudio && <p className="field-hint">Click a word to jump the recording to it.</p>}
      <div ref={box} className="transcript-words">
        {wordRuns(words).map((run) => (
          <span key={run.first} dir={run.arabic ? "rtl" : "ltr"} lang={run.arabic ? "ar" : undefined} className={run.arabic ? "arabic-run" : undefined}>
            {run.words.map((word, i) => {
              const index = run.first + i;
              return (
                <button
                  key={index}
                  type="button"
                  className={`word${index === current ? " now" : ""}`}
                  aria-current={index === current ? "true" : undefined}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSeek(word.start)}
                >
                  {word.text}
                </button>
              );
            })}{" "}
          </span>
        ))}
      </div>
    </section>
  );
}
