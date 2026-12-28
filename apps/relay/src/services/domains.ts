import { and, asc, count, eq, getTableColumns, inArray, ne, or } from "drizzle-orm";
import { createAddress, deleteAddress as deleteAddressRow, moveAddress as moveAddressRow, updateAddress as updateAddressRow } from "../core/addresses";
import { clientFor } from "../do/client";
import { domainStateOf, endsWith, releasableFlag, sesRead, type DomainStatus } from "../core/sending-domain";
import { dnsHost } from "../core/dns";
import { describeError } from "../core/log";
import type { BounceDomain, BounceState, DomainRecord } from "../shared/domains";
import { bounceRecords, recordsWithStatus } from "./domain-records";
import { bounceSetupUrl, domainSetupUrl } from "./domain-setup";
import { releasePendingRow } from "./domain-state";
import { refreshWorkspaceLimits } from "./limits";
import { joinTenant } from "./tenants";
import { isSesRegion, SES_REGION_IDS } from "../shared/regions";
import { type SesIdentity, sesIdentityApi } from "../core/ses-identity";
import { getWorkspaceProfile, SELF_SERVE_DOMAIN_CAP } from "../core/workspace-profile";
import { isProtectedDomain } from "../core/protected-domains";
import { coreDb } from "../db/core/client";
import { address, sendingDomain } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { app } from "../db/security/schema";
import type { Env } from "../env";
import { writeAudit } from "../auth/audit";
import { uniqueViolation } from "../auth/session";
import { audit, type Principal } from "./principal";
import { ownWritableApp } from "./apps";
import { ADDRESS_IN_USE_LEAD, RelayError } from "../shared/errors";

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// The URL host parser does the punycode; the character check keeps paths, ports and credentials out of it.
function normaliseDomain(raw: string): string {
  const candidate = raw.trim().toLowerCase().replace(/\.$/, "");
  if (/[\s/:@?#\\]/.test(candidate)) throw new RelayError("invalid domain");
  let host: string;
  try {
    host = new URL(`http://${candidate}`).hostname;
  } catch {
    throw new RelayError("invalid domain");
  }
  if (!HOSTNAME.test(host)) throw new RelayError("invalid domain");
  return host;
}

function normaliseEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1 || !/^[^\s@]+$/.test(email.slice(0, at))) throw new RelayError("invalid address");
  return `${email.slice(0, at)}@${normaliseDomain(email.slice(at + 1))}`;
}

// A domain claims its parents and subdomains too; the label boundary keeps badexample.com apart from example.com.
async function claimedByAnother(env: Env, workspaceId: string, domain: string): Promise<boolean> {
  const labels = domain.split(".");
  const parents = labels.map((_, i) => labels.slice(i).join("."));
  const [hit] = await coreDb(env)
    .select({ id: sendingDomain.id })
    .from(sendingDomain)
    .where(
      and(
        ne(sendingDomain.workspaceId, workspaceId),
        or(inArray(sendingDomain.domain, parents), endsWith(sendingDomain.domain, `.${domain}`)),
      ),
    );
  return hit !== undefined;
}

// From the database only, for forms that just pick a domain: listDomains asks the mail provider about every one.
export async function listDomainChoices(env: Env, p: Principal) {
  return coreDb(env)
    .select({ id: sendingDomain.id, domain: sendingDomain.domain, status: sendingDomain.status })
    .from(sendingDomain)
    .where(eq(sendingDomain.workspaceId, p.workspaceId))
    .orderBy(asc(sendingDomain.createdAt));
}

const BOUNCE_STATUS: Record<NonNullable<SesIdentity["mailFrom"]>["status"], BounceDomain["status"]> = {
  SUCCESS: "on",
  PENDING: "waiting",
  TEMPORARY_FAILURE: "waiting",
  FAILED: "failed",
};

// From the database only: the list never waits for the mail provider or DNS.
export async function listDomains(env: Env, p: Principal) {
  const { id, domain, sesRegion, status, dkimStatus, protected: isProtected, createdAt } = getTableColumns(sendingDomain);
  return coreDb(env)
    .select({ id, domain, sesRegion, status, dkimStatus, protected: isProtected, createdAt, releasable: releasableFlag })
    .from(sendingDomain)
    .where(eq(sendingDomain.workspaceId, p.workspaceId))
    .orderBy(asc(sendingDomain.createdAt));
}

async function ownDomain(env: Env, p: Principal, id: string) {
  const [row] = await coreDb(env)
    .select({ ...getTableColumns(sendingDomain), releasable: releasableFlag })
    .from(sendingDomain)
    .where(and(eq(sendingDomain.id, id), eq(sendingDomain.workspaceId, p.workspaceId)));
  if (!row) throw new RelayError("not found");
  return row;
}

export async function domainRecords(env: Env, p: Principal, id: string): Promise<DomainRecord[]> {
  const row = await ownDomain(env, p, id);
  return recordsWithStatus(env, row, await sesRead.logAndAssumeUnknown(env, row.sesRegion, row.domain, id));
}

export async function openDomain(env: Env, p: Principal, id: string) {
  const row = await ownDomain(env, p, id);
  const identity = await sesRead.logAndAssumeUnknown(env, row.sesRegion, row.domain, id);
  const [records, host] = await Promise.all([recordsWithStatus(env, row, identity), dnsHost(env, row.domain)]);
  const { domain, sesRegion, status, protected: isProtected, releasable, createdAt, verifiedAt } = row;
  const bounce = identity?.mailFrom ? { domain: identity.mailFrom.domain, status: BOUNCE_STATUS[identity.mailFrom.status] } : null;
  const setupUrl = await domainSetupUrl(env, p, row, host, records);
  return { id, domain, sesRegion, status, protected: isProtected, releasable, createdAt, verifiedAt, records, host, bounce, setupUrl };
}

export async function addDomain(env: Env, p: Principal, input: { domain: string; sesRegion?: string; bounceName?: string }): Promise<{ id: string; bounceRefused?: boolean }> {
  const domain = normaliseDomain(input.domain);
  // Checked before anything is made, so a bad name never leaves a half-added domain.
  if (input.bounceName !== undefined) await bounceDomainOf(env, input.bounceName, domain);
  const profile = await getWorkspaceProfile(env, p.workspaceId);
  const sesRegion = input.sesRegion ?? profile.defaultSesRegion;
  if (!isSesRegion(sesRegion)) throw new RelayError("unknown region");
  if (sesRegion !== profile.defaultSesRegion && !p.platformAdmin) throw new RelayError("forbidden");

  const ses = sesIdentityApi(env);
  if (!p.platformAdmin) {
    if (profile.selfServe) {
      // shortcut: parallel addDomain calls can all pass this count and exceed the cap, add an atomic check if abuse appears
      const [{ n }] = await coreDb(env).select({ n: count() }).from(sendingDomain).where(eq(sendingDomain.workspaceId, p.workspaceId));
      if (n >= SELF_SERVE_DOMAIN_CAP) throw new RelayError("domain limit reached");
    }
    if (await claimedByAnother(env, p.workspaceId, domain)) throw new RelayError("domain claimed");
    // An identity can sit in any region of the shared SES account, so a squat elsewhere is still a claim.
    for (const region of SES_REGION_IDS) {
      if (await sesRead.failClosed(env, region, domain)) throw new RelayError("domain registered");
    }
  }

  // The row goes in first so two concurrent claims meet the unique index, not two SES identities.
  let row: { id: string };
  try {
    [row] = await coreDb(env)
      .insert(sendingDomain)
      .values({ workspaceId: p.workspaceId, domain, sesRegion, protected: isProtectedDomain(env, domain) })
      .returning({ id: sendingDomain.id });
  } catch (err) {
    if (uniqueViolation(err, "sending_domain.domain")) throw new RelayError("domain claimed");
    throw err;
  }

  const removeRow = () => coreDb(env).delete(sendingDomain).where(eq(sendingDomain.id, row.id));
  let alreadyExists: boolean;
  try {
    // A platform admin adopting an identity needs only read access: Create is behind EnableSelfServeIdentities.
    const existing = p.platformAdmin ? await sesRead.failClosed(env, sesRegion, domain) : null;
    ({ alreadyExists } = existing ? { alreadyExists: true } : await ses.create(sesRegion, domain));
  } catch (err) {
    await removeRow();
    throw err;
  }
  if (!alreadyExists) {
    await coreDb(env).update(sendingDomain).set({ createdByRelay: true }).where(eq(sendingDomain.id, row.id));
    await joinTenant(env, p.workspaceId, { domain, sesRegion });
  } else {
    if (!p.platformAdmin) {
      await removeRow();
      throw new RelayError("domain registered");
    }
    // Adopting an identity that already exists: read its real state now instead of waiting for Check now.
    await checkDomain(env, p, row.id);
  }
  await refreshWorkspaceLimits(env, p.workspaceId);
  if (input.bounceName === undefined) {
    if (!alreadyExists) await startBounces(env, { id: row.id, domain, sesRegion });
    return row;
  }
  try {
    await setBounceDomain(env, p, row.id, input.bounceName);
    return row;
  } catch (err) {
    // The domain is added and can send; only its bounce domain is still to be set.
    console.error("bounce domain not set while adding", row.id, describeError(err));
    return { ...row, bounceRefused: true };
  }
}

// Checking the records tries again, so a failure here never fails adding the domain.
async function startBounces(env: Env, row: { id: string; domain: string; sesRegion: string }): Promise<void> {
  try {
    await turnOnBounces(env, row, await sesRead.failClosed(env, row.sesRegion, row.domain));
  } catch (err) {
    console.error("bounce domain not set while adding", row.id, describeError(err));
  }
}

// Every domain gets its own bounce name, before its records exist: until they are found, the provider uses its own name and mail still goes out.
// One that is already set is never replaced.
async function turnOnBounces(env: Env, row: { id: string; domain: string; sesRegion: string }, identity: SesIdentity | null): Promise<BounceState> {
  const set = identity?.mailFrom;
  if (set?.status === "SUCCESS") return "on";
  if (!identity) return "missing";
  const spf = (await recordsWithStatus(env, row, identity)).filter((r) => r.purpose === "spf");
  const inDns = spf.every((r) => r.status === "found");
  const state = inDns ? "waiting" : "missing";
  // The provider stops looking after three days; setting the same name again, once its records exist, makes it start over.
  if (set && (set.status !== "FAILED" || set.rejectsWithoutMx || !inDns)) return state;
  // Another service uses every name Relay would pick, so a person has to choose one.
  if (!spf[0] || spf.some((r) => r.status === "different")) return "missing";
  try {
    await sesIdentityApi(env).setMailFrom(row.sesRegion, row.domain, spf[0].name);
    return state;
  } catch (err) {
    console.error("bounce domain refused", row.id, describeError(err));
    return inDns ? "refused" : "missing";
  }
}

export async function checkDomain(env: Env, p: Principal, id: string): Promise<{ status: DomainStatus; dkimStatus: string; bounces: BounceState }> {
  const row = await ownDomain(env, p, id);
  const identity = await sesRead.failClosed(env, row.sesRegion, row.domain);
  const { status, dkimStatus } = domainStateOf(identity);
  await coreDb(env)
    .update(sendingDomain)
    .set({ status, dkimStatus, updatedAt: new Date(), ...(status === "verified" && !row.verifiedAt ? { verifiedAt: new Date() } : {}) })
    .where(eq(sendingDomain.id, id));
  // Tries again for a domain whose link failed when it was added.
  const started = await joinTenant(env, p.workspaceId, row);
  if (started || status !== row.status) await refreshWorkspaceLimits(env, p.workspaceId);
  return { status, dkimStatus, bounces: await turnOnBounces(env, row, identity) };
}

const BOUNCE_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

async function bounceDomainOf(env: Env, name: string, domain: string): Promise<string> {
  const label = name.trim().toLowerCase();
  if (!BOUNCE_LABEL.test(label)) throw new RelayError("invalid bounce name");
  const bounceDomain = `${label}.${domain}`;
  // The provider does not allow a bounce domain that mail is also sent from.
  const [sender] = await coreDb(env).select({ id: sendingDomain.id }).from(sendingDomain).where(eq(sendingDomain.domain, bounceDomain));
  if (sender) throw new RelayError("bounce name taken");
  return bounceDomain;
}

// Lets the records of a new name go in first, so the name in use keeps working until the switch.
export async function checkBounceName(env: Env, p: Principal, id: string, name: string): Promise<{ bounceDomain: string; records: DomainRecord[]; setupUrl: string | null }> {
  const row = await ownDomain(env, p, id);
  const bounceDomain = await bounceDomainOf(env, name, row.domain);
  const [records, host] = await Promise.all([bounceRecords(env, bounceDomain, row.sesRegion), dnsHost(env, row.domain)]);
  const returnPath = `/domains/${id}/bounce?name=${bounceDomain.slice(0, bounceDomain.indexOf("."))}`;
  return { bounceDomain, records, setupUrl: await bounceSetupUrl(env, p, host, bounceDomain, row.sesRegion, records, returnPath) };
}

// Chosen by a person, so it may replace the name in use. Mail falls back to the provider's bounce domain until the new name's records are found.
export async function setBounceDomain(env: Env, p: Principal, id: string, name: string): Promise<void> {
  const row = await ownDomain(env, p, id);
  const bounceDomain = await bounceDomainOf(env, name, row.domain);
  const identity = await sesRead.failClosed(env, row.sesRegion, row.domain);
  if (!identity) throw new RelayError("bounce refused");
  if (identity.mailFrom?.domain === bounceDomain && identity.mailFrom.status !== "FAILED") return;
  try {
    await sesIdentityApi(env).setMailFrom(row.sesRegion, row.domain, bounceDomain);
  } catch (err) {
    console.error("bounce domain refused", row.id, describeError(err));
    throw new RelayError("bounce refused");
  }
  await audit(env, p, "domain.bounce", id, { bounceDomain });
}

export async function listAddresses(env: Env, p: Principal) {
  const [rows, apps] = await Promise.all([
    coreDb(env)
      .select({
        id: address.id,
        appId: address.appId,
        email: address.email,
        kind: address.kind,
        displayName: address.displayName,
        replyTo: address.replyTo,
        canSend: address.canSend,
      })
      .from(address)
      // Personal mailboxes belong to a member and are managed on Members, so they are not addresses here.
      .where(and(eq(address.workspaceId, p.workspaceId), ne(address.kind, "personal")))
      .orderBy(asc(address.createdAt)),
    securityDb(env).select({ id: app.id, name: app.name }).from(app).where(eq(app.workspaceId, p.workspaceId)),
  ]);
  const names = new Map(apps.map((a) => [a.id, a.name]));
  return rows.map((r) => ({ ...r, appName: names.get(r.appId) ?? "Unknown app" }));
}

export async function addAddress(
  env: Env,
  p: Principal,
  input: { appId: string; email: string; kind: "inbox" | "sender" | "both"; displayName?: string; replyTo?: string | null },
): Promise<{ id: string }> {
  await ownWritableApp(env, p, input.appId);
  const email = normaliseEmail(input.email);
  const [owned] = await coreDb(env)
    .select({ status: sendingDomain.status })
    .from(sendingDomain)
    .where(and(eq(sendingDomain.workspaceId, p.workspaceId), eq(sendingDomain.domain, email.slice(email.indexOf("@") + 1))));
  if (!owned) throw new RelayError("address must use one of your domains");
  // A sender can go out before its domain verifies; anything received or read as a mailbox needs the domain verified.
  if (!p.platformAdmin && input.kind !== "sender" && owned.status !== "verified") {
    throw new RelayError("domain not verified");
  }

  let row: { id: string };
  try {
    row = await createAddress(env, { ...input, canSend: input.kind !== "inbox", workspaceId: p.workspaceId, email });
  } catch (err) {
    if (uniqueViolation(err, "address.email")) throw new RelayError("address already exists");
    throw err;
  }
  await refreshWorkspaceLimits(env, p.workspaceId);
  return row;
}

export async function updateAddress(
  env: Env,
  p: Principal,
  id: string,
  patch: { displayName?: string | null; replyTo?: string | null },
): Promise<void> {
  // Sending follows kind, so canSend is never taken from the caller.
  const { displayName, replyTo } = patch;
  if (!(await updateAddressRow(env, p.workspaceId, id, { displayName, replyTo }))) throw new RelayError("not found");
  await refreshWorkspaceLimits(env, p.workspaceId);
}

const joinNames = (names: string[]) => names.map((n) => `"${n}"`).join(", ");

export async function moveAddress(env: Env, p: Principal, id: string, toAppId: string): Promise<{ clearedDefaults: boolean }> {
  const [row] = await coreDb(env)
    .select({ email: address.email, appId: address.appId })
    .from(address)
    .where(and(eq(address.id, id), eq(address.workspaceId, p.workspaceId)));
  if (!row) throw new RelayError("not found");
  const uses = await clientFor(env, p.workspaceId).senderUses(p.workspaceId, row.appId, row.email);
  if (uses.campaigns.length || uses.automations.length) {
    const parts = [
      uses.campaigns.length ? `campaigns ${joinNames(uses.campaigns)}` : "",
      uses.automations.length ? `automations ${joinNames(uses.automations)}` : "",
    ].filter(Boolean);
    throw new RelayError("address in use", undefined, `${ADDRESS_IN_USE_LEAD} ${parts.join(" and ")}. Change their sender, then move the address.`);
  }
  const [old] = await securityDb(env)
    .select({ marketing: app.defaultMarketingAddressId, transactional: app.defaultTransactionalAddressId })
    .from(app)
    .where(eq(app.id, row.appId));
  const result = await moveAddressRow(env, p.workspaceId, id, toAppId);
  if (result === "not_found") throw new RelayError("not found");
  if (result === "personal") throw new RelayError("personal mailbox");
  if (result === "same_app") throw new RelayError("same app");
  if (result === "bad_app") throw new RelayError("not found");
  await refreshWorkspaceLimits(env, p.workspaceId);
  const clearedDefaults = old?.marketing === id || old?.transactional === id;
  await audit(env, p, "address.move", id, { fromAppId: row.appId, toAppId, clearedDefaults });
  return { clearedDefaults };
}

export async function removeAddress(env: Env, p: Principal, id: string): Promise<void> {
  const [row] = await coreDb(env).select({ kind: address.kind }).from(address).where(and(eq(address.id, id), eq(address.workspaceId, p.workspaceId)));
  if (row?.kind === "personal") throw new RelayError("personal mailbox");
  if (!(await deleteAddressRow(env, p.workspaceId, id))) throw new RelayError("not found");
  await refreshWorkspaceLimits(env, p.workspaceId);
}

export async function releaseDomain(env: Env, p: Principal, id: string): Promise<void> {
  if (!p.platformAdmin) throw new RelayError("forbidden");
  const [row] = await coreDb(env)
    .select({
      id: sendingDomain.id,
      workspaceId: sendingDomain.workspaceId,
      domain: sendingDomain.domain,
      sesRegion: sendingDomain.sesRegion,
      protected: sendingDomain.protected,
    })
    .from(sendingDomain)
    .where(eq(sendingDomain.id, id));
  if (!row) throw new RelayError("not found");
  if (row.protected) throw new RelayError("domain is protected");
  if (!(await releasePendingRow(env, row, p.userId))) {
    throw new RelayError("domain cannot be released");
  }
}

// Protection is the only guard on a live domain's rows: the sweep, release and delete paths all check it.
export async function setDomainProtected(env: Env, p: Principal, id: string, protectedNow: boolean): Promise<void> {
  if (!p.platformAdmin) throw new RelayError("forbidden");
  const [row] = await coreDb(env)
    .update(sendingDomain)
    .set({ protected: protectedNow, updatedAt: new Date() })
    .where(eq(sendingDomain.id, id))
    .returning({ workspaceId: sendingDomain.workspaceId });
  if (!row) throw new RelayError("not found");
  await writeAudit(env, {
    action: protectedNow ? "domain.protect" : "domain.unprotect",
    actorUserId: p.userId,
    workspaceId: row.workspaceId,
    target: id,
  });
}

export async function domainRow(env: Env, id: string) {
  const [row] = await coreDb(env).select().from(sendingDomain).where(eq(sendingDomain.id, id));
  if (!row) throw new RelayError("not found");
  return row;
}
