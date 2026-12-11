import { describe, expect, it } from "vitest";
import { LANGUAGES, languagesFor, parseAcceptLanguage, pickLanguage } from "./localized";

describe("pickLanguage", () => {
  it("keeps a saved choice over the device language", () => {
    expect(pickLanguage("yo", ["ha-NG"])).toBe("yo");
  });

  it("falls back to the first device language the site has text in", () => {
    expect(pickLanguage(undefined, ["fr-FR", "ha-NG", "en"])).toBe("ha");
  });

  it("ignores a tampered cookie and defaults to English", () => {
    expect(pickLanguage("xx", ["fr"])).toBe("en");
  });

  it("always answers a language the site has, whatever the cookie and header hold", () => {
    const alphabet = "ahoyenHAYO-_;=,q0.9 é\u0000";
    const randomText = (seed: number) =>
      Array.from({ length: seed % 12 }, (_, i) => alphabet[(seed * 31 + i * 17) % alphabet.length]).join("");
    for (let seed = 0; seed < 2000; seed++) {
      const saved = seed % 5 === 0 ? undefined : randomText(seed);
      const header = randomText(seed * 7 + 3);
      const picked = pickLanguage(saved, parseAcceptLanguage(header));
      expect(LANGUAGES).toContain(picked);
      for (const lang of LANGUAGES) expect(pickLanguage(lang, parseAcceptLanguage(header))).toBe(lang);
    }
  });
});

describe("parseAcceptLanguage", () => {
  it("reads a browser header into ordered tags a reader would pick from", () => {
    const tags = parseAcceptLanguage("yo-NG,yo;q=0.9,en-GB;q=0.8");
    expect(pickLanguage(undefined, tags)).toBe("yo");
    expect(parseAcceptLanguage(null)).toEqual([]);
  });
});

describe("languagesFor", () => {
  it("puts the chosen language first and keeps the rest", () => {
    expect(languagesFor("yo")).toEqual(["yo", "ha", "en"]);
  });
});
