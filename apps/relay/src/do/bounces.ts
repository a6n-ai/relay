import { and, desc, eq, gte, isNotNull, lt, or, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { keysetSlice, parseCursor } from "../core/cursor";
import { BOUNCE_DAYS, type BounceView, type DomainBounces, parseBounce } from "../shared/bounces";
import { PAGE_SIZE } from "../shared/limits";
import * as schema from "./client-schema";
import { type MessageAccess, visibleTo } from "./console-reads";

type Db = DrizzleSqliteDODatabase<typeof schema>;

const m = schema.message;
const e = schema.messageEvent;
const domainOf = sql<string>`lower(substr(${m.fromEmail}, instr(${m.fromEmail}, '@') + 1))`;

export function listBounceRows(db: Db, q: { domain?: string; q?: string; cursor?: string }, access: MessageAccess): { rows: BounceView[]; nextCursor: string | null } {
  const after = parseCursor(q.cursor);
  const search = q.q?.trim().toLowerCase();
  const rows = db
    .select({ id: e.id, messageId: m.id, fromEmail: m.fromEmail, toEmail: sql<string | null>`coalesce(${e.recipient}, ${m.toEmail})`, detail: e.detail, createdAt: e.occurredAt })
    .from(e)
    .innerJoin(m, eq(m.id, e.messageId))
    .where(
      and(
        // Written out, not bound: SQLite only uses the partial index when it can read the value.
        sql`${e.type} = 'Bounce'`,
        visibleTo(access),
        q.domain ? eq(domainOf, q.domain) : undefined,
        // instr, not LIKE: "_" is common in addresses.
        search ? sql`(instr(lower(coalesce(${e.recipient}, ${m.toEmail}, '')), ${search}) > 0 OR instr(lower(coalesce(${m.fromEmail}, '')), ${search}) > 0)` : undefined,
        after ? or(lt(e.occurredAt, after.createdAt), and(eq(e.occurredAt, after.createdAt), lt(e.id, after.id))) : undefined,
      ),
    )
    .orderBy(desc(e.occurredAt), desc(e.id))
    .limit(PAGE_SIZE + 1)
    .all()
    .map(({ detail, ...row }): BounceView => ({ ...row, ...parseBounce(detail) }));
  const { page, nextCursor } = keysetSlice(rows, PAGE_SIZE);
  return { rows: page, nextCursor };
}

// Both counts are of emails sent in the period, so a late bounce never makes a rate pass 100%.
export function bouncesByDomain(db: Db, access: MessageAccess, now = Date.now()): DomainBounces[] {
  const since = now - BOUNCE_DAYS * 86_400_000;
  const sentInPeriod = and(eq(m.direction, "out"), gte(m.createdAt, since), isNotNull(m.sentAt), isNotNull(m.fromEmail), visibleTo(access));
  const sent = db.select({ domain: domainOf, n: sql<number>`count(*)` }).from(m).where(sentInPeriod).groupBy(domainOf).all();
  const bounced = db
    .select({ domain: domainOf, n: sql<number>`count(DISTINCT ${m.id})` })
    .from(e)
    .innerJoin(m, eq(m.id, e.messageId))
    .where(and(sql`${e.type} = 'Bounce'`, gte(e.occurredAt, since), sentInPeriod))
    .groupBy(domainOf)
    .all();
  const count = new Map(bounced.map((b) => [b.domain, b.n]));
  return sent.map((s) => ({ domain: s.domain, sent: s.n, bounced: count.get(s.domain) ?? 0 })).sort((a, b) => a.domain.localeCompare(b.domain));
}
