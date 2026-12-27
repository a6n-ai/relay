import { and, count, eq, ne } from "drizzle-orm";
import { describeError } from "../core/log";
import { isTenantUnlinked, SES_CONFIG_SETS, strictSesTransport } from "../core/ses";
import { sesTenantApi, tenantName } from "../core/ses-tenants";
import { getWorkspaceProfile, updateWorkspaceProfile } from "../core/workspace-profile";
import { coreDb } from "../db/core/client";
import { sendingDomain } from "../db/core/schema";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import type { Stream } from "../shared/mail";
import { isSesRegion, type SesRegion } from "../shared/regions";

async function saveTenant(env: Env, workspaceId: string, region: SesRegion, tenant: string): Promise<void> {
  const { sesTenants } = await getWorkspaceProfile(env, workspaceId);
  await updateWorkspaceProfile(env, workspaceId, { sesTenants: { ...sesTenants, [region]: tenant } });
}

// A workspace's first domain in a region starts its own sending reputation there, and later ones join it. A workspace that already sends on
// the shared reputation stays on it until a platform admin moves it. Never throws: without the link, mail goes out on the shared reputation.
export async function joinTenant(env: Env, workspaceId: string, row: { id: string; domain: string; sesRegion: string }, { start }: { start: boolean }): Promise<void> {
  const { sesRegion: region } = row;
  if (!isSesRegion(region)) return;
  try {
    const current = (await getWorkspaceProfile(env, workspaceId)).sesTenants?.[region];
    if (!current) {
      if (!start) return;
      const [{ n }] = await coreDb(env)
        .select({ n: count() })
        .from(sendingDomain)
        .where(and(eq(sendingDomain.workspaceId, workspaceId), eq(sendingDomain.sesRegion, region), ne(sendingDomain.id, row.id)));
      if (n > 0) return;
    }
    const tenant = current ?? tenantName(workspaceId);
    if (!current) await sesTenantApi(env).create(region, tenant);
    await sesTenantApi(env).link(region, tenant, [row.domain]);
    if (!current) await saveTenant(env, workspaceId, region, tenant);
  } catch (err) {
    console.error("tenant not linked", workspaceId, region, row.domain, describeError(err));
  }
}

// AWS's own test inbox: it takes the message and does not count towards reputation.
const TEST_INBOX = "success@simulator.amazonses.com";
const LINK_WAIT_MS = [500, 1500, 3000];

// A new link can take a moment to be seen, so only that refusal is tried again.
async function checkSend(env: Env, region: SesRegion, tenant: string, domain: string, stream: Stream): Promise<void> {
  const send = () =>
    strictSesTransport(env).send({ region, tenant, stream, from: `relay-check@${domain}`, fromName: null, to: TEST_INBOX, subject: "Relay check", html: null, text: "Relay check" });
  for (const wait of LINK_WAIT_MS) {
    try {
      await send();
      return;
    } catch (err) {
      if (!isTenantUnlinked(err)) throw err;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
  await send();
}

// Moves a workspace that already sends. Every domain and kind of mail is tried through the tenant first, so live mail only moves to one that works.
export async function startTenants(env: Env, workspaceId: string): Promise<void> {
  const rows = await coreDb(env)
    .select({ domain: sendingDomain.domain, region: sendingDomain.sesRegion })
    .from(sendingDomain)
    .where(and(eq(sendingDomain.workspaceId, workspaceId), eq(sendingDomain.status, "verified")));
  if (rows.length === 0) throw new RelayError("no verified domain");
  const tenant = tenantName(workspaceId);
  for (const region of new Set(rows.map((r) => r.region))) {
    if (!isSesRegion(region)) continue;
    const domains = rows.filter((r) => r.region === region).map((r) => r.domain);
    try {
      await sesTenantApi(env).create(region, tenant);
      await sesTenantApi(env).link(region, tenant, domains);
      for (const domain of domains) {
        for (const stream of Object.keys(SES_CONFIG_SETS[region]) as Stream[]) await checkSend(env, region, tenant, domain, stream);
      }
    } catch (err) {
      console.error("tenant check failed", workspaceId, tenant, region, describeError(err));
      throw new RelayError("tenant not ready");
    }
    await saveTenant(env, workspaceId, region, tenant);
  }
}
