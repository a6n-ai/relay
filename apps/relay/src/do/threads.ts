import { newId, ID_SHAPE } from "../shared/ids";
import { senderAuthenticated } from "./auth-results";

// Stored Message-ID values are bare (no angle brackets), space-separated in the reply headers.
export function referencedIds(...headers: (string | null)[]): string[] {
  const ids = headers
    .flatMap((h) => (h ?? "").split(/\s+/))
    .map((id) => id.replace(/^<(.*)>$/, "$1").trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

function mergeThreadReads(sql: SqlStorage, targetThreadId: string, oldThreadIds: string[]): void {
  if (oldThreadIds.length === 0) return;
  const oldJson = JSON.stringify(oldThreadIds);
  sql.exec(
    `INSERT INTO thread_read (thread_id, user_id, read_at)
     SELECT ?, user_id, max(read_at)
     FROM thread_read
     WHERE thread_id IN (SELECT value FROM json_each(?))
     GROUP BY user_id
     ON CONFLICT (thread_id, user_id) DO UPDATE SET read_at = max(thread_read.read_at, excluded.read_at)`,
    targetThreadId,
    oldJson,
  );
  sql.exec("DELETE FROM thread_read WHERE thread_id IN (SELECT value FROM json_each(?))", oldJson);
}

// Resolves (or creates) the thread_id for a newly inserted inbound message within one app. Must run inside transactionSync.
// The reply headers are the sender's to write, so they only count against messages the sender already took part in:
// a stranger quoting someone else's Message-ID starts a thread of their own instead of joining or merging theirs.
// A From address the receiving server did not authenticate proves nothing, so that mail starts its own thread too.
export function resolveThreadOnInsert(
  sql: SqlStorage,
  msg: { appId: string; fromEmail: string | null; authResults: string | null; rfcMessageId: string | null; inReplyTo: string | null; rfcReferences: string | null },
  merged: string[] = [],
): string {
  const sender = msg.fromEmail?.trim().toLowerCase();
  if (!sender || !senderAuthenticated(msg.authResults, msg.fromEmail)) return newId("thr");
  const parents = referencedIds(msg.inReplyTo, msg.rfcReferences);
  const selfRfc = msg.rfcMessageId ? msg.rfcMessageId.replace(/^<(.*)>$/, "$1").trim() : null;

  const clauses: string[] = [];
  const params: unknown[] = [msg.appId];
  if (parents.length > 0) {
    clauses.push("rfc_message_id IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(parents));
  }
  if (parents.length > 0) {
    // Mail we sent carries the Message-ID the mail service gave it, which we only know as its id; a reply quotes that id with the service's domain.
    clauses.push("(direction = 'out' AND ses_message_id IN (SELECT value FROM json_each(?)))");
    params.push(JSON.stringify(parents.map((id) => id.split("@")[0]!).filter(Boolean)));
  }
  if (selfRfc) {
    clauses.push("instr(' ' || COALESCE(in_reply_to, '') || ' ', ' ' || ? || ' ') > 0");
    params.push(selfRfc);
    clauses.push("instr(' ' || COALESCE(rfc_references, '') || ' ', ' ' || ? || ' ') > 0");
    params.push(selfRfc);
  }
  if (clauses.length === 0) return newId("thr");
  params.push(sender, sender);

  const matches = sql
    .exec<{ id: string; threadId: string | null }>(
      `SELECT id, thread_id AS threadId FROM message WHERE app_id = ? AND (${clauses.join(" OR ")}) AND ((direction = 'in' AND lower(from_email) = ?) OR (direction = 'out' AND lower(to_email) = ?)) ORDER BY created_at ASC, id ASC`,
      ...params,
    )
    .toArray();
  if (matches.length === 0) return newId("thr");

  const existingThreads = [...new Set(matches.map((m) => m.threadId).filter((t): t is string => Boolean(t)))];
  const chosen = existingThreads[0] ?? newId("thr");
  const rest = existingThreads.slice(1);
  if (rest.length > 0) {
    sql.exec("UPDATE message SET thread_id = ? WHERE thread_id IN (SELECT value FROM json_each(?))", chosen, JSON.stringify(rest));
    mergeThreadReads(sql, chosen, rest);
    merged.push(...rest);
  }
  const missingIds = matches.filter((m) => m.threadId === null).map((m) => m.id);
  if (missingIds.length > 0) {
    sql.exec("UPDATE message SET thread_id = ? WHERE id IN (SELECT value FROM json_each(?))", chosen, JSON.stringify(missingIds));
  }
  return chosen;
}

function threadIdForRoot(messageId: string): string {
  if (messageId.startsWith("msg_") && ID_SHAPE.test(messageId)) {
    return `thr_${messageId.slice(4)}`;
  }
  return newId("thr");
}

type BackfillRow = {
  id: string;
  direction: string;
  fromEmail: string | null;
  toEmail: string | null;
  authResults: string | null;
  rfcMessageId: string | null;
  inReplyTo: string | null;
  rfcReferences: string | null;
  threadId: string | null;
};

// The same rule as resolveThreadOnInsert: reply headers are the sender's to write, so a row may only follow a reference to mail it took part in.
// Our own outbound mail is trusted, but must still answer the person it was sent to.
function mayFollow(row: BackfillRow, target: BackfillRow): boolean {
  const lower = (v: string | null) => v?.trim().toLowerCase() ?? null;
  if (row.direction === "out") return target.direction === "out" || (lower(target.fromEmail) !== null && lower(target.fromEmail) === lower(row.toEmail));
  const sender = lower(row.fromEmail);
  if (!sender) return false;
  // Mail stored before the receiving server's verdict was kept has none to judge, so only its sender is checked.
  if (row.authResults !== null && !senderAuthenticated(row.authResults, row.fromEmail)) return false;
  return target.direction === "in" ? lower(target.fromEmail) === sender : lower(target.toEmail) === sender;
}

// Groups unthreaded rows into threads per app using In-Reply-To and References. Must run inside transactionSync.
export function backfillThreads(sql: SqlStorage): number {
  sql.exec(
    "INSERT OR IGNORE INTO message_mailbox (message_id, address_id, created_at) SELECT id, address_id, created_at FROM message WHERE address_id IS NOT NULL",
  );

  // Fast path for API/campaign singletons that carry no threading headers.
  const singletons = sql.exec(
    `UPDATE message
     SET thread_id = 'thr_' || substr(id, 5)
     WHERE thread_id IS NULL
       AND rfc_message_id IS NULL
       AND in_reply_to IS NULL
       AND rfc_references IS NULL
       AND length(id) = 16
       AND substr(id, 1, 4) = 'msg_'`,
  ).rowsWritten;

  const apps = sql.exec<{ app_id: string }>("SELECT DISTINCT app_id FROM message WHERE thread_id IS NULL").toArray();
  if (apps.length === 0) return singletons;

  let updated = singletons;
  for (const { app_id: appId } of apps) {
    const bareRows = sql
      .exec<{ id: string }>(
        "SELECT id FROM message WHERE app_id = ? AND thread_id IS NULL AND rfc_message_id IS NULL AND in_reply_to IS NULL AND rfc_references IS NULL",
        appId,
      )
      .toArray();
    for (const r of bareRows) {
      sql.exec("UPDATE message SET thread_id = ? WHERE id = ?", threadIdForRoot(r.id), r.id);
      updated++;
    }

    const rows = sql
      .exec<BackfillRow>(
        `SELECT id, direction, from_email AS fromEmail, to_email AS toEmail, auth_results AS authResults, rfc_message_id AS rfcMessageId, in_reply_to AS inReplyTo, rfc_references AS rfcReferences, thread_id AS threadId
         FROM message
         WHERE app_id = ?
           AND (rfc_message_id IS NOT NULL OR in_reply_to IS NOT NULL OR rfc_references IS NOT NULL)
         ORDER BY created_at ASC, id ASC`,
        appId,
      )
      .toArray();
    if (rows.length === 0) continue;

    const parent = rows.map((_, i) => i);
    const find = (x: number): number => {
      let root = x;
      while (parent[root] !== root) root = parent[root]!;
      let cur = x;
      while (cur !== root) {
        const next = parent[cur]!;
        parent[cur] = root;
        cur = next;
      }
      return root;
    };
    const union = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) return;
      if (ra < rb) parent[rb] = ra;
      else parent[ra] = rb;
    };

    const byRfc = new Map<string, number>();
    const byThread = new Map<string, number>();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      if (r.rfcMessageId) {
        const bare = r.rfcMessageId.replace(/^<(.*)>$/, "$1").trim();
        if (bare) {
          const prev = byRfc.get(bare);
          if (prev !== undefined) union(prev, i);
          else byRfc.set(bare, i);
        }
      }
      if (r.threadId) {
        const prev = byThread.get(r.threadId);
        if (prev !== undefined) union(prev, i);
        else byThread.set(r.threadId, i);
      }
    }

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      for (const ref of referencedIds(r.inReplyTo, r.rfcReferences)) {
        const j = byRfc.get(ref);
        if (j !== undefined && mayFollow(r, rows[j]!)) union(i, j);
      }
    }

    const components = new Map<number, number[]>();
    for (let i = 0; i < rows.length; i++) {
      const root = find(i);
      const list = components.get(root);
      if (list) list.push(i);
      else components.set(root, [i]);
    }

    for (const [root, members] of components) {
      const existingThreads = [
        ...new Set(members.map((idx) => rows[idx]!.threadId).filter((t): t is string => Boolean(t))),
      ];
      const targetThreadId = existingThreads[0] ?? threadIdForRoot(rows[root]!.id);
      const mergedAway = existingThreads.slice(1);
      if (mergedAway.length > 0) {
        mergeThreadReads(sql, targetThreadId, mergedAway);
      }
      for (const idx of members) {
        const row = rows[idx]!;
        if (row.threadId !== targetThreadId) {
          sql.exec("UPDATE message SET thread_id = ? WHERE id = ?", targetThreadId, row.id);
          updated++;
        }
      }
    }
  }
  return updated;
}
