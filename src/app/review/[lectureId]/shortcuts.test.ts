import { describe, expect, it } from "vitest";
import { shortcutFor, type KeyPress } from "./shortcuts";

const press = (key: string, over: Partial<KeyPress> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: { tagName: "BODY", isContentEditable: false },
  ...over,
});
const on = (tagName: string, isContentEditable = false) => ({ target: { tagName, isContentEditable } });

describe("shortcutFor", () => {
  it("maps each key, either case", () => {
    expect([" ", "j", "K", "a", "A", "[", "]"].map((k) => shortcutFor(press(k)))).toEqual([
      "play_pause",
      "prev_section",
      "next_section",
      "approve",
      "approve",
      "set_start",
      "set_end",
    ]);
    expect(shortcutFor(press("x"))).toBeNull();
  });

  it("never fires while typing", () => {
    for (const t of [on("INPUT"), on("TEXTAREA"), on("SELECT"), on("DIV", true)]) {
      expect(shortcutFor(press("a", t))).toBeNull();
      expect(shortcutFor(press(" ", t))).toBeNull();
    }
  });

  it("leaves Space to a focused button or the native player, but not the letters", () => {
    expect(shortcutFor(press(" ", on("BUTTON")))).toBeNull();
    expect(shortcutFor(press(" ", on("AUDIO")))).toBeNull();
    expect(shortcutFor(press("k", on("BUTTON")))).toBe("next_section");
  });

  it("ignores browser and system chords", () => {
    expect(shortcutFor(press("a", { metaKey: true }))).toBeNull();
    expect(shortcutFor(press("j", { ctrlKey: true }))).toBeNull();
    expect(shortcutFor(press("[", { altKey: true }))).toBeNull();
  });
});
