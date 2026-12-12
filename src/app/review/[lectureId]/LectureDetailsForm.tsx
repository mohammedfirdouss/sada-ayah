"use client";

import { useActionState, useState } from "react";
import { reviewLecture, type ReviewActionState } from "./actions";

type Details = { readonly title: string; readonly speaker: string; readonly recordedOn: string };

/** Controlled, so a refused save keeps what the moderator typed. */
export function LectureDetailsForm({
  lectureId,
  stamp,
  details,
  today,
}: {
  readonly lectureId: string;
  readonly stamp: string;
  readonly details: Details;
  readonly today: string;
}) {
  const [fields, setFields] = useState<Details>(details);
  const [state, action, pending] = useActionState<ReviewActionState, FormData>(reviewLecture, { kind: "idle" });
  const set = (name: keyof Details) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setFields({ ...fields, [name]: event.target.value });
  const error = state.kind === "error" || state.kind === "conflict" ? state.message : null;

  return (
    <form action={action} className="form">
      <input type="hidden" name="lectureId" value={lectureId} />
      <input type="hidden" name="seen" value={stamp} />
      <div className="field">
        <label htmlFor="details-title" className="field-label">Title</label>
        <input id="details-title" name="title" className="input" required value={fields.title} onChange={set("title")} />
      </div>
      <div className="field">
        <label htmlFor="details-speaker" className="field-label">Scholar</label>
        <input id="details-speaker" name="speaker" className="input" required value={fields.speaker} onChange={set("speaker")} />
      </div>
      <div className="field">
        <label htmlFor="details-recorded" className="field-label">Recorded on</label>
        <input
          id="details-recorded"
          name="recordedOn"
          type="date"
          className="input"
          required
          max={today}
          value={fields.recordedOn}
          onChange={set("recordedOn")}
        />
      </div>
      <p role="alert" className={error ? "notice notice-error" : "field-error"}>
        {error}
      </p>
      <p role="status" className={state.kind === "done" ? "notice" : "field-error"}>
        {state.kind === "done" ? state.message : null}
      </p>
      <div className="button-row">
        <button type="submit" name="intent" value="edit_details" className="button" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
