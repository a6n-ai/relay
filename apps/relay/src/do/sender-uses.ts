import { and, asc, eq, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import * as schema from "./client-schema";

type Db = DrizzleSqliteDODatabase<typeof schema>;

export function senderUses(db: Db, appId: string, email: string): { campaigns: string[]; automations: string[] } {
  const wanted = email.trim().toLowerCase();
  const campaigns = db
    .select({ name: schema.campaign.name })
    .from(schema.campaign)
    .where(and(eq(schema.campaign.appId, appId), sql`lower(${schema.campaign.fromEmail}) = ${wanted}`))
    .orderBy(asc(schema.campaign.createdAt))
    .all()
    .map((r) => r.name);
  const automations = db
    .select({ name: schema.automation.name })
    .from(schema.automation)
    .where(and(eq(schema.automation.appId, appId), sql`lower(${schema.automation.fromEmail}) = ${wanted}`))
    .orderBy(asc(schema.automation.createdAt))
    .all()
    .map((r) => r.name);
  return { campaigns, automations };
}
