"use server";

import { refresh, revalidatePath } from "next/cache";
import { requireStaff } from "@/auth/session";
import { applyCommand, sectionStamp } from "@/domain/lecture-commands";
import type { Draft, Localized } from "@/domain/types";
import { publicationDiff } from "@/domain/review";
import { drafterFromEnv } from "@/pipeline/claude-drafter";
import { draftRequestFor, sourceTextFor } from "@/pipeline/draft-prompt";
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
  approve: "Saved and published.",
  reject: "Section rejected.",
  reopen: "Section reopened.",
  draft: "AI draft ready. Check it against the recording, edit it, then approve.",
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
    case "refused":
      if (result.error.kind === "stale") refresh();
      return {
        kind: result.error.kind === "stale" ? "conflict" : "error",
        message: describeCommandError(result.error),
        values,
      };
    case "not_found":
      return { kind: "error", message: "This lecture no longer exists." };
    case "contended":
      return { kind: "error", message: "Busy, try again in a moment.", values };
  }
}

export type DraftActionState =
  | { readonly kind: "idle" }
  | { readonly kind: "done"; readonly message: string }
  /** `notes` echoes what the moderator pasted so a failed draft never loses it. */
  | { readonly kind: "conflict" | "error"; readonly message: string; readonly notes: string };

/**
 * Asks Claude for a draft of one section and saves it as `drafted`. Nothing here publishes: a draft
 * becomes public only through `reviewLecture`'s approve. The section stamp is checked before the call
 * (no tokens spent on a stale view) and again on save (someone may have approved it meanwhile).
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
  if (sectionStamp(section) !== seen) {
    refresh();
    return { kind: "conflict", message: describeCommandError({ kind: "stale", current: section }), notes };
  }
  if (section.review.kind !== "awaiting_draft" && section.review.kind !== "drafted") {
    return { kind: "error", message: "Only a section that is not yet published or rejected can be drafted.", notes };
  }

  const source = sourceTextFor(stored.lecture, section, parsed.value.notes);
  if (!source) {
    return {
      kind: "error",
      message: "There is no transcript for this part of the recording yet. Paste the scholar's words or your notes first.",
      notes,
    };
  }

  const outcome = await drafter(draftRequestFor(stored.lecture, section, source));
  if (outcome.kind !== "drafted") return { kind: "error", message: describeDraftOutcome(outcome), notes };

  const at = new Date().toISOString();
  const draft: Draft = {
    summary: outcome.summary,
    model: outcome.model,
    createdAt: at,
    source: source.kind === "notes" ? { kind: "notes", text: source.text, by: staff.name } : { kind: "transcript" },
  };
  const result = await store.mutateLecture(lectureId, (lecture) =>
    applyCommand(lecture, { kind: "draft", sectionId, seen, draft }, { name: staff.name, at })
  );
  switch (result.kind) {
    case "saved":
    case "unchanged":
      revalidatePath("/review");
      refresh();
      return { kind: "done", message: DONE_MESSAGES.draft };
    case "refused":
      if (result.error.kind === "stale") refresh();
      return {
        kind: result.error.kind === "stale" ? "conflict" : "error",
        message: describeCommandError(result.error),
        notes,
      };
    case "not_found":
      return { kind: "error", message: "This lecture no longer exists.", notes };
    case "contended":
      return { kind: "error", message: "Busy, try again in a moment.", notes };
  }
}
