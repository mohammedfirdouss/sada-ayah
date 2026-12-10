import type { TimeRange, VerseRange } from "@/domain/types";
import { ordinalToChapterVerse, verseOrdinal } from "@/domain/verses";

export function formatTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const rem = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

/** "2026-12-11 14:02 UTC": the same for every moderator, whatever their timezone. */
export function formatInstant(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function formatTimeRange(time: TimeRange): string {
  return `${formatTime(time.start)} – ${formatTime(time.end)}`;
}

export function expandVerseRange(
  range: VerseRange
): Array<{ chapter: number; verse: number; label: string; href: string }> {
  const items: Array<{ chapter: number; verse: number; label: string; href: string }> = [];
  for (let ord = range.from; ord <= range.to; ord++) {
    const { chapter, verse } = ordinalToChapterVerse(verseOrdinal(ord));
    items.push({
      chapter,
      verse,
      label: `${chapter}:${verse}`,
      href: `/verse/${chapter}/${verse}`,
    });
  }
  return items;
}
