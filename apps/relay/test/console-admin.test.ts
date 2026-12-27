import { env, runInDurableObject, SELF } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { requireActor, requirePlatformAdmin } from "../src/console/actor";
import { clientFor } from "../src/do/client";
import { joinWorkspace, listWorkspaces, rebuildMailList, setHealthOverride, workspaceHealth, setAudienceBinding, setWorkspaceInviteCap, setWorkspacePersonalRead, setWorkspaceQuota, setWorkspaceRegion, setWorkspaceStatus } from "../src/services/admin";
import { addApp, createKey } from "../src/services/apps";
import { addAddress, addDomain, checkDomain } from "../src/services/domains";
import { inviteMember } from "../src/services/members";
import { memorySesIdentity } from "../src/core/ses-identity";
import { securityDb } from "../src/db/security/client";
import { invitation, member, securityAudit, user, workspace } from "../src/db/security/schema";
import { errorText } from "../src/components/lib/error-text";
import { changedLimits, saveLimits, wholeNumber } from "../src/components/platform/limits";
import { addMember, cookieFor, createWorkspace, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const headersFor = (cookie: string) => new Headers({ cookie });
const WRITE = { permission: { sending: ["write"] }, write: true } as const;
const OPS = { userId: "usr_ops_test" };

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

afterEach(() => {
  vi.restoreAllMocks();
});

async function workspaceFor(email: string, name: string) {
  const cookie = await cookieFor(email, "admin");
  const workspaceId = await createWorkspace(cookie, name);
  await setActive(cookie, workspaceId);
  return { cookie, workspaceId };
}

// A workspace with a verified sender and an API key, ready to send over /api/v1/messages.
async function sendingWorkspace(email: string, name: string, domain: string) {
  const a = await workspaceFor(email, name);
  const actor = await requireActor(env, headersFor(a.cookie), WRITE);
  const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
  const { id: domainId } = await addDomain(env, actor, { domain });
  memorySesIdentity.preset("ap-south-1", domain, { verified: true, dkimStatus: "SUCCESS", dkimTokens: [] });
  await checkDomain(env, actor, domainId);
  const from = `hi@${domain}`;
  await addAddress(env, actor, { appId, email: from, kind: "sender" });
  const key = await createKey(env, actor, { appId, name: "test" });
  return { ...a, from, secret: key.secret };
}

const sendRequest = (secret: string, from: string) =>
  SELF.fetch(`${ORIGIN}/api/v1/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ stream: "transactional", from, to: "guest@x.com", subject: "Hi", html: "<p>hi</p>", text: "hi" }),
  });

describe("console platform admin", { timeout: 60_000 }, () => {
  it("lists each workspace with its status, quota, sends this month and member count", async () => {
    const a = await workspaceFor("adm-list@example.com", "adm-list-co");

    const rows = await listWorkspaces(env);
    expect(rows).toContainEqual(
      expect.objectContaining({ id: a.workspaceId, slug: "adm-list-co", status: "active", quota: 10000, members: 1, sentThisMonth: 0 }),
    );
  });

  it("lists when a suspended workspace was suspended and when its inbound mail stops, and nulls for an active one", async () => {
    const active = await workspaceFor("adm-susp-list@example.com", "adm-susp-list-co");
    const suspended = await workspaceFor("adm-susp-at@example.com", "adm-susp-at-co");
    await setWorkspaceStatus(env, OPS, suspended.workspaceId, "suspended");

    const rows = await listWorkspaces(env);
    const activeRow = rows.find((r) => r.id === active.workspaceId);
    const suspendedRow = rows.find((r) => r.id === suspended.workspaceId);
    expect(activeRow).toMatchObject({ suspendedAt: null, inboundUntil: null });
    expect(suspendedRow?.suspendedAt).toBeTypeOf("number");
    expect(suspendedRow?.inboundUntil).toBe((suspendedRow?.suspendedAt ?? 0) + 7 * 24 * 60 * 60 * 1000);
  });

  it("keeps the first suspended_at when a suspended workspace is suspended again", async () => {
    const a = await workspaceFor("adm-resusp@example.com", "adm-resusp-co");
    await setWorkspaceStatus(env, OPS, a.workspaceId, "suspended");
    const first = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await securityDb(env).update(workspace).set({ suspendedAt: first }).where(eq(workspace.id, a.workspaceId));
    await setWorkspaceStatus(env, OPS, a.workspaceId, "suspended");
    const [row] = await securityDb(env).select({ at: workspace.suspendedAt }).from(workspace).where(eq(workspace.id, a.workspaceId));
    expect(row?.at?.getTime()).toBe(first.getTime());
    await setWorkspaceStatus(env, OPS, a.workspaceId, "active");
    const [after] = await securityDb(env).select({ at: workspace.suspendedAt }).from(workspace).where(eq(workspace.id, a.workspaceId));
    expect(after?.at).toBeNull();
  });

  it("answers 404 to a workspace member who is not a platform admin", async () => {
    const host = await workspaceFor("adm-host@example.com", "adm-host-co");
    const plain = await addMember(host.workspaceId, "adm-plain@example.com", "owner");

    const res = await SELF.fetch(`${ORIGIN}/admin`, { headers: { cookie: plain } });
    expect(res.status).toBe(404);
    await expect(requirePlatformAdmin(env, headersFor(plain))).rejects.toMatchObject({ status: 404 });
  });

  it("suspending writes the audit row and the workspace's key returns 401; resuming restores it", async () => {
    const a = await sendingWorkspace("adm-susp@example.com", "adm-susp-co", "adm-susp.test");
    vi.spyOn(env.SEND, "send").mockResolvedValue(undefined as never);

    await setWorkspaceStatus(env, OPS, a.workspaceId, "suspended");
    const [audit] = await securityDb(env)
      .select({ action: securityAudit.action })
      .from(securityAudit)
      .where(and(eq(securityAudit.action, "workspace.suspend"), eq(securityAudit.workspaceId, a.workspaceId)));
    expect(audit).toEqual({ action: "workspace.suspend" });
    expect((await sendRequest(a.secret, a.from)).status).toBe(401);

    await setWorkspaceStatus(env, OPS, a.workspaceId, "active");
    expect((await sendRequest(a.secret, a.from)).status).toBe(202);
  });

  it("a quota of 1 refuses the second send at once, because the limits snapshot is refreshed", async () => {
    const a = await sendingWorkspace("adm-quota@example.com", "adm-quota-co", "adm-quota.test");
    vi.spyOn(env.SEND, "send").mockResolvedValue(undefined as never);

    await setWorkspaceQuota(env, OPS, a.workspaceId, 1);
    expect((await sendRequest(a.secret, a.from)).status).toBe(202);
    const second = await sendRequest(a.secret, a.from);
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ error: "quota_exceeded" });
  });

  it("sets a workspace's SES region, segments it, and refuses an unknown region", async () => {
    const a = await workspaceFor("adm-region@example.com", "adm-region-co");
    await setWorkspaceRegion(env, OPS, a.workspaceId, "us-east-1");
    const row = (await listWorkspaces(env)).find((w) => w.id === a.workspaceId);
    expect(row?.sesRegion).toBe("us-east-1");
    await expect(setWorkspaceRegion(env, OPS, a.workspaceId, "eu-west-9")).rejects.toMatchObject({ status: 400 });
  });

  it("refuses a quota that is not a non-negative integer", async () => {
    const a = await workspaceFor("adm-bad-quota@example.com", "adm-bad-quota-co");
    await expect(setWorkspaceQuota(env, OPS, a.workspaceId, -1)).rejects.toMatchObject({ status: 400 });
    await expect(setWorkspaceQuota(env, OPS, a.workspaceId, 1.5)).rejects.toMatchObject({ status: 400 });
  });

  it("renders the admin page for a platform admin, listing the workspace slug", async () => {
    const a = await workspaceFor("adm-page@example.com", "adm-page-co");

    const res = await SELF.fetch(`${ORIGIN}/admin`, { headers: { cookie: a.cookie } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("adm-page-co");
  });

  it("opens the admin page for a platform admin with no workspace membership, and still redirects a plain user", async () => {
    await workspaceFor("adm-bare-host@example.com", "adm-bare-co");
    const bare = await cookieFor("adm-bare@example.com", "admin");

    const page = await SELF.fetch(`${ORIGIN}/admin`, { redirect: "manual", headers: { cookie: bare } });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("adm-bare-co");

    const plain = await cookieFor("adm-bare-user@example.com", "user");
    const res = await SELF.fetch(`${ORIGIN}/admin`, { redirect: "manual", headers: { cookie: plain } });
    expect([302, 307]).toContain(res.status);
    expect(res.headers.get("location")).toBe("/no-workspace");
  });
});

describe("console platform admin invite cap", { timeout: 60_000 }, () => {
  const INVITE = { permission: { invitation: ["create"] }, write: true } as const;

  async function seedInvites(workspaceId: string, inviterId: string, count: number) {
    for (let i = 0; i < count; i++) {
      await securityDb(env).insert(invitation).values({
        organizationId: workspaceId,
        email: `seed-cap-${workspaceId}-${i}@x.test`,
        role: "member",
        status: "pending",
        expiresAt: new Date(Date.now() + 2 * 86_400_000),
        inviterId,
      });
    }
  }

  it("lets a platform admin raise one workspace's daily invite cap and writes the audit row", async () => {
    const a = await workspaceFor("adm-invite-cap@example.com", "adm-invite-cap-co");
    const [owner] = await securityDb(env).select({ id: user.id }).from(user).where(eq(user.email, "adm-invite-cap@example.com"));
    await seedInvites(a.workspaceId, owner.id, 20);
    const actor = await requireActor(env, headersFor(a.cookie), INVITE);

    await expect(
      inviteMember(env, actor, headersFor(a.cookie), { email: "cap-default@x.test", role: "member" }),
    ).rejects.toMatchObject({ status: 429, message: "invite limit reached" });

    await setWorkspaceInviteCap(env, OPS, a.workspaceId, 25);
    expect((await listWorkspaces(env)).find((r) => r.id === a.workspaceId)?.invitesPerDay).toBe(25);
    await expect(
      inviteMember(env, actor, headersFor(a.cookie), { email: "cap-raised@x.test", role: "member" }),
    ).resolves.toEqual({ id: expect.any(String) });

    const [audit] = await securityDb(env)
      .select({ action: securityAudit.action, target: securityAudit.target })
      .from(securityAudit)
      .where(and(eq(securityAudit.action, "workspace.invite_cap"), eq(securityAudit.workspaceId, a.workspaceId)));
    expect(audit).toEqual({ action: "workspace.invite_cap", target: a.workspaceId });
  });

  it("refuses a cap outside 1 to 10000 with a fixed 400", async () => {
    const a = await workspaceFor("adm-bad-invite-cap@example.com", "adm-bad-invite-cap-co");
    for (const cap of [0, 10_001, 1.5]) {
      await expect(setWorkspaceInviteCap(env, OPS, a.workspaceId, cap)).rejects.toMatchObject({ status: 400, message: "invalid input" });
    }
  });
});

describe("personal mailbox read setting (super admin)", () => {
  it("lets a platform admin turn it off, and writes the audit row", async () => {
    const a = await workspaceFor("adm-personal@example.com", "adm-personal-co");
    expect((await listWorkspaces(env)).find((r) => r.id === a.workspaceId)?.adminsReadPersonal).toBe(true);
    await setWorkspacePersonalRead(env, OPS, a.workspaceId, false);
    expect((await listWorkspaces(env)).find((r) => r.id === a.workspaceId)?.adminsReadPersonal).toBe(false);
    const [audit] = await securityDb(env)
      .select({ data: securityAudit.data })
      .from(securityAudit)
      .where(and(eq(securityAudit.action, "workspace.personal_read"), eq(securityAudit.workspaceId, a.workspaceId)));
    expect(audit).toBeDefined();
  });

  it("is not reachable by a workspace owner who is not a platform admin", async () => {
    const host = await workspaceFor("adm-personal-host@example.com", "adm-personal-host-co");
    const owner = await addMember(host.workspaceId, "adm-personal-own@example.com", "owner");
    await expect(requirePlatformAdmin(env, headersFor(owner), { write: true })).rejects.toMatchObject({ status: 404 });
  });
});

describe("audience binding (super admin)", () => {
  it("refuses an unknown binding, and an app outside the workspace", async () => {
    const a = await workspaceFor("bind-a@example.com", "Bind A Co");
    const actor = await requireActor(env, headersFor(a.cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const admin = { userId: actor.userId as string };
    await expect(setAudienceBinding(env, admin, a.workspaceId, appId, "MAIL")).rejects.toThrow("unknown binding");
    await expect(setAudienceBinding(env, admin, "ws_not_mine", appId, "TIFFIN_AUDIENCE")).rejects.toMatchObject({ status: 404 });
    expect(await setAudienceBinding(env, admin, a.workspaceId, appId, "TIFFIN_AUDIENCE")).toEqual({ secret: null });
    expect(await setAudienceBinding(env, admin, a.workspaceId, appId, "GHARKA_AUDIENCE")).toEqual({ secret: null });
  });
});

describe("admin limits form", { timeout: 60_000 }, () => {
  const before = { region: "ap-south-1", quota: 10000, dailyQuota: 500, inviteCap: 20 };

  it("changedLimits returns only the changed keys", () => {
    expect(changedLimits(before, { ...before })).toEqual([]);
    expect(changedLimits(before, { ...before, quota: 0 })).toEqual(["quota"]);
    expect(changedLimits(before, { ...before, dailyQuota: 0 })).toEqual(["dailyQuota"]);
    expect(changedLimits(before, { region: "us-east-1", quota: 10000, dailyQuota: 500, inviteCap: 5 })).toEqual(["region", "inviteCap"]);
  });

  it("keeps saving after one save fails and names the failed one", async () => {
    const saved: string[] = [];
    const failed = await saveLimits(["region", "quota", "inviteCap"], async (key) => {
      if (key === "quota") throw new Error("invalid quota");
      saved.push(key);
    });
    expect(failed).toEqual([`monthly quota: ${errorText(new Error("invalid quota"))}`]);
    expect(saved).toEqual(["region", "inviteCap"]);
  });

  it("reads an empty or fractional number as invalid, never as 0", () => {
    expect(["", "  ", "1.5", "-1", "x"].map((v) => wholeNumber(v, 0))).toEqual([null, null, null, null, null]);
    expect([wholeNumber("0", 0), wholeNumber("51", 1, 50)]).toEqual([0, null]);
  });

  it("has no password form on the settings page", async () => {
    const a = await workspaceFor("adm-no-pass@example.com", "adm-no-pass-co");
    const res = await SELF.fetch(`${ORIGIN}/settings`, { headers: { cookie: a.cookie } });
    const html = await res.text();
    expect(html).toContain("Workspace name");
    expect(html).not.toContain("New password");
  });
});

describe("mail list rebuild (super admin)", () => {
  it("rebuilds the list rows from stored mail and writes the audit row", async () => {
    const a = await workspaceFor("adm-rebuild@example.com", "adm-rebuild-co");
    const stub = clientFor(env, a.workspaceId);
    await stub.ping(a.workspaceId);
    await runInDurableObject(stub, (_i, state) => {
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, subject, text, address_id, thread_id, created_at, updated_at) VALUES ('msg_rebuild00001', 'app_x', 'in', 'transactional', 'sent', 'Hi', 'hi', 'adr_x', 'thr_rebuild1', 5, 5)",
      );
      expect(state.storage.sql.exec("SELECT count(*) AS n FROM thread_summary").one().n).toBe(0);
    });
    expect(await rebuildMailList(env, OPS, a.workspaceId)).toEqual({ conversations: 1 });
    const [audit] = await securityDb(env)
      .select({ id: securityAudit.id })
      .from(securityAudit)
      .where(and(eq(securityAudit.action, "workspace.mail_list_rebuild"), eq(securityAudit.workspaceId, a.workspaceId)));
    expect(audit).toBeDefined();
  });
});

describe("joining a workspace (super admin)", () => {
  it("makes the super admin a visible admin member once, who can then add a domain that is already set up", async () => {
    const db = securityDb(env);
    const workspaceId = "wsp_join_test";
    await db.insert(workspace).values({ id: workspaceId, name: "Join Co", slug: "join-co" });
    const owner = await addMember(workspaceId, "join-owner@example.com", "owner");
    const cookie = await cookieFor("join-ops@example.com", "admin");
    const [ops] = await db.select({ id: user.id }).from(user).where(eq(user.email, "join-ops@example.com"));

    await joinWorkspace(env, { userId: ops.id }, workspaceId);
    await joinWorkspace(env, { userId: ops.id }, workspaceId);
    const rows = await db.select({ role: member.role }).from(member).where(and(eq(member.organizationId, workspaceId), eq(member.userId, ops.id)));
    expect(rows).toEqual([{ role: "admin" }]);
    const audits = await db.select({ actor: securityAudit.actorUserId }).from(securityAudit).where(and(eq(securityAudit.action, "workspace.join"), eq(securityAudit.workspaceId, workspaceId)));
    expect(audits).toEqual([{ actor: ops.id }]);

    memorySesIdentity.preset("ap-south-1", "join-co.test", { verified: true, dkimStatus: "SUCCESS", dkimTokens: [] });
    await expect(addDomain(env, await requireActor(env, headersFor(owner), WRITE), { domain: "join-co.test" })).rejects.toThrow("domain registered");
    await setActive(cookie, workspaceId);
    await expect(addDomain(env, await requireActor(env, headersFor(cookie), WRITE), { domain: "join-co.test" })).resolves.toMatchObject({ id: expect.any(String) });
  });

  it("refuses an unknown workspace", async () => {
    await expect(joinWorkspace(env, OPS, "wsp_missing")).rejects.toThrow("not found");
  });
});

describe("sending health hold", () => {
  it("reports the recent rates, lifts the hold for a day and records who did it", async () => {
    const { workspaceId } = await workspaceFor("health-admin@example.com", "Health Co");
    expect(await workspaceHealth(env, workspaceId)).toEqual({ sent: 0, bounced: 0, complained: 0, level: "ok", reason: null, rates: null, overrideUntil: null, reviewAt: null });

    const until = await setHealthOverride(env, OPS, workspaceId, true);
    expect(until).toBeGreaterThan(Date.now());
    expect(await workspaceHealth(env, workspaceId)).toMatchObject({ overrideUntil: until });
    expect(await setHealthOverride(env, OPS, workspaceId, false)).toBeNull();

    const rows = await securityDb(env).select({ data: securityAudit.data }).from(securityAudit).where(and(eq(securityAudit.action, "workspace.health_override"), eq(securityAudit.workspaceId, workspaceId)));
    expect(rows.map((r) => JSON.parse(r.data ?? "{}").on)).toEqual([true, false]);
  });

  it("refuses an unknown workspace", async () => {
    await expect(workspaceHealth(env, "wsp_missing")).rejects.toThrow();
  });
});
