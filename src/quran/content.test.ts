import { describe, expect, it, vi } from "vitest";
import { verseKey } from "../domain/verses";
import {
  createVerseContentLoader,
  parseTafsirHtml,
  readQfConfig,
  stripTranslationHtml,
  TAFSIR_RESOURCE,
  TRANSLATION_RESOURCES,
  type QuranApiClient,
} from "./content";

const prerender = vi.hoisted(() => ({ io: (): Promise<void> => Promise.resolve() }));
vi.mock("next/cache", () => ({ io: () => prerender.io() }));

describe("readQfConfig", () => {
  it("defaults QF_ENV to production", () => {
    const cfg = readQfConfig({
      QF_CLIENT_ID: "id-123",
      QF_CLIENT_SECRET: "sec-456",
    });
    expect(cfg).toEqual({
      clientId: "id-123",
      clientSecret: "sec-456",
      env: "production",
    });
  });

  it("supports QF_ENV=prelive", () => {
    const cfg = readQfConfig({
      QF_CLIENT_ID: "id-123",
      QF_CLIENT_SECRET: "sec-456",
      QF_ENV: "prelive",
    });
    expect(cfg.env).toBe("prelive");
  });

  it("throws a clear error when credentials are missing or half-set", () => {
    expect(() => readQfConfig({})).toThrow(/QF_CLIENT_ID and QF_CLIENT_SECRET/);
    expect(() => readQfConfig({ QF_CLIENT_ID: "only-id" })).toThrow(/QF_CLIENT_SECRET is missing/);
    expect(() => readQfConfig({ QF_CLIENT_SECRET: "only-secret" })).toThrow(
      /QF_CLIENT_ID is missing/
    );
  });

  it("rejects unknown QF_ENV values", () => {
    expect(() =>
      readQfConfig({
        QF_CLIENT_ID: "id",
        QF_CLIENT_SECRET: "sec",
        QF_ENV: "staging",
      })
    ).toThrow(/Invalid QF_ENV/);
  });
});

describe("HTML sanitizing helpers", () => {
  it("strips footnote sup tags and HTML from translations", () => {
    const raw =
      'Ina karɓa kiran mai kira.<sup foot_note=324740>1</sup> Sabõda haka &amp; su shiryu.';
    expect(stripTranslationHtml(raw)).toBe("Ina karɓa kiran mai kira. Sabõda haka & su shiryu.");
  });

  it("parses tafsir HTML into heading and paragraph blocks", () => {
    const html = "<h2>Heading One</h2>\n<p>First <em>paragraph</em> here.</p><p>Second.</p>";
    expect(parseTafsirHtml(html)).toEqual([
      { kind: "heading", text: "Heading One" },
      { kind: "paragraph", text: "First paragraph here." },
      { kind: "paragraph", text: "Second." },
    ]);
  });
});

describe("createVerseContentLoader", () => {
  it("loads Uthmani text, ordered Hausa/English/Yoruba translations, tafsir, and caches chapter metadata", async () => {
    const findVerseByKey = vi.fn<QuranApiClient["findVerseByKey"]>().mockResolvedValue({
      verseKey: "2:186",
      textUthmani: "وَإِذَا سَأَلَكَ عِبَادِى عَنِّى فَإِنِّى قَرِيبٌ",
      translations: [
        { resourceId: 20, text: "And when My servants ask you..." },
        { resourceId: 125, text: "Nígbà tí àwọn ẹrúsìn Mi..." },
        { resourceId: 115, text: "Kuma idan bãyiNa...<sup foot_note=1>1</sup>" },
      ],
      tafsirs: [
        {
          resourceId: 169,
          text: "<h2>Allah hears the Servant's Supplication</h2><p>Imam Ahmad reported...</p>",
        },
      ],
    });

    const findChapterById = vi.fn<QuranApiClient["findChapterById"]>().mockResolvedValue({
      nameSimple: "Al-Baqarah",
      nameArabic: "البقرة",
    });

    const load = createVerseContentLoader({ findVerseByKey, findChapterById });

    const first = await load(verseKey(2, 186));
    expect(findVerseByKey).toHaveBeenCalledWith("2:186", {
      translationIds: TRANSLATION_RESOURCES.map((r) => r.resourceId),
      tafsirIds: [TAFSIR_RESOURCE.resourceId],
    });
    expect(first.surahName).toBe("Al-Baqarah");
    expect(first.surahArabicName).toBe("البقرة");
    expect(first.arabicUthmani).toContain("قَرِيبٌ");
    expect(first.translations.map((t) => t.language)).toEqual(["ha", "en", "yo"]);
    expect(first.translations[0].text).toBe("Kuma idan bãyiNa...");
    expect(first.tafsir?.name).toBe("Ibn Kathir (Abridged)");
    expect(first.tafsir?.blocks).toEqual([
      { kind: "heading", text: "Allah hears the Servant's Supplication" },
      { kind: "paragraph", text: "Imam Ahmad reported..." },
    ]);

    // Second verse in same chapter reuses cached chapter lookup
    await load(verseKey(2, 185));
    expect(findChapterById).toHaveBeenCalledTimes(1);
  });

  it("throws when Uthmani text is missing", async () => {
    const load = createVerseContentLoader({
      findVerseByKey: async () => ({ verseKey: "1:1" }),
      findChapterById: async () => ({ nameSimple: "Al-Fatihah", nameArabic: "الفاتحة" }),
    });

    await expect(load(verseKey(1, 1))).rejects.toThrow(/no Uthmani text/i);
  });
});

describe("verseContent during prerendering", () => {
  it("does not touch the Quran Foundation client until io() lets the request through", async () => {
    let release = () => {};
    prerender.io = () => new Promise<void>((resolve) => (release = resolve));
    const findVerseByKey = vi.fn(async () => ({ textUthmani: "x" }));
    const findChapterById = vi.fn(async () => ({ nameSimple: "Al-Baqarah" }));
    const loading = createVerseContentLoader({ findVerseByKey, findChapterById })(verseKey(2, 183));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(findVerseByKey).not.toHaveBeenCalled();
    expect(findChapterById).not.toHaveBeenCalled();

    release();
    await expect(loading).resolves.toMatchObject({ arabicUthmani: "x" });
    prerender.io = () => Promise.resolve();
  });
});
