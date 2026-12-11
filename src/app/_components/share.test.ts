import { describe, expect, it } from "vitest";
import { lectureId, seconds, type PublishedSection, type SectionId } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import { requestOrigin } from "./origin";
import { clipPath, excerpt, previewLine, shareMessage, whatsAppHref, withLink } from "./share";

const section = (overrides: Partial<PublishedSection> = {}): PublishedSection => ({
  lectureId: lectureId("lec_1"),
  lectureTitle: "Tafsirin Azumi",
  speaker: "Malam Bashir",
  language: "ha",
  recordedOn: "2026-03-01",
  sample: false,
  sectionId: "sec_abc" as SectionId,
  verses: { from: keyToOrdinal(verseKey(2, 183)), to: keyToOrdinal(verseKey(2, 185)) },
  audioUrl: "/api/audio/a1",
  time: { start: seconds(60), end: seconds(240) },
  summary: { ha: "Malam ya bayyana azumi.", en: "The scholar explains fasting." },
  approvedAt: "2026-03-02T10:00:00Z",
  ...overrides,
});

describe("shareMessage", () => {
  it("speaks the lecture's language when the summary has it", () => {
    expect(shareMessage(section())).toEqual({
      lang: "ha",
      text: "Ku saurari bayanin aya 2:183-185 daga Malam Bashir:\n“Malam ya bayyana azumi.”",
    });
    expect(shareMessage(section({ language: "en" })).text).toBe(
      "Listen to Malam Bashir explain verse 2:183-185:\n“The scholar explains fasting.”"
    );
  });

  it("falls back to the first language the summary has", () => {
    const yoruba = section({ language: "ha", summary: { yo: "Àlàyé nípa ààwẹ̀." } });
    expect(shareMessage(yoruba)).toEqual({
      lang: "yo",
      text: "Ẹ gbọ́ àlàyé 2:183-185 láti ẹnu Malam Bashir:\n“Àlàyé nípa ààwẹ̀.”",
    });
  });

  it("keeps the Sample label on sample lectures", () => {
    expect(shareMessage(section({ sample: true })).text.startsWith("Sample · Ku saurari")).toBe(true);
  });

  it("builds a WhatsApp link carrying the message and the clip URL", () => {
    const url = `https://sada.example${clipPath("sec_abc" as SectionId)}`;
    const href = whatsAppHref(shareMessage(section()), url);
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href.slice("https://wa.me/?text=".length))).toBe(withLink(shareMessage(section()), url));
    expect(withLink(shareMessage(section()), url).endsWith("\nhttps://sada.example/c/sec_abc")).toBe(true);
  });
});

describe("excerpt and previewLine", () => {
  it("keeps the first line and cuts long text at a word", () => {
    expect(excerpt("First line.\nSecond line.")).toBe("First line.");
    const long = "word ".repeat(60).trim();
    const cut = excerpt(long, 40);
    expect(cut.length).toBeLessThanOrEqual(40);
    expect(cut.endsWith("word…")).toBe(true);
  });

  it("previews Hausa first, then English", () => {
    expect(previewLine(section({ language: "en" }))).toBe("Malam ya bayyana azumi.");
    expect(previewLine(section({ summary: { yo: "Yoruba", en: "English" } }))).toBe("English");
  });
});

describe("requestOrigin", () => {
  const h = (entries: Record<string, string>) => new Headers(entries);

  it("prefers the forwarded host and protocol set by the hosting proxy", () => {
    expect(requestOrigin(h({ host: "0.0.0.0:5000", "x-forwarded-host": "sada.replit.app", "x-forwarded-proto": "https" }))).toBe(
      "https://sada.replit.app"
    );
    expect(requestOrigin(h({ host: "localhost:3100" }))).toBe("http://localhost:3100");
  });

  it("ignores a host that is not a hostname", () => {
    expect(requestOrigin(h({ host: "evil.com/\"><script>" }))).toBe("http://localhost");
  });
});
