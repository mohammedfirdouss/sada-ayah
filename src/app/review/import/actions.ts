"use server";

import { refresh, revalidatePath } from "next/cache";
import { requireStaff } from "@/auth/session";
import { describeCommandError } from "@/app/review/[lectureId]/form";
import { pathsToRevalidate } from "@/app/review/[lectureId]/public-paths";
import { latestToday } from "@/app/upload/dates";
import { applyCommand } from "@/domain/lecture-commands";
import { publicationDiff } from "@/domain/review";
import { importedLecture, parseImport, type ImportSkip } from "@/domain/youtube-import";
import { getDefaultStore } from "@/store";
import { fetchOEmbed } from "@/youtube/oembed";
import { importedToApprove } from "./approve-all";

export type ImportState =
  | { readonly kind: "idle" }
  | { readonly kind: "refused"; readonly message: string }
  | {
      readonly kind: "done";
      readonly added: readonly { readonly id: string; readonly title: string }[];
      readonly skipped: readonly ImportSkip[];
    };

const PATH = "/review/import";

async function readJson(form: FormData): Promise<string> {
  const file = form.get("file");
  if (file instanceof File && file.size > 0) return file.size > 1_000_000 ? "" : await file.text();
  const text = form.get("json");
  return typeof text === "string" ? text : "";
}

/**
 * Adds each new video as a lecture with one whole-recording section, its summary filled from the
 * fixed template and left for a moderator to approve. An existing lecture is never touched.
 */
export async function importLectures(_prev: ImportState, form: FormData): Promise<ImportState> {
  const staff = await requireStaff("review", PATH);
  const parsed = parseImport(await readJson(form), latestToday());
  if (!parsed.ok) return { kind: "refused", message: parsed.reason };

  const store = await getDefaultStore();
  const at = new Date().toISOString();
  const skipped: ImportSkip[] = [...parsed.value.skipped];
  const added: { id: string; title: string }[] = [];
  const found = await Promise.all(parsed.value.items.map((item) => fetchOEmbed(item.videoId)));
  for (const [i, item] of parsed.value.items.entries()) {
    const label = item.videoId;
    const oembed = found[i];
    if (oembed.kind === "not_found" || oembed.kind === "not_embeddable") {
      skipped.push({ label, reason: "YouTube has no public, embeddable video with that id." });
      continue;
    }
    const channel = oembed.kind === "found" ? oembed.channel : null;
    const result = await store.insertLecture(importedLecture(item, channel, { name: staff.name, at }));
    if (result === "exists") skipped.push({ label, reason: "Already added; left unchanged." });
    else added.push({ id: item.id, title: item.title });
  }
  if (added.length > 0) revalidatePath("/review");
  return { kind: "done", added, skipped };
}

export type ApproveAllState =
  | { readonly kind: "idle" }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "done"; readonly approved: number; readonly skipped: readonly ImportSkip[] };

/**
 * Approves every section still holding the untouched import template, one approve command per
 * section with the stamp read here, so the single Approve's rules apply and anything a moderator
 * changed in between is refused and reported instead of overwritten.
 */
export async function approveAllImported(_prev: ApproveAllState, form: FormData): Promise<ApproveAllState> {
  const staff = await requireStaff("review", PATH);
  if (form.get("confirm") !== "on") return { kind: "refused", message: "Tick \"I have checked these\" first." };

  const store = await getDefaultStore();
  let approved = 0;
  const skipped: ImportSkip[] = [];
  for (const batch of await importedToApprove(store)) {
    for (const { sectionId, seen, summary } of batch.sections) {
      const result = await store.mutateLecture(batch.lectureId, (lecture) =>
        applyCommand(lecture, { kind: "approve", sectionId, seen, summary }, { name: staff.name, at: new Date().toISOString() })
      );
      const label = batch.lectureId;
      switch (result.kind) {
        case "saved":
          approved++;
          for (const target of pathsToRevalidate(batch.lectureId, publicationDiff(result.before, result.after))) {
            revalidatePath(target.path, target.type);
          }
          break;
        case "unchanged":
          skipped.push({ label, reason: "Already approved." });
          break;
        case "refused":
          skipped.push({
            label,
            reason: result.error.kind === "stale" ? "Changed by a moderator meanwhile; left for review." : describeCommandError(result.error),
          });
          break;
        case "not_found":
          skipped.push({ label, reason: "This lecture no longer exists." });
          break;
        case "contended":
          skipped.push({ label, reason: "Busy, try again in a moment." });
          break;
      }
    }
  }
  if (approved > 0) {
    revalidatePath("/review");
    revalidatePath(PATH);
    refresh();
  }
  return { kind: "done", approved, skipped };
}
