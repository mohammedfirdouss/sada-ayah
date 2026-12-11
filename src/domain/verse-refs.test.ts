import { describe, expect, it } from "vitest";
import { SURAH_SPELLINGS } from "./surah-names";
import { parseVerseRefs } from "./verse-refs";
import { formatVerseRange, SURAH_COUNT, SURAH_LENGTHS } from "./verses";

const refs = (title: string) => parseVerseRefs(title).map(formatVerseRange);

describe("parseVerseRefs", () => {
  it.each([
    ["Ep 02a {Q2vs186-187}", ["2:186-187"]],
    ["Q2vs186-187", ["2:186-187"]],
    ["Q2 v186", ["2:186"]],
    ["Q2 vs 186 - 187", ["2:186-187"]],
    ["Q.2 v.186", ["2:186"]],
    ["Q2:255", ["2:255"]],
    ["Ramadan Tafsir (Day 15) - Suratul Baqara (Q2 - 93) - Dr. Isa Ali Pantami", ["2:93"]],
    ["Q2-93-95", ["2:93-95"]],
    ["TAFSIRIN SURATUL BAQARA DARASI NA 179 AYA TA 224-225", ["2:224-225"]],
    ["Tafsir Q18vs1-10 Day 3", ["18:1-10"]],
    ["Surah Al-Baqarah 183-186", ["2:183-186"]],
    ["Surah Al Baqarah 183 to 186", ["2:183-186"]],
    ["Suratul Baqara aya ta 183 zuwa 186", ["2:183-186"]],
    ["Tafsirin Suratul Baƙara ayoyi 183-186", ["2:183-186"]],
    ["Surah 2 ayah 183", ["2:183"]],
    ["Al-Kahf - Ayah 1-10", ["18:1-10"]],
    ["Ayah 186 to 200, Surah Al-Baqarah", ["2:186-200"]],
    ["Tafsir Suratul Baqarah: Ayah 186 to 200", ["2:186-200"]],
    ["Surah Ali Imran 1-5", ["3:1-5"]],
    ["Surat Al-Imran 190-194", ["3:190-194"]],
    ["Ya-Sin 1-12", ["36:1-12"]],
    ["Tafsir Baqarah 255-257", ["2:255-257"]],
    ["Surah Yusuf 4", ["12:4"]],
    ["2:183-186", ["2:183-186"]],
    ["2:255", ["2:255"]],
    ["Tafsir (2:183 – 2:185)", ["2:183-185"]],
    ["Day 12: An-Nisa 4:4–5", ["4:4-5"]],
    ["Ramadan Tafsir 2:183 and 2:255", ["2:183", "2:255"]],
    ["Q2vs186 & Q2vs186-187 & Q2vs186", ["2:186", "2:186-187"]],
    ["SURAH AL-FATIHAH 1-7", ["1:1-7"]],
  ])("reads %s", (title, expected) => {
    expect(refs(title)).toEqual(expected);
  });

  it("splits a range that runs into the next surah into one range per surah", () => {
    expect(refs("Q2vs284 - Q3vs5")).toEqual(["2:284-286", "3:1-5"]);
    expect(refs("2:285-3:5")).toEqual(["2:285-286", "3:1-5"]);
  });

  it.each([
    ["", "empty"],
    ["Ramadan Tafsir Day 14 with Sheikh Ahmad", "no reference"],
    ["Ep 02a", "an episode number"],
    ["Ayah 186 to 200", "verses with no surah anywhere"],
    ["Lecture 1:23:45", "a duration"],
    ["Live at 8:30pm", "a clock time"],
    ["Starts 8:30 PM", "a spaced clock time"],
    ["Timestamp 1:05", "a zero-padded clock time"],
    ["Q2vs280-290", "a range past the end of the surah"],
    ["Q2vs0", "verse zero"],
    ["Q115vs1", "a surah past 114"],
    ["2:300", "a verse past the end of the surah"],
    ["Q2vs187-186", "a backwards range"],
    ["2:1-3:5", "a cross-surah range longer than a section"],
    ["Q2vs280 - Q4vs1", "a range that skips a whole surah"],
    ["Surah Al-Baqarah 1-286", "a whole surah, longer than a section"],
    ["Malam Yusuf 4 lectures", "a given name that is also a surah"],
    ["Sheikh Ibrahim 2", "another given name"],
    ["Q&A session 2", "a question-and-answer label"],
    ["Q2 - Q3 overview", "a span of whole surahs"],
  ])("finds nothing in %s (%s)", (title) => {
    expect(refs(title)).toEqual([]);
  });

  it("knows every surah by each of its spellings, with and without an article", () => {
    SURAH_SPELLINGS.forEach((spellings, index) => {
      for (const spelling of spellings) {
        expect(refs(`Surah ${spelling} 1`), spelling).toEqual([`${index + 1}:1`]);
        expect(refs(`Tafsir Al-${spelling} 1`), spelling).toEqual([`${index + 1}:1`]);
      }
    });
    expect(SURAH_SPELLINGS).toHaveLength(SURAH_COUNT);
  });

  it("reads back every in-bounds range written in each title style (property)", () => {
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    for (let n = 0; n < 500; n++) {
      const chapter = rand(SURAH_COUNT) + 1;
      const length = SURAH_LENGTHS[chapter - 1];
      const from = rand(length) + 1;
      const to = Math.min(length, from + rand(10));
      const expected = [from === to ? `${chapter}:${from}` : `${chapter}:${from}-${to}`];
      const name = SURAH_SPELLINGS[chapter - 1][0];
      for (const title of [
        `Ep ${n} {Q${chapter}vs${from}-${to}}`,
        `Tafsir ${chapter}:${from}-${to}`,
        `Surah Al-${name} ${from} to ${to}`,
        `Surah ${name}: Ayah ${from} to ${to}`,
      ]) {
        expect(refs(title), title).toEqual(expected);
      }
    }
  });
});
