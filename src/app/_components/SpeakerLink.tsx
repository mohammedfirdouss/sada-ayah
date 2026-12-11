import Link from "next/link";
import { speakerSlug } from "@/domain/speaker";

/** A name with no letters or digits has no scholar page, so it stays plain text. */
export function SpeakerLink({ name }: { readonly name: string }) {
  const slug = speakerSlug(name);
  if (!slug) return <>{name}</>;
  return (
    <Link href={`/scholar/${encodeURIComponent(slug)}`} className="speaker-link">
      {name}
    </Link>
  );
}
