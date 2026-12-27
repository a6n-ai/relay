import { and, count, eq, inArray, or } from "drizzle-orm";
import { uniqueViolation } from "../auth/session";
import { describeError } from "../core/log";
import { decryptSecret, encryptSecret } from "../core/webhook-crypto";
import { coreDb } from "../db/core/client";
import { whatsappAccount, whatsappNumber } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { app, member, numberGrant, team } from "../db/security/schema";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { newId } from "../shared/ids";
import { allows } from "../shared/permissions";
import { granteesOf } from "./grantees";
import { accessView } from "./grants";
import { audit, type Principal } from "./principal";

type Account = Pick<typeof whatsappAccount.$inferSelect, "workspaceId" | "wabaId" | "tokenEnc">;

// Binds a stored token to its workspace and account, so a copied ciphertext does not open elsewhere.
export const tokenAad = (a: Pick<Account, "workspaceId" | "wabaId">) => `whatsapp:${a.workspaceId}:${a.wabaId}`;

export function tokenKey(env: Env): string {
  if (!env.WHATSAPP_TOKEN_KEY) throw new RelayError("whatsapp key not configured");
  return env.WHATSAPP_TOKEN_KEY;
}

export const openAccountToken = (env: Env, account: Account): Promise<string> =>
  decryptSecret(tokenKey(env), account.tokenEnc, tokenAad(account));

const codeAad = (workspaceId: string) => `whatsapp-code:${workspaceId}`;
export const sealLoginCode = (env: Env, workspaceId: string, code: string) => encryptSecret(tokenKey(env), code, codeAad(workspaceId));
export const openLoginCode = (env: Env, workspaceId: string, sealed: string) => decryptSecret(tokenKey(env), sealed, codeAad(workspaceId));

export async function whatsappNumberPhone(env: Env, numberId: string): Promise<string | null> {
  const [row] = await coreDb(env).select({ phone: whatsappNumber.phone }).from(whatsappNumber).where(eq(whatsappNumber.id, numberId));
  return row?.phone ?? null;
}

// Finds disabled numbers too: a customer's message is kept even when Relay may not answer from that number.
export async function findWhatsAppNumber(
  env: Env,
  phoneNumberId: string,
): Promise<{ workspaceId: string; accountId: string; numberId: string; appId: string } | undefined> {
  const { workspaceId, accountId, id: numberId, appId } = whatsappNumber;
  const [row] = await coreDb(env)
    .select({ workspaceId, accountId, numberId, appId })
    .from(whatsappNumber)
    .where(eq(whatsappNumber.phoneNumberId, phoneNumberId));
  return row;
}

// Null when the number was removed, disabled or disconnected.
export async function loadWhatsAppSender(env: Env, workspaceId: string, numberId: string): Promise<{ token: string; phoneNumberId: string } | null> {
  const [row] = await coreDb(env)
    .select({ phoneNumberId: whatsappNumber.phoneNumberId, account: whatsappAccount })
    .from(whatsappNumber)
    .innerJoin(whatsappAccount, eq(whatsappAccount.id, whatsappNumber.accountId))
    .where(
      and(
        eq(whatsappNumber.id, numberId),
        eq(whatsappNumber.workspaceId, workspaceId),
        eq(whatsappNumber.status, "active"),
        eq(whatsappAccount.status, "connected"),
      ),
    );
  return row ? { token: await openAccountToken(env, row.account), phoneNumberId: row.phoneNumberId } : null;
}

// Clients cannot connect a number yet, so only a platform admin adds one. A second number of an account replaces the stored token.
export async function addWhatsAppNumber(
  env: Env,
  p: Principal,
  input: { appId: string; wabaId: string; phoneNumberId: string; phone: string; accessToken: string },
): Promise<{ id: string }> {
  if (!p.platformAdmin) throw new RelayError("forbidden");
  const { appId, wabaId, phoneNumberId, phone } = input;
  const [owned] = await securityDb(env)
    .select({ id: app.id })
    .from(app)
    .where(and(eq(app.id, appId), eq(app.workspaceId, p.workspaceId)));
  if (!owned) throw new RelayError("not found");

  const db = coreDb(env);
  const [existing] = await db
    .select({ id: whatsappAccount.id, workspaceId: whatsappAccount.workspaceId })
    .from(whatsappAccount)
    .where(eq(whatsappAccount.wabaId, wabaId));
  if (existing && existing.workspaceId !== p.workspaceId) throw new RelayError("whatsapp number in use");

  const tokenEnc = await encryptSecret(tokenKey(env), input.accessToken, tokenAad({ workspaceId: p.workspaceId, wabaId }));
  const accountId = existing?.id ?? newId("waa");
  const id = newId("wan");
  const saveAccount = existing
    ? db.update(whatsappAccount).set({ tokenEnc, status: "connected", updatedAt: new Date() }).where(eq(whatsappAccount.id, accountId))
    : db.insert(whatsappAccount).values({ id: accountId, workspaceId: p.workspaceId, wabaId, tokenEnc });
  try {
    // One batch, so a refused number leaves the account and its token as they were.
    await db.batch([saveAccount, db.insert(whatsappNumber).values({ id, accountId, workspaceId: p.workspaceId, appId, phoneNumberId, phone })]);
  } catch (err) {
    if (uniqueViolation(err, "whatsapp_number.phone_number_id") || uniqueViolation(err, "whatsapp_account.waba_id")) {
      throw new RelayError("whatsapp number in use");
    }
    throw err;
  }
  await audit(env, p, "whatsapp_number.add", id, { appId, wabaId, phoneNumberId });
  try {
    await env.WHATSAPP_EVENTS.send({ kind: "templates", wabaId });
  } catch (err) {
    // The daily job reads them later.
    console.error("whatsapp: template sync not queued", describeError(err));
  }
  return { id };
}

export function requireManage(p: Principal): void {
  if (!allows(p.grants ?? [], { whatsapp: ["manage"] })) throw new RelayError("forbidden");
}

const numberColumns = {
  id: whatsappNumber.id,
  phone: whatsappNumber.phone,
  appId: whatsappNumber.appId,
  status: whatsappNumber.status,
  account: whatsappAccount.status,
  accountId: whatsappAccount.id,
  accountName: whatsappAccount.name,
};
type NumberRow = { id: string; phone: string; appId: string; status: "active" | "disabled"; account: "connected" | "disconnected"; accountId: string; accountName: string };

const numberView = (row: NumberRow, apps: { id: string; name: string }[]) => ({
  id: row.id,
  phone: row.phone,
  accountId: row.accountId,
  accountName: row.accountName,
  appName: apps.find((a) => a.id === row.appId)?.name ?? "",
  // The same two checks sending makes.
  status: row.status === "disabled" ? ("disabled" as const) : row.account === "connected" ? ("active" as const) : ("disconnected" as const),
});

const workspaceApps = (env: Env, p: Principal) =>
  securityDb(env).select({ id: app.id, name: app.name }).from(app).where(eq(app.workspaceId, p.workspaceId));

export async function listWhatsAppNumbers(env: Env, p: Principal) {
  requireManage(p);
  const [rows, apps, grants] = await Promise.all([
    coreDb(env)
      .select(numberColumns)
      .from(whatsappNumber)
      .innerJoin(whatsappAccount, eq(whatsappAccount.id, whatsappNumber.accountId))
      .where(eq(whatsappNumber.workspaceId, p.workspaceId))
      .orderBy(whatsappNumber.createdAt, whatsappNumber.id),
    workspaceApps(env, p),
    securityDb(env)
      .select({ numberId: numberGrant.numberId, shared: count() })
      .from(numberGrant)
      .where(eq(numberGrant.workspaceId, p.workspaceId))
      .groupBy(numberGrant.numberId),
  ]);
  const shared = new Map(grants.map((g) => [g.numberId, g.shared]));
  return rows.map((row) => ({ ...numberView(row, apps), shared: shared.get(row.id) ?? 0 }));
}

export async function getNumberAccess(env: Env, p: Principal, numberId: string) {
  requireManage(p);
  const [[row], apps, grants] = await Promise.all([
    coreDb(env)
      .select(numberColumns)
      .from(whatsappNumber)
      .innerJoin(whatsappAccount, eq(whatsappAccount.id, whatsappNumber.accountId))
      .where(and(eq(whatsappNumber.id, numberId), eq(whatsappNumber.workspaceId, p.workspaceId))),
    workspaceApps(env, p),
    securityDb(env)
      .select({ id: numberGrant.id, memberId: numberGrant.memberId, teamId: numberGrant.teamId })
      .from(numberGrant)
      .where(and(eq(numberGrant.numberId, numberId), eq(numberGrant.workspaceId, p.workspaceId))),
  ]);
  if (!row) throw new RelayError("not found");
  // Owners and admins already see every number; the billing role never sees one.
  return { number: numberView(row, apps), access: await accessView(env, p.workspaceId, grants, ["owner", "admin", "billing"]) };
}

export async function addNumberGrant(
  env: Env,
  p: Principal,
  input: { numberId: string; memberId?: string; teamId?: string },
): Promise<{ id: string }> {
  requireManage(p);
  const { numberId, memberId, teamId } = input;
  if (Boolean(memberId) === Boolean(teamId)) throw new RelayError("invalid input");
  const [owned] = await coreDb(env)
    .select({ id: whatsappNumber.id })
    .from(whatsappNumber)
    .where(and(eq(whatsappNumber.id, numberId), eq(whatsappNumber.workspaceId, p.workspaceId)));
  const db = securityDb(env);
  const [grantee] = memberId
    ? await db.select({ id: member.id }).from(member).where(and(eq(member.id, memberId), eq(member.organizationId, p.workspaceId)))
    : await db.select({ id: team.id }).from(team).where(and(eq(team.id, teamId ?? ""), eq(team.organizationId, p.workspaceId)));
  if (!owned || !grantee) throw new RelayError("not found");
  try {
    const [row] = await db
      .insert(numberGrant)
      .values({ workspaceId: p.workspaceId, numberId, memberId: memberId ?? null, teamId: teamId ?? null })
      .returning({ id: numberGrant.id });
    await audit(env, p, "number_grant.add", numberId, memberId ? { grantId: row.id, memberId } : { grantId: row.id, teamId });
    return row;
  } catch (err) {
    if (
      uniqueViolation(err, "number_grant.number_id, number_grant.member_id") ||
      uniqueViolation(err, "number_grant.number_id, number_grant.team_id")
    ) {
      throw new RelayError("already has access");
    }
    throw err;
  }
}

export async function removeNumberGrant(env: Env, p: Principal, grantId: string): Promise<void> {
  requireManage(p);
  const [row] = await securityDb(env)
    .delete(numberGrant)
    .where(and(eq(numberGrant.id, grantId), eq(numberGrant.workspaceId, p.workspaceId)))
    .returning({ numberId: numberGrant.numberId, memberId: numberGrant.memberId, teamId: numberGrant.teamId });
  if (!row) throw new RelayError("not found");
  await audit(env, p, "number_grant.remove", row.numberId, row.memberId ? { grantId, memberId: row.memberId } : { grantId, teamId: row.teamId });
}

// The numbers whose conversations this person may see.
export async function whatsappAccess(env: Env, p: Principal): Promise<"all" | string[]> {
  const grants = p.grants ?? [];
  if (allows(grants, { whatsapp: ["manage"] })) return "all";
  if (!allows(grants, { whatsapp: ["read"] })) return [];
  const { memberId, teamIds } = await granteesOf(env, p);
  // Without a grantee, the workspace filter alone would match every grant in it.
  if (!memberId && teamIds.length === 0) return [];
  const rows = await securityDb(env)
    .select({ numberId: numberGrant.numberId })
    .from(numberGrant)
    .where(
      and(
        eq(numberGrant.workspaceId, p.workspaceId),
        or(memberId ? eq(numberGrant.memberId, memberId) : undefined, teamIds.length > 0 ? inArray(numberGrant.teamId, teamIds) : undefined),
      ),
    );
  return [...new Set(rows.map((r) => r.numberId))];
}
