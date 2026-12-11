"use client";

import { useActionState, useState } from "react";
import { MAX_TRANSCRIPT_BYTES } from "@/pipeline/scribe";
import { attachTranscript, type ReviewActionState } from "./actions";

const TOO_LARGE = `The transcript is larger than ${MAX_TRANSCRIPT_BYTES / 1024 / 1024} MB.`;

export function AttachTranscriptForm({ lectureId }: { readonly lectureId: string }) {
  const [state, action, pending] = useActionState<ReviewActionState, FormData>(attachTranscript, { kind: "idle" });
  const [tooLarge, setTooLarge] = useState(false);
  const error = tooLarge ? TOO_LARGE : state.kind === "error" || state.kind === "conflict" ? state.message : null;

  // A file over the server action's body limit would fail before the action runs, with no reason shown.
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    const file = new FormData(event.currentTarget).get("transcript");
    const over = file instanceof File && file.size > MAX_TRANSCRIPT_BYTES;
    setTooLarge(over);
    if (over) event.preventDefault();
  }

  return (
    <form action={action} onSubmit={onSubmit} className="form card" aria-labelledby="attach-transcript-heading">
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
