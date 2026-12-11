export type Span = { readonly start: number; readonly end: number };
export type Edge = "start" | "end";

/** Shortest section a drag or a key can leave. */
export const MIN_SECTION_SEC = 1;

/** The stretch of recording the detail lane shows: the focused section with room either side, or the whole lecture. */
export function viewAround(section: Span | null, durationSec: number): Span {
  if (!section) return { start: 0, end: durationSec };
  const pad = Math.max(20, (section.end - section.start) * 0.35);
  return { start: Math.max(0, section.start - pad), end: Math.min(durationSec, section.end + pad) };
}

export function percentOf(seconds: number, view: Span): number {
  return ((seconds - view.start) / (view.end - view.start)) * 100;
}

export function timeAt(fraction: number, view: Span): number {
  const clamped = Math.min(1, Math.max(0, fraction));
  return view.start + clamped * (view.end - view.start);
}

/** Moves one edge, clamped to the recording and to MIN_SECTION_SEC from the other edge, to the hundredth. */
export function moveEdge(time: Span, edge: Edge, to: number, durationSec: number): Span {
  const round = (s: number) => Math.round(s * 100) / 100;
  return edge === "start"
    ? { start: round(Math.min(Math.max(0, to), time.end - MIN_SECTION_SEC)), end: time.end }
    : { start: time.start, end: round(Math.max(Math.min(durationSec, to), time.start + MIN_SECTION_SEC)) };
}

/** `count` evenly spaced labels across the view, ends included. */
export function ticks(view: Span, count: number): number[] {
  return Array.from({ length: count }, (_, i) => view.start + ((view.end - view.start) * i) / (count - 1));
}

/** Sets one edge to the playhead, or null when that would leave less than MIN_SECTION_SEC. */
export function edgeAtPlayhead(time: Span, edge: Edge, playhead: number): Span | null {
  const at = Math.round(playhead * 100) / 100;
  const next = edge === "start" ? { start: at, end: time.end } : { start: time.start, end: at };
  return next.end - next.start >= MIN_SECTION_SEC ? next : null;
}
