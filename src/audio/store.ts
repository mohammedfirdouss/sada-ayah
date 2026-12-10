import { randomUUID } from "node:crypto";
import type { LectureId, StaffName } from "../domain/types";
import { getDefaultClient, type SqlClient } from "../store/db";
import {
  audioUrlFor,
  lectureIdForAudio,
  MAX_AUDIO_BYTES,
  PART_SIZE,
  partPlan,
  partsForRange,
  sniffAudioMime,
  type AudioId,
  type AudioMime,
  type ByteRange,
} from "./bytes";

export type UploadPlan = {
  readonly audioId: AudioId;
  readonly lectureId: LectureId;
  readonly partSize: number;
  readonly partCount: number;
};

export type PutPartResult =
  | { readonly kind: "stored" }
  | { readonly kind: "unknown_upload" }
  | { readonly kind: "already_complete" }
  | { readonly kind: "bad_part"; readonly reason: string };

export type CompleteResult =
  | { readonly kind: "complete"; readonly lectureId: LectureId; readonly audioUrl: string }
  | { readonly kind: "missing_parts"; readonly missing: readonly number[] }
  | { readonly kind: "not_audio" }
  | { readonly kind: "unknown_upload" };

export type AudioObject = {
  readonly lectureId: LectureId;
  readonly mime: AudioMime;
  readonly total: number;
  /** Lazy: each part is queried only when the stream is pulled. */
  read(range: ByteRange): ReadableStream<Uint8Array>;
};

export interface AudioStore {
  begin(input: { readonly byteLength: number; readonly uploadedBy: StaffName }): Promise<UploadPlan | null>;
  putPart(audioId: AudioId, seq: number, bytes: Uint8Array): Promise<PutPartResult>;
  complete(audioId: AudioId): Promise<CompleteResult>;
  open(audioId: AudioId): Promise<AudioObject | null>;
}

type ObjectRow = {
  byte_length: number | string;
  part_size: number;
  part_count: number;
  mime: AudioMime | null;
  completed_at: Date | string | null;
};

export function createAudioStore(client: SqlClient): AudioStore {
  async function load(audioId: AudioId): Promise<ObjectRow | null> {
    const res = await client.query<ObjectRow>(
      "select byte_length, part_size, part_count, mime, completed_at from audio_objects where id = $1",
      [audioId]
    );
    return res.rows[0] ?? null;
  }

  return {
    async begin({ byteLength, uploadedBy }) {
      if (!Number.isInteger(byteLength) || byteLength <= 0 || byteLength > MAX_AUDIO_BYTES) return null;
      await client.query(
        "delete from audio_objects where completed_at is null and created_at < now() - interval '24 hours'"
      );
      const audioId = randomUUID() as AudioId;
      const { partCount } = partPlan(byteLength);
      await client.query(
        `insert into audio_objects (id, byte_length, part_size, part_count, uploaded_by)
         values ($1, $2, $3, $4, $5)`,
        [audioId, byteLength, PART_SIZE, partCount, uploadedBy]
      );
      return { audioId, lectureId: lectureIdForAudio(audioId), partSize: PART_SIZE, partCount };
    },

    async putPart(audioId, seq, bytes) {
      const obj = await load(audioId);
      if (!obj) return { kind: "unknown_upload" };
      if (obj.completed_at) return { kind: "already_complete" };
      const { partCount, expectedLength } = partPlan(Number(obj.byte_length), obj.part_size);
      if (!Number.isInteger(seq) || seq < 0 || seq >= partCount) {
        return { kind: "bad_part", reason: `Part ${seq} is outside 0..${partCount - 1}` };
      }
      if (bytes.byteLength !== expectedLength(seq)) {
        return { kind: "bad_part", reason: `Part ${seq} must be ${expectedLength(seq)} bytes` };
      }
      await client.query(
        `insert into audio_parts (audio_id, seq, data) values ($1, $2, $3)
         on conflict (audio_id, seq) do update set data = excluded.data`,
        [audioId, seq, bytes]
      );
      return { kind: "stored" };
    },

    async complete(audioId) {
      const obj = await load(audioId);
      if (!obj) return { kind: "unknown_upload" };
      const done = { kind: "complete", lectureId: lectureIdForAudio(audioId), audioUrl: audioUrlFor(audioId) } as const;
      if (obj.completed_at) return done;

      const present = await client.query<{ seq: number }>(
        "select seq from audio_parts where audio_id = $1",
        [audioId]
      );
      const have = new Set(present.rows.map((r) => Number(r.seq)));
      const missing = Array.from({ length: obj.part_count }, (_, seq) => seq).filter((seq) => !have.has(seq));
      if (missing.length > 0) return { kind: "missing_parts", missing };

      const head = await client.query<{ data: Uint8Array }>(
        "select substring(data from 1 for 16) as data from audio_parts where audio_id = $1 and seq = 0",
        [audioId]
      );
      const mime = sniffAudioMime(head.rows[0].data);
      if (!mime) {
        await client.query("delete from audio_objects where id = $1", [audioId]);
        return { kind: "not_audio" };
      }
      await client.query(
        "update audio_objects set mime = $2, completed_at = now() where id = $1 and completed_at is null",
        [audioId, mime]
      );
      return done;
    },

    async open(audioId) {
      const obj = await load(audioId);
      if (!obj || !obj.completed_at || !obj.mime) return null;
      return {
        lectureId: lectureIdForAudio(audioId),
        mime: obj.mime,
        total: Number(obj.byte_length),
        read(range) {
          const slices = [...partsForRange(range, obj.part_size)];
          return new ReadableStream<Uint8Array>({
            async pull(controller) {
              const next = slices.shift();
              if (!next) return controller.close();
              const res = await client.query<{ data: Uint8Array }>(
                "select substring(data from $3 for $4) as data from audio_parts where audio_id = $1 and seq = $2",
                [audioId, next.seq, next.from + 1, next.to - next.from + 1]
              );
              controller.enqueue(new Uint8Array(res.rows[0].data));
            },
            cancel() {
              slices.length = 0;
            },
          });
        },
      };
    },
  };
}

const globalForAudio = globalThis as typeof globalThis & {
  __sadaAyahAudioStorePromise?: Promise<AudioStore>;
};

export function getDefaultAudioStore(): Promise<AudioStore> {
  globalForAudio.__sadaAyahAudioStorePromise ??= getDefaultClient().then(createAudioStore);
  return globalForAudio.__sadaAyahAudioStorePromise;
}
