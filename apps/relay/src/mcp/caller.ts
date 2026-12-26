import { and, eq } from "drizzle-orm";
import { withinRateLimit } from "../services/api-keys";
import type { Need } from "../console/needs";
import { memberActor } from "../console/actor";
import { securityDb } from "../db/security/client";
import { member, oauthClient, oauthConsent, user, workspace } from "../db/security/schema";
import type { Env } from "../env";
import { parseList } from "../services/ai-clients";
import type { Principal } from "../services/principal";
import type { AiScope } from "../shared/ai-scopes";
import { RelayError } from "../shared/errors";

// The person an AI client acts for, and what they let it do.
export type Caller = { userId: string; clientId: string; scopes: ReadonlySet<string> };

// An access token lives for an hour, so the ban, the client and the consent are read on every request: turning a client off works at once.
export async function loadCaller(env: Env, claims: { sub?: string; azp?: unknown; scope?: unknown }): Promise<Caller | null> {
  if (!claims.sub || typeof claims.azp !== "string") return null;
  const [row] = await securityDb(env)
    .select({ banned: user.banned, disabled: oauthClient.disabled, scopes: oauthConsent.scopes })
    .from(oauthConsent)
    .innerJoin(user, eq(user.id, oauthConsent.userId))
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(and(eq(oauthConsent.userId, claims.sub), eq(oauthConsent.clientId, claims.azp)))
    .limit(1);
  if (!row || row.banned || row.disabled) return null;
  // An older token may hold more than the person allows now.
  const allowed = parseList(row.scopes);
  return { userId: claims.sub, clientId: claims.azp, scopes: new Set(String(claims.scope ?? "").split(" ").filter((s) => allowed.includes(s))) };
}

export const callerWithinLimit = (env: Env, caller: Caller) => withinRateLimit(env, `ai:${caller.userId}`);

export const workspacesOf = (env: Env, caller: Caller) =>
  securityDb(env)
    .select({ id: workspace.id, name: workspace.name, slug: workspace.slug, status: workspace.status, role: member.role })
    .from(member)
    .innerJoin(workspace, eq(workspace.id, member.organizationId))
    .where(eq(member.userId, caller.userId));

export function requireScope(caller: Caller, scope: AiScope): void {
  if (!caller.scopes.has(scope)) throw new ToolError(`This connection was not given "${scope}". Ask the person to connect Relay again and allow it.`);
}

// A message written for the AI to act on, unlike RelayError, whose message is a code.
export class ToolError extends Error {}

// The same membership, role and suspension checks as the console. Platform admin rights never pass to an AI client.
export async function actorFor(env: Env, caller: Caller, wanted: string | undefined, need: Need): Promise<Principal> {
  const mine = await workspacesOf(env, caller);
  if (!mine.length) throw new ToolError("This person has no workspace yet. Call create_workspace first.");
  const chosen = wanted ? mine.find((w) => w.id === wanted || w.slug === wanted) : mine.length === 1 ? mine[0] : undefined;
  if (!chosen) {
    const names = mine.map((w) => w.slug).join(", ");
    throw new ToolError(wanted ? `No workspace "${wanted}". Use one of: ${names}.` : `This person has several workspaces. Pass workspace as one of: ${names}.`);
  }
  try {
    const p = await memberActor(env, { userId: caller.userId, platformAdmin: false }, chosen.id, need);
    return { ...p, aiClientId: caller.clientId };
  } catch (err) {
    if (err instanceof RelayError && err.message === "forbidden") {
      throw new ToolError(`This person's role in ${chosen.slug} does not allow this. A workspace owner or admin can change the role.`);
    }
    throw err;
  }
}
