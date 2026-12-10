import { PART_SIZE, parseAudioId } from "@/audio/bytes";
import { getDefaultAudioStore } from "@/audio/store";
import { currentStaff } from "@/auth/session";
import { can } from "@/auth/staff";

/**
 * One upload part as raw bytes. Cross-site requests cannot reach this with the staff cookie:
 * the cookie is SameSite=Lax and a cross-origin PUT needs a CORS preflight that is never granted.
 */
export async function PUT(
  request: Request,
  ctx: { params: Promise<{ audioId: string; seq: string }> }
) {
  const staff = await currentStaff();
  if (!staff || !can(staff, "upload")) return new Response("Sign in to upload", { status: 401 });

  const params = await ctx.params;
  const audioId = parseAudioId(params.audioId);
  const seq = /^\d{1,5}$/.test(params.seq) ? Number(params.seq) : null;
  if (!audioId || seq === null) return new Response("Not found", { status: 404 });
  if (Number(request.headers.get("content-length") ?? 0) > PART_SIZE) {
    return new Response("Part too large", { status: 413 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > PART_SIZE) return new Response("Part too large", { status: 413 });

  const result = await (await getDefaultAudioStore()).putPart(audioId, seq, bytes);
  switch (result.kind) {
    case "stored":
      return new Response(null, { status: 204 });
    case "unknown_upload":
      return new Response("Unknown upload", { status: 404 });
    case "already_complete":
      return new Response("Upload already complete", { status: 409 });
    case "bad_part":
      return new Response(result.reason, { status: 400 });
  }
}
