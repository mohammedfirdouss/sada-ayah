/**
 * "Shaykh Ja'far Maḥmūd Adam" → "shaykh-ja-far-mahmud-adam". Accents fold to ASCII and
 * letters that do not decompose (Hausa ɓ ɗ ƙ, Arabic script) are kept, so every name slugs.
 */
export function speakerSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}
