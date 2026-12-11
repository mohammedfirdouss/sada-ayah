import { describe, expect, it, vi } from "vitest";
import { parseVerseKey } from "../domain/verses";
import recorded from "./fixtures/qaf-search-2-183.json";
import recorded1121 from "./fixtures/qaf-search-112-1.json";
import recorded2184 from "./fixtures/qaf-search-2-184.json";
import {
  QAF_SEARCH_URL,
  afterVerseQuote,
  classicalPassagesForVerse,
  excerpt,
  formatPages,
  parseSearchResponse,
  quotesVerse,
  verseMatch,
  type QafDeps,
} from "./qaf";

vi.mock("next/cache", () => ({ io: async () => {} }));

const VERSE = parseVerseKey("2:183")!;
const FAKE_KEY = "qaf_sk_test_not_real";
const MATCH = verseMatch(VERSE)!;

function depsWith(fetchImpl: (url: string, init: RequestInit) => Promise<Response>, timeoutMs = 5000): QafDeps {
  return { apiKey: FAKE_KEY, fetch: fetchImpl as typeof fetch, timeoutMs };
}

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("parseSearchResponse (recorded 2:183 search)", () => {
  const passages = parseSearchResponse(recorded, MATCH);

  it("keeps three passages from three different books, in Qaf's order", () => {
    expect(passages.map((p) => p.book.title)).toEqual([
      "Tafsir Ibn Kathir",
      "Tafsir al-Sa'di = Taysir al-Karim al-Rahman",
      "Marah Labid li-Kashf Ma'na al-Qur'an al-Majid",
    ]);
  });

  it("carries the citation Qaf asks for: book, author, printed pages and the qaf.ai link", () => {
    const [ibnKathir] = passages;
    expect(ibnKathir.book.titleArabic).toBe("تفسير ابن كثير");
    expect(ibnKathir.author).toEqual({ name: "Ibn Kathir", nameArabic: "ابن كثير" });
    expect(formatPages(ibnKathir.pages)).toBe("vol. 2, pp. 52–53");
    expect(ibnKathir.url).toBe("https://qaf.ai/passages/0824d88f-d4ac-5df9-9d3c-282f1b84d859");
  });

  it("shortens each passage to an excerpt and marks the cut", () => {
    for (const p of passages) {
      expect(p.excerpt.length).toBeLessThanOrEqual(322);
      expect(p.excerpt.endsWith(" …")).toBe(true);
    }
  });

  it("starts each excerpt after its quote of the verse, which the reader has just seen", () => {
    expect(passages.map((p) => p.excerpt.split(" ").slice(0, 3).join(" "))).toEqual([
      "… يقول تعالى",
      "… يخبر تعالى",
      "… أي تتقون",
    ]);
  });

  it("lists Ibn Kathir first even when Qaf ranks it lower", () => {
    const reordered = { results: [...recorded.results.slice(1), recorded.results[0]] };
    expect(parseSearchResponse(reordered, MATCH)[0].book.title).toBe("Tafsir Ibn Kathir");
  });

  it("drops results with a missing field or a link off qaf.ai", () => {
    const [good] = recorded.results;
    const parsed = parseSearchResponse({
      results: [
        { ...good, id: "other-verse", book: { ...good.book, id: "b2" }, text: "يا أيها الذين آمنوا كتب عليكم القصاص في القتلى" },
        { ...good, url: "https://evil.example/x" },
        { ...good, text: "" },
        { ...good, book: null },
        good,
      ],
    }, MATCH);
    expect(parsed.map((p) => p.id)).toEqual([good.id]);
  });

  it("rejects a body without a results array", () => {
    expect(() => parseSearchResponse({ code: "UNAUTHORIZED" }, MATCH)).toThrow();
  });
});

describe("quotesVerse ties a passage to this verse, not one with the same words", () => {
  const basmala = "﴿بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ﴾ أي: ابدؤوا بتسمية الله";

  it("keeps commentary on the basmala for 1:1, but not commentary quoting all of 27:30", () => {
    const match = verseMatch(parseVerseKey("1:1")!)!;
    expect(quotesVerse(basmala, match)).toBe(true);
    expect(quotesVerse("﴿إِنَّهُ مِنْ سُلَيْمَانَ وَإِنَّهُ بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ﴾", match)).toBe(false);
  });

  it("refuses verses too short or repeated to tie, without calling Qaf", async () => {
    for (const key of ["55:1", "1:3", "2:1", "55:13"]) {
      expect(verseMatch(parseVerseKey(key)!)).toBeNull();
    }
    const fetchSpy = vi.fn();
    expect(await classicalPassagesForVerse(parseVerseKey("55:13")!, depsWith(fetchSpy))).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("matches the recorded 2:183 passages even where the book joins words, as in يَاأَيُّهَا", () => {
    expect(recorded.results.filter((r) => quotesVerse(r.text, MATCH)).length).toBeGreaterThanOrEqual(3);
  });
});

describe("excerpts start at the first commentary sentence (recorded 112:1 and 2:184 searches)", () => {
  const firstWords = (json: unknown, key: string) =>
    parseSearchResponse(json, verseMatch(parseVerseKey(key)!)!).map(
      (p) => `${p.book.title.split(" ")[1]}: ${p.excerpt.split(/\s+/).slice(0, 3).join(" ")}`
    );

  it("drops the surah reference al-Sa'di gives after quoting 112:1-4", () => {
    expect(firstWords(recorded1121, "112:1")).toEqual([
      "Ibn: … قد تقدم",
      "al-Latif: … أي: ﴿قُلْ﴾",
      "al-Tha'alibi: … روي أنّ",
    ]);
  });

  it("drops Ibn Kathir's quote of 2:183 that runs on into 2:184", () => {
    expect(firstWords(recorded2184, "2:184")[0]).toBe("Ibn: … يقول تعالى");
  });

  it("skips headings and the basmala before the quote, and a second quote of the same verses", () => {
    const bahr = recorded1121.results.find((r) => r.book.title.startsWith("al-Bahr"))!;
    const rest = afterVerseQuote(bahr.text, verseMatch(parseVerseKey("112:1")!)!.ordinal);
    expect(rest.replace(/\p{M}/gu, "")).toMatch(/^… الصمد: فعل/);
  });
});

describe("afterVerseQuote", () => {
  const ordinal = MATCH.ordinal;
  const quote = "يَا أَيُّهَا الَّذِينَ آمَنُوا كُتِبَ عَلَيْكُمُ الصِّيَامُ كَمَا كُتِبَ عَلَى الَّذِينَ مِنْ قَبْلِكُمْ لَعَلَّكُمْ تَتَّقُونَ";
  const commentary = "يقول تعالى مخاطبا للمؤمنين من هذه الأمة وآمرا لهم بالصيام";

  it("keeps a passage that does not open with the verse", () => {
    const text = `${commentary} ${commentary} ${quote}`;
    expect(afterVerseQuote(text, ordinal)).toBe(text);
  });

  it("keeps a passage that is nothing but the quote", () => {
    expect(afterVerseQuote(`﴿${quote}﴾`, ordinal)).toBe(`﴿${quote}﴾`);
  });

  it("keeps commentary that opens with a plain reading of the verse", () => {
    const glossed = "﴿يا أيها الذين آمنوا كُتِبَ﴾ أي فرض ﴿عَلَيْكُمُ الصيام﴾ هو مصدر صام والمراد صيام شهر رمضان";
    expect(afterVerseQuote(glossed, ordinal)).toBe(glossed);
  });

  it("skips commentary words wedged inside the quote and the verse number after it", () => {
    const wedged = quote.replace("قَبْلِكُمْ", "قَبْلِكُمْ من الأنبياء");
    expect(afterVerseQuote(`(${wedged} (١٨٣) ${commentary}`, ordinal)).toBe(`… ${commentary}`);
  });
});

describe("excerpt and formatPages", () => {
  it("leaves a short passage whole and drops markdown heading marks", () => {
    expect(excerpt("# باب الصيام\n\n\nنص قصير")).toBe("باب الصيام\nنص قصير");
  });

  it("only ever cuts printed text at its end, within the length bound", () => {
    const words = ["قال", "تعالى", "﴿الصيام﴾", "(١٨٣)", "أي:", "فرض", "\n", "#", "عليكم"];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let run = 0; run < 300; run++) {
      const text = Array.from({ length: next() % 150 }, () => words[next() % words.length]).join(" ");
      const max = 40 + (next() % 300);
      const whole = excerpt(text, Number.MAX_SAFE_INTEGER);
      const cut = excerpt(text, max);
      if (whole.length <= max) {
        expect(cut).toBe(whole);
      } else {
        expect(cut.endsWith(" …")).toBe(true);
        expect(cut.length).toBeLessThanOrEqual(max + 2);
        expect(whole.startsWith(cut.slice(0, -2))).toBe(true);
      }
    }
  });

  it("formats a single page and a page without volume", () => {
    expect(formatPages([{ vol: "1", page: 86 }])).toBe("vol. 1, p. 86");
    expect(formatPages([{ vol: null, page: 12 }])).toBe("p. 12");
    expect(formatPages([])).toBe("");
    expect(formatPages([{ vol: "1", page: 5 }, { vol: "2", page: 3 }])).toBe("vol. 1, p. 5 – vol. 2, p. 3");
  });
});

describe("classicalPassagesForVerse", () => {
  it("searches commentary books by the verse's Arabic text with the key as a bearer token", async () => {
    const fetchSpy = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => ok(recorded));
    const passages = await classicalPassagesForVerse(VERSE, depsWith(fetchSpy));

    expect(passages).toHaveLength(3);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(QAF_SEARCH_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.query).toBe("يا ايها الذين امنوا كتب عليكم الصيام كما كتب على الذين من قبلكم لعلكم تتقون");
    expect(body.filters.genres).toEqual(["quran-commentary"]);
  });

  it("returns null without calling Qaf when there is no key", async () => {
    const fetchSpy = vi.fn();
    expect(await classicalPassagesForVerse(VERSE, { ...depsWith(fetchSpy), apiKey: "  " })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns null on an HTTP error, a bad body or a network failure, and never logs the key", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failures = [
      async () => new Response(JSON.stringify({ code: "RATE_LIMITED", status: 429 }), { status: 429 }),
      async () => new Response("<html>", { status: 200 }),
      async () => ok({ nope: true }),
      async () => {
        throw new TypeError("fetch failed");
      },
    ];
    for (const failure of failures) {
      expect(await classicalPassagesForVerse(VERSE, depsWith(failure))).toBeNull();
    }
    expect(JSON.stringify(warn.mock.calls)).not.toContain(FAKE_KEY);
    warn.mockRestore();
  });

  it("gives up after the timeout", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const hang = (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
      });
    const started = performance.now();
    expect(await classicalPassagesForVerse(VERSE, depsWith(hang, 50))).toBeNull();
    expect(performance.now() - started).toBeLessThan(2000);
    warn.mockRestore();
  });
});
