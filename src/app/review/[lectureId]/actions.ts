"use server";

import { refresh, revalidatePath } from "next/cache";
import { requireStaff } from "@/auth/session";
import { applyCommand } from "@/domain/lecture-commands";
import type { Localized } from "@/domain/types";
import { publicationDiff } from "@/domain/review";
import { getDefaultStore } from "@/store";
import { describeCommandError, parseReviewForm } from "./form";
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
