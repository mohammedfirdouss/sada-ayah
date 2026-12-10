import Anthropic, { APIConnectionTimeoutError, APIError } from "@anthropic-ai/sdk";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages";
import { describe, expect, it, vi } from "vitest";
import { seconds } from "../domain/types";
import { keyToOrdinal, verseKey } from "../domain/verses";
import { aiDraftingConfigured, claudeDrafter, drafterFromEnv, readDraftMessage } from "./claude-drafter";
import type { DraftRequest } from "./draft-prompt";

const request: DraftRequest = {
  lectureTitle: "Tafsir",
  speaker: "Sheikh",
  language: "ha",
  verses: { from: keyToOrdinal(verseKey(2, 183)), to: keyToOrdinal(verseKey(2, 183)) },
  time: { start: seconds(10), end: seconds(70) },
  languages: ["ha", "en"],
  source: { kind: "notes", text: "Malam ya ce azumi farilla ne." },
};
const reply = JSON.stringify({ enough_source: true, reason: "", summary: { ha: "Bayani", en: "Explanation" } });
type Content = BetaMessage["content"];
const message = (stop_reason: BetaMessage["stop_reason"], content: Content, model = "claude-opus-5-5") => ({ stop_reason, content, model });
const text = (t: string) => ({ type: "text", text: t, citations: null }) as Content[number];

describe("readDraftMessage", () => {
  it("reads the structured reply on end_turn", () => {
    expect(readDraftMessage(message("end_turn", [text(reply)]), ["ha", "en"])).toEqual({
      kind: "drafted",
      summary: { ha: "Bayani", en: "Explanation" },
      model: "claude-opus-5-5",
    });
  });

  it("checks stop_reason before content: refusal and max_tokens never parse", () => {
    expect(readDraftMessage(message("refusal", [text(reply)]), ["ha", "en"])).toEqual({ kind: "refused" });
    expect(readDraftMessage(message("max_tokens", [text(reply)]), ["ha", "en"])).toEqual({ kind: "failed", failure: "too_long" });
  });

  it("after a server-side fallback, reads only the fallback model's text and records that model", () => {
    const fallback = { type: "fallback" } as Content[number];
    expect(readDraftMessage(message("end_turn", [text("{partial"), fallback, text(reply)], "claude-opus-4-8"), ["ha", "en"])).toMatchObject({
      kind: "drafted",
      model: "claude-opus-4-8",
    });
  });
});

function fakeClient(create: (...args: unknown[]) => Promise<unknown>) {
  return { beta: { messages: { create } } } as unknown as Anthropic;
}

describe("claudeDrafter", () => {
  it("sends one request with the agreed model, effort, structured output and server-side fallbacks", async () => {
    const create = vi.fn(async () => message("end_turn", [text(reply)]));
    expect(await claudeDrafter(fakeClient(create))(request)).toMatchObject({ kind: "drafted" });
    const [params, options] = create.mock.calls[0] as unknown as [Record<string, unknown>, { signal: AbortSignal }];
    expect(params).toMatchObject({
      model: "claude-opus-5-5",
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema" } },
    });
    for (const banned of ["thinking", "temperature", "top_p", "top_k", "tool_choice"]) expect(params).not.toHaveProperty(banned);
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("turns timeouts and API errors into outcomes instead of throwing", async () => {
    const timeout = claudeDrafter(fakeClient(async () => Promise.reject(new APIConnectionTimeoutError())));
    expect(await timeout(request)).toEqual({ kind: "failed", failure: "timeout" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const overloaded = claudeDrafter(fakeClient(async () => Promise.reject(new APIError(529, undefined, "overloaded", new Headers()))));
    expect(await overloaded(request)).toEqual({ kind: "failed", failure: "api" });
    const badKey = claudeDrafter(fakeClient(async () => Promise.reject(new APIError(401, undefined, "invalid x-api-key", new Headers()))));
    expect(await badKey(request)).toEqual({ kind: "failed", failure: "rejected" });
    const limited = claudeDrafter(fakeClient(async () => Promise.reject(new APIError(429, undefined, "rate limited", new Headers()))));
    expect(await limited(request)).toEqual({ kind: "failed", failure: "api" });
    const broken = claudeDrafter(fakeClient(async () => Promise.reject(new TypeError("fetch failed"))));
    expect(await broken(request)).toEqual({ kind: "failed", failure: "api" });
  });
});

describe("drafterFromEnv", () => {
  it("is off when ANTHROPIC_API_KEY is unset or blank", () => {
    expect(aiDraftingConfigured({})).toBe(false);
    expect(drafterFromEnv({ ANTHROPIC_API_KEY: "  " })).toBeNull();
    expect(typeof drafterFromEnv({ ANTHROPIC_API_KEY: "sk-ant-test" })).toBe("function");
  });
});
