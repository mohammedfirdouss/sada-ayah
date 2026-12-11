import Link from "next/link";
import { speakerSlug } from "@/domain/speaker";

export function SpeakerLink({ name }: { readonly name: string }) {
  return (
    <Link href={`/scholar/${encodeURIComponent(speakerSlug(name))}`} className="speaker-link">
      {name}
    </Link>
  );
}
