import { and, eq, inArray } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { organizationRole } from "../db/security/schema";
import type { Env } from "../env";
import { builtInStatements, type Grants, type Statements } from "../shared/permissions";
import { isOrgRole } from "../shared/roles";

export const roleNames = (raw: string): string[] => raw.split(",").map((r) => r.trim()).filter(Boolean);

function parse(json: string): Statements | null {
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Statements) : null;
  } catch {
    return null;
  }
}

// Same merge as Better Auth's hasPermission: a row named like a built-in adds to it; a name with neither is skipped.
export function resolveGrants(raw: string, rows: { role: string; permission: string }[]): Grants {
  const byName = new Map(rows.map((r) => [r.role, parse(r.permission)]));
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
