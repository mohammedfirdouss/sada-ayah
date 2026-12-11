export type Shortcut = "play_pause" | "prev_section" | "next_section" | "approve" | "set_start" | "set_end";

export const SHORTCUTS: Readonly<Record<string, Shortcut>> = {
  " ": "play_pause",
  j: "prev_section",
  k: "next_section",
  a: "approve",
  "[": "set_start",
  "]": "set_end",
};

export const SHORTCUT_HELP = "Space play or pause · J / K previous / next section · A approve · [ / ] set start / end at the playhead";

export type KeyPress = {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly target: { readonly tagName: string; readonly isContentEditable: boolean } | null;
};

/** Typing never triggers a shortcut, and Space stays with buttons, links and the native player. */
const TYPING = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const OWNS_SPACE = new Set(["BUTTON", "A", "SUMMARY", "AUDIO", "VIDEO"]);

export function shortcutFor(press: KeyPress): Shortcut | null {
  if (press.ctrlKey || press.metaKey || press.altKey) return null;
  const target = press.target;
  if (target && (TYPING.has(target.tagName) || target.isContentEditable)) return null;
  const shortcut = SHORTCUTS[press.key.toLowerCase()] ?? null;
  if (shortcut === "play_pause" && target && OWNS_SPACE.has(target.tagName)) return null;
  return shortcut;
}
