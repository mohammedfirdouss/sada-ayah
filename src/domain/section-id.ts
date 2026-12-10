import { createHash } from "node:crypto";
import type { LectureId, Seconds, SectionId, VerseRange } from "./types";

export function deriveSectionId(
  lecId: LectureId,
  verses: VerseRange,
  startSec: Seconds
): SectionId {
  const canonicalStart = Math.round(startSec * 100) / 100;
  const hash = createHash("sha256")
    .update(`${lecId}|${verses.from}-${verses.to}|${canonicalStart.toFixed(2)}`)
    .digest("hex")
    .slice(0, 16);
  return `sec_${hash}` as SectionId;
}
