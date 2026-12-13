import { isReaderLanguage, languagesFor } from "@/domain/localized";
import type { Language, PublishedSection, ReaderLanguage, SectionId } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";

export function clipPath(sectionId: SectionId): string {
  return `/c/${sectionId}`;
}

/** The first line of a summary, cut at a word boundary so a share preview stays short. */
export function excerpt(text: string, max = 160): string {
  const line = text.trim().split(/\n/)[0].trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** Hausa first, then English: the languages most readers of a shared link read. */
const PREVIEW_LANGUAGES: readonly Language[] = ["ha", "en", "yo"];

/** The summary line a link preview shows: the OG card and the page description. */
export function previewLine(section: PublishedSection, max = 160): string {
  const lang = PREVIEW_LANGUAGES.find((l) => section.summary[l]);
  return lang ? excerpt(section.summary[lang] ?? "", max) : "";
}

/** No Igbo lead: we have no checked Igbo text, so an Igbo lecture is shared with an English lead and summary. */
const LEADS: Readonly<Record<ReaderLanguage, (verses: string, speaker: string) => string>> = {
  ha: (verses, speaker) => `Ku saurari bayanin aya ${verses} daga ${speaker}`,
  yo: (verses, speaker) => `Ẹ gbọ́ àlàyé ${verses} láti ẹnu ${speaker}`,
  en: (verses, speaker) => `Listen to ${speaker} explain verse ${verses}`,
};

export type ShareMessage = { readonly lang: Language; readonly text: string };

/**
 * The message a reader sends with a clip link, in the lecture's own language when the approved
 * summary has it, else the first language it has. The link is added by `withLink` on the client,
 * which knows the site's origin.
 */
export function shareMessage(section: PublishedSection): ShareMessage {
  const lang =
    languagesFor(section.language).filter(isReaderLanguage).find((l) => section.summary[l]) ??
    (isReaderLanguage(section.language) ? section.language : "en");
  const lead = LEADS[lang](formatVerseRange(section.verses), section.speaker);
  const summary = section.summary[lang];
  const lines = [`${section.sample ? "Sample · " : ""}${lead}:`];
  if (summary) lines.push(`“${excerpt(summary)}”`);
  return { lang, text: lines.join("\n") };
}

export function withLink(message: ShareMessage, url: string): string {
  return `${message.text}\n${url}`;
}

export function whatsAppHref(message: ShareMessage, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(withLink(message, url))}`;
}
