import { formatInstant } from "@/app/_components/format";
import {
  parseVerseRangeInput,
  type CommandError,
  type DetailsStamp,
  type LectureCommand,
  type SectionStamp,
} from "@/domain/lecture-commands";
import { parseLocalized } from "@/domain/localized";
import { lectureId, seconds, sectionId, type LectureId, type Section, type SectionId } from "@/domain/types";
import { MAX_NOTES_CHARS, type DraftOutcome } from "@/pipeline/draft-prompt";

export const MAX_REASON_CHARS = 500;

/** The moderator's own commands. Drafting commands come only from draftWithAi. */
export type ReviewFormCommand = Extract<
  LectureCommand,
  { kind: "add_section" | "edit_details" | "approve" | "reject" | "reopen" | "edit_time" }
>;

export type ParsedReviewForm = { readonly lectureId: LectureId; readonly command: ReviewFormCommand };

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

  if (intent === "edit_details") {
    if (!text("seen")) return fail("The form is missing its lecture details. Reload the page.");
    const details = { title: text("title"), speaker: text("speaker"), recordedOn: text("recordedOn") };
    return { ok: true, value: { lectureId: id, command: { kind: "edit_details", seen: text("seen") as DetailsStamp, details } } };
  }

  if (intent !== "approve" && intent !== "reject" && intent !== "reopen" && intent !== "edit_time") {
    return fail("Choose an action.");
  }
  if (!text("sectionId") || !text("seen")) return fail("The form is missing its section. Reload the page.");
  const target = { sectionId: sectionId(text("sectionId")), seen: text("seen") as SectionStamp };

  if (intent === "edit_time") {
    const start = parseClock(text("start"));
    const end = parseClock(text("end"));
    if (start === null || end === null) return fail("Enter start and end as minutes:seconds, for example 12:05.");
    return { ok: true, value: { lectureId: id, command: { kind: "edit_time", ...target, time: { start, end } } } };
  }

  if (intent === "approve") {
    const summary = parseLocalized({ ha: form.get("summary_ha"), yo: form.get("summary_yo"), en: form.get("summary_en"), ig: form.get("summary_ig") });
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

function whoChanged(section: Section): string {
  switch (section.review.kind) {
    case "approved":
      return `${section.review.approval.by} approved this section at ${formatInstant(section.review.approval.at)}`;
    case "rejected":
      return `${section.review.by} rejected this section at ${formatInstant(section.review.at)}`;
    case "drafted":
      return "A new draft arrived for this section";
    case "awaiting_draft":
      return "Someone reopened this section";
    case "unpublished":
      return "Someone unpublished this section";
  }
}

export function describeCommandError(error: CommandError): string {
  switch (error.kind) {
    case "stale":
      return `${whoChanged(error.current)} while you were editing. Your text is kept below. Check the section, then submit again.`;
    case "stale_details":
      return error.edited
        ? `${error.edited.by} changed the lecture's details at ${formatInstant(error.edited.at)} while you were editing. Check them, then save again.`
        : "The lecture's details changed while you were editing. Check them, then save again.";
    case "section_not_found":
      return "This section no longer exists. Reload the page.";
    case "illegal":
      return "That action is not allowed in the section's current state. Reload the page.";
    case "invalid":
      return error.reason;
  }
}

export type ParsedDraftForm = {
  readonly lectureId: LectureId;
  readonly sectionId: SectionId;
  readonly seen: SectionStamp;
  readonly notes: string;
};

export function parseDraftForm(form: FormData): { ok: true; value: ParsedDraftForm } | { ok: false; message: string } {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  if (!text("lectureId") || !text("sectionId") || !text("seen")) {
    return { ok: false, message: "The form is missing its section. Reload the page." };
  }
  const notes = text("notes");
  if (notes.length > MAX_NOTES_CHARS) {
    return { ok: false, message: `Keep the notes under ${MAX_NOTES_CHARS.toLocaleString("en")} characters.` };
  }
  return {
    ok: true,
    value: {
      lectureId: lectureId(text("lectureId")),
      sectionId: sectionId(text("sectionId")),
      seen: text("seen") as SectionStamp,
      notes,
    },
  };
}

const DRAFT_FAILURES: Record<Extract<DraftOutcome, { kind: "failed" }>["failure"], string> = {
  timeout: "Claude took too long to answer. Try again, or write the summary yourself.",
  api: "Could not reach Claude just now. Try again in a minute, or write the summary yourself.",
  rejected:
    "Claude rejected the request, so trying again will not help. Ask whoever runs the server to check ANTHROPIC_API_KEY and the server log. Write the summary yourself for now.",
  too_long: "The draft came back too long. Shorten the notes and try again.",
  invalid_reply: "Claude's answer could not be read. Try again.",
  quoted_arabic: "The draft quoted Arabic text, which a summary must not contain. Try again.",
};

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Every outcome but a successful draft, as a sentence for the moderator. */
export function describeDraftOutcome(outcome: Exclude<DraftOutcome, { kind: "drafted" }>): string {
  switch (outcome.kind) {
    case "too_thin":
      return `Not enough of the scholar's explanation to summarise: ${sentence(outcome.reason)} Paste fuller notes, or write the summary yourself.`;
    case "refused":
      return "Claude declined to draft this section. Write the summary yourself.";
    case "failed":
      return DRAFT_FAILURES[outcome.failure];
  }
}
