import { NextResponse, type NextRequest } from "next/server";
import { speakerSlug } from "@/domain/speaker";
import { topicBySlug } from "@/domain/topics";
import { parseChapter, parseVerseKey } from "@/domain/verses";
import { getDefaultStore, type LectureStore } from "@/store";

export const config = { matcher: ["/lecture/:id", "/c/:id", "/topics/:slug", "/surah/:chapter", "/verse/:chapter/:verse", "/scholar/:slug"] };

/**
 * Each public page whose id may not exist, keyed by its path prefix: lectures and clips stay hidden until
 * a moderator publishes them, and topic, surah, verse and scholar ids must name something real.
 */
const GATED: ReadonlyArray<{
  prefix: string;
  notFound: string;
  isPublic: (store: LectureStore, id: string) => Promise<boolean>;
}> = [
  { prefix: "/lecture/", notFound: "/lecture-not-found", isPublic: (store, id) => store.isLecturePublished(id) },
  { prefix: "/c/", notFound: "/clip-not-found", isPublic: (store, id) => store.isSectionPublished(id) },
  { prefix: "/topics/", notFound: "/topic-not-found", isPublic: async (_, id) => topicBySlug(id) !== null },
  { prefix: "/surah/", notFound: "/surah-not-found", isPublic: async (_, id) => parseChapter(id) !== null },
  { prefix: "/verse/", notFound: "/verse-not-found", isPublic: async (_, id) => parseVerseKey(id.replace("/", ":")) !== null },
  {
    prefix: "/scholar/",
    notFound: "/scholar-not-found",
    isPublic: async (store, id) => (await store.publishedLectures()).some((l) => speakerSlug(l.speaker) === id),
  },
];

/** The page sees the same id, so a padded or malformed one is not trimmed into a match. */
function decodeId(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/**
 * These pages stream their content behind a static shell, so a notFound() thrown while rendering
 * still answers 200. Checking here, before rendering starts, gives hidden and unknown ids a real
 * 404 without revealing which of the two it is.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const gate = GATED.find((g) => pathname.startsWith(g.prefix));
  if (!gate) return NextResponse.next();
  const id = decodeId(pathname.slice(gate.prefix.length));
  if (id && (await gate.isPublic(await getDefaultStore(), id))) return NextResponse.next();
  return NextResponse.rewrite(new URL(gate.notFound, request.url));
}
