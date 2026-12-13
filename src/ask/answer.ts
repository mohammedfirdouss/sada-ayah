import { isReaderLanguage, LANGUAGE_LABELS, LANGUAGES, READER_LANGUAGES } from "../domain/localized";
import type { Language, PublishedSection } from "../domain/types";
import { formatVerseRange } from "../domain/verses";
import type { CallFailure } from "../pipeline/claude-reply";
import { ARABIC_SCRIPT } from "../pipeline/draft-prompt";
import type { Question } from "./question";

export const MAX_ANSWER_CHARS = 4000;

export type AskRequest = { readonly question: Question; readonly sources: readonly PublishedSection[] };

export type AskFailure = CallFailure | "too_long" | "invalid_reply" | "quoted_arabic";

export type AskOutcome =
  | {
      readonly kind: "answered";
      /** False when the scholars' explanations do not address the question; the answer then says so. */
      readonly covered: boolean;
      readonly language: Language;
      readonly answer: string;
      /** Always a subset of the request's sources, in the order the model cited them. */
      readonly citations: readonly PublishedSection[];
      readonly model: string;
    }
  | { readonly kind: "refused" }
  | { readonly kind: "failed"; readonly failure: AskFailure };

/** The network seam. Never throws: every way a call can go wrong is an AskOutcome. */
export type AskFn = (request: AskRequest) => Promise<AskOutcome>;

/** Sources go to the model as S1, S2...: short labels it copies reliably, mapped back to sections here. */
export function sourceLabel(index: number): string {
  return `S${index + 1}`;
}

function clock(sec: number): string {
  const total = Math.floor(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const SYSTEM = `You answer listeners' questions on Sada Ayah, a site that publishes what local scholars in Nigeria said about Quran verses in recorded tafsir lectures. Each explanation you are given was approved by a moderator. The listener will see your answer above cards linking to the scholars' recordings.

Rules:
- Use only the explanations provided. Do not add tafsir, hadith, rulings, stories or opinions from anywhere else, even when you know them.
- If the explanations do not address the question, set covered to false and say plainly, in a sentence or two, that the scholars' approved explanations here do not cover it. Do not answer from your own knowledge. If some explanations are related, you may mention them briefly and cite them.
- Never quote, translate or paraphrase Quran verses. Refer to a verse by its number (for example "verse 2:183").
- Do not issue a fatwa or a ruling, and do not go beyond what the scholar said. If the listener asks for a ruling, say what the scholar explained and suggest they ask a scholar directly.
- Attribute every claim to its source as "the scholar in <lecture title>", and cite the explanation's id in cited.
- Answer in the language of the question (Hausa, Yoruba or English) and set language to match. Write Hausa in Latin script (Boko). Do not write Arabic script.
- Keep it short: two to five sentences, plain language, for a listener on a phone.`;

export function buildAskPrompt(request: AskRequest): { readonly system: string; readonly user: string } {
  const sources = request.sources.map((s, i) =>
    [
      `<explanation id="${sourceLabel(i)}">`,
      `Lecture: ${s.lectureTitle}`,
      `Speaker: ${s.speaker}`,
      `Verses: ${formatVerseRange(s.verses)}`,
      `Clip: ${clock(s.time.start)} - ${clock(s.time.end)}`,
      ...LANGUAGES.flatMap((l) => (s.summary[l] ? [`${LANGUAGE_LABELS[l]}: ${s.summary[l]}`] : [])),
      "</explanation>",
    ].join("\n")
  );
  const user = [...sources, "", "Listener's question:", "<question>", request.question, "</question>"].join("\n");
  return { system: SYSTEM, user };
}

/** Structured output schema. The cited enum keeps the model to the ids it was given; parseAskReply still checks. */
export function askReplySchema(sourceCount: number): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: ["covered", "language", "answer", "cited"],
    properties: {
      covered: { type: "boolean" },
      language: { type: "string", enum: [...READER_LANGUAGES] },
      answer: { type: "string" },
      cited: {
        type: "array",
        items: { type: "string", enum: Array.from({ length: sourceCount }, (_, i) => sourceLabel(i)) },
      },
    },
  };
}

const invalid: AskOutcome = { kind: "failed", failure: "invalid_reply" };

/** The model's JSON text -> an outcome. Structured output makes a bad shape unlikely, not impossible. */
export function parseAskReply(text: string, sources: readonly PublishedSection[], model: string): AskOutcome {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return invalid;
  }
  if (!raw || typeof raw !== "object") return invalid;
  const { covered, language, answer, cited } = raw as Record<string, unknown>;
  if (typeof covered !== "boolean" || !isReaderLanguage(language) || typeof answer !== "string" || !Array.isArray(cited)) {
    return invalid;
  }
  const trimmed = answer.trim();
  if (!trimmed) return invalid;
  if (trimmed.length > MAX_ANSWER_CHARS) return { kind: "failed", failure: "too_long" };
  if (ARABIC_SCRIPT.test(trimmed)) return { kind: "failed", failure: "quoted_arabic" };

  const byLabel = new Map(sources.map((s, i) => [sourceLabel(i), s]));
  const citations: PublishedSection[] = [];
  for (const label of new Set(cited)) {
    const section = typeof label === "string" ? byLabel.get(label) : undefined;
    if (!section) return invalid;
    citations.push(section);
  }
  if (covered && citations.length === 0) return invalid;
  return { kind: "answered", covered, language, answer: trimmed, citations, model };
}

const FAILURE_MESSAGES: Readonly<Record<AskFailure, string>> = {
  timeout: "The answer took too long. Try again in a moment.",
  api: "The AI service did not respond. Try again in a moment.",
  rejected: "The AI service turned the request away. This will not fix itself on a retry; the site's team needs to check its setup.",
  too_long: "The AI answer ran too long and was not shown. Try a narrower question.",
  invalid_reply: "The AI answer did not pass our checks, so it is not shown. Try asking another way.",
  quoted_arabic: "The AI answer included Arabic text, which we never show from AI. Try asking another way.",
};

export function describeAskFailure(outcome: Exclude<AskOutcome, { kind: "answered" }>): string {
  return outcome.kind === "refused"
    ? "The AI declined to answer this question. Try asking it another way, or browse the explained verses."
    : FAILURE_MESSAGES[outcome.failure];
}
