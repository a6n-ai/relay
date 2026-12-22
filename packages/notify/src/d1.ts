import { ident } from "./schema-check";
import type { ColumnInfo, StorageAdapter } from "./types";

/** The slice of Cloudflare's D1 binding the engine uses, so this package needs no Workers types. */
export interface D1Like<TStmt extends D1StmtLike = D1StmtLike> {
  prepare(sql: string): { bind(...values: unknown[]): TStmt };
}
export interface D1StmtLike {
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes?: number } }>;
}

export function d1Adapter<TStmt extends D1StmtLike>(db: D1Like<TStmt>): StorageAdapter<TStmt> {
  const bound = (sql: string, params: unknown[]) => db.prepare(sql).bind(...params);
  return {
    prepare: bound,
    all: async <T>(sql: string, params: unknown[] = []) => (await bound(sql, params).all<T>()).results,
    run: async (sql, params = []) => ({ changes: (await bound(sql, params).run()).meta.changes ?? 0 }),
    tableInfo: async (table) => (await db.prepare(`PRAGMA table_info(${ident(table)})`).bind().all<ColumnInfo>()).results,
  };
}
