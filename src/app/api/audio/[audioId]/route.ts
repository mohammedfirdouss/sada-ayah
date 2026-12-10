import { parseAudioId, parseRangeHeader } from "@/audio/bytes";
import { getDefaultAudioStore } from "@/audio/store";
import { currentStaff } from "@/auth/session";
import { publishedSections } from "@/domain/review";
import { getLecture } from "@/store";

const notFound = () => new Response("Not found", { status: 404 });

/**
 * Nothing unreviewed is public, audio included: anyone may stream a lecture with at least one
 * published section, and only staff may stream the rest. Otherwise 404, so an upload's
 * existence is not confirmed.
 */
export async function GET(request: Request, ctx: { params: Promise<{ audioId: string }> }) {
  const audioId = parseAudioId((await ctx.params).audioId);
  if (!audioId) return notFound();
  const audio = await (await getDefaultAudioStore()).open(audioId);
  if (!audio) return notFound();

  const stored = await getLecture(audio.lectureId);
  const isPublic = stored !== null && publishedSections(stored.lecture).length > 0;
  if (!isPublic && !(await currentStaff())) return notFound();

  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": audio.mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=3600",
  });
  const decision = parseRangeHeader(request.headers.get("range"), audio.total);
  switch (decision.kind) {
    case "unsatisfiable":
      headers.set("Content-Range", `bytes */${audio.total}`);
      return new Response(null, { status: 416, headers });
    case "full":
      headers.set("Content-Length", String(audio.total));
      return new Response(audio.read({ start: 0, end: audio.total - 1 }), { status: 200, headers });
    case "partial": {
      const { start, end } = decision.range;
      headers.set("Content-Range", `bytes ${start}-${end}/${audio.total}`);
      headers.set("Content-Length", String(end - start + 1));
      return new Response(audio.read(decision.range), { status: 206, headers });
    }
  }
}
