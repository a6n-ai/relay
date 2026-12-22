import { backoffMs, BATCH, LEASE_MS, MAX_ATTEMPTS } from "./policy";
import { ident } from "./schema-check";
import type { EngineConfig, Fragment, StorageAdapter } from "./types";

export interface OutboxSetup {
  table: string;
  tenantColumn: string;
}

export function outboxSetup(config: EngineConfig<string>): OutboxSetup | null {
  const e = config.channels.email;
  return e ? { table: ident(e.outboxTable ?? "relay_outbox"), tenantColumn: ident(e.tenantColumn ?? "tenant") } : null;
}

export interface QueueEmail {
  id: string;
  now: number;
  tenant: string;
  event: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  to: { id: string; email?: string | null };
  guard?: Fragment;
}

/**
 * One queued email as a statement for the caller's atomic batch. With an address it inserts that address; with only an id
 * it looks the address up in the same statement, so a person with no address queues nothing. A queued key is never queued again.
 */
export function queueEmailSql(config: EngineConfig<string>, o: OutboxSetup, q: QueueEmail): Fragment | null {
  const cols = `id, created_at, ${o.tenantColumn}, event, idempotency_key, recipient_id, recipient_email, payload, status, attempts, next_attempt_at`;
  const guard = q.guard ?? { sql: "1 = 1", params: [] };
  const head = [q.id, q.now, q.tenant, q.event, q.idempotencyKey];
  const tail = [JSON.stringify(q.payload), q.now];
  if (q.to.email) {
    if (!q.to.email.trim()) return null;
    return {
      sql: `INSERT INTO ${o.table} (${cols}) SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ? WHERE ${guard.sql} ON CONFLICT DO NOTHING`,
      params: [...head, q.to.id, q.to.email, ...tail, ...guard.params],
    };
  }
  const r = config.channels.email?.recipients;
  if (!r) return null;
  const [table, idCol, emailCol] = [ident(r.table), ident(r.idColumn), ident(r.emailColumn)];
  const scope = r.tenantColumn ? ` AND r.${ident(r.tenantColumn)} = ?` : "";
  return {
    sql: `INSERT INTO ${o.table} (${cols}) SELECT ?, ?, ?, ?, ?, r.${idCol}, r.${emailCol}, ?, 'pending', 0, ? FROM ${table} r WHERE r.${idCol} = ?${scope} AND coalesce(r.${emailCol}, '') <> '' AND ${guard.sql} ON CONFLICT DO NOTHING`,
    params: [...head, ...tail, q.to.id, ...(r.tenantColumn ? [q.tenant] : []), ...guard.params],
  };
}

type Due = { id: string; tenant: string; event: string; idempotency_key: string; recipient_id: string; recipient_email: string; payload: string; attempts: number };

/**
 * Sends what is due. Claiming is one statement, so a request, the cron and a queue wake-up never send the same row.
 * Relay answers a repeated idempotency key with the first message, so a send whose status update was lost is safe to repeat.
 */
export async function flushOutbox(config: EngineConfig<string>, o: OutboxSetup, storage: StorageAdapter, now: number, limit = BATCH) {
  const email = config.channels.email;
  const t = o.table;
  const due = email
    ? await storage.all<Due>(
        `UPDATE ${t} SET lease_until = ? WHERE id IN (
           SELECT id FROM ${t} WHERE status = 'pending' AND next_attempt_at <= ? AND (lease_until IS NULL OR lease_until <= ?) ORDER BY next_attempt_at LIMIT ?)
         RETURNING id, ${o.tenantColumn} AS tenant, event, idempotency_key, recipient_id, recipient_email, payload, attempts`,
        [now + LEASE_MS, now, now, limit],
      )
    : [];
  let sent = 0;
  let failed = 0;
  for (const row of due) {
    try {
      const rendered = await email!.render({ tenant: row.tenant, event: row.event, recipientId: row.recipient_id, payload: JSON.parse(row.payload) as Record<string, unknown> });
      if (!rendered) {
        await storage.run(`UPDATE ${t} SET status = 'suppressed', attempts = attempts + 1, lease_until = NULL, last_error = 'nothing to send' WHERE id = ?`, [row.id]);
        continue;
      }
      const r = await email!.transport.send({ to: row.recipient_email, event: row.event, idempotencyKey: row.idempotency_key, ...rendered });
      if (r.status === "failed") throw new Error("Relay could not send it");
      await storage.run(
        `UPDATE ${t} SET status = ?, attempts = attempts + 1, sent_at = ?, relay_message_id = ?, lease_until = NULL, last_error = NULL WHERE id = ?`,
        [r.status === "suppressed" ? "suppressed" : "sent", now, r.messageId ?? null, row.id],
      );
      sent++;
    } catch (e) {
      const attempts = row.attempts + 1;
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const final = attempts >= MAX_ATTEMPTS;
      if (final) {
        failed++;
        config.onReport?.({ kind: "outbox_send_failed", outboxId: row.id, tenant: row.tenant, event: row.event, attempts, lastError: error });
      }
      // A storage failure here leaves the lease to expire, and the row is picked up again then.
      await storage
        .run(`UPDATE ${t} SET status = ?, attempts = ?, next_attempt_at = ?, lease_until = NULL, last_error = ? WHERE id = ?`, [final ? "failed" : "pending", attempts, now + backoffMs(attempts), error, row.id])
        .catch(() => undefined);
    }
  }
  const [next] = await storage.all<{ at: number | null }>(`SELECT min(next_attempt_at) AS at FROM ${t} WHERE status = 'pending'`);
  return { claimed: due.length, sent, failed, nextDueAt: next?.at ?? null };
}
