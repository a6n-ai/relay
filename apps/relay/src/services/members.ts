import { and, asc, desc, eq } from "drizzle-orm";
import { coreDb } from "../db/core/client";
import { address, sendingDomain } from "../db/core/schema";
import { createPersonalAddress, requireMailboxRoom } from "../core/addresses";
import { refreshWorkspaceLimits } from "./limits";
import { securityDb } from "../db/security/client";
import { account, app, invitation, member, organizationRole, session, team, teamMember, user, workspace } from "../db/security/schema";
import type { Env } from "../env";
import { inviteCap, invitesInWindow } from "../core/workspace-profile";
import { createAuth } from "../auth";
import { mailboxFree, suggestMailbox } from "../core/mailbox-name";
import { authError } from "../auth/errors";
import { parseRoles } from "../auth/session";
import { audit, type Principal, type Session } from "./principal";
import { type ErrorCode, RelayError } from "../shared/errors";
import { hiddenRole, isHiddenRole, isOrgRole, ROLE_LABEL } from "../shared/roles";
import { builtInStatements, canGrant, type Grants, type Statements } from "../shared/permissions";
import { loadGrants, mayChangeAccess, parseStatements, resolveGrants, roleNames } from "../auth/role-grants";
import { roleCall } from "./roles";
import { isSuspended } from "../shared/limits";

async function authCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    throw authError(err, "member");
  }
}

type InviteStatus = "pending" | "accepted" | "rejected" | "canceled" | "expired";

const INVITE_REFUSAL: Record<Exclude<InviteStatus, "pending">, ErrorCode> = {
  accepted: "invite accepted",
  rejected: "invite rejected",
  canceled: "invite canceled",
  expired: "invite expired",
};

// A status better-auth adds later reads as closed, so an invite is never accepted by accident.
const effectiveStatus = (i: { status: string; expiresAt: Date }): InviteStatus => {
  if (i.status === "pending") return i.expiresAt.getTime() < Date.now() ? "expired" : "pending";
  return Object.hasOwn(INVITE_REFUSAL, i.status) ? (i.status as InviteStatus) : "canceled";
};

export async function listPeople(env: Env, p: Principal) {
  const db = securityDb(env);
  const ws = p.workspaceId;
  const [rows, invites, teams, links] = await Promise.all([
    db
      .select({ id: member.id, userId: member.userId, role: member.role, email: user.email, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, ws))
      .orderBy(asc(member.createdAt)),
    db
      .select({ id: invitation.id, email: invitation.email, role: invitation.role, status: invitation.status, expiresAt: invitation.expiresAt })
      .from(invitation)
      .where(eq(invitation.organizationId, ws))
      .orderBy(desc(invitation.createdAt)),
    db.select({ id: team.id, name: team.name }).from(team).where(eq(team.organizationId, ws)).orderBy(asc(team.createdAt)),
    db
      .select({ teamId: teamMember.teamId, userId: teamMember.userId })
      .from(teamMember)
      .innerJoin(team, eq(team.id, teamMember.teamId))
      .where(eq(team.organizationId, ws)),
  ]);
  const memberByUser = new Map(rows.map((m) => [m.userId, m.id]));
  const hiddenRows = await db
    .select({ role: organizationRole.role, permission: organizationRole.permission })
    .from(organizationRole)
    .where(eq(organizationRole.organizationId, ws));
  const extrasOf = new Map(hiddenRows.filter((r) => isHiddenRole(r.role)).map((r) => [r.role, parseStatements(r.permission) ?? {}]));
  const label = (name: string) => (isOrgRole(name) ? ROLE_LABEL[name] : name);
  return {
    members: rows.map(({ role, ...m }) => {
      const visible = roleNames(role).filter((r) => !isHiddenRole(r));
      const main = visible[0] ?? "member";
      return {
        ...m,
        roles: parseRoles(role),
        role: main,
        // Every visible role is named, so a member holding two never looks like one; saving Edit access keeps only the chosen role.
        roleLabel: visible.map(label).join(", ") || label(main),
        extras: extrasOf.get(hiddenRole(m.id)) ?? {},
        // Same rule the server applies on save and remove: the actor must hold everything this member holds.
        canEdit: mayChangeAccess(p.grants ?? [], [], resolveGrants(role, hiddenRows)),
      };
    }),
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role ?? "member",
      status: effectiveStatus(i),
      expiresAt: i.expiresAt.getTime(),
    })),
    teams: teams.map((t) => ({
      ...t,
      memberIds: links
        .filter((l) => l.teamId === t.id)
        .map((l) => memberByUser.get(l.userId))
        .filter((id): id is string => id !== undefined),
    })),
  };
}

export type InviteInput =
  | { kind?: "plain"; email: string; role: string }
  | { kind: "mailbox"; name: string; recoveryEmail: string; mailbox: string; appId: string; role: string };

// The mailbox must sit on one of this workspace's verified domains, with an app of this workspace.
async function verifiedDomain(env: Env, workspaceId: string, domain: string): Promise<boolean> {
  const [dom] = await coreDb(env)
    .select({ id: sendingDomain.id })
    .from(sendingDomain)
    .where(and(eq(sendingDomain.domain, domain), eq(sendingDomain.workspaceId, workspaceId), eq(sendingDomain.status, "verified")));
  return !!dom;
}

export async function checkMailboxTarget(env: Env, workspaceId: string, mailbox: string, appId: string, opts: { allowArchived?: boolean } = {}): Promise<void> {
  const dom = await verifiedDomain(env, workspaceId, mailbox.split("@")[1]);
  const [owned] = await securityDb(env)
    .select({ id: app.id, archivedAt: app.archivedAt })
    .from(app)
    .where(and(eq(app.id, appId), eq(app.workspaceId, workspaceId)));
  if (!dom || !owned) throw new RelayError("invalid input");
  if (owned.archivedAt && !opts.allowArchived) throw new RelayError("app archived");
}

export async function inviteMember(env: Env, p: Principal, headers: Headers, input: InviteInput): Promise<{ id: string }> {
  if (input.role === "owner" && !p.roles?.includes("owner")) throw new RelayError("forbidden");
  await assertMayAssign(env, p, input.role);
  // beforeCreateInvitation refuses at the cap; the recount below catches concurrent requests that all passed it.
  const cap = await inviteCap(env, p.workspaceId);
  const mailbox = input.kind === "mailbox" ? input : null;
  const email = (input.kind === "mailbox" ? input.mailbox : input.email).trim().toLowerCase();
  if (mailbox) {
    await checkMailboxTarget(env, p.workspaceId, email, mailbox.appId);
    if (!(await mailboxFree(env, email))) throw new RelayError("mailbox taken");
    await requireMailboxRoom(env, p.workspaceId);
  }
  const auth = createAuth(env);
  const cancel = (invitationId: string) => authCall(() => auth.api.cancelInvitation({ headers, body: { invitationId } }));
  const { id } = await authCall(() => auth.api.createInvitation({
      headers,
      // Named, because a workspace made in this same request is not yet the active one in the caller's cookie.
      body: mailbox
        ? { organizationId: p.workspaceId, email, role: input.role, recoveryEmail: mailbox.recoveryEmail.trim().toLowerCase(), mailboxName: mailbox.name, appId: mailbox.appId }
        : { organizationId: p.workspaceId, email, role: input.role },
    }),
  );
  // Concurrent requests can all pass the count above. Recounting after the insert keeps live invites at or under the cap.
  if ((await invitesInWindow(env, p.workspaceId)) > cap) {
    await cancel(id);
    throw new RelayError("invite limit reached");
  }
  // Sign-up is disabled, so the invite is the only path that creates a row for a new email. Existing rows are left alone.
  try {
    await securityDb(env)
      .insert(user)
      .values({ name: mailbox?.name ?? email.split("@")[0], email, role: "user", emailVerified: false })
      .onConflictDoNothing({ target: user.email });
  } catch (err) {
    await cancel(id);
    throw err;
  }
  return { id };
}

// An expired invite is replaced, not revived: the old row is cancelled and a fresh one goes out with the same role, mailbox and app.
export async function reinviteMember(env: Env, p: Principal, headers: Headers, id: string): Promise<{ id: string }> {
  const [row] = await securityDb(env)
    .select({ email: invitation.email, role: invitation.role, status: invitation.status, expiresAt: invitation.expiresAt, recoveryEmail: invitation.recoveryEmail, mailboxName: invitation.mailboxName, appId: invitation.appId })
    .from(invitation)
    .where(and(eq(invitation.id, id), eq(invitation.organizationId, p.workspaceId)));
  if (!row) throw new RelayError("not found");
  if (effectiveStatus(row) !== "expired") throw new RelayError("invalid input");
  const role = row.role ?? "member";
  const input: InviteInput =
    row.recoveryEmail && row.mailboxName && row.appId
      ? { kind: "mailbox", name: row.mailboxName, recoveryEmail: row.recoveryEmail, mailbox: row.email, appId: row.appId, role }
      : { email: row.email, role };
  await cancelInvite(env, p, headers, id);
  return inviteMember(env, p, headers, input);
}

// Only the owner of a domain's workspace may ask which names are free on it; any other domain would let a caller probe arbitrary emails.
export async function suggestMailboxFor(env: Env, p: Principal, name: string, domain: string): Promise<string | null> {
  if (!(await verifiedDomain(env, p.workspaceId, domain))) throw new RelayError("invalid input");
  return suggestMailbox(env, name, domain);
}

export async function cancelInvite(env: Env, p: Principal, headers: Headers, id: string): Promise<void> {
  const [row] = await securityDb(env)
    .select({ id: invitation.id, email: invitation.email, recoveryEmail: invitation.recoveryEmail })
    .from(invitation)
    .where(and(eq(invitation.id, id), eq(invitation.organizationId, p.workspaceId)));
  if (!row) throw new RelayError("not found");
  await authCall(() => createAuth(env).api.cancelInvitation({ headers, body: { invitationId: id } }));
  if (!row.recoveryEmail) return;
  // A session signed in under a cancelled mailbox invite must not outlive it, or it could take the re-invite.
  const db = securityDb(env);
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, row.email));
  if (!u) return;
  const [m] = await db.select({ id: member.id }).from(member).where(eq(member.userId, u.id)).limit(1);
  const [c] = await db.select({ id: account.id }).from(account).where(and(eq(account.userId, u.id), eq(account.providerId, "credential"))).limit(1);
  if (!m && !c) await db.delete(session).where(eq(session.userId, u.id));
}

async function ownMember(env: Env, p: Principal, memberId: string) {
  const [row] = await securityDb(env)
    .select({ id: member.id, userId: member.userId, role: member.role })
    .from(member)
    .where(and(eq(member.id, memberId), eq(member.organizationId, p.workspaceId)));
  if (!row) throw new RelayError("not found");
  return { ...row, roles: parseRoles(row.role) };
}

// One main role (built-in or custom) plus this member's own extras, kept as the hidden role. Better Auth checks both on every call.
export async function setMemberAccess(
  env: Env,
  p: Principal,
  headers: Headers,
  input: { memberId: string; role: string; extras: Statements },
): Promise<void> {
  const target = await ownMember(env, p, input.memberId);
  const touchesOwner = input.role === "owner" || target.roles.includes("owner");
  if (touchesOwner && !p.roles?.includes("owner")) throw new RelayError("forbidden");
  await assertMayAssign(env, p, input.role, await loadGrants(env, p.workspaceId, target.role));
  if (!canGrant(p.grants ?? [], input.extras)) throw new RelayError("forbidden");
  const auth = createAuth(env);
  const hidden = hiddenRole(input.memberId);
  const had = await customRoleExists(env, p.workspaceId, hidden);
  const permission = input.extras as Record<string, string[]>;
  if (Object.keys(input.extras).length > 0) {
    if (had) await roleCall(() => auth.api.updateOrgRole({ headers, body: { roleName: hidden, data: { permission } } }));
    else await roleCall(() => auth.api.createOrgRole({ headers, body: { role: hidden, permission } }));
    await authCall(() => auth.api.updateMemberRole({ headers, body: { memberId: input.memberId, role: [input.role, hidden] } }));
  } else {
    await authCall(() => auth.api.updateMemberRole({ headers, body: { memberId: input.memberId, role: [input.role] } }));
    if (had) await roleCall(() => auth.api.deleteOrgRole({ headers, body: { roleName: hidden } }));
  }
  await audit(env, p, "member.access", input.memberId, { role: input.role, extras: input.extras });
}

// A custom role is assigned only by someone who holds all of it, so an admin cannot hand out a role an owner made.
async function assertMayAssign(env: Env, p: Principal, role: string, target: Grants = []): Promise<void> {
  if (isOrgRole(role)) {
    if (!mayChangeAccess(p.grants ?? [], [builtInStatements(role)], target)) throw new RelayError("forbidden");
    return;
  }
  const [row] = await securityDb(env)
    .select({ permission: organizationRole.permission })
    .from(organizationRole)
    .where(and(eq(organizationRole.organizationId, p.workspaceId), eq(organizationRole.role, role)));
  if (!row || isHiddenRole(role)) throw new RelayError("invalid input");
  if (!mayChangeAccess(p.grants ?? [], [JSON.parse(row.permission) as Statements], target)) throw new RelayError("forbidden");
}

async function customRoleExists(env: Env, workspaceId: string, name: string): Promise<boolean> {
  const [row] = await securityDb(env)
    .select({ id: organizationRole.id })
    .from(organizationRole)
    .where(and(eq(organizationRole.organizationId, workspaceId), eq(organizationRole.role, name)));
  return !!row;
}

// better-auth refuses removing the last owner; that refusal comes back as a 400.
export async function removeMember(env: Env, p: Principal, headers: Headers, memberId: string): Promise<void> {
  const target = await ownMember(env, p, memberId);
  if (target.roles.includes("owner") && !p.roles?.includes("owner")) throw new RelayError("forbidden");
  if (!mayChangeAccess(p.grants ?? [], [], await loadGrants(env, p.workspaceId, target.role))) throw new RelayError("forbidden");
  await authCall(() => createAuth(env).api.removeMember({ headers, body: { memberIdOrEmail: memberId } }));
  // The member row is gone, so their extras role is no longer in use; nothing else holds it.
  await securityDb(env)
    .delete(organizationRole)
    .where(and(eq(organizationRole.organizationId, p.workspaceId), eq(organizationRole.role, hiddenRole(memberId))));
}

export async function createTeam(env: Env, headers: Headers, name: string): Promise<{ id: string }> {
  const created = await authCall(() => createAuth(env).api.createTeam({ headers, body: { name } }));
  return { id: created.id };
}

async function ownTeam(env: Env, p: Principal, teamId: string): Promise<void> {
  const [row] = await securityDb(env)
    .select({ id: team.id })
    .from(team)
    .where(and(eq(team.id, teamId), eq(team.organizationId, p.workspaceId)));
  if (!row) throw new RelayError("not found");
}

export async function renameTeam(env: Env, p: Principal, headers: Headers, teamId: string, name: string): Promise<void> {
  await ownTeam(env, p, teamId);
  await authCall(() => createAuth(env).api.updateTeam({ headers, body: { teamId, data: { name } } }));
}

export async function deleteTeam(env: Env, p: Principal, headers: Headers, teamId: string): Promise<void> {
  await ownTeam(env, p, teamId);
  await authCall(() => createAuth(env).api.removeTeam({ headers, body: { teamId } }));
}

export async function setTeamMember(
  env: Env,
  p: Principal,
  headers: Headers,
  teamId: string,
  memberId: string,
  on: boolean,
): Promise<void> {
  await ownTeam(env, p, teamId);
  const target = await ownMember(env, p, memberId);
  const body = { teamId, userId: target.userId };
  await authCall(async () => {
    if (on) await createAuth(env).api.addTeamMember({ headers, body });
    else await createAuth(env).api.removeTeamMember({ headers, body });
  });
}

// Any signed-in user may look at an invite; the id is the secret, so the page shows only what the invite already says.
// A signed-in user for another email gets only the state, so the workspace name and invitee email never reach their page.
export async function getInvite(env: Env, { userId }: Session, id: string) {
  const [row] = await securityDb(env)
    .select({
      workspaceName: workspace.name,
      workspaceStatus: workspace.status,
      role: invitation.role,
      email: invitation.email,
      recoveryEmail: invitation.recoveryEmail,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
    })
    .from(invitation)
    .innerJoin(workspace, eq(workspace.id, invitation.organizationId))
    .where(eq(invitation.id, id));
  if (!row) return null;
  const [me] = await securityDb(env).select({ email: user.email }).from(user).where(eq(user.id, userId));
  if (me?.email !== row.email) return { state: "other-email" as const };
  if (isSuspended(row.workspaceStatus)) return { state: "suspended" as const };
  return {
    state: "invite" as const,
    workspaceName: row.workspaceName,
    role: row.role ?? "member",
    email: row.email,
    mailbox: row.recoveryEmail ? row.email : null,
    status: effectiveStatus(row),
  };
}

export async function acceptInvite(env: Env, { headers, userId, sessionCreatedAt }: Session, id: string): Promise<void> {
  const [row] = await securityDb(env)
    .select({
      email: invitation.email,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      workspaceId: invitation.organizationId,
      recoveryEmail: invitation.recoveryEmail,
      mailboxName: invitation.mailboxName,
      appId: invitation.appId,
      createdAt: invitation.createdAt,
    })
    .from(invitation)
    .where(eq(invitation.id, id));
  if (!row) throw new RelayError("not found");
  const [me] = await securityDb(env).select({ email: user.email }).from(user).where(eq(user.id, userId));
  if (me?.email !== row.email) throw new RelayError("this invite is for another email");
  const status = effectiveStatus(row);
  if (status !== "pending") throw new RelayError(INVITE_REFUSAL[status]);
  const accept = () => authCall(() => createAuth(env).api.acceptInvitation({ headers, body: { invitationId: id } }));
  if (!row.recoveryEmail) {
    await accept();
    return;
  }
  // A session older than the invite may belong to someone who signed in under an earlier, cancelled invite for this mailbox.
  if (sessionCreatedAt < row.createdAt) throw new RelayError("invite expired");
  // Archiving keeps team mailboxes working, so an invite sent before the archive still lands.
  await checkMailboxTarget(env, row.workspaceId, row.email, row.appId ?? "", { allowArchived: true });
  const name = row.mailboxName ?? row.email.split("@")[0];
  const addressId = await createPersonalAddress(env, { workspaceId: row.workspaceId, appId: row.appId!, email: row.email, ownerUserId: userId, displayName: name });
  try {
    await accept();
  } catch (err) {
    await coreDb(env).delete(address).where(eq(address.id, addressId));
    throw err;
  }
  await securityDb(env).update(user).set({ recoveryEmail: row.recoveryEmail, name }).where(eq(user.id, userId));
  await refreshWorkspaceLimits(env, row.workspaceId);
}
