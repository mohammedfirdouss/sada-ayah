"use server";

import { headers } from "next/headers";
import { describeAskFailure } from "@/ask/answer";
import { answererFromEnv } from "@/ask/claude-answerer";
import { MAX_QUESTION_CHARS, parseQuestion, searchQuery } from "@/ask/question";
import { createRateLimiter, type RateLimiter } from "@/ask/rate-limit";
import type { Language, PublishedSection } from "@/domain/types";
import { getDefaultStore } from "@/store";

export type AskState =
  | { readonly kind: "idle" }
  | { readonly kind: "error"; readonly question: string; readonly message: string }
  | {
      readonly kind: "answered";
      readonly question: string;
      readonly covered: boolean;
      readonly language: Language;
      readonly answer: string;
      readonly citations: readonly PublishedSection[];
    };

/** The corpus is small enough that this usually means every published explanation, best match first. */
const MAX_SOURCES = 12;
const ASKS_PER_MINUTE = 10;
/** x-forwarded-for can be forged, so the per-client limit alone cannot cap spend; this does, per process. */
const SITE_ASKS_PER_MINUTE = 60;

const globalForAsk = globalThis as typeof globalThis & { __sadaAyahAskLimiters?: { client: RateLimiter; site: RateLimiter } };
const limiters = (globalForAsk.__sadaAyahAskLimiters ??= {
  client: createRateLimiter({ limit: ASKS_PER_MINUTE, windowMs: 60_000 }),
  site: createRateLimiter({ limit: SITE_ASKS_PER_MINUTE, windowMs: 60_000 }),
});

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
}

export async function ask(_prev: AskState, form: FormData): Promise<AskState> {
  const raw = form.get("question");
  const question = typeof raw === "string" ? raw : "";
  const error = (message: string): AskState => ({ kind: "error", question, message });

  const parsed = parseQuestion(raw);
  if (!parsed.ok) {
    return error(
      parsed.error === "empty"
        ? "Type a question first."
        : `Keep the question to ${MAX_QUESTION_CHARS} characters or fewer.`
    );
  }
  const answerer = answererFromEnv();
  if (!answerer) return error("Asking is switched off on this site because no AI key is set. Browse the explained verses instead.");
  if (!limiters.client.take(await clientIp())) {
    return error(`You have asked ${ASKS_PER_MINUTE} questions in the last minute. Wait a minute, then ask again.`);
  }
  if (!limiters.site.take("site")) {
    return error("Many people are asking right now. Wait a minute, then ask again.");
  }

  const store = await getDefaultStore();
  const sources = await store.searchPublished(searchQuery(parsed.value), MAX_SOURCES);
  if (sources.length === 0) {
    return error("No explanations have been approved yet, so there is nothing to answer from. Check back soon.");
  }

  const outcome = await answerer({ question: parsed.value, sources });
  if (outcome.kind !== "answered") return error(describeAskFailure(outcome));
  return {
    kind: "answered",
    question,
    covered: outcome.covered,
    language: outcome.language,
    answer: outcome.answer,
    citations: outcome.citations,
  };
}
