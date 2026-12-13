import { unchangedImportedSections, type ImportedApproval } from "@/domain/approve-imported";
import type { LectureId } from "@/domain/types";
import type { LectureStore } from "@/store";

/** Above the import cap of 50 per file, so a bulk import of several files is covered in one pass. */
const QUEUE_SCAN = 1000;

export type ImportedBatch = { readonly lectureId: LectureId; readonly sections: readonly ImportedApproval[] };

/** Every lecture in the review queue with sections still holding the untouched import template. */
export async function importedToApprove(store: LectureStore): Promise<ImportedBatch[]> {
  const queue = await store.reviewQueue(QUEUE_SCAN);
  const batches: ImportedBatch[] = [];
  for (const item of queue) {
    const stored = await store.getLecture(item.id);
    const sections = stored ? unchangedImportedSections(stored.lecture) : [];
    if (sections.length > 0) batches.push({ lectureId: item.id, sections });
  }
  return batches;
}
