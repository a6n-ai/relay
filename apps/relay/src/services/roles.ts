import { isAPIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { createAuth } from "../auth";
import { authError } from "../auth/errors";
import { parseStatements, roleNames } from "../auth/role-grants";
import { securityDb } from "../db/security/client";
import { invitation, member, organizationRole } from "../db/security/schema";
import type { Env } from "../env";
import { builtInStatements, canGrant, type Statements } from "../shared/permissions";
import { RelayError } from "../shared/errors";
import { isHiddenRole, ORG_ROLES } from "../shared/roles";
import { audit, type Principal } from "./principal";

export const CUSTOM_ROLE_CAP = 100;

export type RoleView = { id: string | null; name: string; builtIn: boolean; statements: Statements; members: number };

// Better Auth's own codes become Relay's, so the screen shows a sentence and not its message.
export async function roleCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    const code = isAPIError(err) ? (err.body as { code?: string } | undefined)?.code : undefined;
    if (code === "ROLE_IS_ASSIGNED_TO_MEMBERS") throw new RelayError("role in use");
    if (code === "ROLE_NAME_IS_ALREADY_TAKEN") throw new RelayError("role name taken");
    if (code === "TOO_MANY_ROLES") throw new RelayError("role limit reached");
    throw authError(err, "member");
  }
}

const parse = (json: string): Statements => parseStatements(json) ?? {};

export async function listRoles(env: Env, p: Principal): Promise<RoleView[]> {
  const db = securityDb(env);
  const [rows, members] = await Promise.all([
    db.select().from(organizationRole).where(eq(organizationRole.organizationId, p.workspaceId)),
    db.select({ role: member.role }).from(member).where(eq(member.organizationId, p.workspaceId)),
  ]);
  const count = (name: string) => members.filter((m) => roleNames(m.role).includes(name)).length;
  const builtIn = ORG_ROLES.map((name) => ({ id: null, name, builtIn: true, statements: builtInStatements(name), members: count(name) }));
  const custom = rows
    .filter((r) => !isHiddenRole(r.role))
    .sort((a, b) => a.role.localeCompare(b.role))
    .map((r) => ({ id: r.id, name: r.role, builtIn: false, statements: parse(r.permission), members: count(r.role) }));
  return [...builtIn, ...custom];
}

// Checked here before Better Auth so the refusal reads as Relay's; Better Auth checks the same rule again.
const mayGrant = (p: Principal, statements: Statements) => {
  if (!canGrant(p.grants ?? [], statements)) throw new RelayError("forbidden");
};

async function ownRole(env: Env, p: Principal, id: string) {
  const [row] = await securityDb(env)
    .select({ id: organizationRole.id, role: organizationRole.role })
    .from(organizationRole)
    .where(and(eq(organizationRole.id, id), eq(organizationRole.organizationId, p.workspaceId)));
  if (!row || isHiddenRole(row.role)) throw new RelayError("not found");
  return row;
}

export async function createRole(env: Env, p: Principal, headers: Headers, input: { name: string; statements: Statements }): Promise<{ id: string }> {
  mayGrant(p, input.statements);
  const rows = await securityDb(env).select({ role: organizationRole.role }).from(organizationRole).where(eq(organizationRole.organizationId, p.workspaceId));
  if (rows.filter((r) => !isHiddenRole(r.role)).length >= CUSTOM_ROLE_CAP) throw new RelayError("role limit reached");
  const res = await roleCall(() =>
    createAuth(env).api.createOrgRole({ headers, body: { role: input.name, permission: input.statements as Record<string, string[]> } }),
  );
  await audit(env, p, "role.create", res.roleData.id, { name: input.name, statements: input.statements });
  return { id: res.roleData.id };
}

// The name is fixed after create: members hold roles by name, so a rename would strand them.
export async function updateRole(env: Env, p: Principal, headers: Headers, input: { id: string; statements: Statements }): Promise<void> {
  const row = await ownRole(env, p, input.id);
  mayGrant(p, input.statements);
  await roleCall(() => createAuth(env).api.updateOrgRole({ headers, body: { roleId: input.id, data: { permission: input.statements as Record<string, string[]> } } }));
  await audit(env, p, "role.update", input.id, { name: row.role, statements: input.statements });
}

export async function deleteRole(env: Env, p: Principal, headers: Headers, id: string): Promise<void> {
  const row = await ownRole(env, p, id);
  // Better Auth counts members only; a pending invite with this role would accept into a role that no longer exists.
  const [pending] = await securityDb(env)
    .select({ id: invitation.id })
    .from(invitation)
    .where(and(eq(invitation.organizationId, p.workspaceId), eq(invitation.role, row.role), eq(invitation.status, "pending")))
    .limit(1);
  if (pending) throw new RelayError("role in use");
  await roleCall(() => createAuth(env).api.deleteOrgRole({ headers, body: { roleId: id } }));
  await audit(env, p, "role.delete", id, { name: row.role });
}
