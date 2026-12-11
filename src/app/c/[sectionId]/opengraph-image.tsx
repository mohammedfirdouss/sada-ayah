import { ogCard } from "@/app/_components/og-card";
import { formatVerseRange } from "@/domain/verses";
import { publishedSection } from "@/store";

export const alt = "A local scholar's explanation of a Quran verse on Sada Ayah";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ sectionId: string }> }) {
  const section = await publishedSection((await params).sectionId);
  if (!section) return new Response("Not found", { status: 404 });
  return ogCard({ verseLabel: formatVerseRange(section.verses), section });
}
