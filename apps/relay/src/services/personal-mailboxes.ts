import { and, desc, eq } from "drizzle-orm";
import { createPersonalAddress, deleteAddress, updateAddress } from "../core/addresses";
import { closeMailboxes } from "../auth/hooks/org";
import { mailboxFree } from "../core/mailbox-name";
import { maskEmails } from "../core/mask-emails";
import { getWorkspaceProfile } from "../core/workspace-profile";
import { coreDb } from "../db/core/client";
import { address } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { member, user } from "../db/security/schema";
import type { Env } from "../env";
import { allows } from "../shared/permissions";
import { RelayError } from "../shared/errors";
import { audit, type Principal } from "./principal";
import { refreshWorkspaceLimits } from "./limits";
import { checkMailboxTarget } from "./members";

const MANAGE = { mailbox: ["manage"] } as const;

function requireManage(p: Principal) {
  if (!allows(p.grants ?? [], MANAGE)) throw new RelayError("forbidden");
}

async function personalRow(env: Env, p: Principal, id: string) {
  const [row] = await coreDb(env)
    .select({ id: address.id, email: address.email, ownerUserId: address.ownerUserId })
    .from(address)
    .where(and(eq(address.id, id), eq(address.workspaceId, p.workspaceId), eq(address.kind, "personal")));
  if (!row?.ownerUserId) throw new RelayError("not found");
  return { ...row, ownerUserId: row.ownerUserId };
}

export async function listPersonalMailboxes(env: Env, p: Principal) {
  requireManage(p);
  const rows = await coreDb(env)
    .select()
    .from(address)
    .where(and(eq(address.workspaceId, p.workspaceId), eq(address.kind, "personal")))
    .orderBy(desc(address.createdAt));
  const owners = await securityDb(env)
    .select({ id: user.id, name: user.name, recoveryEmail: user.recoveryEmail })
    .from(user)
    .innerJoin(member, eq(member.userId, user.id))
    .where(eq(member.organizationId, p.workspaceId));
  const byId = new Map(owners.map((o) => [o.id, o]));
  const canRead = (await getWorkspaceProfile(env, p.workspaceId)).adminsReadPersonal;
  return rows.map((a) => {
    const owner = a.ownerUserId ? byId.get(a.ownerUserId) : undefined;
    return {
      id: a.id,
      appId: a.appId,
      ownerUserId: a.ownerUserId,
      email: a.email,
      displayName: a.displayName ?? owner?.name ?? "",
      ownerName: owner?.name ?? "Former member",
      recoveryEmail: owner?.recoveryEmail ? maskEmails(owner.recoveryEmail) : null,
      closed: a.closedAt !== null,
      createdAt: a.createdAt.getTime(),
      canRead: canRead || a.ownerUserId === p.userId,
      removable: canRead,
    };
  });
}

// For someone who joined without one. They keep signing in with the email they already use.
export async function giveMailbox(env: Env, p: Principal, input: { memberId: string; email: string; appId: string }): Promise<{ id: string }> {
  requireManage(p);
  const [owner] = await securityDb(env)
    .select({ userId: user.id, name: user.name })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.id, input.memberId), eq(member.organizationId, p.workspaceId)));
  if (!owner) throw new RelayError("not found");
  const email = input.email.trim().toLowerCase();
  await checkMailboxTarget(env, p.workspaceId, email, input.appId);
  if (!(await mailboxFree(env, email))) throw new RelayError("mailbox taken");
  const id = await createPersonalAddress(env, { workspaceId: p.workspaceId, appId: input.appId, email, ownerUserId: owner.userId, displayName: owner.name });
  await refreshWorkspaceLimits(env, p.workspaceId);
  await audit(env, p, "mailbox.create", id);
  return { id };
}

export async function closePersonalMailbox(env: Env, p: Principal, id: string): Promise<void> {
  requireManage(p);
  const row = await personalRow(env, p, id);
  await closeMailboxes(env, p.workspaceId, row.ownerUserId);
  await audit(env, p, "mailbox.close", id);
}

export async function reopenPersonalMailbox(env: Env, p: Principal, id: string): Promise<void> {
  requireManage(p);
  const row = await personalRow(env, p, id);
  const [m] = await securityDb(env)
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, p.workspaceId), eq(member.userId, row.ownerUserId)));
  if (!m) throw new RelayError("invalid input");
  await coreDb(env).update(address).set({ canSend: true, closedAt: null, updatedAt: new Date() }).where(eq(address.id, id));
  await refreshWorkspaceLimits(env, p.workspaceId);
  await audit(env, p, "mailbox.reopen", id);
}

export async function renamePersonalMailbox(env: Env, p: Principal, id: string, displayName: string): Promise<void> {
  requireManage(p);
  await personalRow(env, p, id);
  await updateAddress(env, p.workspaceId, id, { displayName });
  await audit(env, p, "mailbox.update", id);
}

// The owner stays a member; only the mailbox goes. Close it instead to keep it and stop it receiving.
export async function removePersonalMailbox(env: Env, p: Principal, id: string): Promise<void> {
  requireManage(p);
  await personalRow(env, p, id);
  // Who may read a member's mail is a list of the personal rows themselves, so deleting one would open its old mail to admins when the workspace keeps it private.
  if (!(await getWorkspaceProfile(env, p.workspaceId)).adminsReadPersonal) throw new RelayError("personal mailbox", undefined, "This workspace keeps personal mailboxes private, so one cannot be removed. Close it instead.");
  await deleteAddress(env, p.workspaceId, id);
  await refreshWorkspaceLimits(env, p.workspaceId);
  await audit(env, p, "mailbox.remove", id);
}
