import { publishedSections } from "../domain/review";
import type { Lecture, LectureId, PublishedSection, VerseOrdinal } from "../domain/types";
import { rangeContains } from "../domain/verses";
import { createClientFromEnv, loadSchemaSql, type SqlClient } from "./db";

export type StoredLecture = {
  readonly lecture: Lecture;
  readonly version: number;
  readonly createdAt: string;
};

export type SaveResult =
  | { readonly kind: "saved"; readonly version: number }
  | { readonly kind: "exists" }
  | { readonly kind: "conflict"; readonly actualVersion: number | null };

export interface LectureStore {
  getLecture(id: LectureId): Promise<StoredLecture | null>;
  recentLectures(limit?: number): Promise<StoredLecture[]>;
  publishedForVerse(ordinal: VerseOrdinal): Promise<PublishedSection[]>;
  saveLecture(lecture: Lecture, expectedVersion: number): Promise<SaveResult>;
  close(): Promise<void>;
}

type LectureRow = {
  id: string;
  version: number;
  doc: Lecture | string;
  created_at: Date | string;
};

function parseDoc(raw: Lecture | string): Lecture {
  return typeof raw === "string" ? (JSON.parse(raw) as Lecture) : raw;
}

function toStoredLecture(row: LectureRow): StoredLecture {
  const createdAt =
    row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at);
  return {
    lecture: parseDoc(row.doc),
    version: Number(row.version),
    createdAt,
  };
}

export function createLectureStore(client: SqlClient): LectureStore {
  let initPromise: Promise<void> | null = null;

  async function ensureSchema(): Promise<void> {
    if (!initPromise) {
      initPromise = (async () => {
        const sql = await loadSchemaSql();
        await client.query(sql);
      })();
    }
    try {
      await initPromise;
    } catch (err) {
      initPromise = null;
      throw err;
    }
  }

  return {
    async getLecture(id: LectureId): Promise<StoredLecture | null> {
      await ensureSchema();
      const res = await client.query<LectureRow>(
        "select id, version, doc, created_at from lectures where id = $1",
        [id]
      );
      if (res.rows.length === 0) return null;
      return toStoredLecture(res.rows[0]);
    },

    async recentLectures(limit = 20): Promise<StoredLecture[]> {
      await ensureSchema();
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError(`Invalid limit: ${limit}`);
      }
      const res = await client.query<LectureRow>(
        `select id, version, doc, created_at
         from lectures
         order by doc->>'recordedOn' desc, created_at desc, id asc
         limit $1`,
        [limit]
      );
      return res.rows.map(toStoredLecture);
    },

    async publishedForVerse(ordinal: VerseOrdinal): Promise<PublishedSection[]> {
      await ensureSchema();
      const res = await client.query<{ doc: Lecture | string }>(
        `select doc
         from lectures
         where doc->'stage'->>'kind' = 'segmented'
           and exists (
             select 1
             from jsonb_array_elements(doc->'stage'->'sections') as s
             where s->'review'->>'kind' = 'approved'
               and (s->'verses'->>'from')::int <= $1
               and (s->'verses'->>'to')::int >= $1
           )
         order by created_at desc, id asc`,
        [ordinal]
      );

      const sections: PublishedSection[] = [];
      for (const row of res.rows) {
        const lecture = parseDoc(row.doc);
        for (const section of publishedSections(lecture)) {
          if (rangeContains(section.verses, ordinal)) {
            sections.push(section);
          }
        }
      }

      sections.sort((a, b) => b.approvedAt.localeCompare(a.approvedAt));
      return sections;
    },

    async saveLecture(lecture: Lecture, expectedVersion: number): Promise<SaveResult> {
      await ensureSchema();
      if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
        throw new RangeError(`expectedVersion must be a non-negative integer, got ${expectedVersion}`);
      }

      const payload = JSON.stringify(lecture);

      if (expectedVersion === 0) {
        const inserted = await client.query<{ version: number }>(
          `insert into lectures (id, version, doc)
           values ($1, 1, $2::jsonb)
           on conflict (id) do nothing
           returning version`,
          [lecture.id, payload]
        );
        if (inserted.rows.length === 1) {
          return { kind: "saved", version: Number(inserted.rows[0].version) };
        }
        return { kind: "exists" };
      }

      const updated = await client.query<{ version: number }>(
        `update lectures
         set version = version + 1, doc = $2::jsonb
         where id = $1 and version = $3
         returning version`,
        [lecture.id, payload, expectedVersion]
      );
      if (updated.rows.length === 1) {
        return { kind: "saved", version: Number(updated.rows[0].version) };
      }

      const existing = await client.query<{ version: number }>(
        "select version from lectures where id = $1",
        [lecture.id]
      );
      return {
        kind: "conflict",
        actualVersion: existing.rows.length === 1 ? Number(existing.rows[0].version) : null,
      };
    },

    async close(): Promise<void> {
      await client.close();
    },
  };
}

const globalForStore = globalThis as typeof globalThis & {
  __sadaAyahStorePromise?: Promise<LectureStore>;
};

export function getDefaultStore(): Promise<LectureStore> {
  if (!globalForStore.__sadaAyahStorePromise) {
    globalForStore.__sadaAyahStorePromise = createClientFromEnv().then((client) =>
      createLectureStore(client)
    );
  }
  return globalForStore.__sadaAyahStorePromise;
}

export async function getLecture(id: LectureId): Promise<StoredLecture | null> {
  const store = await getDefaultStore();
  return store.getLecture(id);
}

export async function recentLectures(limit?: number): Promise<StoredLecture[]> {
  const store = await getDefaultStore();
  return store.recentLectures(limit);
}

export async function publishedForVerse(ordinal: VerseOrdinal): Promise<PublishedSection[]> {
  const store = await getDefaultStore();
  return store.publishedForVerse(ordinal);
}

export async function saveLecture(
  lecture: Lecture,
  expectedVersion: number
): Promise<SaveResult> {
  const store = await getDefaultStore();
  return store.saveLecture(lecture, expectedVersion);
}
