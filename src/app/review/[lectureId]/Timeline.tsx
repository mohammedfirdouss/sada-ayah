"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { formatTime } from "@/app/_components/format";
import type { Section, SectionId } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { loadPeaks } from "./load-peaks";
import { barHeights } from "./peaks";
import { moveEdge, percentOf, ticks, timeAt, viewAround, type Edge, type Span } from "./timeline-geometry";
import { useMediaTime } from "./useMediaTime";

type Wave =
  | { readonly kind: "loading"; readonly peaks: Float32Array | null; readonly fraction: number }
  | { readonly kind: "ready"; readonly peaks: Float32Array }
  | { readonly kind: "unavailable" };

export type TimelineSection = {
  readonly id: SectionId;
  readonly section: Section;
  /** What to draw: the saved times, or a save still on its way. */
  readonly time: Span;
  /** Open and not drafting, so the moderator may move its edges. */
  readonly movable: boolean;
};

const BLOCK_CLASS: Record<Section["review"]["kind"], string> = {
  awaiting_draft: "aw",
  drafted: "dr",
  unpublished: "dr",
  approved: "ok",
  rejected: "rj",
};

function useWave(audioUrl: string, durationSec: number): Wave {
  const [wave, setWave] = useState<Wave>(() => (audioUrl ? { kind: "loading", peaks: null, fraction: 0 } : { kind: "unavailable" }));
  useEffect(() => {
    if (!audioUrl || typeof OfflineAudioContext === "undefined") return;
    const abort = new AbortController();
    loadPeaks(audioUrl, durationSec, abort.signal, (peaks, fraction) => setWave({ kind: "loading", peaks, fraction })).then(
      (peaks) => setWave({ kind: "ready", peaks }),
      () => {
        if (!abort.signal.aborted) setWave({ kind: "unavailable" });
      }
    );
    return () => abort.abort();
  }, [audioUrl, durationSec]);
  return wave;
}

function Waveform({ wave, view, played, focused }: { wave: Wave; view: Span; played: number; focused: Span | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const peaks = wave.kind === "unavailable" ? null : wave.peaks;
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !peaks || width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const height = el.clientHeight;
    el.width = width * dpr;
    el.height = height * dpr;
    ctx.scale(dpr, dpr);
    const style = getComputedStyle(el);
    const colors = {
      played: style.getPropertyValue("--rubric"),
      focused: style.getPropertyValue("--ink-2"),
      rest: style.getPropertyValue("--dot"),
    };
    const step = 3;
    const bars = barHeights(peaks, view.start, view.end, Math.floor(width / step));
    const secondsPerBar = (view.end - view.start) / bars.length;
    bars.forEach((h, i) => {
      const at = view.start + (i + 0.5) * secondsPerBar;
      ctx.fillStyle = at < played ? colors.played : focused && at >= focused.start && at < focused.end ? colors.focused : colors.rest;
      const barHeight = Math.max(1, h * height);
      ctx.fillRect(i * step, (height - barHeight) / 2, step - 1, barHeight);
    });
  }, [wave, peaks, width, view.start, view.end, played, focused]);

  return <canvas ref={canvas} className="wave-canvas" />;
}

export function Timeline({
  audio,
  onSeek,
  audioUrl,
  durationSec,
  sections,
  focusedId,
  onFocus,
  onMove,
  status,
}: {
  readonly audio: RefObject<HTMLAudioElement | null>;
  readonly onSeek: (seconds: number) => void;
  readonly audioUrl: string;
  readonly durationSec: number;
  readonly sections: readonly TimelineSection[];
  readonly focusedId: SectionId | null;
  readonly onFocus: (id: SectionId) => void;
  readonly onMove: (id: SectionId, time: Span) => void;
  readonly status: string | null;
}) {
  const wave = useWave(audioUrl, durationSec);
  const now = useMediaTime(audio);
  const [drag, setDrag] = useState<{ id: SectionId; edge: Edge; time: Span } | null>(null);

  const focused = sections.find((s) => s.id === focusedId) ?? null;
  const view = viewAround(focused?.time ?? null, durationSec);
  const whole = { start: 0, end: durationSec };
  const timeOf = (s: TimelineSection) => (drag?.id === s.id ? drag.time : s.time);
  const visible = sections.filter((s) => timeOf(s).end > view.start && timeOf(s).start < view.end);

  function pointerTime(clientX: number, span: Span, el: Element | null): number {
    const rect = el?.getBoundingClientRect();
    return rect ? timeAt((clientX - rect.left) / rect.width, span) : span.start;
  }

  const left = (s: Span, span: Span) => `${Math.max(0, percentOf(s.start, span))}%`;
  const width = (s: Span, span: Span) =>
    `${Math.min(100, percentOf(s.end, span)) - Math.max(0, percentOf(s.start, span))}%`;

  const progress = wave.kind === "loading" ? Math.round(wave.fraction * 100) : null;

  return (
    <div className="timeline">
      <div
        className="overview"
        aria-hidden="true"
        onClick={(e) => onSeek(pointerTime(e.clientX, whole, e.currentTarget))}
      >
        {sections.map((s) => (
          <span key={s.id} className={`ov ${BLOCK_CLASS[s.section.review.kind]}`} style={{ left: left(s.time, whole), width: width(s.time, whole) }} />
        ))}
        <span className="ov-view" style={{ left: left(view, whole), width: width(view, whole) }} />
        <span className="ov-needle" style={{ left: `${percentOf(now, whole)}%` }} />
      </div>

      <div className="lane" aria-hidden="true" onClick={(e) => onSeek(pointerTime(e.clientX, view, e.currentTarget))}>
        {wave.kind === "unavailable" ? <div className="time-bar" /> : <Waveform wave={wave} view={view} played={now} focused={focused ? timeOf(focused) : null} />}
        {visible.map((s) => {
          const time = timeOf(s);
          const isFocused = s.id === focusedId;
          return (
            <span
              key={s.id}
              className={`blk ${BLOCK_CLASS[s.section.review.kind]}${isFocused ? " sel" : ""}`}
              style={{ left: left(time, view), width: width(time, view) }}
              onClick={() => onFocus(s.id)}
            >
              <b>{formatVerseRange(s.section.verses)}</b>
              {isFocused &&
                s.movable &&
                (["start", "end"] as const).map((edge) => (
                  <i
                    key={edge}
                    className={`handle handle-${edge}`}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({ id: s.id, edge, time });
                    }}
                    onPointerMove={(e) => {
                      if (drag?.id !== s.id) return;
                      setDrag({ ...drag, time: moveEdge(drag.time, edge, pointerTime(e.clientX, view, e.currentTarget.closest(".lane")), durationSec) });
                    }}
                    onPointerUp={() => {
                      if (drag && (drag.time.start !== s.time.start || drag.time.end !== s.time.end)) onMove(s.id, drag.time);
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                  />
                ))}
            </span>
          );
        })}
        {now >= view.start && now <= view.end && <span className="needle" style={{ left: `${percentOf(now, view)}%` }} />}
      </div>

      <div className="scale" aria-hidden="true">
        {ticks(view, 5).map((t, i) => (
          <span key={i}>{formatTime(t)}</span>
        ))}
      </div>
      <p className="timeline-status" role="status">
        {drag
          ? `${drag.edge === "start" ? "Start" : "End"} ${formatTime(drag.edge === "start" ? drag.time.start : drag.time.end)}`
          : (status ??
            (progress !== null
              ? `Drawing the waveform… ${progress}%`
              : wave.kind === "unavailable" && audioUrl
                ? "The waveform could not be drawn for this file, so the timeline shows times only."
                : focused?.movable
                  ? "Drag the edges of the selected section to change where it starts and ends."
                  : null))}
      </p>
    </div>
  );
}
