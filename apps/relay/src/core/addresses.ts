import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { coreDb } from "../db/core/client";
import { address } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { addressGrant, app, member, team } from "../db/security/schema";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { DAY_MS, MAILBOXES_MAX } from "../shared/limits";

// Send-only addresses hold no mail, so they do not count. Closed mailboxes do: they keep their mail and can reopen.
export async function requireMailboxRoom(env: Env, workspaceId: string): Promise<void> {
  const used = await coreDb(env).$count(address, and(eq(address.workspaceId, workspaceId), ne(address.kind, "sender")));
  if (used >= MAILBOXES_MAX) throw new RelayError("mailbox limit reached");
}

// relay-core and relay-security cannot foreign-key each other, so these checks are the only guard on those ids.
export async function createAddress(
  env: Env,
  input: { workspaceId: string; appId: string; email: string; kind: "inbox" | "sender" | "both"; displayName?: string; replyTo?: string | null; canSend?: boolean },
): Promise<{ id: string }> {
  const [owner] = await securityDb(env)
    .select({ id: app.id })
    .from(app)
    .where(and(eq(app.id, input.appId), eq(app.workspaceId, input.workspaceId)));
  if (!owner) throw new RelayError("app does not belong to workspace");
  if (input.kind !== "sender") await requireMailboxRoom(env, input.workspaceId);
  const [row] = await coreDb(env)
    .insert(address)
    .values({ ...input, email: input.email.trim().toLowerCase() })
    .returning({ id: address.id });
  return row;
}

// A taken email or a second personal mailbox for one owner both read as a taken mailbox. D1 may wrap the error, so the cause chain is walked.
export async function createPersonalAddress(
  env: Env,
  input: { workspaceId: string; appId: string; email: string; ownerUserId: string; displayName: string },
): Promise<string> {
  await requireMailboxRoom(env, input.workspaceId);
  try {
    const [row] = await coreDb(env)
      .insert(address)
      .values({ ...input, email: input.email.trim().toLowerCase(), kind: "personal", canSend: true })
      .returning({ id: address.id });
    return row.id;
  } catch (err) {
    for (let e: unknown = err; e instanceof Error; e = e.cause) if (e.message.includes("UNIQUE constraint failed")) throw new RelayError("mailbox taken");
    throw err;
  }
}

export async function createAddressGrant(
  env: Env,
  input: { workspaceId: string; addressId: string; memberId?: string; teamId?: string },
): Promise<string> {
  if (Boolean(input.memberId) === Boolean(input.teamId)) throw new RelayError("exactly one grantee required");
  const [target] = await coreDb(env)
    .select({ workspaceId: address.workspaceId, kind: address.kind })
    .from(address)
    .where(eq(address.id, input.addressId));
  if (target?.workspaceId !== input.workspaceId) throw new RelayError("address does not belong to workspace");
  if (target.kind === "personal") throw new RelayError("personal mailbox");
  const [grantee] = input.memberId
    ? await securityDb(env).select({ workspaceId: member.organizationId }).from(member).where(eq(member.id, input.memberId))
    : await securityDb(env).select({ workspaceId: team.organizationId }).from(team).where(eq(team.id, input.teamId ?? ""));
  if (grantee?.workspaceId !== input.workspaceId) throw new RelayError("grantee does not belong to workspace");
  const [row] = await securityDb(env)
    .insert(addressGrant)
    .values({ workspaceId: input.workspaceId, addressId: input.addressId, memberId: input.memberId ?? null, teamId: input.teamId ?? null })
    .returning({ id: addressGrant.id });
  return row.id;
}

export async function updateAddress(
  env: Env,
  workspaceId: string,
  id: string,
  patch: { displayName?: string | null; replyTo?: string | null; canSend?: boolean },
): Promise<boolean> {
  const rows = await coreDb(env)
    .update(address)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(address.id, id), eq(address.workspaceId, workspaceId)))
    .returning({ id: address.id });
  return rows.length > 0;
}

// App defaults name addresses by id with no foreign key, so a deleted address must be unset by hand.
export async function clearDefaultSenders(env: Env, workspaceId: string, addressIds: string[]): Promise<void> {
  if (!addressIds.length) return;
  const db = securityDb(env);
  await db
    .update(app)
    .set({ defaultTransactionalAddressId: null, updatedAt: new Date() })
    .where(and(eq(app.workspaceId, workspaceId), inArray(app.defaultTransactionalAddressId, addressIds)));
  await db
    .update(app)
    .set({ defaultMarketingAddressId: null, updatedAt: new Date() })
    .where(and(eq(app.workspaceId, workspaceId), inArray(app.defaultMarketingAddressId, addressIds)));
}

export type MoveResult = "moved" | "not_found" | "personal" | "same_app" | "bad_app";

export async function moveAddress(env: Env, workspaceId: string, id: string, toAppId: string): Promise<MoveResult> {
  const [row] = await coreDb(env)
    .select({ kind: address.kind, appId: address.appId })
    .from(address)
    .where(and(eq(address.id, id), eq(address.workspaceId, workspaceId)));
  if (!row) return "not_found";
  if (row.kind === "personal") return "personal";
  if (row.appId === toAppId) return "same_app";
  const [target] = await securityDb(env)
    .select({ id: app.id })
    .from(app)
    .where(and(eq(app.id, toAppId), eq(app.workspaceId, workspaceId), isNull(app.archivedAt)));
  if (!target) return "bad_app";
  await coreDb(env).update(address).set({ appId: toAppId, updatedAt: new Date() }).where(eq(address.id, id));
  await clearDefaultSenders(env, workspaceId, [id]);
  return "moved";
}

// Grants live in relay-security, so they go first: a failure leaves an address without grants, never a grant to a missing address.
export async function deleteAddress(env: Env, workspaceId: string, id: string): Promise<boolean> {
  const [owned] = await coreDb(env)
    .select({ id: address.id })
    .from(address)
    .where(and(eq(address.id, id), eq(address.workspaceId, workspaceId)));
  if (!owned) return false;
  await securityDb(env).delete(addressGrant).where(and(eq(addressGrant.addressId, id), eq(addressGrant.workspaceId, workspaceId)));
  await clearDefaultSenders(env, workspaceId, [id]);
  await coreDb(env).delete(address).where(eq(address.id, id));
  return true;
}

export const INBOUND_GRACE_MS = 7 * DAY_MS;

export async function inboxForRecipient(
  env: Env,
  email: string,
): Promise<{ addressId: string; workspaceId: string; appId: string; kind: string } | null> {
  const [row] = await coreDb(env)
    .select({ addressId: address.id, workspaceId: address.workspaceId, appId: address.appId, kind: address.kind })
    .from(address)
    .where(and(eq(address.email, email.trim().toLowerCase()), inArray(address.kind, ["inbox", "both", "personal"]), isNull(address.closedAt)));
  if (!row) return null;
  // Personal mailboxes belong to a member, not an app, so archiving an app never reaches them.
  if (row.kind === "personal") return row;
  const [owner] = await securityDb(env).select({ archivedAt: app.archivedAt }).from(app).where(eq(app.id, row.appId));
  return owner?.archivedAt ? null : row;
}
