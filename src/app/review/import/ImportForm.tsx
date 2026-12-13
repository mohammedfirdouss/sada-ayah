"use client";

import Link from "next/link";
import { useActionState } from "react";
import { importLectures, type ImportState } from "./actions";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importLectures, { kind: "idle" });
  return (
    <>
      <form action={action} className="form">
        <div className="field">
          <label className="field-label" htmlFor="import-file">JSON file</label>
          <input id="import-file" name="file" type="file" accept="application/json,.json" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="import-json">Or paste the JSON</label>
          <textarea id="import-json" name="json" rows={10} spellCheck={false} />
        </div>
        <div className="button-row">
          <button type="submit" className="button" disabled={pending}>
            {pending ? "Importing…" : "Import"}
          </button>
        </div>
      </form>
      {state.kind === "refused" && (
        <p role="alert" className="notice notice-error">
          {state.message}
        </p>
      )}
      {state.kind === "done" && (
        <section className="section-block" aria-labelledby="import-result" role="status">
          <h2 id="import-result" className="section-heading">
            {state.added.length} added, {state.skipped.length} skipped
          </h2>
          {state.added.length > 0 && (
            <ul>
              {state.added.map((a) => (
                <li key={a.id}>
                  <Link href={`/review/${a.id}`}>{a.title}</Link>
                </li>
              ))}
            </ul>
          )}
          {state.skipped.length > 0 && (
            <ul>
              {state.skipped.map((s, i) => (
                <li key={i}>
                  {s.label}: {s.reason}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
