const REBUILD_CHUNK = 200;

// Order matters: the INSERT and the drift comparison both rely on it.
const COLUMNS = [
  "address_id",
  "thread_id",
  "app_id",
  "subject",
  "last_at",
  "last_in_at",
  "message_count",
  "last_message_id",
  "last_direction",
  "last_from_email",
  "last_from_name",
  "last_written_by",
  "last_text",
  "has_sent",
  "cp_direction",
  "cp_from_email",
  "cp_from_name",
  "cp_to_email",
].join(", ");

// One row per (mailbox, conversation) over the mail messages (inbound, or written in the console) that belong to that mailbox.
// A message with no mailbox at all is filed under '' so workspace-wide readers still find it. API-sent mail is not mail here.
function wantSql(threadFilter: string): string {
  return `WITH mail AS (
      SELECT m.id, m.app_id, m.thread_id, m.direction, m.from_email, m.from_name, m.to_email, m.subject, m.text, m.address_id, m.written_by, m.created_at
      FROM message m
      WHERE m.thread_id IS NOT NULL AND (m.direction = 'in' OR m.written_by IS NOT NULL) AND ${threadFilter}
    ),
    placed AS (
      SELECT id, address_id AS addr FROM mail WHERE address_id IS NOT NULL
      UNION
      SELECT mm.message_id, mm.address_id FROM message_mailbox mm JOIN mail ON mail.id = mm.message_id
      UNION
      SELECT id, '' FROM mail WHERE address_id IS NULL AND NOT EXISTS (SELECT 1 FROM message_mailbox mm WHERE mm.message_id = mail.id)
    ),
    ranked AS (
      SELECT p.addr, m.thread_id, m.id, m.app_id, m.direction, m.from_email, m.from_name, m.to_email, m.subject, m.text, m.written_by, m.created_at,
             ROW_NUMBER() OVER (PARTITION BY p.addr, m.thread_id ORDER BY m.created_at DESC, m.id DESC) AS rn,
             ROW_NUMBER() OVER (PARTITION BY p.addr, m.thread_id ORDER BY CASE WHEN m.direction = 'in' THEN 0 ELSE 1 END, m.created_at DESC, m.id DESC) AS cp_rn
      FROM placed p JOIN mail m ON m.id = p.id
    ),
    want AS (
      SELECT addr AS address_id, thread_id,
        MAX(CASE WHEN rn = 1 THEN app_id END) AS app_id,
        COALESCE(NULLIF(MAX(CASE WHEN rn = 1 THEN subject END), ''), MAX(NULLIF(subject, ''))) AS subject,
        MAX(created_at) AS last_at,
        MAX(CASE WHEN direction = 'in' THEN created_at END) AS last_in_at,
        COUNT(*) AS message_count,
        MAX(CASE WHEN rn = 1 THEN id END) AS last_message_id,
        MAX(CASE WHEN rn = 1 THEN direction END) AS last_direction,
        MAX(CASE WHEN rn = 1 THEN from_email END) AS last_from_email,
        MAX(CASE WHEN rn = 1 THEN from_name END) AS last_from_name,
        MAX(CASE WHEN rn = 1 THEN written_by END) AS last_written_by,
        MAX(CASE WHEN rn = 1 THEN text END) AS last_text,
        MAX(CASE WHEN direction = 'out' AND written_by IS NOT NULL THEN 1 ELSE 0 END) AS has_sent,
        MAX(CASE WHEN cp_rn = 1 THEN direction END) AS cp_direction,
        MAX(CASE WHEN cp_rn = 1 THEN from_email END) AS cp_from_email,
        MAX(CASE WHEN cp_rn = 1 THEN from_name END) AS cp_from_name,
        MAX(CASE WHEN cp_rn = 1 THEN to_email END) AS cp_to_email
      FROM ranked GROUP BY addr, thread_id
    )`;
}

// Call inside transactionSync, after the messages and mailbox links of these conversations have been written.
export function refreshThreadSummary(sql: SqlStorage, threadIds: string[]): void {
  const ids = [...new Set(threadIds)];
  if (ids.length === 0) return;
  const json = JSON.stringify(ids);
  sql.exec("DELETE FROM thread_summary WHERE thread_id IN (SELECT value FROM json_each(?))", json);
  sql.exec(`${wantSql("m.thread_id IN (SELECT value FROM json_each(?))")} INSERT INTO thread_summary (${COLUMNS}) SELECT ${COLUMNS} FROM want`, json);
}

export function rebuildThreadSummaries(sql: SqlStorage): void {
  const ids = sql.exec<{ id: string }>("SELECT DISTINCT thread_id AS id FROM message WHERE thread_id IS NOT NULL AND (direction = 'in' OR written_by IS NOT NULL)").toArray().map((r) => r.id);
  for (let i = 0; i < ids.length; i += REBUILD_CHUNK) refreshThreadSummary(sql, ids.slice(i, i + REBUILD_CHUNK));
}

// "<address_id>|<thread_id>" of every row that is missing, extra or different from what the messages say.
export function summaryDrift(sql: SqlStorage): string[] {
  return sql
    .exec<{ key: string }>(
      `${wantSql("1 = 1")}
       SELECT address_id || '|' || thread_id AS key FROM (
         SELECT address_id, thread_id FROM (SELECT ${COLUMNS} FROM want EXCEPT SELECT ${COLUMNS} FROM thread_summary)
         UNION
         SELECT address_id, thread_id FROM (SELECT ${COLUMNS} FROM thread_summary EXCEPT SELECT ${COLUMNS} FROM want)
       ) ORDER BY key`,
    )
    .toArray()
    .map((r) => r.key);
}
