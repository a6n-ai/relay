import type { FeedItem, FeedPage, SessionContext, StorageAdapter } from "./types";

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 50;
const DEFAULT_RETENTION_MS = 180 * 86_400_000;

/** Rows this account may see: its own, plus tenant announcements made after the account existed. Unread is counted from rows, never stored. */
const VISIBLE = `n.tenant = ? AND (n.subject = ? OR (n.subject IS NULL AND n.created_at >= ?)) AND (n.expires_at IS NULL OR n.expires_at > ?)`;
const STATE_JOIN = `LEFT JOIN inbox_notification_state s ON s.notification_id = n.id AND s.subject = ?`;
const ONLY_IDS = ` AND n.id IN (SELECT value FROM json_each(?))`;

export const tenantOf = (t: string | null | undefined): string => t ?? "";

function visibleParams(session: SessionContext, now: number): unknown[] {
  return [tenantOf(session.tenant), session.subject, session.accountCreatedAt, now];
}

export function encodeCursor(createdAt: number, id: string): string {
  return btoa(JSON.stringify([createdAt, id])).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCursor(raw: string | null | undefined): [number, string] | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(atob(raw.replace(/-/g, "+").replace(/_/g, "/")));
    return Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "string" ? [v[0], v[1]] : null;
  } catch {
    return null;
  }
}

type Row = { id: string; event: string | null; title: string; body: string; link: string | null; created_at: number; read_at: number | null };

export async function listFeed(storage: StorageAdapter, session: SessionContext, now: number, opts: { cursor?: string | null; limit?: number } = {}): Promise<FeedPage> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const cursor = decodeCursor(opts.cursor);
  const [rows, unreadRows] = await Promise.all([
    storage.all<Row>(
      `SELECT n.id, n.event, n.title, n.body, n.link, n.created_at, s.read_at
       FROM inbox_notification n ${STATE_JOIN}
       WHERE ${VISIBLE} AND s.archived_at IS NULL${cursor ? " AND (n.created_at < ? OR (n.created_at = ? AND n.id < ?))" : ""}
       ORDER BY n.created_at DESC, n.id DESC LIMIT ?`,
      [session.subject, ...visibleParams(session, now), ...(cursor ? [cursor[0], cursor[0], cursor[1]] : []), limit + 1],
    ),
    storage.all<{ unread: number }>(
      `SELECT COUNT(*) AS unread FROM inbox_notification n ${STATE_JOIN} WHERE ${VISIBLE} AND s.read_at IS NULL AND s.archived_at IS NULL`,
      [session.subject, ...visibleParams(session, now)],
    ),
  ]);
  const page = rows.slice(0, limit);
  const items: FeedItem[] = page.map((r) => ({ publicId: r.id, event: r.event, title: r.title, body: r.body, href: r.link, readAt: r.read_at, createdAt: r.created_at }));
  const last = page[page.length - 1];
  return { items, unread: Number(unreadRows[0]?.unread ?? 0), nextCursor: rows.length > limit && last ? encodeCursor(last.created_at, last.id) : null };
}

async function upsertState(storage: StorageAdapter, session: SessionContext, now: number, set: "read" | "archive", publicIds?: string[]): Promise<number> {
  const ids = publicIds && publicIds.length > 0 ? publicIds : null;
  const read = set === "read";
  const sql = `INSERT INTO inbox_notification_state (notification_id, subject, tenant, read_at, archived_at)
    SELECT n.id, ?, n.tenant, ${read ? "?, NULL" : "NULL, ?"} FROM inbox_notification n ${STATE_JOIN}
    WHERE ${VISIBLE}${read ? " AND s.read_at IS NULL" : ""} AND s.archived_at IS NULL${ids ? ONLY_IDS : ""}
    ON CONFLICT (notification_id, subject) DO UPDATE SET ${read ? "read_at = COALESCE(inbox_notification_state.read_at, excluded.read_at)" : "archived_at = COALESCE(inbox_notification_state.archived_at, excluded.archived_at)"}`;
  const { changes } = await storage.run(sql, [session.subject, now, session.subject, ...visibleParams(session, now), ...(ids ? [JSON.stringify(ids)] : [])]);
  return changes;
}

export const markRead = (storage: StorageAdapter, session: SessionContext, now: number, publicIds?: string[]) => upsertState(storage, session, now, "read", publicIds);
export const archive = (storage: StorageAdapter, session: SessionContext, now: number, publicIds?: string[]) => upsertState(storage, session, now, "archive", publicIds);

/** Removes expired rows and rows past retention; their per-user state goes with them (ON DELETE CASCADE). */
export async function prune(storage: StorageAdapter, now: number, opts: { retentionMs?: number; batchSize?: number } = {}): Promise<number> {
  const { changes } = await storage.run(
    `DELETE FROM inbox_notification WHERE id IN (
       SELECT id FROM inbox_notification WHERE (expires_at IS NOT NULL AND expires_at <= ?) OR created_at < ? LIMIT ?)`,
    [now, now - (opts.retentionMs ?? DEFAULT_RETENTION_MS), opts.batchSize ?? 500],
  );
  return changes;
}
