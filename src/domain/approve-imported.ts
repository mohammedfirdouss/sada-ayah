import { sectionStamp, type SectionStamp } from "./lecture-commands";
import { sameLocalized } from "./localized";
import type { Lecture, Localized, SectionId } from "./types";
import { TEMPLATE_MODEL } from "./types";
import { templateSummary } from "./youtube-import";

export type ImportedApproval = { readonly sectionId: SectionId; readonly seen: SectionStamp; readonly summary: Localized };

/**
 * Sections still holding the untouched import template: drafted, by the template, with the text the
 * template gives for the lecture's current speaker and verses. Anything a moderator changed is left out.
 */
export function unchangedImportedSections(lecture: Lecture): ImportedApproval[] {
  const { language } = lecture;
  if (language !== "ha" && language !== "en" && language !== "ig") return [];
  return lecture.sections.flatMap((section) => {
    const { review } = section;
    if (review.kind !== "drafted" || review.job || review.draft.model !== TEMPLATE_MODEL) return [];
    if (!sameLocalized(review.draft.summary, templateSummary(language, lecture.speaker, section.verses))) return [];
    return [{ sectionId: section.id, seen: sectionStamp(section), summary: review.draft.summary }];
  });
}
