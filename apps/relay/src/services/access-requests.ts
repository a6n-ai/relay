import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { createAuth } from "../auth";
import { writeAudit } from "../auth/audit";
import { pickMailer } from "../auth/mailers";
import { coreDb } from "../db/core/client";
import { accessRequest, type AccessStatus } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { user } from "../db/security/schema";
import { normalizeEmail } from "../core/mask-emails";
import type { Env } from "../env";
import { COUNTRIES, isCountry } from "../shared/countries";
import { RelayError } from "../shared/errors";
import { emailSchema } from "../shared/schemas";

export const accessRequestInput = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  company: z.string().trim().min(1).max(120),
  country: z.enum(COUNTRIES),
  useCase: z.string().trim().min(1).max(1000),
});
export type AccessInput = { name: string; email: string; company: string; country: string; useCase: string };

// Per hour. The global cap is a backstop; the per-address one stops a single source filling the queue with made-up emails.
const HOURLY_CAP = 100;
const PER_SOURCE_CAP = 3;
const HOUR_MS = 3_600_000;

// Control characters out: the summary goes to the owner by email and the table shows it as written.
const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

// An IPv6 user holds a whole /64, so the cap is per /64; an IPv4-mapped address counts as its IPv4.
export function sourceKey(ip: string): string {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1]!;
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back] : front;
  return groups.slice(0, 4).map((g) => g.padStart(4, "0")).join(":");
}

async function sourceHash(env: Env, ip: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.BETTER_AUTH_SECRET}:access:${sourceKey(ip)}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Asking again with an email already on file answers the same as a first ask, so the form never reveals who has asked.
export async function submitAccessRequest(env: Env, input: AccessInput, source: string | null = null, now = Date.now()): Promise<void> {
  const email = normalizeEmail(input.email);
  if (!isCountry(input.country)) throw new RelayError("invalid country");
  const db = coreDb(env);
  const since = new Date(now - HOUR_MS);
  const ipHash = source ? await sourceHash(env, source) : null;
  const [recent] = await db.select({ n: sql<number>`count(*)` }).from(accessRequest).where(gte(accessRequest.createdAt, since));
  if ((recent?.n ?? 0) >= HOURLY_CAP) throw new RelayError("access_busy");
  if (ipHash) {
    const [mine] = await db.select({ n: sql<number>`count(*)` }).from(accessRequest).where(and(eq(accessRequest.ipHash, ipHash), gte(accessRequest.createdAt, since)));
    if ((mine?.n ?? 0) >= PER_SOURCE_CAP) throw new RelayError("access_busy");
  }
  const name = clean(input.name);
  const company = clean(input.company);
  const inserted = await db
    .insert(accessRequest)
    .values({ name, email, company, country: input.country, useCase: clean(input.useCase), ipHash })
    .onConflictDoNothing()
    .returning({ id: accessRequest.id });
  if (inserted.length === 0 || !env.ACCESS_NOTIFY_EMAIL) return;
  const summary = `${name} (${email}) from ${company}, ${input.country}, asked for Relay access. Review it in Admin > Access requests.`;
  await pickMailer(env.OTP_MAILER, env).send(env.ACCESS_NOTIFY_EMAIL, summary, "access-requested").catch(() => {
    console.error("access request notice failed");
  });
}

export async function listAccessRequests(env: Env) {
  return coreDb(env).select().from(accessRequest).orderBy(desc(accessRequest.createdAt));
}

type PlatformAdmin = { userId: string };

// Approved is final: the account it made may already be in use. A declined request can still be approved later.
// The status is claimed first and put back if making the account fails, so two admins cannot both approve.
export async function decideAccessRequest(env: Env, admin: PlatformAdmin, id: string, decision: Exclude<AccessStatus, "pending">): Promise<void> {
  const db = coreDb(env);
  const [row] = await db.select().from(accessRequest).where(eq(accessRequest.id, id));
  if (!row) throw new RelayError("not found");
  if (row.status === decision) return;
  if (row.status === "approved") throw new RelayError("access_decided");
  const claimed = await db
    .update(accessRequest)
    .set({ status: decision, decidedBy: admin.userId, decidedAt: new Date() })
    .where(and(eq(accessRequest.id, id), eq(accessRequest.status, row.status)))
    .returning({ id: accessRequest.id });
  if (claimed.length === 0) return;
  if (decision === "approved") {
    try {
      const [existing] = await securityDb(env).select({ id: user.id }).from(user).where(eq(user.email, row.email));
      if (!existing) await createAuth(env).api.createUser({ body: { email: row.email, name: row.name, role: "user" } });
      await pickMailer(env.OTP_MAILER, env).send(row.email, `${env.BETTER_AUTH_URL}/sign-in`, "access-approved");
    } catch (err) {
      await db.update(accessRequest).set({ status: row.status, decidedBy: row.decidedBy, decidedAt: row.decidedAt }).where(and(eq(accessRequest.id, id), eq(accessRequest.status, decision), eq(accessRequest.decidedBy, admin.userId)));
      throw err;
    }
  }
  await writeAudit(env, { action: `access.${decision}`, actorUserId: admin.userId, target: row.email });
}
