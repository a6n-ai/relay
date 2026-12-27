import { env, runInDurableObject, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { requireActor } from "../src/console/actor";
import { addApp } from "../src/services/apps";
import {
  addAddress,
  addDomain,
  checkBounceName,
  checkDomain,
  domainRecords,
  listAddresses,
  listDomains,
  openDomain,
  removeAddress,
  setBounceDomain,
  updateAddress,
} from "../src/services/domains";
import { memoryDns } from "../src/core/dns";
import { createAddressGrant, createPersonalAddress } from "../src/core/addresses";
import { LIMITS_KEY, type WorkspaceLimits } from "../src/core/limits";
import { refreshWorkspaceLimits } from "../src/services/limits";
import { memorySesIdentity } from "../src/core/ses-identity";
import { memorySesTenants } from "../src/core/ses-tenants";
import { getWorkspaceProfile, updateWorkspaceProfile } from "../src/core/workspace-profile";
import { coreDb } from "../src/db/core/client";
import { address, sendingDomain } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { addressGrant, member } from "../src/db/security/schema";
import backfill from "../drizzle/core/0006_address_can_send_follows_kind.sql?raw";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const WRITE = { permission: { sending: ["write"] }, write: true } as const;

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

afterEach(() => {
  vi.restoreAllMocks();
});

async function workspaceFor(email: string, name: string, role: "user" | "admin" = "admin") {
  const cookie = await cookieFor(email, role);
  const workspaceId = await createWorkspace(cookie, name);
  await setActive(cookie, workspaceId);
  return { cookie, workspaceId };
}

// Platform users cannot create workspaces, so a non-admin is an owner added to a workspace a platform admin made.
async function plainOwnerIn(hostEmail: string, name: string, email: string) {
  const host = await workspaceFor(hostEmail, name);
  const cookie = await addMember(host.workspaceId, email, "owner");
  return { cookie, workspaceId: host.workspaceId };
}

const stubFor = (workspaceId: string) => env.CLIENT.get(env.CLIENT.idFromName(workspaceId));
const snapshot = (workspaceId: string) =>
  runInDurableObject(stubFor(workspaceId), (_instance, state) => state.storage.kv.get<WorkspaceLimits>(LIMITS_KEY));

describe("console sending domains and addresses", { timeout: 60_000 }, () => {
  it("normalises a domain, stores it pending in the default region, lists its DKIM records, and refuses another workspace's claim", async () => {
    const a = await workspaceFor("dom-add@example.com", "Dom Add Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id } = await addDomain(env, actor, { domain: "  Dom-Add.TEST. " });

    const [row] = await coreDb(env).select().from(sendingDomain).where(eq(sendingDomain.id, id));
    expect(row).toMatchObject({ workspaceId: a.workspaceId, domain: "dom-add.test", status: "pending", sesRegion: "ap-south-1" });

    const [listed] = await listDomains(env, actor);
    const records = await domainRecords(env, actor, listed.id);
    expect(records.map((r) => `${r.purpose} ${r.type}`)).toEqual(["dkim CNAME", "dkim CNAME", "dkim CNAME", "spf MX", "spf TXT"]);
    expect(records[0].name).toMatch(/\._domainkey\.dom-add\.test$/);
    expect(records[0].value).toMatch(/\.dkim\.amazonses\.com$/);

    const b = await workspaceFor("dom-claim@example.com", "Dom Claim Co");
    const actorB = await requireActor(env, headersFor(b.cookie), WRITE);
    await expect(addDomain(env, actorB, { domain: "dom-add.test" })).rejects.toMatchObject({
      status: 409,
      message: "domain claimed",
    });
  });

  it("starts a tenant with a workspace's first domain, links later ones, and tries again when records are checked", async () => {
    const a = await workspaceFor("dom-tenant@example.com", "Dom Tenant Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const tenants = async (workspaceId: string) => (await getWorkspaceProfile(env, workspaceId)).sesTenants;

    await addDomain(env, actor, { domain: "first-tenant.test" });
    const name = (await tenants(a.workspaceId))?.["ap-south-1"] as string;
    expect(name).toBe(`relay-${a.workspaceId}`);
    expect((await snapshot(a.workspaceId))?.tenants).toEqual({ "ap-south-1": name });

    // A link that fails never fails adding the domain; checking its records tries again.
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(memorySesTenants, "link").mockRejectedValueOnce(new Error("down"));
    const { id } = await addDomain(env, actor, { domain: "second-tenant.test" });
    expect(memorySesTenants.domains("ap-south-1", name)).toEqual(["first-tenant.test"]);
    await checkDomain(env, actor, id);
    expect(memorySesTenants.domains("ap-south-1", name)).toEqual(["first-tenant.test", "second-tenant.test"]);

    // The tenant itself could not be made: the next check makes it and links every domain.
    await updateWorkspaceProfile(env, a.workspaceId, { sesTenants: null });
    vi.spyOn(memorySesTenants, "create").mockRejectedValueOnce(new Error("down"));
    const third = await addDomain(env, actor, { domain: "third-tenant.test" });
    expect(await tenants(a.workspaceId)).toBeNull();
    await checkDomain(env, actor, third.id);
    expect((await snapshot(a.workspaceId))?.tenants).toEqual({ "ap-south-1": name });
    expect(memorySesTenants.domains("ap-south-1", name)).toEqual(["first-tenant.test", "second-tenant.test", "third-tenant.test"]);
  });

  it("converts a unicode domain to punycode and refuses anything that is not a bare hostname", async () => {
    const a = await workspaceFor("dom-idn@example.com", "Dom Idn Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    await addDomain(env, actor, { domain: "bücher-idn.test" });
    await expect(addDomain(env, actor, { domain: "example-path.test/mail" })).rejects.toMatchObject({ status: 400 });
    await expect(addDomain(env, actor, { domain: "nodot" })).rejects.toMatchObject({ status: 400 });

    const domains = await listDomains(env, actor);
    expect(domains.map((d) => d.domain)).toEqual([expect.stringMatching(/^xn--.*\.test$/)]);
  });

  it("refuses a domain already verified in the shared SES account unless the actor is a platform admin", async () => {
    memorySesIdentity.preset("ap-south-1", "shared-ses.test", { verified: true, dkimStatus: "SUCCESS", dkimTokens: [] });
    memorySesIdentity.preset("ap-south-1", "shared-admin.test", { verified: true, dkimStatus: "SUCCESS", dkimTokens: [] });

    const host = await workspaceFor("dom-host@example.com", "Dom Host Co");
    const ownerCookie = await addMember(host.workspaceId, "dom-owner-plain@example.com", "owner");
    const memberActor = await requireActor(env, headersFor(ownerCookie), WRITE);
    await expect(addDomain(env, memberActor, { domain: "shared-ses.test" })).rejects.toMatchObject({
      status: 409,
      message: "domain registered",
    });
    const rows = await coreDb(env).select().from(sendingDomain).where(eq(sendingDomain.domain, "shared-ses.test"));
    expect(rows).toHaveLength(0);

    const adminActor = await requireActor(env, headersFor(host.cookie), WRITE);
    const { id } = await addDomain(env, adminActor, { domain: "shared-admin.test" });
    const [row] = await coreDb(env).select().from(sendingDomain).where(eq(sendingDomain.id, id));
    expect(row).toMatchObject({ workspaceId: host.workspaceId, status: "verified", dkimStatus: "success" });
  });

  it("refuses a non-admin domain squatted in another SES region, even when the default region is free", async () => {
    memorySesIdentity.preset("us-east-1", "squat-east.test", { verified: false, dkimStatus: "PENDING", dkimTokens: [] });
    const a = await plainOwnerIn("dom-squat-host@example.com", "Dom Squat Co", "dom-squat@example.com");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    await expect(addDomain(env, actor, { domain: "squat-east.test" })).rejects.toMatchObject({
      status: 409,
      message: "domain registered",
    });
    expect(await coreDb(env).select().from(sendingDomain).where(eq(sendingDomain.domain, "squat-east.test"))).toHaveLength(0);
  });

  it("refuses a non-admin parent or subdomain of a domain another workspace claimed, but not a label-suffix lookalike", async () => {
    const owner = await workspaceFor("dom-parent@example.com", "Dom Parent Co");
    const ownerActor = await requireActor(env, headersFor(owner.cookie), WRITE);
    await addDomain(env, ownerActor, { domain: "parent-claim.test" });
    await addDomain(env, ownerActor, { domain: "mail.child-claim.test" });

    const other = await plainOwnerIn("dom-other-host@example.com", "Dom Other Co", "dom-other@example.com");
    const otherActor = await requireActor(env, headersFor(other.cookie), WRITE);
    await expect(addDomain(env, otherActor, { domain: "mail.parent-claim.test" })).rejects.toMatchObject({
      status: 409,
      message: "domain claimed",
    });
    await expect(addDomain(env, otherActor, { domain: "child-claim.test" })).rejects.toMatchObject({
      status: 409,
      message: "domain claimed",
    });
    await expect(addDomain(env, otherActor, { domain: "badparent-claim.test" })).resolves.toMatchObject({});
  });

  it("maps a sending_domain unique-index race to 409 instead of a 500", async () => {
    const a = await workspaceFor("dom-race@example.com", "Dom Race Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const rival = await workspaceFor("dom-rival@example.com", "Dom Rival Co");
    await coreDb(env).insert(sendingDomain).values({ workspaceId: rival.workspaceId, domain: "race-win.test", sesRegion: "ap-south-1" });

    // A platform admin skips the pre-check, so the insert itself is what meets the rival row.
    await expect(addDomain(env, actor, { domain: "race-win.test" })).rejects.toMatchObject({ status: 409, message: "domain claimed" });
  });

  it("removes the pending row when SES create throws", async () => {
    const a = await plainOwnerIn("dom-sesfail-host@example.com", "Dom SesFail Co", "dom-sesfail@example.com");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    vi.spyOn(memorySesIdentity, "create").mockRejectedValueOnce(new Error("ses unavailable"));

    await expect(addDomain(env, actor, { domain: "ses-fail.test" })).rejects.toThrow("ses unavailable");
    expect(await coreDb(env).select().from(sendingDomain).where(eq(sendingDomain.domain, "ses-fail.test"))).toHaveLength(0);
  });

  it("checks a domain against SES and refreshes the limits when its status changes", async () => {
    const a = await workspaceFor("dom-check@example.com", "Dom Check Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id } = await addDomain(env, actor, { domain: "check-me.test" });
    const aged = { ...(await snapshot(a.workspaceId))!, fetchedAt: 1 };
    await runInDurableObject(stubFor(a.workspaceId), (_instance, state) => state.storage.kv.put(LIMITS_KEY, aged));

    memorySesIdentity.preset("ap-south-1", "check-me.test", { verified: true, dkimStatus: "SUCCESS", dkimTokens: [] });
    await expect(checkDomain(env, actor, id)).resolves.toMatchObject({ status: "verified", dkimStatus: "success" });
    expect((await snapshot(a.workspaceId))!.fetchedAt).toBeGreaterThan(aged.fetchedAt);
  });

  it("lists a sender in the limits only while its domain is verified and it can send", async () => {
    const a = await workspaceFor("addr-send@example.com", "Addr Send Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const { id: domainId } = await addDomain(env, actor, { domain: "mail-send.test" });
    const { id } = await addAddress(env, actor, { appId, email: "hi@mail-send.test", kind: "sender" });

    expect((await snapshot(a.workspaceId))!.senders).not.toHaveProperty(["hi@mail-send.test"]);
    memorySesIdentity.preset("ap-south-1", "mail-send.test", { verified: true, dkimStatus: "SUCCESS", dkimTokens: [] });
    await checkDomain(env, actor, domainId);
    expect((await snapshot(a.workspaceId))!.senders).toHaveProperty(["hi@mail-send.test"]);

    await expect(listAddresses(env, actor)).resolves.toEqual([
      expect.objectContaining({ id, email: "hi@mail-send.test", appName: "Web", canSend: true }),
    ]);
  });

  it("keeps a member's personal mailbox out of the address list", async () => {
    const a = await workspaceFor("addr-personal@example.com", "Addr Personal Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "mail-personal.test" });
    const { id } = await addAddress(env, actor, { appId, email: "hi@mail-personal.test", kind: "sender" });
    await createPersonalAddress(env, { workspaceId: a.workspaceId, appId, email: "sam@mail-personal.test", ownerUserId: actor.userId!, displayName: "Sam" });

    expect((await listAddresses(env, actor)).map((r) => r.id)).toEqual([id]);
  });

  it("refuses an address on a domain the workspace does not own", async () => {
    const a = await workspaceFor("addr-foreign@example.com", "Addr Foreign Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await expect(addAddress(env, actor, { appId, email: "hi@other.org", kind: "sender" })).rejects.toMatchObject({
      status: 400,
      message: "address must use one of your domains",
    });
  });

  it("answers 404 for another workspace's address and leaves it unchanged", async () => {
    const a = await workspaceFor("addr-a@example.com", "Addr A Co");
    const b = await workspaceFor("addr-b@example.com", "Addr B Co");
    const actorA = await requireActor(env, headersFor(a.cookie), WRITE);
    const actorB = await requireActor(env, headersFor(b.cookie), WRITE);
    const { id: appB } = await addApp(env, actorB, { name: "Web", slug: "web" });
    await addDomain(env, actorB, { domain: "addr-b-own.test" });
    const { id } = await addAddress(env, actorB, { appId: appB, email: "hi@addr-b-own.test", kind: "inbox" });

    await expect(updateAddress(env, actorA, id, { displayName: "X" })).rejects.toMatchObject({ status: 404 });
    await expect(removeAddress(env, actorA, id)).rejects.toMatchObject({ status: 404 });
    const [row] = await coreDb(env).select().from(address).where(eq(address.id, id));
    expect(row).toMatchObject({ canSend: false });
  });

  it("refuses to remove a personal mailbox", async () => {
    const a = await workspaceFor("addr-pers@example.com", "Addr Pers Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const [row] = await coreDb(env)
      .insert(address)
      .values({ workspaceId: a.workspaceId, appId, email: "p@pers-own.test", kind: "personal", ownerUserId: actor.userId })
      .returning();
    await expect(removeAddress(env, actor, row.id)).rejects.toThrow("personal mailbox");
    expect(await coreDb(env).select().from(address).where(eq(address.id, row.id))).toHaveLength(1);
  });

  it("removes an address's grants before the address", async () => {
    const a = await workspaceFor("addr-grant@example.com", "Addr Grant Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "grant-own.test" });
    const { id } = await addAddress(env, actor, { appId, email: "g@grant-own.test", kind: "both" });
    const [owner] = await securityDb(env)
      .select({ id: member.id })
      .from(member)
      .where(eq(member.organizationId, a.workspaceId));
    await createAddressGrant(env, { workspaceId: a.workspaceId, addressId: id, memberId: owner.id });

    await removeAddress(env, actor, id);
    expect(await securityDb(env).select().from(addressGrant).where(eq(addressGrant.addressId, id))).toHaveLength(0);
    expect(await coreDb(env).select().from(address).where(eq(address.id, id))).toHaveLength(0);
  });

  it("swallows a failed limits refresh, logs its cause and leaks no address into the logs", async () => {
    const failing = {
      ...env,
      CLIENT: {
        idFromName: () => {
          throw new Error("boom g@leak.test");
        },
      },
    } as unknown as typeof env;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(refreshWorkspaceLimits(failing, "wsp_logs")).resolves.toBeUndefined();
    const logged = JSON.stringify(errors.mock.calls);
    expect(logged).toContain("boom");
    expect(logged).not.toContain("g@leak.test");
  });

  it("requires a verified domain for an inbox or both address, but lets a sender go out on a pending one", async () => {
    const a = await plainOwnerIn("addr-verify-host@example.com", "Addr Verify Co", "addr-verify@example.com");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "verify-gate.test" });

    await expect(addAddress(env, actor, { appId, email: "in@verify-gate.test", kind: "inbox" })).rejects.toMatchObject({
      status: 409,
      message: "domain not verified",
    });
    await expect(addAddress(env, actor, { appId, email: "both@verify-gate.test", kind: "both" })).rejects.toMatchObject({
      status: 409,
      message: "domain not verified",
    });
    await expect(addAddress(env, actor, { appId, email: "out@verify-gate.test", kind: "sender" })).resolves.toMatchObject({});
  });

  it("maps an address unique-index race to 409 instead of a 500", async () => {
    const a = await workspaceFor("addr-race@example.com", "Addr Race Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "addr-race.test" });
    await coreDb(env).insert(address).values({ workspaceId: a.workspaceId, appId, email: "taken@addr-race.test", kind: "sender" });

    await expect(addAddress(env, actor, { appId, email: "taken@addr-race.test", kind: "sender" })).rejects.toMatchObject({
      status: 409,
      message: "address already exists",
    });
  });

  it("turns sending on for a new sender or both address and off for an inbox", async () => {
    const a = await workspaceFor("addr-cansend@example.com", "Addr Cansend Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "cansend-default.test" });

    const sender = await addAddress(env, actor, { appId, email: "s@cansend-default.test", kind: "sender" });
    const both = await addAddress(env, actor, { appId, email: "b@cansend-default.test", kind: "both" });
    const inbox = await addAddress(env, actor, { appId, email: "i@cansend-default.test", kind: "inbox" });

    const rows = await coreDb(env).select().from(address).where(eq(address.workspaceId, a.workspaceId));
    const canSendById = Object.fromEntries(rows.map((r) => [r.id, r.canSend]));
    expect(canSendById[sender.id]).toBe(true);
    expect(canSendById[both.id]).toBe(true);
    expect(canSendById[inbox.id]).toBe(false);
  });

  it("ignores canSend on add and update: sending follows the kind", async () => {
    const a = await workspaceFor("addr-cansend-off@example.com", "Addr Cansend Off Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "cansend-explicit.test" });
    const flag = async (id: string) => (await coreDb(env).select().from(address).where(eq(address.id, id)))[0].canSend;

    const sender = await addAddress(env, actor, { appId, email: "s@cansend-explicit.test", kind: "sender", canSend: false } as never);
    const inbox = await addAddress(env, actor, { appId, email: "i@cansend-explicit.test", kind: "inbox", canSend: true } as never);
    expect(await flag(sender.id)).toBe(true);
    expect(await flag(inbox.id)).toBe(false);

    await updateAddress(env, actor, sender.id, { canSend: false } as never);
    await updateAddress(env, actor, inbox.id, { canSend: true } as never);
    expect(await flag(sender.id)).toBe(true);
    expect(await flag(inbox.id)).toBe(false);
  });

  it("backfills sending on for send-only and both addresses and off for inboxes", async () => {
    const a = await workspaceFor("addr-backfill@example.com", "Addr Backfill Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "backfill.test" });
    const s = await addAddress(env, actor, { appId, email: "s@backfill.test", kind: "sender" });
    const b = await addAddress(env, actor, { appId, email: "b@backfill.test", kind: "both" });
    const i = await addAddress(env, actor, { appId, email: "i@backfill.test", kind: "inbox" });
    await coreDb(env).update(address).set({ canSend: false }).where(eq(address.workspaceId, a.workspaceId));
    await coreDb(env).update(address).set({ canSend: true }).where(eq(address.id, i.id));

    await env.CORE_DB.prepare(backfill).run();
    const rows = await coreDb(env).select().from(address).where(eq(address.workspaceId, a.workspaceId));
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.canSend]));
    expect(byId).toEqual({ [s.id]: true, [b.id]: true, [i.id]: false });
  });

  it("hides Domains from the billing role and shows it a not-allowed message on a direct visit", async () => {
    const owner = await workspaceFor("dom-nav-owner@example.com", "Dom Nav Co");
    const billing = await addMember(owner.workspaceId, "dom-nav-billing@example.com", "billing");

    const ownerPage = await SELF.fetch(`${ORIGIN}/domains`, { redirect: "manual", headers: { cookie: owner.cookie } });
    expect(ownerPage.status).toBe(200);
    expect(await ownerPage.text()).toContain('href="/domains"');

    const res = await SELF.fetch(`${ORIGIN}/domains`, { redirect: "manual", headers: { cookie: billing } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Not available to your role");
    expect(html).not.toContain('href="/domains"');
  });

  it("lists domains in a table, and gives each its own page with records and addresses", async () => {
    const owner = await workspaceFor("dom-entity@example.com", "Dom Entity Co");
    const actor = await requireActor(env, headersFor(owner.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const { id } = await addDomain(env, actor, { domain: "entity-pending.test" });
    await addAddress(env, actor, { appId, email: "hi@entity-pending.test", kind: "sender" });
    const page = async (path: string) => (await SELF.fetch(`${ORIGIN}${path}`, { redirect: "manual", headers: { cookie: owner.cookie } })).text();

    const list = await page("/domains");
    expect(list).toContain("<table");
    expect(list).toContain(`href="/domains/${id}"`);

    const records = await page(`/domains/${id}`);
    for (const n of [1, 2, 3]) expect(records).toContain(`aria-label="Copy value of DKIM record ${n}"`);
    for (const n of [1, 2]) expect(records).toContain(`aria-label="Copy value of SPF record ${n}"`);
    expect(records).toContain("Check records");

    const addresses = await page(`/domains/${id}?tab=addresses`);
    expect(addresses).toContain("hi@entity-pending.test");
    expect(addresses).toContain("Send only");

    expect(await page("/domains/dom_missing")).toContain("Domain not found");
  });

  it("does not open another workspace's domain", async () => {
    const a = await workspaceFor("dom-page-a@example.com", "Dom Page A");
    const b = await workspaceFor("dom-page-b@example.com", "Dom Page B");
    const { id } = await addDomain(env, await requireActor(env, headersFor(a.cookie), WRITE), { domain: "dom-page-a.test" });
    await expect(openDomain(env, await requireActor(env, headersFor(b.cookie), WRITE), id)).rejects.toMatchObject({ status: 404 });
  });

  it("shows an address's facts under the title, with no card for Mail or App", async () => {
    const owner = await workspaceFor("dom-facts@example.com", "Dom Facts Co");
    const actor = await requireActor(env, headersFor(owner.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    memorySesIdentity.preset("ap-south-1", "facts.test", { verified: true, dkimStatus: "SUCCESS", dkimTokens: ["t"] });
    await addDomain(env, actor, { domain: "facts.test" });
    const { id } = await addAddress(env, actor, { appId, email: "hi@facts.test", kind: "both" });

    const html = await (await SELF.fetch(`${ORIGIN}/domains/addresses/${id}`, { headers: { cookie: owner.cookie } })).text();
    expect(html).toContain('data-slot="description-list"');
    expect(html).toMatch(/<h3[^>]*>General<\/h3>/);
    expect(html).not.toMatch(/<h3[^>]*>(Mail|App)<\/h3>/);
    for (const text of [">Domain status<", ">Web<", ">Add access<"]) expect(html).toContain(text);
  });

  it("shows a member no domains or addresses, only the denied state", async () => {
    const owner = await workspaceFor("dom-ro-owner@example.com", "Dom Ro Co");
    const ownerActor = await requireActor(env, headersFor(owner.cookie), WRITE);
    const { id: appId } = await addApp(env, ownerActor, { name: "Web", slug: "web" });
    await addDomain(env, ownerActor, { domain: "readonly-view.test" });
    await addAddress(env, ownerActor, { appId, email: "hi@readonly-view.test", kind: "sender" });
    const member = await addMember(owner.workspaceId, "dom-ro-member@example.com", "member");

    const ownerHtml = await (await SELF.fetch(`${ORIGIN}/domains`, { redirect: "manual", headers: { cookie: owner.cookie } })).text();
    expect(ownerHtml).toContain("Add domain");

    const res = await SELF.fetch(`${ORIGIN}/domains`, { redirect: "manual", headers: { cookie: member } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Not available to your role");
    expect(html).not.toContain("hi@readonly-view.test");
    expect(html).not.toContain("readonly-view.test");
  });
});

describe("self-serve sending domain cap", { timeout: 60_000 }, () => {
  it("caps a self-serve workspace at three sending domains and leaves a platform-made workspace alone", async () => {
    const cookie = await cookieFor("dom-cap-self@example.com", "user");
    const selfServe = await createWorkspace(cookie, "Dom Cap Self Co");
    await setActive(cookie, selfServe);
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    await addDomain(env, actor, { domain: "dom-cap-one.test" });
    await addDomain(env, actor, { domain: "dom-cap-two.test" });
    await addDomain(env, actor, { domain: "dom-cap-three.test" });
    await expect(addDomain(env, actor, { domain: "dom-cap-four.test" })).rejects.toMatchObject({
      status: 409,
      message: "domain limit reached",
    });

    const admin = await workspaceFor("dom-cap-admin@example.com", "Dom Cap Admin Co");
    const adminActor = await requireActor(env, headersFor(admin.cookie), WRITE);
    await addDomain(env, adminActor, { domain: "dom-cap-a.test" });
    await addDomain(env, adminActor, { domain: "dom-cap-b.test" });
  });
});

describe("pages that only need domain names", { timeout: 60_000 }, () => {
  it("do not ask the mail provider about each domain", async () => {
    const a = await workspaceFor("dom-names@example.com", "Dom Names Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    await addDomain(env, actor, { domain: "names-only.test" });
    const lookups = vi.spyOn(memorySesIdentity, "get");

    for (const path of ["/settings/members", "/domains/addresses/new"]) {
      const res = await SELF.fetch(`${ORIGIN}${path}`, { headers: { cookie: a.cookie } });
      expect(res.status).toBe(200);
      await res.text();
    }
    expect(lookups).not.toHaveBeenCalled();
  });
});

describe("the domain list", { timeout: 60_000 }, () => {
  it("does not ask the mail provider about any domain", async () => {
    const a = await workspaceFor("dom-lazy@example.com", "Dom Lazy Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    await addDomain(env, actor, { domain: "lazy-pending.test" });
    const lookups = vi.spyOn(memorySesIdentity, "get");
    expect(await listDomains(env, actor)).toHaveLength(1);
    expect(lookups).not.toHaveBeenCalled();
    await expect(domainRecords(env, actor, "dom_missing")).rejects.toMatchObject({ status: 404 });
  });
});

describe("the bounce domain", { timeout: 60_000 }, () => {
  const REGION = "ap-south-1";
  const live = { verified: true, dkimStatus: "SUCCESS" as const, dkimTokens: ["t"] };
  const publish = (name: string) => {
    memoryDns.preset(name, "MX", [`10 feedback-smtp.${REGION}.amazonses.com`]);
    memoryDns.preset(name, "TXT", ["v=spf1 include:amazonses.com ~all"]);
  };
  async function domainWith(name: string, identity: Parameters<typeof memorySesIdentity.preset>[2]) {
    const label = name.replace(".test", "");
    const a = await workspaceFor(`${label}@example.com`, label);
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    memorySesIdentity.preset(REGION, name, identity);
    const { id } = await addDomain(env, actor, { domain: name });
    const spf = async () => (await domainRecords(env, actor, id)).filter((r) => r.purpose === "spf");
    return { look: (label: string) => checkBounceName(env, actor, id, label), spf, open: () => openDomain(env, actor, id), set: (label: string) => setBounceDomain(env, actor, id, label), check: () => checkDomain(env, actor, id), mailFrom: async () => (await memorySesIdentity.get(REGION, name))?.mailFrom };
  }

  it("is set as soon as a domain is added, and never holds sending back", async () => {
    const d = await domainWith("bounce-new.test", live);
    expect(await d.mailFrom()).toMatchObject({ domain: "send.bounce-new.test" });
    expect(await d.check()).toMatchObject({ status: "verified", bounces: "missing" });
    expect((await d.spf()).map((r) => r.status)).toEqual(["missing", "missing"]);

    publish("send.bounce-new.test");
    expect((await d.spf()).map((r) => r.status)).toEqual(["found", "found"]);
    expect(await d.check()).toMatchObject({ status: "verified", bounces: "waiting" });
    expect(await d.mailFrom()).toMatchObject({ domain: "send.bounce-new.test" });
  });

  it("uses another name when send is taken by a different service", async () => {
    memoryDns.preset("send.bounce-taken.test", "MX", ["10 mx.other-service.test"]);
    const d = await domainWith("bounce-taken.test", live);
    expect(await d.mailFrom()).toMatchObject({ domain: "relay.bounce-taken.test" });
    expect((await d.spf()).map((r) => r.name)).toEqual(["relay.bounce-taken.test", "relay.bounce-taken.test"]);
  });

  it("shows and keeps a bounce domain that was set up before", async () => {
    const mailFrom = { domain: "mail.bounce-old.test", status: "SUCCESS" as const, rejectsWithoutMx: true };
    const d = await domainWith("bounce-old.test", { ...live, mailFrom });
    publish("send.bounce-old.test");
    expect((await d.spf()).map((r) => [r.name, r.status])).toEqual([
      ["mail.bounce-old.test", "verified"],
      ["mail.bounce-old.test", "verified"],
    ]);
    expect(await d.check()).toMatchObject({ bounces: "on" });
    expect(await d.mailFrom()).toEqual(mailFrom);
  });

  it("is left for a person to choose when other services use both names", async () => {
    for (const name of ["send", "relay"]) memoryDns.preset(`${name}.bounce-full.test`, "MX", ["10 mx.other-service.test"]);
    const d = await domainWith("bounce-full.test", live);
    expect(await d.check()).toMatchObject({ status: "verified", bounces: "missing" });
    expect(await d.mailFrom()).toBeNull();
  });

  it("checks the records of a new name without touching the one in use", async () => {
    const mailFrom = { domain: "send.bounce-next.test", status: "SUCCESS" as const, rejectsWithoutMx: false };
    const d = await domainWith("bounce-next.test", { ...live, mailFrom });
    expect(await d.look("Bounces")).toMatchObject({ bounceDomain: "bounces.bounce-next.test", records: [{ status: "missing" }, { status: "missing" }] });
    publish("bounces.bounce-next.test");
    expect((await d.look("bounces")).records.map((r) => r.status)).toEqual(["found", "found"]);
    expect(await d.mailFrom()).toEqual(mailFrom);
    await expect(d.look("no spaces")).rejects.toThrow("invalid bounce name");
  });

  it("starts over after the provider gave up, once its records exist", async () => {
    const d = await domainWith("bounce-late.test", { ...live, mailFrom: { domain: "send.bounce-late.test", status: "FAILED", rejectsWithoutMx: false } });
    expect(await d.check()).toMatchObject({ bounces: "missing" });
    expect(await d.mailFrom()).toMatchObject({ status: "FAILED" });
    expect((await d.open()).bounce).toEqual({ domain: "send.bounce-late.test", status: "failed" });
    publish("send.bounce-late.test");
    expect(await d.check()).toMatchObject({ bounces: "waiting" });
    expect(await d.mailFrom()).toMatchObject({ status: "PENDING" });
  });

  it("still adds and verifies the domain when the mail provider refuses the bounce domain, and tries again on a check", async () => {
    const refuse = vi.spyOn(memorySesIdentity, "setMailFrom").mockRejectedValue(new Error("AccessDenied"));
    const d = await domainWith("bounce-refused.test", live);
    publish("send.bounce-refused.test");
    expect(await d.check()).toMatchObject({ status: "verified", bounces: "refused" });
    refuse.mockRestore();
    expect(await d.check()).toMatchObject({ bounces: "waiting" });
    expect(await d.mailFrom()).toMatchObject({ domain: "send.bounce-refused.test" });
  });

  it("is set for a brand new domain too, which is still added when that is refused", async () => {
    const a = await workspaceFor("bounce-fresh@example.com", "bounce-fresh");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    await addDomain(env, actor, { domain: "bounce-fresh.test" });
    expect((await memorySesIdentity.get(REGION, "bounce-fresh.test"))?.mailFrom?.domain).toBe("send.bounce-fresh.test");
    vi.spyOn(memorySesIdentity, "setMailFrom").mockRejectedValueOnce(new Error("AccessDenied"));
    await addDomain(env, actor, { domain: "bounce-fresh2.test" });
    expect(await listDomains(env, actor)).toHaveLength(2);
  });

  it("can be named by hand, before its records exist and in place of another", async () => {
    const d = await domainWith("bounce-pick.test", live);
    expect((await d.open()).bounce).toEqual({ domain: "send.bounce-pick.test", status: "waiting" });
    await d.set(" Bounces ");
    expect((await d.open()).bounce).toEqual({ domain: "bounces.bounce-pick.test", status: "waiting" });
    expect((await d.spf()).map((r) => [r.name, r.status])).toEqual([
      ["bounces.bounce-pick.test", "missing"],
      ["bounces.bounce-pick.test", "missing"],
    ]);
    await d.set("mail");
    expect(await d.mailFrom()).toMatchObject({ domain: "mail.bounce-pick.test" });
    const set = vi.spyOn(memorySesIdentity, "setMailFrom");
    await d.set("mail");
    expect(set).not.toHaveBeenCalled();
  });

  it("refuses a bad name, a name that sends its own mail, and says so when the provider refuses", async () => {
    const d = await domainWith("bounce-bad.test", live);
    for (const bad of ["", "a.b", "-x", "a b", "a@b"]) await expect(d.set(bad)).rejects.toThrow("invalid bounce name");
    const own = await domainWith("bounce-own.test", live);
    await coreDb(env).insert(sendingDomain).values({ workspaceId: "wsp_bounce_x", domain: "news.bounce-own.test", sesRegion: REGION, status: "verified" });
    await expect(own.set("news")).rejects.toThrow("bounce name taken");
    vi.spyOn(memorySesIdentity, "setMailFrom").mockRejectedValueOnce(new Error("AccessDenied"));
    await expect(d.set("mail")).rejects.toThrow("bounce refused");
    expect(await d.mailFrom()).toMatchObject({ domain: "send.bounce-bad.test" });
  });

  it("can be named while adding the domain, which is still added when only the name is refused", async () => {
    const a = await workspaceFor("bounce-add@example.com", "bounce-add");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    await expect(addDomain(env, actor, { domain: "bounce-add.test", bounceName: "a.b" })).rejects.toThrow("invalid bounce name");
    expect(await listDomains(env, actor)).toHaveLength(0);

    expect(await addDomain(env, actor, { domain: "bounce-add.test", bounceName: "news" })).not.toHaveProperty("bounceRefused");
    expect((await memorySesIdentity.get(REGION, "bounce-add.test"))?.mailFrom?.domain).toBe("news.bounce-add.test");

    vi.spyOn(memorySesIdentity, "setMailFrom").mockRejectedValueOnce(new Error("AccessDenied"));
    expect(await addDomain(env, actor, { domain: "bounce-add2.test", bounceName: "news" })).toMatchObject({ bounceRefused: true });
    expect(await listDomains(env, actor)).toHaveLength(2);
  });
});
