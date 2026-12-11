import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskFn, AskOutcome, AskRequest } from "@/ask/answer";
import { formatVerseRange } from "@/domain/verses";
import { buildSampleLectures } from "@/samples/lectures";
import { getDefaultStore } from "@/store";
import { requestHeaders } from "@/test/next-mocks";
import { ask, type AskState } from "./actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const answerer = vi.hoisted(() => ({ fn: null as AskFn | null }));
vi.mock("@/ask/claude-answerer", () => ({ answererFromEnv: () => answerer.fn }));

const idle: AskState = { kind: "idle" };
let ip = 0;
const requests: AskRequest[] = [];
const submit = (question: string) => {
  const form = new FormData();
  form.set("question", question);
  return ask(idle, form);
};
function answerWith(outcome: (request: AskRequest) => AskOutcome) {
  answerer.fn = async (request) => {
    requests.push(request);
    return outcome(request);
  };
}

beforeEach(() => {
  requestHeaders.set("x-forwarded-for", `203.0.113.${++ip}, 10.0.0.1`);
  requests.length = 0;
  answerWith((request) => ({
    kind: "answered",
    covered: true,
    language: "ha",
    answer: "Malamin a cikin Tafsirin Ayoyin Azumi ya ce...",
    citations: [request.sources[0]],
    model: "claude-opus-5-5",
  }));
});

describe("ask, before anything is published", () => {
  it("says there is nothing to answer from, without calling the AI", async () => {
    expect(await submit("Me malamai suka ce game da azumi?")).toMatchObject({ kind: "error", message: /No explanations have been approved/ });
    expect(requests).toHaveLength(0);
  });
});

describe("ask", () => {
  beforeAll(async () => {
    const store = await getDefaultStore();
    for (const lecture of buildSampleLectures()) await store.insertLecture(lecture);
  });

  it("answers from the published sections, best match first, with the cited clips", async () => {
    const state = await submit("  Me malamai suka ce game da azumi?  ");
    expect(requests[0].question).toBe("Me malamai suka ce game da azumi?");
    expect(formatVerseRange(requests[0].sources[0].verses)).toBe("2:183-185");
    expect(requests[0].sources).toHaveLength(6);
    expect(state).toMatchObject({
      kind: "answered",
      question: "  Me malamai suka ce game da azumi?  ",
      covered: true,
      language: "ha",
      citations: [{ lectureTitle: "Tafsirin Ayoyin Azumi (Surah Al-Baqarah)", sample: true }],
    });
  });

  it("checks the question before spending anything", async () => {
    expect(await submit("   ")).toMatchObject({ kind: "error", message: "Type a question first." });
    expect(await submit("a".repeat(501))).toMatchObject({ kind: "error", message: /500 characters or fewer/ });
    expect(requests).toHaveLength(0);
  });

  it("says asking is off when no AI key is set", async () => {
    answerer.fn = null;
    expect(await submit("azumi")).toMatchObject({ kind: "error", message: /no AI key is set/ });
  });

  it("turns refusals and failures into readable messages", async () => {
    answerWith(() => ({ kind: "refused" }));
    expect(await submit("azumi")).toMatchObject({ kind: "error", question: "azumi", message: /declined/ });
    answerWith(() => ({ kind: "failed", failure: "timeout" }));
    expect(await submit("azumi")).toMatchObject({ kind: "error", message: /took too long/ });
  });

  it("limits each client to 10 questions a minute", async () => {
    for (let i = 0; i < 10; i++) expect(await submit("azumi")).toMatchObject({ kind: "answered" });
    expect(await submit("azumi")).toMatchObject({ kind: "error", message: /Wait a minute/ });
    expect(requests).toHaveLength(10);
    requestHeaders.set("x-forwarded-for", "198.51.100.7");
    expect(await submit("azumi")).toMatchObject({ kind: "answered" });
  });

  it("caps the whole site at 60 a minute, so a forged x-forwarded-for cannot keep spending", async () => {
    const states: AskState[] = [];
    for (let i = 0; i < 70; i++) {
      requestHeaders.set("x-forwarded-for", `192.0.2.${i}`);
      states.push(await submit("azumi"));
    }
    expect(requests.length).toBeLessThanOrEqual(60);
    expect(states.at(-1)).toMatchObject({ kind: "error", message: /Many people are asking/ });
  });
});
