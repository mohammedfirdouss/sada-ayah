import { NextResponse, type NextRequest } from "next/server";
import { getDefaultStore, type LectureStore } from "@/store";

export const config = { matcher: ["/lecture/:id", "/c/:id"] };

/** Each public page that must stay hidden until a moderator publishes it, keyed by its path prefix. */
const GATED: ReadonlyArray<{
  prefix: string;
  notFound: string;
  isPublic: (store: LectureStore, id: string) => Promise<boolean>;
}> = [
  { prefix: "/lecture/", notFound: "/lecture-not-found", isPublic: (store, id) => store.isLecturePublished(id) },
  { prefix: "/c/", notFound: "/clip-not-found", isPublic: (store, id) => store.isSectionPublished(id) },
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
