import { SURAH_NAMES } from "../ask/question";
import { applyCommand, newUploadedLecture, parseUploadMeta, parseVerseRangeInput } from "./lecture-commands";
import { review } from "./review";
import type {
  Draft,
  Lecture,
  LectureId,
  Localized,
  Seconds,
  StaffName,
  VerseRange,
  YouTubeChannel,
  YouTubeVideoId,
} from "./types";
import { lectureId, TEMPLATE_MODEL } from "./types";
import { ordinalToChapterVerse } from "./verses";
import { parseYouTubeVideoId } from "./youtube";

export const MAX_IMPORT_ITEMS = 50;

export type ImportItem = {
  readonly id: LectureId;
  readonly videoId: YouTubeVideoId;
  readonly title: string;
  readonly speaker: string;
  readonly language: ImportLanguage;
  readonly recordedOn: string;
  readonly durationSec: Seconds;
  readonly verses: VerseRange;
  readonly evidence: string;
};

/** Yoruba is left out: the import template has no checked Yoruba text. */
export type ImportLanguage = "ha" | "en" | "ig";

export type ImportSkip = { readonly label: string; readonly reason: string };

export type ParsedImport = { readonly items: readonly ImportItem[]; readonly skipped: readonly ImportSkip[] };

/** Refuses the whole file when it is not JSON, not an array, or has too many items; otherwise skips bad items one by one. */
export function parseImport(raw: string, today: string): { ok: true; value: ParsedImport } | { ok: false; reason: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "That is not valid JSON." };
  }
  if (!Array.isArray(data)) return { ok: false, reason: "The JSON must be an array of lectures." };
  if (data.length > MAX_IMPORT_ITEMS) {
    return { ok: false, reason: `Import at most ${MAX_IMPORT_ITEMS} lectures at a time (this file has ${data.length}).` };
  }
  const items: ImportItem[] = [];
  const skipped: ImportSkip[] = [];
  const seen = new Set<string>();
  data.forEach((entry: unknown, index) => {
    const item = parseItem(entry, today);
    const label = labelOf(entry, index);
    if (!item.ok) skipped.push({ label, reason: item.reason });
    else if (seen.has(item.value.id)) skipped.push({ label, reason: "Listed twice in this file." });
    else {
      seen.add(item.value.id);
      items.push(item.value);
    }
  });
  return { ok: true, value: { items, skipped } };
}

function labelOf(entry: unknown, index: number): string {
  const v = entry && typeof entry === "object" ? (entry as Record<string, unknown>).videoId : undefined;
  return typeof v === "string" && v ? v.slice(0, 20) : `item ${index + 1}`;
}

function parseItem(entry: unknown, today: string): { ok: true; value: ImportItem } | { ok: false; reason: string } {
  if (!entry || typeof entry !== "object") return { ok: false, reason: "Not an object." };
  const e = entry as Record<string, unknown>;
  const videoId = typeof e.videoId === "string" ? parseYouTubeVideoId(e.videoId) : null;
  if (!videoId) return { ok: false, reason: "Invalid videoId (11 characters: letters, digits, - or _)." };
  if (e.language !== "ha" && e.language !== "en" && e.language !== "ig") {
    return { ok: false, reason: "language must be \"ha\", \"en\" or \"ig\"." };
  }
  const recordedOn = typeof e.recordedOn === "string" && e.recordedOn ? e.recordedOn : e.uploadDate;
  const meta = parseUploadMeta({ ...e, recordedOn }, today);
  if (!meta.ok) return { ok: false, reason: Object.values(meta.error).join(" ") };
  const verses = parseVerseRangeInput(`${String(e.surah)}:${String(e.fromVerse)}-${String(e.toVerse)}`);
  if (!verses) return { ok: false, reason: "Invalid verse range." };
  const evidence = typeof e.evidence === "string" ? e.evidence.trim().slice(0, 500) : "";
  return {
    ok: true,
    value: {
      id: lectureId(`yt_${videoId}`),
      videoId,
      title: meta.value.title,
      speaker: meta.value.speaker,
      language: e.language,
      recordedOn: meta.value.recordedOn,
      durationSec: meta.value.durationSec,
      verses,
      evidence,
    },
  };
}

/** Fixed, factual text: Hausa lectures get Hausa and English; English and Igbo lectures English only. */
export function templateSummary(language: ImportLanguage, speaker: string, verses: VerseRange): Localized {
  const from = ordinalToChapterVerse(verses.from);
  const to = ordinalToChapterVerse(verses.to);
  const surah = SURAH_NAMES[from.chapter - 1];
  const haVerses = from.verse === to.verse ? `aya ta ${from.verse}` : `aya ta ${from.verse} zuwa ta ${to.verse}`;
  const enVerses = from.verse === to.verse ? `${from.chapter}:${from.verse}` : `${from.chapter}:${from.verse}–${to.verse}`;
  const en = `In this lesson, ${speaker} explains ${surah} ${enVerses}. Listen to the lesson for the full explanation.`;
  if (language !== "ha") return { en };
  const ha = `A wannan darasi, ${speaker} ya yi bayanin ${surah} ${haVerses}. Ku saurari darasin domin jin cikakken bayaninsa.`;
  return { ha, en };
}

/**
 * The new lecture with one whole-recording section, its summary filled from the template and left
 * in `drafted`: open, so nothing is public until a moderator approves it.
 */
export function importedLecture(
  item: ImportItem,
  channel: YouTubeChannel | null,
  actor: { readonly name: StaffName; readonly at: string }
): Lecture {
  const { videoId, title, speaker, language, recordedOn, durationSec, verses } = item;
  const lecture = newUploadedLecture(item.id, { kind: "youtube", videoId, channel }, {
    title,
    speaker,
    language,
    recordedOn,
    durationSec,
  });
  const added = applyCommand(lecture, { kind: "add_section", verses, time: { start: 0 as Seconds, end: durationSec } }, actor);
  if (!added.ok) throw new Error(`import: ${added.error.kind}`);
  const section = added.value.sections[0];
  const draft: Draft = {
    summary: templateSummary(language, speaker, verses),
    model: TEMPLATE_MODEL,
    createdAt: actor.at,
    source: { kind: "notes", text: `From the video title: ${item.evidence}`, by: actor.name },
  };
  const next = review(section.review, { kind: "draft_ready", draft });
  if (!next.ok) throw new Error(`import: ${next.reason}`);
  return { ...added.value, sections: [{ ...section, review: next.state }] };
}
