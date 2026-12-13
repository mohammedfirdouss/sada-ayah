"use client";

import { useActionState } from "react";
import { approveAllImported, type ApproveAllState } from "./actions";

export function ApproveAllForm({ count }: { count: number }) {
  const [state, action, pending] = useActionState<ApproveAllState, FormData>(approveAllImported, { kind: "idle" });
  return (
    <section className="section-block" aria-labelledby="approve-all">
      <h2 id="approve-all" className="section-heading">Approve imported sections</h2>
      <p>
        Publishes every imported section whose template summary no moderator has changed. Edited, AI-drafted,
        rejected and approved sections are left alone.
      </p>
      <form action={action} className="form">
        <label className="field">
          <input type="checkbox" name="confirm" required disabled={count === 0} /> I have checked these
        </label>
        <div className="button-row">
          <button type="submit" className="button" disabled={pending || count === 0}>
            {pending ? "Approving…" : `Approve all imported sections (${count})`}
          </button>
        </div>
      </form>
      {state.kind === "refused" && (
        <p role="alert" className="notice notice-error">
          {state.message}
        </p>
      )}
      {state.kind === "done" && (
        <div role="status">
          <p>
            Approved {state.approved}, skipped {state.skipped.length}
            {state.skipped.length > 0 ? " (reasons below)." : "."}
          </p>
          {state.skipped.length > 0 && (
            <ul>
              {state.skipped.map((s, i) => (
                <li key={i}>
                  {s.label}: {s.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
