import { and, desc, eq, gte, sql } from "drizzle-orm";
import { createAuth } from "../auth";
import { writeAudit } from "../auth/audit";
import { pickMailer } from "../auth/mailers";
import { coreDb } from "../db/core/client";
import { accessRequest, type AccessStatus } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { user } from "../db/security/schema";
import { normalizeEmail } from "../core/mask-emails";
import type { Env } from "../env";
import { isCountry } from "../shared/countries";
import { RelayError } from "../shared/errors";

export type AccessInput = { name: string; email: string; company: string; country: string; useCase: string };

// Per hour, across everyone: the form has no sign-in, so this caps a flood. Real beta demand is far below it.
const HOURLY_CAP = 40;
const HOUR_MS = 3_600_000;

// Asking again with an email already on file answers the same as a first ask, so the form never reveals who has asked.
export async function submitAccessRequest(env: Env, input: AccessInput, now = Date.now()): Promise<void> {
  const email = normalizeEmail(input.email);
  if (!isCountry(input.country)) throw new RelayError("invalid country");
  const db = coreDb(env);
  const [recent] = await db.select({ n: sql<number>`count(*)` }).from(accessRequest).where(gte(accessRequest.createdAt, new Date(now - HOUR_MS)));
  if ((recent?.n ?? 0) >= HOURLY_CAP) throw new RelayError("access_busy");
  const inserted = await db
    .insert(accessRequest)
    .values({ name: input.name.trim(), email, company: input.company.trim(), country: input.country, useCase: input.useCase.trim() })
    .onConflictDoNothing()
    .returning({ id: accessRequest.id });
  if (inserted.length === 0 || !env.ACCESS_NOTIFY_EMAIL) return;
  const summary = `${input.name.trim()} (${email}) from ${input.company.trim()}, ${input.country}, asked for Relay access. Review it in Admin > Access requests.`;
  await pickMailer(env.OTP_MAILER, env).send(env.ACCESS_NOTIFY_EMAIL, summary, "access-requested").catch(() => {
    console.error("access request notice failed");
  });
}

export async function listAccessRequests(env: Env) {
  return coreDb(env).select().from(accessRequest).orderBy(desc(accessRequest.createdAt));
}

type PlatformAdmin = { userId: string };

// Approving makes the sign-in account, so the person can use the sign-in code at once; the workspace they then create is a self-serve one.
export async function decideAccessRequest(env: Env, admin: PlatformAdmin, id: string, decision: Exclude<AccessStatus, "pending">): Promise<void> {
  const db = coreDb(env);
  const [row] = await db.select().from(accessRequest).where(eq(accessRequest.id, id));
  if (!row) throw new RelayError("not found");
  if (row.status === decision) return;
  if (decision === "approved") {
    const [existing] = await securityDb(env).select({ id: user.id }).from(user).where(eq(user.email, row.email));
    if (!existing) await createAuth(env).api.createUser({ body: { email: row.email, name: row.name, role: "user" } });
    await pickMailer(env.OTP_MAILER, env).send(row.email, `${env.BETTER_AUTH_URL}/sign-in`, "access-approved");
  }
  await db
    .update(accessRequest)
    .set({ status: decision, decidedBy: admin.userId, decidedAt: new Date() })
    .where(and(eq(accessRequest.id, id), eq(accessRequest.status, row.status)));
  await writeAudit(env, { action: `access.${decision}`, actorUserId: admin.userId, target: row.email });
}
