import { and, eq } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { member, workspace } from "../db/security/schema";
import type { Env } from "../env";
import { allows } from "../shared/permissions";
import { loadGrants } from "../auth/role-grants";
import { assertSameOrigin, parseRoles, requireSession } from "../auth/session";
import type { Principal, Session } from "../services/principal";
import { RelayError } from "../shared/errors";
import { SHOWN_WORKSPACE } from "../shared/headers";
import type { Need } from "./needs";
import { isSuspended } from "../shared/limits";

export async function requireActor(
  env: Env,
  headers: Headers,
  need: Need = {},
): Promise<Principal> {
  if (need.write) assertSameOrigin(env, headers);
  const { userId, platformAdmin, activeWorkspaceId } = await requireSession(env, headers);
  if (!activeWorkspaceId) throw new RelayError("no workspace");
  // Another tab switched workspace since this one loaded: its edits belong to the workspace it still shows.
  const shown = headers.get(SHOWN_WORKSPACE);
  if (need.write && shown && shown !== activeWorkspaceId) throw new RelayError("workspace changed");
  return memberActor(env, { userId, platformAdmin }, activeWorkspaceId, need);
}

// The membership, role and suspension checks, read fresh each time. The console and AI clients share them, so an AI client never holds more than its person.
export async function memberActor(
  env: Env,
  { userId, platformAdmin }: Pick<Session, "userId" | "platformAdmin">,
  activeWorkspaceId: string,
  need: Need = {},
): Promise<Principal> {
  const [row] = await securityDb(env)
    .select({ role: member.role, status: workspace.status })
    .from(member)
    .innerJoin(workspace, eq(workspace.id, member.organizationId))
    .where(and(eq(member.userId, userId), eq(member.organizationId, activeWorkspaceId)));
  if (!row) throw new RelayError("not a member");

  const roles = parseRoles(row.role);
  const grants = await loadGrants(env, activeWorkspaceId, row.role);
  const permission = need.permission;
  if (permission && !allows(grants, permission)) {
    throw new RelayError("forbidden");
  }

  if (need.write && isSuspended(row.status)) throw new RelayError("workspace suspended");

  return { userId, platformAdmin, workspaceId: activeWorkspaceId, appId: null, keyId: null, roles, grants, workspaceStatus: row.status };
}

// A write checks the origin before the session, so a cross-origin request never learns whether it was signed in.
export async function requireUser(env: Env, headers: Headers, { write = false }: { write?: boolean } = {}): Promise<Session> {
  if (write) assertSameOrigin(env, headers);
  return { headers, ...(await requireSession(env, headers)) };
}

export async function requirePlatformAdmin(
  env: Env,
  headers: Headers,
  { write = false }: { write?: boolean } = {},
): Promise<{ userId: string }> {
  const { userId, platformAdmin } = await requireSession(env, headers);
  if (!platformAdmin) throw new RelayError("not found");
  if (write) assertSameOrigin(env, headers);
  return { userId };
}
