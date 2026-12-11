import { APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages";

/** `api` may pass on a retry; `rejected` (a 4xx such as a bad key or a bad request) will not. */
export type CallFailure = "timeout" | "api" | "rejected";

export type FinalReply =
  | { readonly kind: "text"; readonly text: string; readonly model: string }
  | { readonly kind: "refused" }
  | { readonly kind: "failed"; readonly failure: "too_long" | "invalid_reply" };

/** Checks stop_reason before reading content. With fallbacks, only text after the last fallback block is the final model's. */
export function finalReply(message: Pick<BetaMessage, "stop_reason" | "content" | "model">): FinalReply {
  if (message.stop_reason === "refusal") return { kind: "refused" };
  if (message.stop_reason === "max_tokens") return { kind: "failed", failure: "too_long" };
  if (message.stop_reason !== "end_turn") return { kind: "failed", failure: "invalid_reply" };
  const lastFallback = message.content.findLastIndex((block) => block.type === "fallback");
  const text = message.content
    .slice(lastFallback + 1)
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");
  return { kind: "text", text, model: message.model };
}

export function callFailure(error: unknown, what: string): CallFailure {
  if (error instanceof APIConnectionTimeoutError || error instanceof APIUserAbortError) return "timeout";
  // Status and error class only: the SDK error can carry request details that do not belong in logs.
  const status = error instanceof APIError ? error.status : undefined;
  console.error(`${what} request failed`, status, (error as Error)?.name);
  const permanent = status !== undefined && status >= 400 && status < 500 && ![408, 409, 429].includes(status);
  return permanent ? "rejected" : "api";
}
