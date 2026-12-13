"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/auth/session";
import { latestToday } from "@/app/upload/dates";
import { importedLecture, parseImport, type ImportSkip } from "@/domain/youtube-import";
import { getDefaultStore } from "@/store";
import { fetchOEmbed } from "@/youtube/oembed";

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
