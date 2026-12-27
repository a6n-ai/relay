import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { StoredTemplate } from "../core/whatsapp/templates";
import * as schema from "./client-schema";
import type { Db } from "./whatsapp";

const { waTemplate } = schema;

export function findTemplate(db: Pick<Db, "select">, accountId: string, t: { name: string; language: string }) {
  return db
    .select()
    .from(waTemplate)
    .where(and(eq(waTemplate.accountId, accountId), eq(waTemplate.name, t.name), eq(waTemplate.language, t.language)))
    .get();
}

export function listTemplates(db: Db, accountIds: string[]) {
  return db.select().from(waTemplate).where(inArray(waTemplate.accountId, accountIds)).orderBy(asc(waTemplate.name), asc(waTemplate.language)).all();
}

// startedAt is when Meta was asked: a slow answer never replaces a newer one.
export function replaceTemplates(db: Db, accountId: string, list: StoredTemplate[], startedAt: number): void {
  db.transaction((tx) => {
    const newer = tx.select({ id: waTemplate.id }).from(waTemplate).where(and(eq(waTemplate.accountId, accountId), gt(waTemplate.syncedAt, startedAt))).limit(1).get();
    if (newer) return;
    tx.delete(waTemplate).where(eq(waTemplate.accountId, accountId)).run();
    for (const t of list) saveTemplate(tx, accountId, t, startedAt);
  });
}

export function saveTemplate(db: Pick<Db, "insert">, accountId: string, t: StoredTemplate, now: number): void {
  const row = { ...t, accountId, syncedAt: now };
  db.insert(waTemplate).values(row).onConflictDoUpdate({ target: waTemplate.id, set: row }).run();
}

export function dropTemplate(db: Db, id: string): void {
  db.delete(waTemplate).where(eq(waTemplate.id, id)).run();
}
