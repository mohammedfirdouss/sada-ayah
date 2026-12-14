"use client";

import { useActionState } from "react";
import { suggestStart, type SuggestState } from "./suggest-actions";

const idle: SuggestState = { kind: "idle", message: "" };

export function SuggestStart({ lectureId, sectionId, verse }: { lectureId: string; sectionId: string; verse: string }) {
  const [state, action, pending] = useActionState(suggestStart, idle);
  return (
    <details className="also-in">
      <summary>Suggest where the explanation starts</summary>
      <form action={action} className="field">
        <input type="hidden" name="lectureId" value={lectureId} />
        <input type="hidden" name="sectionId" value={sectionId} />
        <input type="hidden" name="verse" value={verse} />
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" hidden />
        <label className="field-label" htmlFor={`t-${sectionId}`}>
          Time in the video
        </label>
        <input id={`t-${sectionId}`} className="input" name="time" placeholder="12:30" inputMode="numeric" required />
        <span className="field-hint">Where the scholar begins on {verse}, after any opening. m:ss or h:mm:ss. A moderator checks it before anything changes.</span>
        <button className="btn line" type="submit" disabled={pending}>
          Send
        </button>
        <p className={state.kind === "error" ? "field-error" : "field-hint"} role="status">
          {state.message}
        </p>
      </form>
    </details>
  );
}
