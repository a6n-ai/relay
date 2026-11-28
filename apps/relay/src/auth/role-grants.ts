import { and, eq, inArray } from "drizzle-orm";
import { member } from "../db/security/schema";
import { securityDb } from "../db/security/client";
import { organizationRole } from "../db/security/schema";
import type { Env } from "../env";
import { builtInStatements, canGrant, type Grants, type Statements } from "../shared/permissions";
import { isOrgRole } from "../shared/roles";

export const roleNames = (raw: string): string[] => raw.split(",").map((r) => r.trim()).filter(Boolean);

export function parseStatements(json: string): Statements | null {
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Statements) : null;
  } catch {
    return null;
  }
}

// Same merge as Better Auth's hasPermission: a row named like a built-in adds to it; a name with neither is skipped.
export function resolveGrants(raw: string, rows: { role: string; permission: string }[]): Grants {
  const byName = new Map(rows.map((r) => [r.role, parseStatements(r.permission)]));
  return roleNames(raw).flatMap((name) => {
    const base = isOrgRole(name) ? builtInStatements(name) : null;
    const extra = byName.get(name) ?? null;
    if (!base && !extra) return [];
    const merged: Record<string, string[]> = Object.fromEntries(Object.entries(base ?? {}).map(([r, a]) => [r, [...a]]));
    for (const [r, actions] of Object.entries(extra ?? {})) merged[r] = [...new Set([...(merged[r] ?? []), ...actions])];
    return [merged];
  });
}

export async function loadGrants(env: Env, workspaceId: string, raw: string): Promise<Grants> {
  const names = roleNames(raw);
  const rows = names.length
    ? await securityDb(env)
        .select({ role: organizationRole.role, permission: organizationRole.permission })
        .from(organizationRole)
        .where(and(eq(organizationRole.organizationId, workspaceId), inArray(organizationRole.role, names)))
    : [];
  return resolveGrants(raw, rows);
}

// Everything any of these roles grants, as one set: what an actor must hold to change or hand out access like it.
export function flatten(grants: Grants): Statements {
  const out: Record<string, Set<string>> = {};
  for (const s of grants) for (const [r, actions] of Object.entries(s)) for (const a of actions) (out[r] ??= new Set()).add(a);
  return Object.fromEntries(Object.entries(out).map(([r, set]) => [r, [...set]]));
}

export async function memberGrants(env: Env, workspaceId: string, by: { userId: string } | { memberId: string }): Promise<Grants | null> {
  const [row] = await securityDb(env)
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), "userId" in by ? eq(member.userId, by.userId) : eq(member.id, by.memberId)));
  return row ? loadGrants(env, workspaceId, row.role) : null;
}

// Nobody hands out or changes access wider than their own: the roles being given, and whatever the target already holds.
export function mayChangeAccess(actor: Grants, give: Grants, target: Grants = []): boolean {
  return canGrant(actor, flatten([...give, ...target]));
}
