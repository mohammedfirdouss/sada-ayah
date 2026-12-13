"use server";

import { headers } from "next/headers";
import { createRateLimiter, type RateLimiter } from "@/ask/rate-limit";
import { suggestTimestamp } from "@/domain/timestamp-suggestions";
import { lectureId, sectionId } from "@/domain/types";
import { keyToOrdinal, parseVerseKey } from "@/domain/verses";
import { parseClock } from "@/app/review/[lectureId]/form";
import { getDefaultStore } from "@/store";

export type SuggestState = { readonly kind: "idle" | "done" | "error"; readonly message: string };

const SUGGESTIONS_PER_10_MIN = 5;

const globalForSuggest = globalThis as typeof globalThis & { __sadaAyahSuggestLimiter?: RateLimiter };
const limiter = (globalForSuggest.__sadaAyahSuggestLimiter ??= createRateLimiter({
  limit: SUGGESTIONS_PER_10_MIN,
  windowMs: 10 * 60_000,
}));

const THANKS = "Thank you. A moderator will check this time before it changes anything.";

/** Public: no sign-in. Stores a pending suggestion only; nothing it does is shown until a moderator accepts it. */
export async function suggestStart(_prev: SuggestState, form: FormData): Promise<SuggestState> {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  // Bots fill every field; people never see this one. Answer as if it worked.
  if (field("website")) return { kind: "done", message: THANKS };

  const key = parseVerseKey(field("verse"));
  const start = parseClock(field("time"));
  if (!key) return { kind: "error", message: "This verse is not valid." };
  if (start === null) return { kind: "error", message: "Enter the time as m:ss or h:mm:ss, for example 12:30." };
  if (!field("lectureId") || !field("sectionId")) return { kind: "error", message: "This lesson no longer exists." };

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
  if (!limiter.take(ip)) {
    return { kind: "error", message: `You have sent ${SUGGESTIONS_PER_10_MIN} suggestions in the last 10 minutes. Wait a little, then try again.` };
  }

  const at = new Date().toISOString();
  const input = { sectionId: sectionId(field("sectionId")), verse: keyToOrdinal(key), startSec: start };
  const result = await (await getDefaultStore()).mutateLecture(lectureId(field("lectureId")), (lecture) =>
    suggestTimestamp(lecture, input, at)
  );
  switch (result.kind) {
    case "saved":
    case "unchanged":
      return { kind: "done", message: THANKS };
    case "refused":
      return { kind: "error", message: result.error };
    case "not_found":
      return { kind: "error", message: "This lesson no longer exists." };
    case "contended":
      return { kind: "error", message: "Busy, try again in a moment." };
  }
}
