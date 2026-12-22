import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createEngine } from "../src";
import type { ColumnInfo, EmailMessage, EngineConfig, EngineReport, StorageAdapter } from "../src";

export type Stmt = { sql: string; params: unknown[] };
type SqlParam = string | number | null;

export const migration = (name: string) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8");

export function sqliteAdapter(db: DatabaseSync): StorageAdapter<Stmt> {
  return {
    prepare: (sql, params) => ({ sql, params }),
    all: async <T>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as SqlParam[])) as T[],
    run: async (sql, params = []) => ({ changes: Number(db.prepare(sql).run(...(params as SqlParam[])).changes) }),
    tableInfo: async (table) => db.prepare(`PRAGMA table_info(${table})`).all() as unknown as ColumnInfo[],
  };
}

/** What an app does: its own writes and the engine's statements in one atomic batch. */
export function commit(db: DatabaseSync, stmts: Stmt[]): void {
  db.exec("BEGIN");
  try {
    for (const s of stmts) db.prepare(s.sql).run(...(s.params as SqlParam[]));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export type SendResult = { status: "sent" | "suppressed" | "failed"; messageId?: string };

export function setup(opts: { outboxTenantColumn?: string; clock?: { t: number }; withEmail?: boolean; migrations?: string[] } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const m of opts.migrations ?? ["0001_inbox.sql", "0002_outbox.sql"]) db.exec(migration(m));
  const tenantColumn = opts.outboxTenantColumn;
  if (tenantColumn && tenantColumn !== "tenant") {
    db.exec("DROP TABLE relay_outbox");
    db.exec(migration("0002_outbox.sql").replace("tenant TEXT NOT NULL DEFAULT ''", `${tenantColumn} TEXT NOT NULL`));
  }
  db.exec("CREATE TABLE customers (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL, email TEXT, user_id TEXT)");

  const clock = opts.clock ?? { t: 1_000_000 };
  const sends: EmailMessage[] = [];
  const reports: EngineReport[] = [];
  const published: string[] = [];
  const control: { next: () => SendResult } = { next: () => ({ status: "sent", messageId: `msg_${sends.length}` }) };
  const seen = new Map<string, SendResult>();

  const config: EngineConfig<"order_created" | "promo", Stmt> = {
    storage: sqliteAdapter(db),
    events: { order_created: { channels: ["in_app", "email"] }, promo: { channels: ["in_app", "email"], kind: "marketing" } },
    channels: {
      in_app: { render: ({ event, vars }) => ({ title: `${event}: ${String(vars.what ?? "")}`, body: "body", link: "/orders/1" }) },
      ...(opts.withEmail === false
        ? {}
        : {
            email: {
              ...(tenantColumn ? { tenantColumn } : {}),
              recipients: { table: "customers", idColumn: "id", emailColumn: "email", tenantColumn: "organization_id", subjectColumn: "user_id" },
              render: async (row) => ({ subject: `s ${row.event}`, html: "<p>x</p>", text: "x" }),
              transport: {
                // Relay answers a repeated key with the first send, as the real one does.
                send: async (msg) => {
                  const earlier = seen.get(msg.idempotencyKey);
                  if (earlier) return earlier;
                  const r = control.next();
                  if (r.status !== "failed") {
                    seen.set(msg.idempotencyKey, r);
                    sends.push(msg);
                  }
                  return r;
                },
              },
            },
          }),
    },
    realtime: { publish: async (subject, tenant) => void published.push(`${tenant}/${subject}`) },
    onReport: (r) => void reports.push(r),
    now: () => clock.t,
  };
  const engine = createEngine(config);
  return { db, engine, clock, sends, reports, published, control, commit: (stmts: Stmt[]) => commit(db, stmts) };
}

export const count = (db: DatabaseSync, sql: string): number => Number((db.prepare(sql).get() as { n: number }).n);
