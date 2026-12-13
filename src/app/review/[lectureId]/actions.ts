"use server";

import { refresh, revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireStaff } from "@/auth/session";
import { applyCommand, sectionStamp, type LectureCommand, type SectionStamp } from "@/domain/lecture-commands";
import { lectureId as toLectureId, type DraftSource, type LectureId, type Localized, type SectionId, type StaffName } from "@/domain/types";
import { publicationDiff } from "@/domain/review";
import { acceptSuggestion, dismissSuggestion } from "@/domain/timestamp-suggestions";
import { drafterFromEnv } from "@/pipeline/claude-drafter";
import { MAX_TRANSCRIPT_BYTES } from "@/pipeline/scribe";
import { importTranscript } from "@/pipeline/transcript-import";
import { draftRequestFor, sourceTextFor, type DraftRequest, type DraftSectionFn } from "@/pipeline/draft-prompt";
import { getDefaultStore } from "@/store";
import { describeCommandError, describeDraftOutcome, parseDraftForm, parseReviewForm } from "./form";
import { pathsToRevalidate } from "./public-paths";

export type ReviewActionState =
  | { readonly kind: "idle" }
  | { readonly kind: "done"; readonly message: string }
  /** `values` echoes the typed summary so a refused save never loses the moderator's writing. */
  | { readonly kind: "conflict" | "error"; readonly message: string; readonly values?: Localized };

const DONE_MESSAGES = {
  add_section: "Section added.",
  edit_details: "Details saved.",
  approve: "Saved and published.",
  reject: "Section rejected.",
  reopen: "Section reopened.",
  edit_time: "Times saved.",
} as const;

/** The one review mutation. Every command is authorized here, not only by the page that renders the form. */
export async function reviewLecture(_prev: ReviewActionState, form: FormData): Promise<ReviewActionState> {
  const rawId = form.get("lectureId");
  const staff = await requireStaff(
    "review",
    typeof rawId === "string" && rawId ? `/review/${encodeURIComponent(rawId)}` : "/review"
  );
  const values = {
    ha: String(form.get("summary_ha") ?? ""),
    yo: String(form.get("summary_yo") ?? ""),
    en: String(form.get("summary_en") ?? ""),
    ig: String(form.get("summary_ig") ?? ""),
  };

  const parsed = parseReviewForm(form);
  if (!parsed.ok) return { kind: "error", message: parsed.message, values };
  const { lectureId, command } = parsed.value;

  const store = await getDefaultStore();
  const result = await store.mutateLecture(lectureId, (lecture) =>
    applyCommand(lecture, command, { name: staff.name, at: new Date().toISOString() })
  );
  switch (result.kind) {
    case "saved":
      for (const target of pathsToRevalidate(lectureId, publicationDiff(result.before, result.after))) {
        revalidatePath(target.path, target.type);
      }
      revalidatePath("/review");
      refresh();
      return { kind: "done", message: DONE_MESSAGES[command.kind] };
    case "unchanged":
      return { kind: "done", message: "Already saved." };
    case "refused": {
      const stale = result.error.kind === "stale" || result.error.kind === "stale_details";
      if (stale) refresh();
      return { kind: stale ? "conflict" : "error", message: describeCommandError(result.error), values };
    }
    case "not_found":
      return { kind: "error", message: "This lecture no longer exists." };
    case "contended":
      return { kind: "error", message: "Busy, try again in a moment.", values };
  }
}

/**
 * Runs the verse matcher on a transcript from scripts/transcribe.py and adds its sections, all
 * unreviewed. Attaching the same file again changes nothing; a bad file changes nothing either.
 */
export async function attachTranscript(_prev: ReviewActionState, form: FormData): Promise<ReviewActionState> {
  const rawId = form.get("lectureId");
  await requireStaff("review", typeof rawId === "string" && rawId ? `/review/${encodeURIComponent(rawId)}` : "/review");
  const file = form.get("transcript");
  if (typeof rawId !== "string" || !rawId.trim()) return { kind: "error", message: "This lecture no longer exists." };
  if (!(file instanceof File) || file.size === 0) return { kind: "error", message: "Choose the transcript file." };
  if (file.size > MAX_TRANSCRIPT_BYTES) {
    return { kind: "error", message: `The transcript is larger than ${MAX_TRANSCRIPT_BYTES / 1024 / 1024} MB.` };
  }
  const text = await file.text();

  const result = await (await getDefaultStore()).mutateLecture(toLectureId(rawId), (lecture) => importTranscript(lecture, text));
  switch (result.kind) {
    case "saved": {
      const added = result.after.sections.length - result.before.sections.length;
      revalidatePath("/review");
      refresh();
      return { kind: "done", message: `Transcript attached. The verse matcher added ${added} section${added === 1 ? "" : "s"} to review.` };
    }
    case "unchanged":
      refresh();
      return { kind: "done", message: "This transcript is already attached." };
    case "refused":
      return { kind: "error", message: `Could not use this file: ${result.error}.` };
    case "not_found":
      return { kind: "error", message: "This lecture no longer exists." };
    case "contended":
      return { kind: "error", message: "Busy, try again in a moment." };
  }
}

export type DraftActionState =
  | { readonly kind: "idle" }
  /** The request is recorded on the section; the card follows its job from here. */
  | { readonly kind: "started" }
  /** `notes` echoes what the moderator pasted so a refused request never loses it. */
  | { readonly kind: "conflict" | "error"; readonly message: string; readonly notes: string };

/**
 * Records an AI draft request on the section and returns at once. The Claude call runs after the
 * response, so no request is held open for its duration. Nothing here publishes: a draft becomes
 * public only through `reviewLecture`'s approve.
 */
export async function draftWithAi(_prev: DraftActionState, form: FormData): Promise<DraftActionState> {
  const rawId = form.get("lectureId");
  const staff = await requireStaff(
    "review",
    typeof rawId === "string" && rawId ? `/review/${encodeURIComponent(rawId)}` : "/review"
  );
  const notes = String(form.get("notes") ?? "");
  const parsed = parseDraftForm(form);
  if (!parsed.ok) return { kind: "error", message: parsed.message, notes };
  const { lectureId, sectionId, seen } = parsed.value;

  const drafter = drafterFromEnv();
  if (!drafter) return { kind: "error", message: "AI drafting is off: ANTHROPIC_API_KEY is not set on the server.", notes };

  const store = await getDefaultStore();
  const stored = await store.getLecture(lectureId);
  const section = stored?.lecture.sections.find((s) => s.id === sectionId);
  if (!stored || !section) return { kind: "error", message: "This section no longer exists. Reload the page.", notes };

  const source = sourceTextFor(stored.lecture, section, parsed.value.notes);
  if (!source) {
    return {
      kind: "error",
      message: "There is no transcript for this part of the recording yet. Paste the scholar's words or your notes first.",
      notes,
    };
  }
  const recorded: DraftSource =
    source.kind === "notes" ? { kind: "notes", text: source.text, by: staff.name } : { kind: "transcript" };

  const result = await store.mutateLecture(lectureId, (lecture) =>
    applyCommand(lecture, { kind: "start_draft", sectionId, seen, source: recorded }, { name: staff.name, at: new Date().toISOString() })
  );
  switch (result.kind) {
    case "saved": {
      const started = result.after.sections.find((s) => s.id === sectionId)!;
      const request = draftRequestFor(result.after, started, source);
      after(() => finishDraft(drafter, request, { lectureId, sectionId, seen: sectionStamp(started), by: staff.name, source: recorded }));
      revalidatePath("/review");
      refresh();
      return { kind: "started" };
    }
    case "unchanged":
      return { kind: "started" };
    case "refused":
      if (result.error.kind === "stale") refresh();
      return {
        kind: result.error.kind === "stale" ? "conflict" : "error",
        message:
          result.error.kind === "illegal"
            ? "Claude is already drafting this section, or it is no longer open for drafting. Reload the page."
            : describeCommandError(result.error),
        notes,
      };
    case "not_found":
      return { kind: "error", message: "This lecture no longer exists.", notes };
    case "contended":
      return { kind: "error", message: "Busy, try again in a moment.", notes };
  }
}

/** Saves the outcome against the stamp start_draft produced, so anything a moderator did meanwhile wins. */
async function finishDraft(
  drafter: DraftSectionFn,
  request: DraftRequest,
  job: { lectureId: LectureId; sectionId: SectionId; seen: SectionStamp; by: StaffName; source: DraftSource }
): Promise<void> {
  try {
    const outcome = await drafter(request);
    const at = new Date().toISOString();
    const target = { sectionId: job.sectionId, seen: job.seen };
    const command: LectureCommand =
      outcome.kind === "drafted"
        ? { kind: "draft", ...target, draft: { summary: outcome.summary, model: outcome.model, createdAt: at, source: job.source } }
        : { kind: "draft_failed", ...target, message: describeDraftOutcome(outcome) };
    const store = await getDefaultStore();
    const result = await store.mutateLecture(job.lectureId, (lecture) => applyCommand(lecture, command, { name: job.by, at }));
    if (result.kind !== "saved") {
      console.info("AI draft outcome not saved:", result.kind, result.kind === "refused" ? result.error.kind : "");
    }
  } catch (error) {
    console.error("AI draft job failed", (error as Error)?.name);
  }
}

/** Accept or dismiss a visitor's timestamp suggestion. Staff only; accept republishes through the section commands. */
export async function handleSuggestion(form: FormData): Promise<void> {
  const rawId = String(form.get("lectureId") ?? "");
  const staff = await requireStaff("review", rawId ? `/review/${encodeURIComponent(rawId)}` : "/review");
  const suggestionId = String(form.get("suggestionId") ?? "");
  if (!rawId.trim() || !suggestionId) return;
  const id = toLectureId(rawId);
  const actor = { name: staff.name, at: new Date().toISOString() };
  const result = await (await getDefaultStore()).mutateLecture(id, (lecture) =>
    form.get("intent") === "accept" ? acceptSuggestion(lecture, suggestionId, actor) : dismissSuggestion(lecture, suggestionId)
  );
  if (result.kind === "saved") {
    for (const target of pathsToRevalidate(id, publicationDiff(result.before, result.after))) {
      revalidatePath(target.path, target.type);
    }
    revalidatePath("/review");
  }
  refresh();
}
