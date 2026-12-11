import Anthropic from "@anthropic-ai/sdk";
import { aiDraftingConfigured } from "../pipeline/claude-drafter";
import { callFailure, finalReply } from "../pipeline/claude-reply";
import { askReplySchema, buildAskPrompt, parseAskReply, type AskFn } from "./answer";

export const ASK_MODEL = "claude-opus-5-5";
/** A listener is waiting on the page, and held requests past this risk hosting timeouts. */
export const ASK_DEADLINE_MS = 45_000;

/** Null when ANTHROPIC_API_KEY is unset, so the page can say asking is off instead of failing a click. */
export function answererFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): AskFn | null {
  if (!aiDraftingConfigured(env)) return null;
  return claudeAnswerer(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY!.trim(), maxRetries: 1 }));
}

export function claudeAnswerer(client: Anthropic): AskFn {
  return async (request) => {
    const prompt = buildAskPrompt(request);
    try {
      const message = await client.beta.messages.create(
        {
          model: ASK_MODEL,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: {
            effort: "low",
            format: { type: "json_schema", schema: askReplySchema(request.sources.length) },
          },
          system: prompt.system,
          messages: [{ role: "user", content: prompt.user }],
        },
        { signal: AbortSignal.timeout(ASK_DEADLINE_MS) }
      );
      console.info("ask usage", message.model, message.usage?.input_tokens, message.usage?.output_tokens);
      const reply = finalReply(message);
      return reply.kind === "text" ? parseAskReply(reply.text, request.sources, reply.model) : reply;
    } catch (error) {
      return { kind: "failed", failure: callFailure(error, "Ask") };
    }
  };
}
