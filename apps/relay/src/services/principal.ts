import type { Env } from "../env";
import { writeAudit } from "../auth/audit";
import { RelayError } from "../shared/errors";
import type { OrgRole } from "../shared/roles";
import type { Grants } from "../shared/permissions";
import type { WorkspaceStatus } from "../shared/limits";

// Who is acting: a console user (userId, roles) or an API key (keyId, pinned to one app). The transport checks permission and suspension, then builds this once.
export type Principal = {
  workspaceId: string;
  appId: string | null;
  userId: string | null;
  keyId: string | null;
  // Set when an AI client acts for the user, so the audit log says so.
  aiClientId?: string;
  platformAdmin?: boolean;
  roles?: OrgRole[];
  grants?: Grants;
  workspaceStatus?: WorkspaceStatus;
};

// A signed-in user before any workspace is chosen (shell, invite, create workspace, password). The headers carry the cookie for better-auth calls.
export type Session = { headers: Headers; userId: string; platformAdmin: boolean; activeWorkspaceId: string | null; sessionCreatedAt: Date };

// An API key reaches one app, so these two are always set.
export type KeyPrincipal = Principal & { appId: string; keyId: string };

// A browser token minted by an app server for one staff member: the key's app, the grants it was minted with, and the origin it is bound to.
export type TokenPrincipal = KeyPrincipal & { grants: Grants; subject: { id: string; name?: string }; tokenId: string; origin: string };

const isToken = (p: Principal): p is TokenPrincipal => "tokenId" in p;

export const audit = (env: Env, p: Principal, action: string, target: string, data?: Record<string, unknown>) =>
  writeAudit(env, {
    action,
    actorUserId: p.userId,
    workspaceId: p.workspaceId,
    target,
    data: p.keyId ? { ...data, keyId: p.keyId, ...(isToken(p) ? { subjectId: p.subject.id, tokenId: p.tokenId } : {}) } : p.aiClientId ? { ...data, aiClientId: p.aiClientId } : data,
  });

// A row of another app is a 404, the same as a missing one. A console principal has no app, so any row of the workspace passes.
export function owned<T extends { appId: string }>(p: Principal, row: T | null): T {
  if (!row || (p.appId !== null && row.appId !== p.appId)) throw new RelayError("not found");
  return row;
}
