import { describe, expect, it } from "vitest";
import { speakerSlug } from "./speaker";

describe("speakerSlug", () => {
  it("lowercases, folds accents and joins words with hyphens", () => {
    expect(speakerSlug("Shaykh Ja'far Maḥmūd Adam")).toBe("shaykh-ja-far-mahmud-adam");
    expect(speakerSlug("  Sample Speaker A (fictional) ")).toBe("sample-speaker-a-fictional");
  });

  it("keeps Hausa hooked letters and Arabic script so no name slugs to nothing", () => {
    expect(speakerSlug("Malam Ɗanladi Ƙofar Mata")).toBe("malam-ɗanladi-ƙofar-mata");
    expect(speakerSlug("الشيخ أبوبكر")).not.toBe("");
  });

  it("gives the same slug to spellings that differ only in case, spacing or accents", () => {
    expect(speakerSlug("Sheikh  Isa Ali Pantami")).toBe(speakerSlug("sheikh isa ali pantamí"));
  });
});
