"use client";

import { formatInstant } from "@/app/_components/format";
import type { SectionStamp } from "@/domain/lecture-commands";
import type { DraftJob, DraftSource, Section } from "@/domain/types";
import type { DraftActionState } from "./actions";
import { textKey } from "./summary-fields";

function sourceLabel(source: DraftSource, transcriptName: string): string {
  return source.kind === "notes" ? `notes from ${source.by}` : transcriptName;
}

export function AiDraftForm({
  lectureId,
  section,
  stamp,
  job,
  aiConfigured,
  transcriptWords,
  transcriptName,
  state,
  action,
  pending,
}: {
  readonly lectureId: string;
  readonly section: Section;
  readonly stamp: SectionStamp;
  /** The section's draft job as of the server render, a dead running job already read as failed. */
  readonly job: DraftJob | null;
  readonly aiConfigured: boolean;
  readonly transcriptWords: number;
  readonly transcriptName: string;
  readonly state: DraftActionState;
  readonly action: (form: FormData) => void;
  readonly pending: boolean;
}) {
  const draft = section.review.kind === "drafted" ? section.review.draft : null;
  const refused = state.kind === "error" || state.kind === "conflict";
  const lastSource = job?.source ?? draft?.source;
  const notes = refused ? state.notes : lastSource?.kind === "notes" ? lastSource.text : "";
  const running = job?.kind === "running";
  const failed = refused || job?.kind === "failed";
  const notesId = `${section.id}-notes`;
  const messageId = `${notesId}-message`;

  const message = pending
    ? "Asking Claude for a draft…"
    : refused
      ? state.message
      : job?.kind === "running"
        ? `Claude is drafting this section from ${sourceLabel(job.source, transcriptName)}, asked by ${job.by} at ${formatInstant(job.at)}. You can keep working: this card updates when the draft is ready.`
        : job?.kind === "failed"
          ? job.message
          : null;

  return (
    <form action={action} className="form" aria-describedby={messageId}>
      <input type="hidden" name="lectureId" value={lectureId} />
      <input type="hidden" name="sectionId" value={section.id} />
      <input type="hidden" name="seen" value={stamp} />
      <div className="field">
        <label htmlFor={notesId} className="field-label">
          What the scholar said in this section
        </label>
        <p id={`${notesId}-hint`} className="field-hint">
          {transcriptWords > 0
            ? `Leave empty to draft from ${transcriptName} (${transcriptWords} words in this section), or paste your own notes to use them instead.`
            : "Speech-to-text has not covered this part yet. Paste a rough transcript or your notes of the explanation."}
        </p>
        <textarea
          key={textKey(section)}
          id={notesId}
          name="notes"
          className="input"
          aria-describedby={`${notesId}-hint`}
          maxLength={30_000}
          defaultValue={notes}
          disabled={!aiConfigured || running}
        />
      </div>

      <p
        id={messageId}
        role={failed ? "alert" : "status"}
        className={message === null ? "field-error" : failed ? "notice notice-error" : "notice"}
      >
        {message}
      </p>

      <div className="button-row">
        <button type="submit" className="button button-secondary" disabled={!aiConfigured || pending || running}>
          {running ? "Drafting…" : draft ? "Redraft with AI" : "Draft with AI"}
        </button>
      </div>
      {!aiConfigured && (
        <p className="field-hint">AI drafting is off because ANTHROPIC_API_KEY is not set on the server. Write the summary yourself below.</p>
      )}
    </form>
  );
}
