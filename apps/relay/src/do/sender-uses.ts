import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import * as schema from "./client-schema";

type Db = DrizzleSqliteDODatabase<typeof schema>;

// Sent and cancelled campaigns are history: they cannot be edited or deleted, so they must not pin an address to its app.
const LIVE_CAMPAIGN = ["draft", "scheduled", "sending", "paused"];

export function senderUses(db: Db, appId: string, email: string): { campaigns: string[]; automations: string[] } {
  const wanted = email.trim().toLowerCase();
  const campaigns = db
    .select({ name: schema.campaign.name })
    .from(schema.campaign)
    .where(and(eq(schema.campaign.appId, appId), inArray(schema.campaign.status, LIVE_CAMPAIGN), sql`lower(${schema.campaign.fromEmail}) = ${wanted}`))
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
