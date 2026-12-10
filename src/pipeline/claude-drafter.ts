import Anthropic, { APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages";
import type { Language } from "../domain/types";
import {
  buildDraftPrompt,
  draftReplySchema,
  parseDraftReply,
  type DraftOutcome,
  type DraftSectionFn,
} from "./draft-prompt";

export const DRAFT_MODEL = "claude-opus-5-5";
/** Wall-clock cap for one draft, retries included, so a moderator never waits on a hung request. */
export const DRAFT_DEADLINE_MS = 120_000;

export function aiDraftingConfigured(env: Readonly<Record<string, string | undefined>>): boolean {
  return Boolean(env.ANTHROPIC_API_KEY?.trim());
}

/** Null when ANTHROPIC_API_KEY is unset, so the review page can say AI drafting is off instead of failing a click. */
export function drafterFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): DraftSectionFn | null {
  if (!aiDraftingConfigured(env)) return null;
  return claudeDrafter(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY!.trim(), maxRetries: 1 }));
}

export function claudeDrafter(client: Anthropic): DraftSectionFn {
  return async (request) => {
    const prompt = buildDraftPrompt(request);
    try {
      const message = await client.beta.messages.create(
        {
          model: DRAFT_MODEL,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: {
            effort: "medium",
            format: { type: "json_schema", schema: draftReplySchema(request.languages) },
          },
          system: prompt.system,
          messages: [{ role: "user", content: prompt.user }],
        },
        { signal: AbortSignal.timeout(DRAFT_DEADLINE_MS) }
      );
      return readDraftMessage(message, request.languages);
    } catch (error) {
      return describeFailure(error);
    }
  };
}

/** Checks stop_reason before reading content. With fallbacks, only text after the last fallback block is the final model's. */
export function readDraftMessage(
  message: Pick<BetaMessage, "stop_reason" | "content" | "model">,
  languages: readonly Language[]
): DraftOutcome {
  if (message.stop_reason === "refusal") return { kind: "refused" };
  if (message.stop_reason === "max_tokens") return { kind: "failed", failure: "too_long" };
  if (message.stop_reason !== "end_turn") return { kind: "failed", failure: "invalid_reply" };
  const lastFallback = message.content.findLastIndex((block) => block.type === "fallback");
  const text = message.content
    .slice(lastFallback + 1)
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");
  return parseDraftReply(text, languages, message.model);
}

function describeFailure(error: unknown): DraftOutcome {
  if (error instanceof APIConnectionTimeoutError || error instanceof APIUserAbortError) {
    return { kind: "failed", failure: "timeout" };
  }
  // Status and error class only: the SDK error can carry request details that do not belong in logs.
  const status = error instanceof APIError ? error.status : undefined;
  console.error("AI draft request failed", status, (error as Error)?.name);
  const permanent = status !== undefined && status >= 400 && status < 500 && ![408, 409, 429].includes(status);
  return { kind: "failed", failure: permanent ? "rejected" : "api" };
}
