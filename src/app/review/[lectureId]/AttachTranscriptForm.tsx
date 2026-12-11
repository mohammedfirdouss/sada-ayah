"use client";

import { useActionState } from "react";
import { attachTranscript, type ReviewActionState } from "./actions";

export function AttachTranscriptForm({ lectureId }: { readonly lectureId: string }) {
  const [state, action, pending] = useActionState<ReviewActionState, FormData>(attachTranscript, { kind: "idle" });
  const error = state.kind === "error" || state.kind === "conflict" ? state.message : null;

  return (
    <form action={action} className="form card" aria-labelledby="attach-transcript-heading">
      <h2 id="attach-transcript-heading" className="card-title">
        Attach transcript
      </h2>
      <input type="hidden" name="lectureId" value={lectureId} />
      <div className="field">
        <label htmlFor="transcript" className="field-label">Transcript file</label>
        <input id="transcript" name="transcript" type="file" accept=".json,application/json" required className="input" aria-describedby="transcript-hint" />
        <span id="transcript-hint" className="field-hint">
          The JSON from scripts/transcribe.py. The verse matcher adds a section for each verse it finds, for you to review.
        </span>
      </div>
      <p role="alert" className={error ? "notice notice-error" : "field-error"}>
        {error}
      </p>
      <p role="status" className={state.kind === "done" ? "notice" : "field-error"}>
        {state.kind === "done" ? state.message : null}
      </p>
      <div className="button-row">
        <button type="submit" className="button" disabled={pending}>
          {pending ? "Finding verses…" : "Attach transcript"}
        </button>
      </div>
    </form>
  );
}
