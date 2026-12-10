import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { io } from "next/cache";

export type QueryResult<T = Record<string, unknown>> = {
  readonly rows: readonly T[];
  readonly rowCount: number;
};

export interface SqlClient {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<QueryResult<T>>;
  close(): Promise<void>;
}

const SCHEMA_PATH = path.resolve(process.cwd(), "src/store/schema.sql");
const SCHEMA_LOCK_KEY = 727001;

// Two autoscale instances booting together can race on CREATE TABLE IF NOT EXISTS, so the
// schema runs in one transaction holding an advisory lock.
async function lockedSchemaSql(): Promise<string> {
  const schema = await readFile(SCHEMA_PATH, "utf8");
  return `begin;\nselect pg_advisory_xact_lock(${SCHEMA_LOCK_KEY});\n${schema}\ncommit;`;
}

export async function createPgClient(databaseUrl: string): Promise<SqlClient> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: databaseUrl });
  await pool.query(await lockedSchemaSql());

  return {
    async query<T = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[]
    ): Promise<QueryResult<T>> {
      await io();
      const result = await pool.query(sql, params ? [...params] : undefined);
      return {
        rows: result.rows as T[],
        rowCount: result.rowCount ?? result.rows.length,
      };
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

/** No dataDir: in memory, for tests. The schema is applied before the client is returned. */
export async function createPgliteClient(dataDir?: string): Promise<SqlClient> {
  if (dataDir) {
    await mkdir(dataDir, { recursive: true });
  }
  const { PGlite: PGliteCtor } = await import("@electric-sql/pglite");
  const db: PGlite = dataDir ? new PGliteCtor(dataDir) : new PGliteCtor();
  await db.waitReady;
  await db.exec(await lockedSchemaSql());

  return {
    async query<T = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[]
    ): Promise<QueryResult<T>> {
      // PGlite runs synchronously in WASM and reads the clock, so without this a query inside a
      // page would run during prerendering, and regenerating "/" after a publish fails with a 500.
      await io();
      const result = await db.query<T>(sql, params ? [...params] : undefined);
      return {
        rows: result.rows,
        rowCount: result.affectedRows ?? result.rows.length,
      };
    },
    async close(): Promise<void> {
      await db.close();
    },
  };
}

const globalForDb = globalThis as typeof globalThis & {
  __sadaAyahClientPromise?: Promise<SqlClient>;
};

/**
 * The one process-wide client. Lectures and audio share it because PGlite allows only one
 * instance per data directory. pg when DATABASE_URL is set, else PGlite under .data/pglite.
 */
export function getDefaultClient(): Promise<SqlClient> {
  if (!globalForDb.__sadaAyahClientPromise) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    const pending = databaseUrl
      ? createPgClient(databaseUrl)
      : createPgliteClient(path.resolve(process.cwd(), ".data/pglite"));
    pending.catch(() => {
      globalForDb.__sadaAyahClientPromise = undefined;
    });
    globalForDb.__sadaAyahClientPromise = pending;
  }
  return globalForDb.__sadaAyahClientPromise;
}
