import { and, count, eq, inArray, ne } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import * as schema from "./client-schema";

type Db = DrizzleSqliteDODatabase<typeof schema>;

export type AppHistory = { messages: number; campaigns: number; members: number };

// What stops an app from being deleted. A draft campaign is just work in progress, so only the rest counts.
// A failed inbound letter is mail the app received, so it counts with the messages.
export function appHistory(db: Db, appId: string): AppHistory {
  const n = (rows: { n: number }[]) => rows[0].n;
  const received = n(db.select({ n: count() }).from(schema.inboundFailure).where(eq(schema.inboundFailure.appId, appId)).all());
  return {
    messages: n(db.select({ n: count() }).from(schema.message).where(eq(schema.message.appId, appId)).all()) + received,
    campaigns: n(db.select({ n: count() }).from(schema.campaign).where(and(eq(schema.campaign.appId, appId), ne(schema.campaign.status, "draft"))).all()),
    members: n(db.select({ n: count() }).from(schema.contactListMember).where(eq(schema.contactListMember.appId, appId)).all()),
  };
}

// Call inside transactionSync, after appHistory came back empty. Order follows what points at what.
export function deleteAppData(db: Db, appId: string): void {
  const automations = db.select({ id: schema.automation.id }).from(schema.automation).where(eq(schema.automation.appId, appId)).all().map((r) => r.id);
  if (automations.length) db.delete(schema.automationRun).where(inArray(schema.automationRun.automationId, automations)).run();
  db.delete(schema.automation).where(eq(schema.automation.appId, appId)).run();
  db.delete(schema.webhookDelivery).where(eq(schema.webhookDelivery.appId, appId)).run();
  db.delete(schema.webhook).where(eq(schema.webhook.appId, appId)).run();
  db.delete(schema.campaign).where(eq(schema.campaign.appId, appId)).run();
  db.delete(schema.contactListMember).where(eq(schema.contactListMember.appId, appId)).run();
  db.delete(schema.contactList).where(eq(schema.contactList.appId, appId)).run();
  db.delete(schema.template).where(eq(schema.template.appId, appId)).run();
  db.delete(schema.audienceHook).where(eq(schema.audienceHook.appId, appId)).run();
}
