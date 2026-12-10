import {
  parseVerseRangeInput,
  type CommandError,
  type LectureCommand,
  type SectionStamp,
} from "@/domain/lecture-commands";
import { parseLocalized } from "@/domain/localized";
import { lectureId, seconds, sectionId, type LectureId, type Section } from "@/domain/types";

export const MAX_REASON_CHARS = 500;

export type ParsedReviewForm = { readonly lectureId: LectureId; readonly command: LectureCommand };

/** FormData -> LectureCommand. The submit button's `intent` picks the command, so one form holds several buttons. */
export function parseReviewForm(
  form: FormData
): { ok: true; value: ParsedReviewForm } | { ok: false; message: string } {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const fail = (message: string) => ({ ok: false as const, message });
  if (!text("lectureId")) return fail("The form is missing its lecture. Reload the page.");
  const id = lectureId(text("lectureId"));
  const intent = text("intent");

  if (intent === "add_section") {
    const verses = parseVerseRangeInput(text("verses"));
    if (!verses) return fail("Enter verses like 2:255 or 2:183-185, within one surah and at most 50 verses.");
    const start = parseClock(text("start"));
    const end = parseClock(text("end"));
    if (start === null || end === null) return fail("Enter start and end as minutes:seconds, for example 12:05.");
    return { ok: true, value: { lectureId: id, command: { kind: "add_section", verses, time: { start, end } } } };
  }

  if (intent !== "approve" && intent !== "reject" && intent !== "reopen") {
    return fail("Choose an action.");
  }
  if (!text("sectionId") || !text("seen")) return fail("The form is missing its section. Reload the page.");
  const target = { sectionId: sectionId(text("sectionId")), seen: text("seen") as SectionStamp };

  if (intent === "approve") {
    const summary = parseLocalized({ ha: form.get("summary_ha"), yo: form.get("summary_yo"), en: form.get("summary_en") });
    if (!summary.ok) {
      return fail(
        summary.error === "empty"
          ? "Write the summary in at least one language before approving."
          : "A summary can be at most 4000 characters."
      );
    }
    return { ok: true, value: { lectureId: id, command: { kind: "approve", ...target, summary: summary.value } } };
  }
  if (intent === "reject") {
    const reason = text("reason");
    if (!reason) return fail("Say why you are rejecting this section.");
    if (reason.length > MAX_REASON_CHARS) return fail(`Keep the reason under ${MAX_REASON_CHARS} characters.`);
    return { ok: true, value: { lectureId: id, command: { kind: "reject", ...target, reason } } };
  }
  return { ok: true, value: { lectureId: id, command: { kind: "reopen", ...target } } };
}

/** "75", "1:15", "1:01:15" or "1:15.5" -> seconds. */
export function parseClock(input: string): ReturnType<typeof seconds> | null {
  const match = /^(?:(?:(\d+):)?(\d{1,2}):)?(\d+(?:\.\d+)?)$/.exec(input.trim());
  if (!match) return null;
  const [hours, minutes, secs] = [Number(match[1] ?? 0), Number(match[2] ?? 0), Number(match[3])];
  if ((match[2] !== undefined && secs >= 60) || (match[1] !== undefined && minutes >= 60)) return null;
  return seconds(hours * 3600 + minutes * 60 + secs);
}

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function whoChanged(section: Section): string {
  switch (section.review.kind) {
    case "approved":
      return `${section.review.approval.by} approved this section at ${when(section.review.approval.at)}`;
    case "rejected":
      return `${section.review.by} rejected this section at ${when(section.review.at)}`;
    case "drafted":
      return "A new draft arrived for this section";
    case "awaiting_draft":
      return "Someone reopened this section";
  }
}

export function describeCommandError(error: CommandError): string {
  switch (error.kind) {
    case "stale":
      return `${whoChanged(error.current)} while you were editing. Your text is kept below. Check the section, then submit again.`;
    case "section_not_found":
      return "This section no longer exists. Reload the page.";
    case "illegal":
      return "That action is not allowed in the section's current state. Reload the page.";
    case "invalid":
      return error.reason;
  }
}
