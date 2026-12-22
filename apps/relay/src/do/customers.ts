import { PAGE_SIZE } from "../shared/limits";
import type { CustomerEntryView, CustomerRowView } from "../shared/views";

const counterpart = (t = "") => `lower(CASE ${t}direction WHEN 'out' THEN ${t}to_email ELSE ${t}from_email END)`;
const COUNTERPART = counterpart();
// A mail we never delivered (queued, failed, suppressed) is not part of the customer's conversation.
const DELIVERED = "(direction = 'in' OR status = 'sent')";
const TIMELINE_LIMIT = 100;

const notIn = (ids: string[]) => (ids.length ? `AND (address_id IS NULL OR address_id NOT IN (SELECT value FROM json_each(?)))` : "");

function offsetOf(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  if (!/^\d{1,7}$/.test(cursor)) throw new Error("invalid cursor");
  return Number(cursor);
}

// shortcut: grouped on read over every delivered message; fine to tens of thousands of customers, then keep a summary table like thread_summary.
export function listCustomerRows(
  sql: SqlStorage,
  q: { q?: string; cursor?: string },
  exceptInbound: string[],
): { rows: CustomerRowView[]; nextCursor: string | null } {
  const offset = offsetOf(q.cursor);
  const bindings: unknown[] = [];
  const where = [`${COUNTERPART} IS NOT NULL`, DELIVERED];
  if (q.q) {
    where.push(`${COUNTERPART} LIKE ? ESCAPE '\\'`);
    bindings.push(`%${q.q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (exceptInbound.length) bindings.push(JSON.stringify(exceptInbound));
  // MAX(created_at) makes SQLite take the bare columns (subject, direction) from the newest row.
  const fetched = sql
    .exec<{ email: string; name: string | null; lastAt: number; lastSubject: string | null; lastDirection: "in" | "out"; messageCount: number; campaignCount: number }>(
      `SELECT ${COUNTERPART} AS email,
              MAX(CASE direction WHEN 'in' THEN from_name END) AS name,
              MAX(created_at) AS lastAt,
              subject AS lastSubject,
              direction AS lastDirection,
              COUNT(*) AS messageCount,
              COALESCE(SUM(campaign_id IS NOT NULL), 0) AS campaignCount
       FROM message WHERE ${where.join(" AND ")} ${notIn(exceptInbound)}
       GROUP BY ${COUNTERPART} ORDER BY lastAt DESC, email DESC LIMIT ? OFFSET ?`,
      ...bindings,
      PAGE_SIZE + 1,
      offset,
    )
    .toArray();
  const page = fetched.slice(0, PAGE_SIZE);
  return { rows: page, nextCursor: fetched.length > PAGE_SIZE ? String(offset + PAGE_SIZE) : null };
}

type Raw = {
  id: string;
  appId: string;
  direction: "in" | "out";
  subject: string | null;
  text: string | null;
  fromName: string | null;
  at: number;
  opens: number;
  clicks: number;
  writtenBy: string | null;
  threadId: string | null;
  campaignId: string | null;
  campaignName: string | null;
  section: string | null;
  tags: string | null;
};

export function customerTimelineRows(sql: SqlStorage, email: string, exceptInbound: string[]): { entries: CustomerEntryView[]; name: string | null } {
  const rows = sql
    .exec<Raw>(
      `SELECT m.id, m.app_id AS appId, m.direction, m.subject, m.text, m.from_name AS fromName, COALESCE(m.sent_at, m.created_at) AS at,
              m.opens, m.clicks, m.written_by AS writtenBy, m.thread_id AS threadId,
              m.campaign_id AS campaignId, c.name AS campaignName, c.section, c.tags
       FROM message m LEFT JOIN campaign c ON c.id = m.campaign_id
       WHERE ${counterpart("m.")} = ?
         AND (m.direction = 'in' OR m.status = 'sent')
         ${exceptInbound.length ? "AND (m.address_id IS NULL OR m.address_id NOT IN (SELECT value FROM json_each(?)))" : ""}
       ORDER BY at DESC, m.id DESC LIMIT ?`,
      email,
      ...(exceptInbound.length ? [JSON.stringify(exceptInbound)] : []),
      TIMELINE_LIMIT,
    )
    .toArray();
  const name = rows.find((r) => r.direction === "in" && r.fromName)?.fromName ?? null;
  const entries = rows.reverse().map((r): CustomerEntryView => ({
    id: r.id,
    kind: r.campaignId ? "campaign" : r.direction === "in" ? "received" : r.writtenBy ? "reply" : "app",
    appId: r.appId,
    subject: r.subject,
    text: r.campaignId ? null : r.text,
    at: r.at,
    opens: r.opens,
    clicks: r.clicks,
    threadId: r.threadId,
    campaignId: r.campaignId,
    campaignName: r.campaignName,
    section: r.section,
    tags: r.tags ? (JSON.parse(r.tags) as string[]) : [],
  }));
  return { entries, name };
}
