"use client";

import { useActionState, useState } from "react";
import { formatTime } from "@/app/_components/format";
import { reviewLecture, type ReviewActionState } from "./actions";
import { usePlayer } from "./player";

const EMPTY = { verses: "", start: "", end: "" };

/** Verses a lecture's title names, with the whole recording as the starting times. */
export type SectionSuggestion = typeof EMPTY;

export function SectionComposer({
  lectureId,
  suggestions = [],
}: {
  readonly lectureId: string;
  readonly suggestions?: readonly SectionSuggestion[];
}) {
  const [fields, setFields] = useState(EMPTY);
  const [state, action, pending] = useActionState<ReviewActionState, FormData>(async (prev, form) => {
    const result = await reviewLecture(prev, form);
    if (result.kind === "done") setFields(EMPTY);
    return result;
  }, { kind: "idle" });
  const player = usePlayer();

  const set = (name: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setFields({ ...fields, [name]: event.target.value });
  function mark(name: "start" | "end") {
    const now = player.currentTime();
    if (now !== null) setFields({ ...fields, [name]: formatTime(now) });
  }

  const error = state.kind === "error" || state.kind === "conflict" ? state.message : null;

  return (
    <form action={action} className="form card" aria-labelledby="add-section-heading">
      <h2 id="add-section-heading" className="card-title">
        Add a section by hand
      </h2>
      <input type="hidden" name="lectureId" value={lectureId} />
      <div className="field">
        <label htmlFor="verses" className="field-label">Verses</label>
        <input
          id="verses"
          name="verses"
          className="input"
          placeholder="2:183-185"
          dir="ltr"
          autoComplete="off"
          required
          value={fields.verses}
          onChange={set("verses")}
          aria-describedby="verses-hint"
        />
        <span id="verses-hint" className="field-hint">
          Surah:verse, or a range within one surah such as 2:183-185.
        </span>
        {suggestions.length > 0 && (
          <div className="suggestions">
            <span className="field-hint">From the title:</span>
            {suggestions.map((s) => (
              <button
                key={s.verses}
                type="button"
                className="chip"
                onClick={() => setFields((f) => ({ verses: s.verses, start: f.start || s.start, end: f.end || s.end }))}
              >
                {s.verses}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="time-grid">
        <div className="field">
          <label htmlFor="start" className="field-label">Starts at</label>
          <input id="start" name="start" className="input" placeholder="12:05" required value={fields.start} onChange={set("start")} />
          <button type="button" className="button button-secondary" disabled={!player.hasAudio} onClick={() => mark("start")}>
            Mark start
          </button>
        </div>
        <div className="field">
          <label htmlFor="end" className="field-label">Ends at</label>
          <input id="end" name="end" className="input" placeholder="18:40" required value={fields.end} onChange={set("end")} />
          <button type="button" className="button button-secondary" disabled={!player.hasAudio} onClick={() => mark("end")}>
            Mark end
          </button>
        </div>
      </div>
      <p role="alert" className={error ? "notice notice-error" : "field-error"}>
        {error}
      </p>
      <p role="status" className={state.kind === "done" ? "notice" : "field-error"}>
        {state.kind === "done" ? state.message : null}
      </p>
      <div className="button-row">
        <button type="submit" name="intent" value="add_section" className="button" disabled={pending}>
          {pending ? "Adding…" : "Add section"}
        </button>
      </div>
    </form>
  );
}
