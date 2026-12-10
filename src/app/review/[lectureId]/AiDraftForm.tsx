"use client";

import type { SectionStamp } from "@/domain/lecture-commands";
import type { Section } from "@/domain/types";
import type { DraftActionState } from "./actions";

export function AiDraftForm({
  lectureId,
  section,
  stamp,
  aiConfigured,
  transcriptWords,
  state,
  action,
  pending,
}: {
  readonly lectureId: string;
  readonly section: Section;
  readonly stamp: SectionStamp;
  readonly aiConfigured: boolean;
  readonly transcriptWords: number;
  readonly state: DraftActionState;
  readonly action: (form: FormData) => void;
  readonly pending: boolean;
}) {
  const draft = section.review.kind === "drafted" ? section.review.draft : null;
  const savedNotes = draft?.source.kind === "notes" ? draft.source.text : "";
  const notes = state.kind === "error" || state.kind === "conflict" ? state.notes : savedNotes;
  const failed = state.kind === "error" || state.kind === "conflict";
  const notesId = `${section.id}-notes`;
  const messageId = `${notesId}-message`;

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
            ? `Leave empty to draft from the transcript (${transcriptWords} words in this section), or paste your own notes to use them instead.`
            : "Speech-to-text has not covered this part yet. Paste a rough transcript or your notes of the explanation."}
        </p>
        <textarea
          key={stamp}
          id={notesId}
          name="notes"
          className="input"
          aria-describedby={`${notesId}-hint`}
          maxLength={30_000}
          defaultValue={notes}
          disabled={!aiConfigured}
        />
      </div>

      <p
        id={messageId}
        role={failed ? "alert" : "status"}
        className={pending ? "notice" : state.kind === "idle" ? "field-error" : failed ? "notice notice-error" : "notice"}
      >
        {pending ? "Drafting with Claude. This can take up to two minutes." : state.kind === "idle" ? null : state.message}
      </p>

      <div className="button-row">
        <button type="submit" className="button button-secondary" disabled={!aiConfigured || pending}>
          {draft ? "Redraft with AI" : "Draft with AI"}
        </button>
      </div>
      {!aiConfigured && (
        <p className="field-hint">AI drafting is off because ANTHROPIC_API_KEY is not set on the server. Write the summary yourself below.</p>
      )}
    </form>
  );
}
