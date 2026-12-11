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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-03-05" or an ISO instant → "5 Mar 2026", read in UTC so it never shifts a day. */
export function formatDate(value: string): string {
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** 6120 → "1 h 42 min", 3480 → "58 min". */
export function formatDuration(sec: number): string {
  const mins = Math.round(Math.max(0, sec) / 60);
  const hours = Math.floor(mins / 60);
  return hours > 0 ? `${hours} h ${String(mins % 60).padStart(2, "0")} min` : `${mins} min`;
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function arabicNumber(n: number): string {
  return String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]);
}
