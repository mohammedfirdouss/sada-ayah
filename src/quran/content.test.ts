import { describe, expect, it, vi } from "vitest";
import { verseKey } from "../domain/verses";
import {
  chapterInfoSummary,
  createRecitationLoader,
  createSurahLoader,
  createVerseContentLoader,
  fetchWithTimeout,
  offlineSurahText,
  offlineVerseContent,
  RECITERS,
  recitationAudioUrl,
  parseTafsirHtml,
  parseVerseWords,
  readQfConfig,
  stripTranslationHtml,
  TAFSIR_RESOURCE,
  TRANSLATION_RESOURCES,
  withDeadline,
  type QuranApiClient,
} from "./content";

const prerender = vi.hoisted(() => ({ io: (): Promise<void> => Promise.resolve() }));
vi.mock("next/cache", () => ({ io: () => prerender.io(), cacheLife: () => {} }));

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

describe("recitationAudioUrl", () => {
  it("resolves QF's relative paths and protocol-relative mirrors to https URLs", () => {
    expect(recitationAudioUrl("Alafasy/mp3/002255.mp3")).toBe("https://verses.quran.com/Alafasy/mp3/002255.mp3");
    expect(recitationAudioUrl("//mirrors.quranicaudio.com/everyayah/Husary_64kbps/002001.mp3")).toBe(
      "https://mirrors.quranicaudio.com/everyayah/Husary_64kbps/002001.mp3"
    );
    expect(recitationAudioUrl("https://verses.quran.com/a.mp3")).toBe("https://verses.quran.com/a.mp3");
  });

  it("refuses empty and non-https schemes", () => {
    expect(recitationAudioUrl("  ")).toBeNull();
    expect(recitationAudioUrl("javascript:alert(1)")).toBeNull();
    expect(recitationAudioUrl("http://example.com/a.mp3")).toBeNull();
  });
});

describe("createRecitationLoader", () => {
  it("returns each reciter's file for the verse, one QF call per reciter and surah", async () => {
    const findChapterRecitations = vi.fn<QuranApiClient["findChapterRecitations"]>(async (chapter, id) => [
      { verseKey: `${chapter}:1`, url: `R${id}/001.mp3` },
      { verseKey: `${chapter}:2`, url: `R${id}/002.mp3` },
    ]);
    const load = createRecitationLoader({ findChapterRecitations });

    const first = await load(verseKey(2, 2));
    expect(first.map((r) => r.reciterId)).toEqual(RECITERS.map((r) => r.id));
    expect(first[0]).toEqual({ reciterId: 7, name: "Mishary Alafasy", audioUrl: "https://verses.quran.com/R7/002.mp3" });

    await load(verseKey(2, 1));
    expect(findChapterRecitations).toHaveBeenCalledTimes(RECITERS.length);
  });

  it("leaves out a reciter whose lookup fails and retries it on the next request", async () => {
    let failing = true;
    const findChapterRecitations = vi.fn<QuranApiClient["findChapterRecitations"]>(async (chapter, id) => {
      if (id === 6 && failing) throw new Error("429");
      return [{ verseKey: `${chapter}:1`, url: `R${id}/001.mp3` }];
    });
    const load = createRecitationLoader({ findChapterRecitations });

    expect((await load(verseKey(1, 1))).map((r) => r.reciterId)).toEqual([7, 2]);
    failing = false;
    expect((await load(verseKey(1, 1))).map((r) => r.reciterId)).toEqual([7, 6, 2]);
  });
});

describe("parseVerseWords", () => {
  it("keeps real words in order with their gloss and drops the verse-end marker", () => {
    const words = parseVerseWords([
      { position: 2, charTypeName: "word", textUthmani: "لِلَّهِ", translation: { text: "(be) to Allah" }, transliteration: { text: "lillahi" } },
      { position: 1, charTypeName: "word", textUthmani: "ٱلْحَمْدُ", translation: { text: "All praises and thanks" }, transliteration: { text: "al-ḥamdu" } },
      { position: 3, charTypeName: "end", textUthmani: "٢", translation: { text: "(2)" } },
    ]);
    expect(words).toEqual([
      { position: 1, arabic: "ٱلْحَمْدُ", transliteration: "al-ḥamdu", gloss: "All praises and thanks" },
      { position: 2, arabic: "لِلَّهِ", transliteration: "lillahi", gloss: "(be) to Allah" },
    ]);
  });

  it("returns no words when QF sends none, and a null gloss when one is missing", () => {
    expect(parseVerseWords(undefined)).toEqual([]);
    expect(parseVerseWords([{ position: 1, charTypeName: "word", textUthmani: "رَبِّ", translation: { text: "" } }])).toEqual([
      { position: 1, arabic: "رَبِّ", transliteration: null, gloss: null },
    ]);
  });
});

describe("chapterInfoSummary", () => {
  it("drops the bold section labels and returns the first paragraph left", () => {
    const html =
      '<p><strong>Themes and Purpose:</strong></p>\n<p><em><span style="font-weight: 400;">Al-Fatihah is a prayer for guidance.<br><br></span></em><strong>Context of Revelation:</strong></p>\n<p><strong>Era:</strong><span> This surah is Makkan.</span></p>';
    expect(chapterInfoSummary(html)).toBe("Al-Fatihah is a prayer for guidance.");
  });

  it("returns null for an empty essay", () => {
    expect(chapterInfoSummary("<p><strong>Themes:</strong></p>")).toBeNull();
  });
});

describe("createSurahLoader", () => {
  const chapters = [
    { id: 1, nameSimple: "Al-Fatihah", nameArabic: "الفاتحة", revelationPlace: "makkah", translatedName: { name: "The Opener" } },
    { id: 112, nameSimple: "Al-Ikhlas", nameArabic: "الإخلاص", revelationPlace: "makkah", translatedName: { name: "Sincerity" } },
  ];
  const fatihah = Array.from({ length: 7 }, (_, i) => ({
    verseKey: `1:${7 - i}`,
    textUthmani: `آية ${7 - i}`,
    translations: [
      { resourceId: 20, text: `English ${7 - i}<sup foot_note=1>1</sup>` },
      { resourceId: 115, text: `Hausa ${7 - i}` },
    ],
  }));

  function fakeClient() {
    return {
      listChapters: vi.fn(async () => chapters),
      findChapterInfo: vi.fn(async () => ({ text: "<p><strong>Themes:</strong></p><p>The opening prayer.</p>", source: "Tafsir Ibn Ashur" })),
      findChapterVerses: vi.fn<QuranApiClient["findChapterVerses"]>(async () => fatihah),
    };
  }

  it("returns a surah's verses in order with Hausa then English and a short introduction, fetched once", async () => {
    const client = fakeClient();
    const loader = createSurahLoader(client);
    const surah = await loader.surahText(1);

    expect(surah.meta).toEqual({
      chapter: 1,
      name: "Al-Fatihah",
      arabicName: "الفاتحة",
      meaning: "The Opener",
      versesCount: 7,
      revelationPlace: "Makkan",
    });
    expect(surah.info).toEqual({ summary: "The opening prayer.", source: "Tafsir Ibn Ashur" });
    expect(surah.verses.map((v) => v.verse)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(surah.verses[0].translations.map((t) => [t.language, t.text])).toEqual([
      ["ha", "Hausa 1"],
      ["en", "English 1"],
    ]);

    await loader.surahText(1);
    await loader.surahList();
    expect(client.findChapterVerses).toHaveBeenCalledTimes(1);
    expect(client.listChapters).toHaveBeenCalledTimes(1);
  });

  it("refuses a surah with missing verses and fetches again on the next request", async () => {
    const client = fakeClient();
    client.findChapterVerses.mockResolvedValueOnce(fatihah.slice(1));
    const loader = createSurahLoader(client);

    await expect(loader.surahText(1)).rejects.toThrow(/6 of 7 verses/);
    await expect(loader.surahText(1)).resolves.toMatchObject({ meta: { chapter: 1 } });
  });

  it("shows the surah without an introduction when that fails, and asks for it again next time", async () => {
    const client = fakeClient();
    client.findChapterInfo.mockRejectedValueOnce(new Error("503"));
    const loader = createSurahLoader(client);
    expect((await loader.surahText(1)).info).toBeNull();
    expect((await loader.surahText(1)).info).toEqual({ summary: "The opening prayer.", source: "Tafsir Ibn Ashur" });
    await loader.surahText(1);
    expect(client.findChapterInfo).toHaveBeenCalledTimes(2);
    expect(client.findChapterVerses).toHaveBeenCalledTimes(1);
  });
});

describe("Quran Foundation timeouts", () => {
  it("aborts a request that hangs past the timeout", async () => {
    const hanging: typeof fetch = (_input, init) =>
      new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
    await expect(fetchWithTimeout(20, hanging)("https://example.test")).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("still honours the caller's own abort signal", async () => {
    const seen: AbortSignal[] = [];
    const ok: typeof fetch = async (_input, init) => {
      seen.push(init!.signal!);
      return new Response("ok");
    };
    const caller = new AbortController();
    await fetchWithTimeout(1000, ok)("https://example.test", { signal: caller.signal });
    caller.abort();
    expect(seen[0].aborted).toBe(true);
  });

  it("gives up on slow work at the deadline and passes fast work through", async () => {
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve("late"), 200));
    await expect(withDeadline(slow, 20, "QF verse")).rejects.toThrow(/QF verse took longer than 20 ms/);
    await expect(withDeadline(Promise.resolve("fast"), 20, "QF verse")).resolves.toBe("fast");
  });
});

describe("offlineVerseContent", () => {
  it("shows the verse from the bundled corpus with nothing that needs Quran Foundation", () => {
    const content = offlineVerseContent(verseKey(2, 255));
    expect(content).toMatchObject({ key: "2:255", chapter: 2, verse: 255, surahName: "Baqarah", translations: [], words: [], tafsir: null });
    expect(content.arabicUthmani).toMatch(/^الله لا اله الا هو/);
  });
});

describe("offlineSurahText", () => {
  it("lists every verse of the surah from the bundled corpus", () => {
    const surah = offlineSurahText(114);
    expect(surah.meta).toMatchObject({ chapter: 114, versesCount: 6 });
    expect(surah.verses.map((v) => v.verse)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(surah.verses[0].arabicUthmani).toMatch(/^قل اعوذ برب الناس/);
    expect(offlineSurahText(2).verses).toHaveLength(286);
  });
});

describe("createVerseContentLoader deadline", () => {
  it("gives up on a hanging Quran Foundation call at the deadline", async () => {
    const hang = () => new Promise<never>(() => {});
    const load = createVerseContentLoader({ findVerseByKey: hang, findChapterById: hang }, 20);
    await expect(load(verseKey(2, 255))).rejects.toThrow(/Quran Foundation verse 2:255 took longer than 20 ms/);
  });
});
