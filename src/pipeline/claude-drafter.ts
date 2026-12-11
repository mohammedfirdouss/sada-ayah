import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages";
import type { Language } from "../domain/types";
import {
  buildDraftPrompt,
  draftReplySchema,
  parseDraftReply,
  type DraftOutcome,
  type DraftSectionFn,
} from "./draft-prompt";
import { callFailure, finalReply } from "./claude-reply";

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
      return { kind: "failed", failure: callFailure(error, "AI draft") };
    }
  };
}

export function readDraftMessage(
  message: Pick<BetaMessage, "stop_reason" | "content" | "model">,
  languages: readonly Language[]
): DraftOutcome {
  const reply = finalReply(message);
  return reply.kind === "text" ? parseDraftReply(reply.text, languages, reply.model) : reply;
}
