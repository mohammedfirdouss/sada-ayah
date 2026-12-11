import Anthropic, { APIConnectionTimeoutError, APIError } from "@anthropic-ai/sdk";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages";
import { describe, expect, it, vi } from "vitest";
import { lectureId, seconds, type PublishedSection, type SectionId } from "../domain/types";
import { keyToOrdinal, verseKey } from "../domain/verses";
import type { AskRequest } from "./answer";
import { answererFromEnv, claudeAnswerer } from "./claude-answerer";
import type { Question } from "./question";

const o = keyToOrdinal(verseKey(2, 183));
const section: PublishedSection = {
  lectureId: lectureId("lec_1"),
  lectureTitle: "Tafsirin Azumi",
  speaker: "Sheikh",
  sample: true,
  sectionId: "sec_1" as SectionId,
  verses: { from: o, to: o },
  media: { kind: "none" },
  language: "ha",
  recordedOn: "2026-03-01",
  time: { start: seconds(10), end: seconds(70) },
  summary: { en: "Fasting builds taqwa." },
  approvedAt: "2026-12-01T00:00:00Z",
};
const request: AskRequest = { question: "Why fast?" as Question, sources: [section] };
const reply = JSON.stringify({ covered: true, language: "en", answer: "The scholar in Tafsirin Azumi says...", cited: ["S1"] });
type Content = BetaMessage["content"];
const message = (stop_reason: BetaMessage["stop_reason"], content: Content, model = "claude-opus-5-5") => ({
  stop_reason,
  content,
  model,
  usage: { input_tokens: 1, output_tokens: 1 },
});
const text = (t: string) => ({ type: "text", text: t, citations: null }) as Content[number];
const fakeClient = (create: (...args: unknown[]) => Promise<unknown>) =>
  ({ beta: { messages: { create } } }) as unknown as Anthropic;

describe("claudeAnswerer", () => {
  it("sends one structured-output request at low effort with server-side fallbacks and a deadline", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const create = vi.fn(async () => message("end_turn", [text(reply)]));
    expect(await claudeAnswerer(fakeClient(create))(request)).toMatchObject({ kind: "answered", citations: [section] });
    const [params, options] = create.mock.calls[0] as unknown as [Record<string, unknown>, { signal: AbortSignal }];
    expect(params).toMatchObject({
      model: "claude-opus-5-5",
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema" } },
    });
    for (const banned of ["thinking", "temperature", "tool_choice"]) expect(params).not.toHaveProperty(banned);
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("reports refusal, truncation, timeouts and API errors as outcomes", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const answer = (create: () => Promise<unknown>) => claudeAnswerer(fakeClient(create))(request);
    expect(await answer(async () => message("refusal", [text(reply)]))).toEqual({ kind: "refused" });
    expect(await answer(async () => message("max_tokens", [text(reply)]))).toEqual({ kind: "failed", failure: "too_long" });
    expect(await answer(() => Promise.reject(new APIConnectionTimeoutError()))).toEqual({ kind: "failed", failure: "timeout" });
    expect(await answer(() => Promise.reject(new APIError(401, undefined, "bad key", new Headers())))).toEqual({
      kind: "failed",
      failure: "rejected",
    });
    expect(await answer(() => Promise.reject(new APIError(529, undefined, "overloaded", new Headers())))).toEqual({
      kind: "failed",
      failure: "api",
    });
  });
});

describe("answererFromEnv", () => {
  it("is off without a key", () => {
    expect(answererFromEnv({})).toBeNull();
    expect(answererFromEnv({ ANTHROPIC_API_KEY: "  " })).toBeNull();
    expect(answererFromEnv({ ANTHROPIC_API_KEY: "sk-test" })).toBeTypeOf("function");
  });
});
