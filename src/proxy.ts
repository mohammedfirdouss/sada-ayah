import { NextResponse, type NextRequest } from "next/server";
import { getDefaultStore } from "@/store";

export const config = { matcher: "/lecture/:id" };

/**
 * A lecture page streams its content behind a static shell, so a notFound() thrown while rendering
 * still answers 200. Checking here, before rendering starts, gives hidden and unknown lectures a
 * real 404 without revealing which of the two it is.
 */
export async function proxy(request: NextRequest) {
  const id = decodeURIComponent(request.nextUrl.pathname.slice("/lecture/".length)).trim();
  const store = await getDefaultStore();
  if (id && (await store.isLecturePublished(id))) return NextResponse.next();
  return NextResponse.rewrite(new URL("/lecture-not-found", request.url));
}
