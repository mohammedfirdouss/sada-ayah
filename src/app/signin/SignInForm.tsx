"use client";

import { useActionState } from "react";
import { signIn, type SignInState } from "./actions";

export function SignInForm({ next }: { readonly next: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, { kind: "idle" });
  const error = state.kind === "error" ? state.message : null;

  return (
    <form action={action} className="form card">
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="passcode" className="field-label">
          Staff passcode
        </label>
        <input
          id="passcode"
          name="passcode"
          type="password"
          autoComplete="current-password"
          required
          className="input"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "passcode-error" : undefined}
        />
        <p id="passcode-error" className="field-error" role="alert">
          {error}
        </p>
      </div>
      <button type="submit" className="button" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
