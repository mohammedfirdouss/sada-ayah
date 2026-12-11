import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PART_SIZE, MAX_RESPONSE_BYTES, type AudioId } from "@/audio/bytes";
import { getDefaultAudioStore } from "@/audio/store";
import { applyCommand, newUploadedLecture, sectionStamp } from "@/domain/lecture-commands";
import { seconds, staffName } from "@/domain/types";
import { keyToOrdinal, verseKey } from "@/domain/verses";
import { getDefaultStore } from "@/store";
import { signInAs, staffEnv } from "@/test/next-mocks";
import { GET } from "./[audioId]/route";
import { PUT } from "./[audioId]/parts/[seq]/route";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const PARTS = 6;
const file = new Uint8Array((PARTS - 1) * PART_SIZE + 4321).map((_, i) => (i * 13 + 5) % 251);
file.set([0x49, 0x44, 0x33]);
const part = (seq: number) => file.slice(seq * PART_SIZE, (seq + 1) * PART_SIZE);
const BASE = "http://localhost/api/audio";

function put(audioId: string, seq: number, body: Uint8Array<ArrayBuffer>) {
  return PUT(new Request(`${BASE}/${audioId}/parts/${seq}`, { method: "PUT", body }), {
    params: Promise.resolve({ audioId, seq: String(seq) }),
  });
}
function get(audioId: string, range?: string) {
  return GET(new Request(`${BASE}/${audioId}`, { headers: range ? { range } : {} }), {
    params: Promise.resolve({ audioId }),
  });
}
const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

let audioId: AudioId;

beforeAll(async () => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
  const plan = (await (await getDefaultAudioStore()).begin({ byteLength: file.byteLength, uploadedBy: staffName("Musa") }))!;
  audioId = plan.audioId;
});

beforeEach(() => signInAs(null));

describe("PUT /api/audio/[audioId]/parts/[seq]", () => {
  it("requires a signed-in uploader", async () => {
    expect((await put(audioId, 0, part(0))).status).toBe(401);
    signInAs("Amina");
    expect((await put(audioId, 0, part(0))).status).toBe(401);
  });

  it("stores each part idempotently and refuses bad parts", async () => {
    signInAs("Musa");
    for (let seq = 0; seq < PARTS; seq++) expect((await put(audioId, seq, part(seq))).status).toBe(204);
    expect((await put(audioId, 1, part(1))).status).toBe(204);
    expect((await put(audioId, 9, part(1))).status).toBe(400);
    expect((await put(audioId, 1, part(PARTS - 1))).status).toBe(400);
    expect((await put(audioId, 0, new Uint8Array(PART_SIZE + 1))).status).toBe(413);
    expect((await put("not-a-uuid", 0, part(0))).status).toBe(404);
    expect((await put("00000000-0000-4000-8000-000000000000", 0, part(0))).status).toBe(404);
    expect(await (await getDefaultAudioStore()).complete(audioId)).toMatchObject({ kind: "complete" });
    expect((await put(audioId, 1, part(1))).status).toBe(409);
  });
});

describe("GET /api/audio/[audioId]", () => {
  it("hides audio with nothing published from the public, and serves it to staff", async () => {
    const store = await getDefaultStore();
    await store.insertLecture(
      newUploadedLecture(`lec_${audioId}` as never, { kind: "audio", audioId: audioId as never }, {
        title: "T",
        speaker: "S",
        language: "ha",
        recordedOn: "2026-12-01",
        durationSec: seconds(120),
      })
    );
    expect((await get(audioId)).status).toBe(404);
    signInAs("Musa");
    const full = await get(audioId);
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/mpeg");
    expect(full.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await bytesOf(full)).toEqual(file);
  });

  it("answers ranges with 206, caps open ranges, and 416s past the end, once a section is published", async () => {
    const store = await getDefaultStore();
    const id = `lec_${audioId}` as never;
    const actor = { name: staffName("Amina"), at: "2026-12-11T10:00:00Z" };
    const verses = { from: keyToOrdinal(verseKey(2, 255)), to: keyToOrdinal(verseKey(2, 255)) };
    await store.mutateLecture(id, (l) => applyCommand(l, { kind: "add_section", verses, time: { start: seconds(0), end: seconds(60) } }, actor));
    await store.mutateLecture(id, (l) =>
      applyCommand(l, { kind: "approve", sectionId: l.sections[0].id, seen: sectionStamp(l.sections[0]), summary: { ha: "x" } }, actor)
    );

    const head = await get(audioId, "bytes=0-99");
    expect(head.status).toBe(206);
    expect(head.headers.get("content-range")).toBe(`bytes 0-99/${file.byteLength}`);
    expect(await bytesOf(head)).toEqual(file.subarray(0, 100));

    const open = await get(audioId, `bytes=${PART_SIZE - 1}-`);
    expect(open.status).toBe(206);
    expect(open.headers.get("content-length")).toBe(String(MAX_RESPONSE_BYTES));
    expect(await bytesOf(open)).toEqual(file.subarray(PART_SIZE - 1, PART_SIZE - 1 + MAX_RESPONSE_BYTES));

    const past = await get(audioId, `bytes=${file.byteLength}-`);
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe(`bytes */${file.byteLength}`);

    expect((await get("00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});
