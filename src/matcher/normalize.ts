const DIACRITICS_AND_TATWEEL_RE = /[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const ALEF_VARIANTS_RE = /[\u0622\u0623\u0625\u0671]/g;
const NON_ARABIC_LETTER_RE = /[^\u0621-\u064A]/g;

export function normalizeArabicWord(word: string): string {
  if (!word) return "";
  return word
    .replace(DIACRITICS_AND_TATWEEL_RE, "")
    .replace(ALEF_VARIANTS_RE, "\u0627")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0649/g, "\u064A")
    .replace(NON_ARABIC_LETTER_RE, "");
}

export function normalizeArabicText(text: string): string[] {
  const raw = text.trim().split(/\s+/);
  const out: string[] = [];
  for (const token of raw) {
    const norm = normalizeArabicWord(token);
    if (norm.length > 0) {
      out.push(norm);
    }
  }
  return out;
}

/**
 * True if two normalized Arabic words are identical, or (for length >= 4)
 * within Levenshtein edit distance 1 (one substitution, insertion, or deletion).
 */
export function wordsFuzzyEqual(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (la < 4 || lb < 4) return false;
  const diff = la - lb;
  if (diff > 1 || diff < -1) return false;

  if (diff === 0) {
    let mismatches = 0;
    for (let i = 0; i < la; i++) {
      if (a.charCodeAt(i) !== b.charCodeAt(i)) {
        mismatches++;
        if (mismatches > 1) return false;
      }
    }
    return mismatches === 1;
  }

  // Ensure `short` is the shorter string by 1 char.
  const short = la < lb ? a : b;
  const long = la < lb ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < short.length && j < long.length) {
    if (short.charCodeAt(i) === long.charCodeAt(j)) {
      i++;
      j++;
    } else if (!skipped) {
      skipped = true;
      j++;
    } else {
      return false;
    }
  }
  return true;
}
