import type { Brand, LectureId } from "../domain/types";

export type AudioId = Brand<string, "AudioId">;

export const PART_SIZE = 2 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 200 * 1024 * 1024;
/** Cap per 206 response. Browsers ask again for the rest. */
export const MAX_RESPONSE_BYTES = 4 * PART_SIZE;

export type AudioMime =
  | "audio/mpeg"
  | "audio/aac"
  | "audio/mp4"
  | "audio/ogg"
  | "audio/wav"
  | "audio/webm";

/** Inclusive, already clamped to the object's size. */
export type ByteRange = { readonly start: number; readonly end: number };

export type RangeDecision =
  | { readonly kind: "full" }
  | { readonly kind: "partial"; readonly range: ByteRange }
  | { readonly kind: "unsatisfiable" };

const AUDIO_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseAudioId(value: string): AudioId | null {
  return AUDIO_ID_RE.test(value) ? (value as AudioId) : null;
}

/** Derived, so finishing an upload twice inserts the same lecture and the audio route needs no lookup table. */
export function lectureIdForAudio(id: AudioId): LectureId {
  return `lec_${id}` as LectureId;
}

export function audioUrlFor(id: AudioId): string {
  return `/api/audio/${id}`;
}

/**
 * Single-range "bytes=a-b", "bytes=a-" or "bytes=-n". A multi-range header is answered with its
 * first range, and a malformed header is ignored (both allowed by RFC 9110).
 */
export function parseRangeHeader(header: string | null, total: number): RangeDecision {
  const match = header ? /^bytes=\s*(\d*)-(\d*)\s*(?:,|$)/.exec(header.trim()) : null;
  if (!match || (match[1] === "" && match[2] === "")) return { kind: "full" };

  let start: number;
  let end: number;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (suffix === 0) return { kind: "unsatisfiable" };
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? total - 1 : Number(match[2]);
    if (start >= total) return { kind: "unsatisfiable" };
    if (end < start) return { kind: "full" };
  }
  end = Math.min(end, total - 1, start + MAX_RESPONSE_BYTES - 1);
  return { kind: "partial", range: { start, end } };
}

const ascii = (head: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...head.subarray(from, to));

/** Content-Type comes from the bytes, never from the client. */
export function sniffAudioMime(head: Uint8Array): AudioMime | null {
  if (head.length < 12) return null;
  if (ascii(head, 0, 3) === "ID3") return "audio/mpeg";
  if (ascii(head, 4, 8) === "ftyp") return "audio/mp4";
  if (ascii(head, 0, 4) === "OggS") return "audio/ogg";
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WAVE") return "audio/wav";
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return "audio/webm";
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) {
    const layer = (head[1] >> 1) & 0b11;
    if (layer !== 0) return "audio/mpeg";
    if ((head[1] & 0xf0) === 0xf0) return "audio/aac";
  }
  return null;
}

/** Which parts, and which byte slice of each (inclusive, part-relative), cover `range`. */
export function partsForRange(
  range: ByteRange,
  partSize: number
): ReadonlyArray<{ readonly seq: number; readonly from: number; readonly to: number }> {
  const out: { seq: number; from: number; to: number }[] = [];
  for (let seq = Math.floor(range.start / partSize); seq * partSize <= range.end; seq++) {
    const partStart = seq * partSize;
    out.push({
      seq,
      from: Math.max(range.start, partStart) - partStart,
      to: Math.min(range.end, partStart + partSize - 1) - partStart,
    });
  }
  return out;
}

export function partPlan(byteLength: number, partSize: number = PART_SIZE) {
  const partCount = Math.ceil(byteLength / partSize);
  return {
    partCount,
    expectedLength: (seq: number) =>
      seq < partCount - 1 ? partSize : byteLength - partSize * (partCount - 1),
  };
}
