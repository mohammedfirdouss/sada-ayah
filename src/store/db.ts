import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";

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

let cachedSchemaSql: string | null = null;

export async function loadSchemaSql(): Promise<string> {
  if (!cachedSchemaSql) {
    cachedSchemaSql = await readFile(SCHEMA_PATH, "utf8");
  }
  return cachedSchemaSql;
}

export async function createPgClient(databaseUrl: string): Promise<SqlClient> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: databaseUrl });

  return {
    async query<T = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[]
    ): Promise<QueryResult<T>> {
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

export async function createPgliteClient(dataDir?: string): Promise<SqlClient> {
  if (dataDir) {
    await mkdir(dataDir, { recursive: true });
  }
  const { PGlite: PGliteCtor } = await import("@electric-sql/pglite");
  const db: PGlite = dataDir ? new PGliteCtor(dataDir) : new PGliteCtor();
  await db.waitReady;

  return {
    async query<T = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[]
    ): Promise<QueryResult<T>> {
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

export async function createClientFromEnv(): Promise<SqlClient> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    return createPgClient(databaseUrl);
  }
  const dataDir = path.resolve(process.cwd(), ".data/pglite");
  return createPgliteClient(dataDir);
}
