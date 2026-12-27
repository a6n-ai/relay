import { and, eq } from "drizzle-orm";
import { describeError } from "../core/log";
import { sesTenantApi, tenantName } from "../core/ses-tenants";
import { getWorkspaceProfile, updateWorkspaceProfile } from "../core/workspace-profile";
import { coreDb } from "../db/core/client";
import { sendingDomain } from "../db/core/schema";
import type { Env } from "../env";
import { isSesRegion } from "../shared/regions";

// Every workspace has its own sending reputation in each region it sends from: its first domain there creates the tenant, and later ones are
// linked to it. Runs when a domain is added and again when its records are checked. Returns whether a tenant was created, so the caller can
// refresh the sending limits. Never throws: without the link, mail goes out on the shared reputation.
export async function joinTenant(env: Env, workspaceId: string, { domain, sesRegion: region }: { domain: string; sesRegion: string }): Promise<boolean> {
  if (!isSesRegion(region)) return false;
  try {
    const { sesTenants } = await getWorkspaceProfile(env, workspaceId);
    const current = sesTenants?.[region];
    if (current) {
      await sesTenantApi(env).link(region, current, [domain]);
      return false;
    }
    const rows = await coreDb(env)
      .select({ domain: sendingDomain.domain })
      .from(sendingDomain)
      .where(and(eq(sendingDomain.workspaceId, workspaceId), eq(sendingDomain.sesRegion, region)));
    const tenant = tenantName(workspaceId);
    await sesTenantApi(env).create(region, tenant);
    await sesTenantApi(env).link(region, tenant, rows.map((r) => r.domain));
    await updateWorkspaceProfile(env, workspaceId, { sesTenants: { ...sesTenants, [region]: tenant } });
    return true;
  } catch (err) {
    console.error("tenant not linked", workspaceId, region, domain, describeError(err));
    return false;
  }
}
