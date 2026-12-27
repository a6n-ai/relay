import { endsWithSql } from "../core/sending-domain";
import { refreshThreadSummary } from "./thread-summary";
// Per-workspace DO work for deleting a sending domain. Domains are validated, lower-case hostnames.
// Mail history for a domain: what it sent, plus what arrived at its own addresses. Inbound mail merely sent FROM the domain
// to someone else's address is not the domain's history.
const history = (suffix: string) =>
  `((direction = 'out' AND ${endsWithSql("from_email", suffix)}) OR (direction = 'in' AND ${endsWithSql("to_email", suffix)}))`;
export const HISTORY_BATCH = 100;

export function domainUsage(sql: SqlStorage, domain: string): { messages: number; campaigns: number; automations: number } {
  const suffix = `@${domain}`;
  const n = (query: string, ...params: string[]) => sql.exec<{ n: number }>(query, ...params).one().n;
  return {
    messages: n(`SELECT COUNT(*) AS n FROM message WHERE ${history(suffix)}`, suffix, suffix),
    campaigns: n(`SELECT COUNT(*) AS n FROM campaign WHERE ${endsWithSql("from_email", suffix)}`, suffix),
    automations: n(`SELECT COUNT(*) AS n FROM automation WHERE ${endsWithSql("from_email", suffix)}`, suffix),
  };
}

// Call inside transactionSync. Live campaigns lose their From and pause (a draft just loses it); automations go off with an empty From.
// An empty From is what campaignProblems reads as from_missing, so the console shows why nothing sends.
export function detachDomainSenders(sql: SqlStorage, domain: string, now: number): { campaigns: string[]; automations: string[] } {
  const suffix = `@${domain}`;
  const campaigns = sql
    .exec<{ id: string }>(`SELECT id FROM campaign WHERE ${endsWithSql("from_email", suffix)} AND status IN ('draft', 'scheduled', 'sending', 'paused')`, suffix)
    .toArray()
    .map((r) => r.id);
  sql.exec(
    `UPDATE campaign SET from_email = NULL, status = CASE WHEN status = 'draft' THEN 'draft' ELSE 'paused' END, updated_at = ? WHERE ${endsWithSql("from_email", suffix)} AND status IN ('draft', 'scheduled', 'sending', 'paused')`,
    now,
    suffix,
  );
  const automations = sql.exec<{ id: string }>(`SELECT id FROM automation WHERE ${endsWithSql("from_email", suffix)}`, suffix).toArray().map((r) => r.id);
  // Same as a normal disable: pending runs are skipped, so re-enabling later does not send the overdue backlog at once.
  sql.exec(`UPDATE automation_run SET status = 'skipped', error = 'disabled' WHERE status = 'pending' AND automation_id IN (SELECT id FROM automation WHERE ${endsWithSql("from_email", suffix)})`, suffix);
  sql.exec(`UPDATE automation SET enabled = 0, from_email = '', updated_at = ? WHERE ${endsWithSql("from_email", suffix)}`, now, suffix);
  return { campaigns, automations };
}

// One batch of history rows with the R2 keys that go with them. Callers loop until it comes back empty.
// rawKeys are kept apart because an inbound_failure row may still need the same raw letter.
export function historyBatch(sql: SqlStorage, domain: string): { ids: string[]; keys: string[]; rawKeys: string[] } {
  const suffix = `@${domain}`;
  const ids = sql.exec<{ id: string }>(`SELECT id FROM message WHERE ${history(suffix)} LIMIT ${HISTORY_BATCH}`, suffix, suffix).toArray().map((r) => r.id);
  return { ids, ...historyKeys(sql, ids) };
}

export function historyKeys(sql: SqlStorage, ids: string[]): { keys: string[]; rawKeys: string[] } {
  if (ids.length === 0) return { keys: [], rawKeys: [] };
  const marks = ids.map(() => "?").join(", ");
  const rows = sql.exec<{ htmlKey: string | null; rawKey: string | null }>(`SELECT html_key AS htmlKey, raw_key AS rawKey FROM message WHERE id IN (${marks})`, ...ids).toArray();
  const attachmentKeys = sql.exec<{ k: string }>(`SELECT r2_key AS k FROM attachment WHERE message_id IN (${marks})`, ...ids).toArray();
  const payloadKeys = sql.exec<{ k: string }>(`SELECT payload_key AS k FROM webhook_delivery WHERE message_id IN (${marks})`, ...ids).toArray();
  return {
    keys: [...rows.map((r) => r.htmlKey), ...attachmentKeys.map((a) => a.k), ...payloadKeys.map((p) => p.k)].filter((k): k is string => !!k),
    rawKeys: rows.map((r) => r.rawKey).filter((k): k is string => !!k),
  };
}

// Call inside transactionSync with at most HISTORY_BATCH ids, so one statement stays under the 100-parameter limit.
export function deleteHistoryRows(sql: SqlStorage, ids: string[]): void {
  const marks = ids.map(() => "?").join(", ");
  const threads = sql.exec<{ id: string }>(`SELECT DISTINCT thread_id AS id FROM message WHERE thread_id IS NOT NULL AND id IN (${marks})`, ...ids).toArray().map((r) => r.id);
  sql.exec(`DELETE FROM attachment WHERE message_id IN (${marks})`, ...ids);
  sql.exec(`DELETE FROM message_event WHERE message_id IN (${marks})`, ...ids);
  sql.exec(`DELETE FROM webhook_delivery WHERE message_id IN (${marks})`, ...ids);
  sql.exec(`DELETE FROM message_mailbox WHERE message_id IN (${marks})`, ...ids);
  sql.exec(`DELETE FROM message WHERE id IN (${marks})`, ...ids);
  refreshThreadSummary(sql, threads);
}

// Failed inbound letters addressed to the domain: the row and its raw letter go with the history.
export function failureBatch(sql: SqlStorage, domain: string): { ids: string[]; rawKeys: string[] } {
  const suffix = `@${domain}`;
  const rows = sql
    .exec<{ id: string; rawKey: string }>(`SELECT id, raw_key AS rawKey FROM inbound_failure WHERE ${endsWithSql("envelope_to", suffix)} LIMIT ${HISTORY_BATCH}`, suffix)
    .toArray();
  return { ids: rows.map((r) => r.id), rawKeys: rows.map((r) => r.rawKey) };
}

export function deleteFailureRows(sql: SqlStorage, ids: string[]): void {
  sql.exec(`DELETE FROM inbound_failure WHERE id IN (${ids.map(() => "?").join(", ")})`, ...ids);
}

export const rawKeyInUse = (sql: SqlStorage, key: string): boolean =>
  sql.exec("SELECT 1 FROM message WHERE raw_key = ? UNION ALL SELECT 1 FROM inbound_failure WHERE raw_key = ? LIMIT 1", key, key).toArray().length > 0;
