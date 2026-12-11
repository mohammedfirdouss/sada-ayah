import { cookies, headers } from "next/headers";
import { LANGUAGE_COOKIE, parseAcceptLanguage, pickLanguage } from "@/domain/localized";
import type { Language } from "@/domain/types";

/** The reader's language for this request. It reads the request, so call it inside a Suspense boundary. */
export async function preferredLanguage(): Promise<Language> {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  return pickLanguage(jar.get(LANGUAGE_COOKIE)?.value, parseAcceptLanguage(head.get("accept-language")));
}
