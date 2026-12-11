import { publishedLecture, publishedSections } from "../domain/review";
import type {
  Language,
  Lecture,
  LectureId,
  PublishedLecture,
  PublishedSection,
  Result,
  VerseOrdinal,
} from "../domain/types";
import { rangeContains } from "../domain/verses";
import type { SearchQuery } from "../ask/question";
import { getDefaultClient, type SqlClient } from "./db";

export type StoredLecture = {
  readonly lecture: Lecture;
  readonly version: number;
  readonly createdAt: string;
};

export type MutateResult<E> =
  /** `before` and `after` feed publicationDiff for cache invalidation. */
  | { readonly kind: "saved"; readonly before: Lecture; readonly after: Lecture; readonly version: number }
  | { readonly kind: "unchanged"; readonly lecture: Lecture }
  | { readonly kind: "refused"; readonly error: E }
  | { readonly kind: "not_found" }
  | { readonly kind: "contended" };

export type ReviewQueueItem = {
  readonly id: LectureId;
  readonly title: string;
  readonly speaker: string;
  readonly language: Language;
  readonly recordedOn: string;
  readonly sample: boolean;
  readonly createdAt: string;
  readonly transcription: Lecture["transcription"]["kind"];
  readonly counts: { readonly open: number; readonly approved: number; readonly rejected: number };
};

export const MAX_ATTEMPTS = 3;

export interface LectureStore {
  getLecture(id: LectureId): Promise<StoredLecture | null>;
  /** Whether the lecture exists and has a published section. Loads no doc. */
  isLecturePublished(id: string): Promise<boolean>;
  /** Lectures with at least one published section, newest recording first. */
  recentPublishedLectures(limit?: number): Promise<StoredLecture[]>;
  publishedForVerse(ordinal: VerseOrdinal): Promise<PublishedSection[]>;
  /** Whether a section with this id exists and is published. Loads no doc. */
  isSectionPublished(sectionId: string): Promise<boolean>;
  /** The published section with this id, or null when it is unknown or not published. */
  publishedSection(sectionId: string): Promise<PublishedSection | null>;
  /**
   * Published sections, best match first: full-text rank over the summaries in every language,
   * the lecture title and speaker, plus a boost when the section covers a verse the question names.
   * Sections that match nothing fill the rest by most recent approval, so a small corpus is sent whole.
   */
  searchPublished(query: SearchQuery, limit: number): Promise<PublishedSection[]>;
  /** Every lecture with a published section, newest recording first, without transcripts. */
  publishedLectures(): Promise<PublishedLecture[]>;
  /** Lectures with no sections yet or any section awaiting review, oldest upload first. */
  reviewQueue(limit?: number): Promise<ReviewQueueItem[]>;
  insertLecture(lecture: Lecture): Promise<"inserted" | "exists">;
  /**
   * The only update path. `change` is pure and re-checks its own preconditions. On a version
   * conflict the store reloads and runs `change` again on the new doc, so a writer whose
   * precondition still holds goes through and a stale one is refused. No caller sees a version.
   */
  mutateLecture<E>(
    id: LectureId,
    change: (lecture: Lecture) => Result<Lecture, E>
  ): Promise<MutateResult<E>>;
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
  return {
    async getLecture(id: LectureId): Promise<StoredLecture | null> {
      const res = await client.query<LectureRow>(
        "select id, version, doc, created_at from lectures where id = $1",
        [id]
      );
      if (res.rows.length === 0) return null;
      return toStoredLecture(res.rows[0]);
    },

    async isLecturePublished(id: string): Promise<boolean> {
      const res = await client.query<{ published: boolean }>(
        `select exists (
           select 1 from lectures, jsonb_array_elements(doc->'sections') as s
           where id = $1 and s->'review'->>'kind' = 'approved'
         ) as published`,
        [id]
      );
      return res.rows[0]?.published === true;
    },

    async recentPublishedLectures(limit = 20): Promise<StoredLecture[]> {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError(`Invalid limit: ${limit}`);
      }
      const res = await client.query<LectureRow>(
        `select id, version, doc, created_at
         from lectures
         where exists (
           select 1 from jsonb_array_elements(doc->'sections') as s
           where s->'review'->>'kind' = 'approved'
         )
         order by doc->>'recordedOn' desc, created_at desc, id asc
         limit $1`,
        [limit]
      );
      return res.rows.map(toStoredLecture);
    },

    async publishedForVerse(ordinal: VerseOrdinal): Promise<PublishedSection[]> {
      const res = await client.query<{ doc: Lecture | string }>(
        `select doc
         from lectures
         where exists (
             select 1
             from jsonb_array_elements(doc->'sections') as s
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

    async isSectionPublished(sectionId: string): Promise<boolean> {
      const res = await client.query<{ published: boolean }>(
        `select exists (
           select 1 from lectures, jsonb_array_elements(doc->'sections') as s
           where s->>'id' = $1 and s->'review'->>'kind' = 'approved'
         ) as published`,
        [sectionId]
      );
      return res.rows[0]?.published === true;
    },

    async publishedSection(sectionId: string): Promise<PublishedSection | null> {
      const res = await client.query<{ doc: Lecture | string }>(
        `select doc from lectures
         where exists (
           select 1 from jsonb_array_elements(doc->'sections') as s
           where s->>'id' = $1 and s->'review'->>'kind' = 'approved'
         )
         limit 1`,
        [sectionId]
      );
      if (res.rows.length === 0) return null;
      return publishedSections(parseDoc(res.rows[0].doc)).find((s) => s.sectionId === sectionId) ?? null;
    },

    async searchPublished(query: SearchQuery, limit: number): Promise<PublishedSection[]> {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError(`Invalid limit: ${limit}`);
      }
      // Terms are letters and marks only, so the tsquery always parses. Prefix matching absorbs Hausa
      // and Yoruba suffixes ("azumi" finds "azumin") that the English stemmer does not know.
      const tsquery = query.terms
        .map((term) => term.replace(/[^\p{L}\p{M}]/gu, ""))
        .filter(Boolean)
        .map((term) => `${term}:*`)
        .join(" | ");
      const res = await client.query<{ doc: Lecture | string; section_id: string }>(
        `select l.doc, s->>'id' as section_id
         from lectures l, jsonb_array_elements(l.doc->'sections') as s
         where s->'review'->>'kind' = 'approved'
         order by
           ts_rank(
             to_tsvector('english', concat_ws(' ', l.doc->>'title', l.doc->>'speaker',
               (select string_agg(value, ' ') from jsonb_each_text(s->'review'->'approval'->'summary')))),
             to_tsquery('english', $1)
           )
           + case when exists (
               select 1 from unnest($2::int[], $3::int[]) as r(f, t)
               where (s->'verses'->>'from')::int <= r.t and (s->'verses'->>'to')::int >= r.f
             ) then 1 else 0 end desc,
           s->'review'->'approval'->>'at' desc,
           l.id, s->>'id'
         limit $4`,
        [tsquery, query.verses.map((v) => v.from), query.verses.map((v) => v.to), limit]
      );
      return res.rows.flatMap((row) =>
        publishedSections(parseDoc(row.doc)).filter((section) => section.sectionId === row.section_id)
      );
    },

    async publishedLectures(): Promise<PublishedLecture[]> {
      const res = await client.query<{ doc: Omit<Lecture, "transcription"> | string }>(
        `select doc - 'transcription' as doc
         from lectures
         where exists (
           select 1 from jsonb_array_elements(doc->'sections') as s
           where s->'review'->>'kind' = 'approved'
         )
         order by doc->>'recordedOn' desc, created_at desc, id asc`
      );
      const lectures: PublishedLecture[] = [];
      for (const row of res.rows) {
        const lecture = publishedLecture(typeof row.doc === "string" ? JSON.parse(row.doc) : row.doc);
        if (lecture) lectures.push(lecture);
      }
      return lectures;
    },

    async reviewQueue(limit = 50): Promise<ReviewQueueItem[]> {
      const res = await client.query<{
        id: string;
        created_at: Date | string;
        title: string;
        speaker: string;
        language: Language;
        recorded_on: string;
        sample: boolean;
        transcription: ReviewQueueItem["transcription"];
        open: number;
        approved: number;
        rejected: number;
      }>(
        `select l.id, l.created_at, l.doc->>'title' as title, l.doc->>'speaker' as speaker,
                l.doc->>'language' as language, l.doc->>'recordedOn' as recorded_on,
                (l.doc->>'sample')::boolean as sample,
                l.doc->'transcription'->>'kind' as transcription,
                c.open, c.approved, c.rejected
         from lectures l,
         lateral (
           select
             count(*) filter (where s->'review'->>'kind' in ('awaiting_draft', 'drafted', 'unpublished'))::int as open,
             count(*) filter (where s->'review'->>'kind' = 'approved')::int as approved,
             count(*) filter (where s->'review'->>'kind' = 'rejected')::int as rejected,
             count(*)::int as total
           from jsonb_array_elements(l.doc->'sections') s
         ) c
         where c.total = 0 or c.open > 0
         order by l.created_at asc, l.id asc
         limit $1`,
        [limit]
      );
      return res.rows.map((row) => ({
        id: row.id as LectureId,
        title: row.title,
        speaker: row.speaker,
        language: row.language,
        recordedOn: row.recorded_on,
        sample: row.sample,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        transcription: row.transcription,
        counts: { open: Number(row.open), approved: Number(row.approved), rejected: Number(row.rejected) },
      }));
    },

    async insertLecture(lecture: Lecture): Promise<"inserted" | "exists"> {
      const inserted = await client.query(
        `insert into lectures (id, version, doc)
         values ($1, 1, $2::jsonb)
         on conflict (id) do nothing
         returning version`,
        [lecture.id, JSON.stringify(lecture)]
      );
      return inserted.rows.length === 1 ? "inserted" : "exists";
    },

    async mutateLecture<E>(
      id: LectureId,
      change: (lecture: Lecture) => Result<Lecture, E>
    ): Promise<MutateResult<E>> {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const loaded = await client.query<LectureRow>(
          "select id, version, doc, created_at from lectures where id = $1",
          [id]
        );
        if (loaded.rows.length === 0) return { kind: "not_found" };
        const { lecture, version } = toStoredLecture(loaded.rows[0]);

        const changed = change(lecture);
        if (!changed.ok) return { kind: "refused", error: changed.error };
        if (changed.value === lecture) return { kind: "unchanged", lecture };

        const updated = await client.query<{ version: number }>(
          `update lectures
           set version = version + 1, doc = $2::jsonb
           where id = $1 and version = $3
           returning version`,
          [id, JSON.stringify(changed.value), version]
        );
        if (updated.rows.length === 1) {
          return {
            kind: "saved",
            before: lecture,
            after: changed.value,
            version: Number(updated.rows[0].version),
          };
        }
      }
      return { kind: "contended" };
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
    globalForStore.__sadaAyahStorePromise = getDefaultClient().then((client) =>
      createLectureStore(client)
    );
  }
  return globalForStore.__sadaAyahStorePromise;
}

export async function getLecture(id: LectureId): Promise<StoredLecture | null> {
  const store = await getDefaultStore();
  return store.getLecture(id);
}

export async function recentPublishedLectures(limit?: number): Promise<StoredLecture[]> {
  const store = await getDefaultStore();
  return store.recentPublishedLectures(limit);
}

export async function publishedSection(sectionId: string): Promise<PublishedSection | null> {
  const store = await getDefaultStore();
  return store.publishedSection(sectionId);
}

export async function publishedLectures(): Promise<PublishedLecture[]> {
  const store = await getDefaultStore();
  return store.publishedLectures();
}

export async function publishedForVerse(ordinal: VerseOrdinal): Promise<PublishedSection[]> {
  const store = await getDefaultStore();
  return store.publishedForVerse(ordinal);
}
