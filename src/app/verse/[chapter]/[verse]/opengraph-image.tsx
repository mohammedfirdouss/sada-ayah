import { ogCard } from "@/app/_components/og-card";
import { keyToOrdinal, parseVerseKey } from "@/domain/verses";
import { publishedForVerse } from "@/store";

export const alt = "A Quran verse with local scholars' explanations on Sada Ayah";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ chapter: string; verse: string }> }) {
  const { chapter, verse } = await params;
  const key = parseVerseKey(`${chapter}:${verse}`);
  if (!key) return new Response("Not found", { status: 404 });
  const [section] = await publishedForVerse(keyToOrdinal(key));
  return ogCard({ verseLabel: key, section: section ?? null });
}
