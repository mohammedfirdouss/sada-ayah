"use client";

import { useEffect, useRef, useState } from "react";
import { DRAFT_JOB_STALE_MS } from "@/domain/review";
import type { SectionId } from "@/domain/types";
import { draftWithAi } from "./actions";
import { DRAFT_ALL_CONCURRENCY, draftAllCandidates, draftProgress, inPool } from "./draft-all";
import type { ReviewSection } from "./ReviewWorkspace";

type Tally = { readonly total: number; readonly drafted: number; readonly failed: number; readonly running: boolean };

const POLL_MS = 1000;

/**
 * Starts the existing background draft for each section "Draft all" covers, three at a time: the
 * next starts only once an earlier one has landed or failed, as the page's refresh shows it.
 */
export function DraftAllButton({
  lectureId,
  sections,
  aiConfigured,
}: {
  readonly lectureId: string;
  readonly sections: readonly ReviewSection[];
  readonly aiConfigured: boolean;
}) {
  const latest = useRef(sections);
  useEffect(() => {
    latest.current = sections;
  }, [sections]);
  const [tally, setTally] = useState<Tally | null>(null);
  const unmounted = useRef(false);
  useEffect(
    () => () => {
      unmounted.current = true;
    },
    []
  );

  const candidates = draftAllCandidates(sections);
  const running = tally?.running ?? false;

  async function draftOne(id: SectionId): Promise<"drafted" | "failed"> {
    const find = () => latest.current.find((s) => s.section.id === id);
    const before = find();
    if (!before || !draftAllCandidates([before]).length) return "drafted";
    const askedJobAt = before.job?.at ?? null;
    const form = new FormData();
    form.set("lectureId", lectureId);
    form.set("sectionId", id);
    form.set("seen", before.stamp);
    form.set("notes", "");
    const result = await draftWithAi({ kind: "idle" }, form).catch(() => null);
    if (!result || result.kind === "error" || result.kind === "conflict") return "failed";
    const deadline = Date.now() + DRAFT_JOB_STALE_MS;
    while (!unmounted.current && Date.now() < deadline) {
      const progress = draftProgress(find(), askedJobAt);
      if (progress !== "pending") return progress;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    return "failed";
  }

  async function draftAll() {
    const ids = candidates;
    setTally({ total: ids.length, drafted: 0, failed: 0, running: true });
    await inPool(ids, DRAFT_ALL_CONCURRENCY, async (id) => {
      if (unmounted.current) return;
      const outcome = await draftOne(id);
      setTally((t) => t && { ...t, [outcome]: t[outcome] + 1 });
    });
    setTally((t) => t && { ...t, running: false });
  }

  if (!aiConfigured || (candidates.length === 0 && !tally)) return null;
  const finished = tally ? tally.drafted + tally.failed : 0;

  return (
    <div className="draft-all">
      <button type="button" className="button button-secondary" disabled={running || candidates.length === 0} onClick={draftAll}>
        {running ? "Drafting…" : `Draft all with AI (${candidates.length})`}
      </button>
      {tally && (
        <div role="status" className="draft-all-progress">
          <progress max={tally.total} value={finished} />
          <span>
            {running
              ? `${finished} of ${tally.total} done, ${DRAFT_ALL_CONCURRENCY} at a time. Keep this page open until they finish.`
              : `Finished: ${tally.drafted} drafted.`}
            {tally.failed > 0 && ` ${tally.failed} failed; each card says why.`}
          </span>
        </div>
      )}
    </div>
  );
}
