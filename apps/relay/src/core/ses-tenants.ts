import { AwsError } from "@foundry/cloud";
import type { Env } from "../env";
import type { SesRegion } from "../shared/regions";
import { SES_CONFIG_SETS, sesClient } from "./ses";

type SesTenantApi = {
  /** Safe to repeat: an existing tenant is used as it is. */
  create(region: SesRegion, tenant: string): Promise<void>;
  /** Links the domains and every configuration set Relay sends with. Safe to repeat. */
  link(region: SesRegion, tenant: string, domains: string[]): Promise<void>;
};

const CALL = { retries: 0, timeoutMs: 10_000 };

// Relay's AWS key may only touch tenants with this prefix. The id never changes, so a renamed workspace keeps its reputation.
export const tenantName = (workspaceId: string) => `relay-${workspaceId}`;

async function unlessExists(call: Promise<unknown>): Promise<void> {
  try {
    await call;
  } catch (err) {
    if (!(err instanceof AwsError && err.code === "AlreadyExistsException")) throw err;
  }
}

export function sesTenantApi(env: Env, fetchImpl?: typeof fetch): SesTenantApi {
  if (env.SES_TRANSPORT === "memory") return memorySesTenants;
  const post = <T>(region: SesRegion, path: string, json: unknown) =>
    sesClient(region, env, fetchImpl).json<T>(`https://email.${region}.amazonaws.com/v2/email/tenants${path}`, { json, ...CALL });
  return {
    create: (region, tenant) => unlessExists(post(region, "", { TenantName: tenant })),
    async link(region, tenant, domains) {
      const found = await post<{ Tenant?: { TenantArn?: string } }>(region, "/get", { TenantName: tenant });
      // Domains and configuration sets are in the tenant's own account and region, so their ARNs start the same way.
      const [account, rest] = found?.Tenant?.TenantArn?.split(":tenant/") ?? [];
      if (!account || !rest) throw new Error("SES returned no tenant ARN");
      const names = [...domains.map((d) => `identity/${d}`), ...Object.values(SES_CONFIG_SETS[region]).map((c) => `configuration-set/${c}`)];
      for (const name of names) await unlessExists(post(region, "/resources", { TenantName: tenant, ResourceArn: `${account}:${name}` }));
    },
  };
}

const memoryTenants = new Map<string, Set<string>>();

export const memorySesTenants: SesTenantApi & { domains(region: string, tenant: string): string[] | null } = {
  async create(region, tenant) {
    const key = `${region}/${tenant}`;
    if (!memoryTenants.has(key)) memoryTenants.set(key, new Set());
  },
  async link(region, tenant, domains) {
    const linked = memoryTenants.get(`${region}/${tenant}`);
    if (!linked) throw new AwsError("NotFoundException", "Tenant does not exist", { status: 404 });
    for (const d of domains) linked.add(d);
  },
  domains(region, tenant) {
    const linked = memoryTenants.get(`${region}/${tenant}`);
    return linked ? [...linked] : null;
  },
};
