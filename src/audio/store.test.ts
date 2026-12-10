import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPgliteClient, type SqlClient } from "../store/db";
import { staffName } from "../domain/types";
import { PART_SIZE } from "./bytes";
import { createAudioStore, type AudioStore } from "./store";

function fakeMp3(byteLength: number): Uint8Array {
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) bytes[i] = (i * 31 + 7) % 251;
  bytes.set([0x49, 0x44, 0x33]);
  return bytes;
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe("AudioStore (PGlite in-memory)", () => {
  let client: SqlClient;
  let audio: AudioStore;
  const uploader = staffName("Musa");
  const file = fakeMp3(2 * PART_SIZE + 1234);
  const part = (seq: number) => file.subarray(seq * PART_SIZE, (seq + 1) * PART_SIZE);

  beforeEach(async () => {
    client = await createPgliteClient();
    audio = createAudioStore(client);
  });
  afterEach(async () => {
    await client.close();
  });

  it("plans parts and derives the lecture id from the audio id", async () => {
    const plan = await audio.begin({ byteLength: file.byteLength, uploadedBy: uploader });
    expect(plan).toMatchObject({ partSize: PART_SIZE, partCount: 3 });
    expect(plan?.lectureId).toBe(`lec_${plan?.audioId}`);
    expect(await audio.begin({ byteLength: 0, uploadedBy: uploader })).toBeNull();
    expect(await audio.begin({ byteLength: 201 * 1024 * 1024, uploadedBy: uploader })).toBeNull();
  });

  it("stores parts idempotently, completes once, and reads any byte range back", async () => {
    const plan = (await audio.begin({ byteLength: file.byteLength, uploadedBy: uploader }))!;
    expect(await audio.putPart(plan.audioId, 0, part(0))).toEqual({ kind: "stored" });
    expect(await audio.putPart(plan.audioId, 2, part(2))).toEqual({ kind: "stored" });
    expect(await audio.complete(plan.audioId)).toEqual({ kind: "missing_parts", missing: [1] });

    expect(await audio.putPart(plan.audioId, 1, part(1))).toEqual({ kind: "stored" });
    expect(await audio.putPart(plan.audioId, 1, part(1))).toEqual({ kind: "stored" });
    const done = await audio.complete(plan.audioId);
    expect(done).toEqual({ kind: "complete", lectureId: plan.lectureId, audioUrl: `/api/audio/${plan.audioId}` });
    expect(await audio.complete(plan.audioId)).toEqual(done);
    expect(await audio.putPart(plan.audioId, 1, part(1))).toEqual({ kind: "already_complete" });

    const obj = (await audio.open(plan.audioId))!;
    expect([obj.mime, obj.total]).toEqual(["audio/mpeg", file.byteLength]);
    expect(await readAll(obj.read({ start: 0, end: file.byteLength - 1 }))).toEqual(file);
    const start = PART_SIZE - 10;
    expect(await readAll(obj.read({ start, end: start + 2 * PART_SIZE }))).toEqual(
      file.subarray(start, start + 2 * PART_SIZE + 1)
    );
  });

  it("refuses parts of the wrong size or position and unknown uploads", async () => {
    const plan = (await audio.begin({ byteLength: file.byteLength, uploadedBy: uploader }))!;
    expect((await audio.putPart(plan.audioId, 3, part(2))).kind).toBe("bad_part");
    expect((await audio.putPart(plan.audioId, 0, part(2))).kind).toBe("bad_part");
    const ghost = "00000000-0000-4000-8000-000000000000" as typeof plan.audioId;
    expect(await audio.putPart(ghost, 0, part(0))).toEqual({ kind: "unknown_upload" });
    expect(await audio.open(plan.audioId)).toBeNull();
  });

  it("deletes an upload whose bytes are not audio", async () => {
    const html = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
    const plan = (await audio.begin({ byteLength: html.byteLength, uploadedBy: uploader }))!;
    await audio.putPart(plan.audioId, 0, html);
    expect(await audio.complete(plan.audioId)).toEqual({ kind: "not_audio" });
    expect(await audio.complete(plan.audioId)).toEqual({ kind: "unknown_upload" });
  });
});
