"use client";

import { useRef, useState } from "react";
import type { VerseRecitation } from "@/quran/content";

type RecitationPlayerProps = {
  readonly verseLabel: string;
  readonly recitations: readonly VerseRecitation[];
};

/** Plays only on a click: preload="none" and no autoplay, so opening a verse downloads no audio. */
export function RecitationPlayer({ verseLabel, recitations }: RecitationPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [reciterId, setReciterId] = useState(recitations[0].reciterId);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = recitations.find((r) => r.reciterId === reciterId) ?? recitations[0];

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      setFailed(false);
      audio.play().catch(() => setFailed(true));
    } else {
      audio.pause();
    }
  }

  function chooseReciter(id: number) {
    audioRef.current?.pause();
    setReciterId(id);
    setFailed(false);
  }

  return (
    <div className="recitation">
      <button type="button" className="link-button play" onClick={toggle}>
        <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span> {playing ? "Pause recitation" : "Play recitation"}
      </button>
      {recitations.length > 1 && (
        <label className="reciter">
          <span className="visually-hidden">Reciter</span>
          <select value={reciterId} onChange={(e) => chooseReciter(Number(e.target.value))}>
            {recitations.map((r) => (
              <option key={r.reciterId} value={r.reciterId}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <audio
        ref={audioRef}
        src={current.audioUrl}
        preload="none"
        aria-label={`Recitation of ${verseLabel} by ${current.name}`}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setFailed(true);
        }}
      />
      {failed && (
        <p className="field-error" role="alert">
          The recitation could not be played. Check your connection and try again.
        </p>
      )}
    </div>
  );
}
