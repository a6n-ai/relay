import type { ColumnInfo, SchemaCheckResult, StorageAdapter } from "./types";

export const INBOX_TABLE = "inbox_notification";
export const STATE_TABLE = "inbox_notification_state";

const INBOX_COLUMNS = ["id", "tenant", "subject", "event", "title", "body", "link", "idempotency_key", "created_at", "expires_at"];
const STATE_COLUMNS = ["notification_id", "subject", "tenant", "read_at", "archived_at"];

export function outboxColumns(tenantColumn: string): string[] {
  return [
    "id", "created_at", tenantColumn, "event", "idempotency_key", "recipient_id", "recipient_email", "payload",
    "status", "attempts", "next_attempt_at", "lease_until", "last_error", "relay_message_id", "sent_at",
  ];
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names from app config go into SQL text; refuse anything that is not a plain identifier. */
export function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`[relay/notify] "${name}" is not a plain table or column name`);
  return name;
}

export function checkTable(table: string, required: string[], info: ColumnInfo[]): string[] {
  if (info.length === 0) {
    return [`[relay/notify] missing table "${table}". Copy migration 0001_inbox.sql from @relay/notify/migrations into your app migrations and run it.`];
  }
  const have = new Set(info.map((c) => c.name));
  const errors = required
    .filter((c) => !have.has(c))
    .map((c) => `[relay/notify] table "${table}" is missing required column "${c}". Copy the latest migration from @relay/notify/migrations and run it.`);
  const known = new Set(required);
  for (const c of info) {
    if (!known.has(c.name) && c.notnull === 1 && c.dflt_value === null && c.pk === 0) {
      errors.push(`[relay/notify] table "${table}" has extra NOT NULL column "${c.name}" with no default value; make it nullable or add a DEFAULT so engine inserts do not fail.`);
    }
  }
  return errors;
}

export async function checkSchema(storage: StorageAdapter, email?: { table: string; tenantColumn: string }): Promise<SchemaCheckResult> {
  const checks: [string, string[]][] = [
    [INBOX_TABLE, INBOX_COLUMNS],
    [STATE_TABLE, STATE_COLUMNS],
  ];
  if (email) checks.push([email.table, outboxColumns(email.tenantColumn)]);
  const errors: string[] = [];
  for (const [table, required] of checks) errors.push(...checkTable(table, required, await storage.tableInfo(table)));
  return { ok: errors.length === 0, errors };
}
