import { desc, eq, gte, sql } from "drizzle-orm";
import { coreDb } from "../db/core/client";
import { storageDaily } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { workspace } from "../db/security/schema";
import type { Env } from "../env";
import { describeError } from "./log";
import { isWebhookPayload, workspacePrefix } from "./r2-keys";
import { utcDay } from "./usage";

async function storedBytes(env: Env, workspaceId: string): Promise<number> {
  let bytes = 0;
  let cursor: string | undefined;
  do {
    const page = await env.MAIL.list({ prefix: workspacePrefix(workspaceId), cursor });
    for (const object of page.objects) if (!isWebhookPayload(object.key)) bytes += object.size;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return bytes;
}

/** Records what each workspace has stored today. Measured from the files themselves, so it cannot drift from what is there. */
export async function measureStorage(env: Env, now = Date.now()): Promise<void> {
  const day = utcDay(now);
  for (const { id } of await securityDb(env).select({ id: workspace.id }).from(workspace)) {
    try {
      const bytes = await storedBytes(env, id);
      await coreDb(env)
        .insert(storageDaily)
        .values({ workspaceId: id, day, bytes })
        .onConflictDoUpdate({ target: [storageDaily.workspaceId, storageDaily.day], set: { bytes, updatedAt: new Date(now) } });
    } catch (err) {
      console.error("storage: failed to measure", id, describeError(err));
    }
  }
}

/** The latest measurement, or null before the first one. */
export async function latestStorage(env: Env, workspaceId: string): Promise<number | null> {
  const [row] = await coreDb(env)
    .select({ bytes: storageDaily.bytes })
    .from(storageDaily)
    .where(eq(storageDaily.workspaceId, workspaceId))
    .orderBy(desc(storageDaily.day))
    .limit(1);
  return row?.bytes ?? null;
}

/** Per workspace: the latest size, and last month's daily average, which is the figure to invoice. */
export async function storageByWorkspace(env: Env, now = Date.now()) {
  const d = new Date(now);
  const monthStart = utcDay(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const lastMonthStart = utcDay(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  const rows = await coreDb(env)
    .select({
      workspaceId: storageDaily.workspaceId,
      // SQLite takes a bare column from the row that holds the max().
      stored: storageDaily.bytes,
      day: sql<string>`max(${storageDaily.day})`,
      lastMonth: sql<number | null>`avg(CASE WHEN ${storageDaily.day} < ${monthStart} THEN ${storageDaily.bytes} END)`,
    })
    .from(storageDaily)
    .where(gte(storageDaily.day, lastMonthStart))
    .groupBy(storageDaily.workspaceId);
  return new Map(rows.map((r) => [r.workspaceId, { stored: r.stored, lastMonth: r.lastMonth }]));
}
