import { eq } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { app } from "../db/security/schema";
import { maskEmails } from "../core/mask-emails";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { audit, type Principal } from "./principal";
import { type Stream, type SuppressionReason } from "../shared/mail";

export async function listSuppressions(env: Env, p: Principal, q: { prefix?: string; cursor?: string }) {
  const { rows, nextCursor } = await clientFor(env, p.workspaceId).listSuppressions(p.workspaceId, q);
  return { rows, nextCursor };
}

// The app a key is held to when lifting a block, or null. With one app there is nobody else's block to protect, so old unowned rows stay liftable.
export async function liftScope(env: Env, p: Principal): Promise<string | null> {
  if (!p.keyId) return null;
  const apps = await securityDb(env).select({ id: app.id }).from(app).where(eq(app.workspaceId, p.workspaceId)).limit(2);
  return apps.length > 1 ? p.appId : null;
}

export async function addSuppression(env: Env, p: Principal, input: { email: string; stream?: Stream }): Promise<void> {
  // "admin" marks it as the team's block, which the person cannot lift from an app that asks who set it.
  await clientFor(env, p.workspaceId).addSuppression(p.workspaceId, input.email, "manual", input.stream, "admin", p.keyId ? (p.appId ?? undefined) : undefined);
  await audit(env, p, "suppression.add", maskEmails(input.email.trim().toLowerCase()), { stream: input.stream ?? null });
}

export async function removeSuppression(env: Env, p: Principal, email: string, reason: SuppressionReason): Promise<void> {
  await clientFor(env, p.workspaceId).removeSuppression(p.workspaceId, email, reason, await liftScope(env, p));
  await audit(env, p, "suppression.remove", maskEmails(email.trim().toLowerCase()), { reason });
}
