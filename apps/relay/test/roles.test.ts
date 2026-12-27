import { env, SELF } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../src/auth";
import { securityDb } from "../src/db/security/client";
import { member, organizationRole, securityAudit, user } from "../src/db/security/schema";
import { addMember, BASE, cookieFor, createWorkspace, headersFor, json, ORIGIN, setActive, signIn } from "./console-helpers";
import { applyMigrations } from "./migrate";
import { requireActor } from "../src/console/actor";
import { createRole, deleteRole, listRoles } from "../src/services/roles";
import { inviteMember, listPeople, removeMember, setMemberAccess } from "../src/services/members";
import { roleInput } from "../src/console/schemas";
import { hiddenRole } from "../src/shared/roles";
import { loadGrants } from "../src/auth/role-grants";
import { ORG_PERMISSIONS, allows, type Permission } from "../src/shared/permissions";

const db = securityDb(env);

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

async function ownerWorkspace(email: string, slug: string) {
  const cookie = await cookieFor(email, "user");
  const workspaceId = await createWorkspace(cookie, slug);
  await setActive(cookie, workspaceId);
  return { cookie, workspaceId };
}

async function memberIdOf(workspaceId: string, email: string): Promise<string> {
  const [row] = await db
    .select({ id: member.id })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, workspaceId), eq(user.email, email)));
  return row.id;
}

const post = (cookie: string, path: string, body: unknown) =>
  SELF.fetch(`${BASE}${path}`, { method: "POST", headers: { ...json, cookie, origin: ORIGIN }, body: JSON.stringify(body) });

describe("dynamic access control", () => {
  it("creates a custom role through better-auth", async () => {
    const { cookie, workspaceId } = await ownerWorkspace("roles-owner1@example.com", "roles-one");
    await createAuth(env).api.createOrgRole({ headers: headersFor(cookie), body: { role: "support", permission: { campaign: ["read"] } } });
    const rows = await db.select().from(organizationRole).where(eq(organizationRole.organizationId, workspaceId));
    expect(rows).toHaveLength(1);
    expect(rows[0].id.startsWith("rol_")).toBe(true);
    expect(JSON.parse(rows[0].permission)).toEqual({ campaign: ["read"] });
  });

  it("refuses role endpoints over HTTP", async () => {
    const { cookie } = await ownerWorkspace("roles-owner2@example.com", "roles-two");
    for (const path of ["/organization/create-role", "/organization/update-role", "/organization/delete-role"]) {
      const res = await post(cookie, path, { role: "member", roleName: "member", permission: { campaign: ["send"] } });
      expect(res.status, path).toBe(400);
    }
  });

  it("refuses someone else's hidden role over HTTP", async () => {
    const { cookie, workspaceId } = await ownerWorkspace("roles-owner3@example.com", "roles-three");
    await addMember(workspaceId, "roles-a@example.com", "member");
    await addMember(workspaceId, "roles-b@example.com", "member");
    const a = await memberIdOf(workspaceId, "roles-a@example.com");
    const b = await memberIdOf(workspaceId, "roles-b@example.com");
    const res = await post(cookie, "/organization/update-member-role", { memberId: a, role: ["member", hiddenRole(b)] });
    expect(res.status).toBe(400);
  });
});

describe("grants parity", () => {
  it("relay and better-auth agree for a custom role", async () => {
    const { cookie, workspaceId } = await ownerWorkspace("roles-owner4@example.com", "roles-four");
    await createAuth(env).api.createOrgRole({ headers: headersFor(cookie), body: { role: "support", permission: { campaign: ["read", "send"] } } });
    const memberCookie = await addMember(workspaceId, "roles-c@example.com", "member");
    const id = await memberIdOf(workspaceId, "roles-c@example.com");
    await db.update(member).set({ role: "support" }).where(eq(member.id, id));
    const grants = await loadGrants(env, workspaceId, "support");
    for (const [resource, actions] of Object.entries(ORG_PERMISSIONS)) {
      for (const action of Object.keys(actions)) {
        const need = { [resource]: [action] } as Permission;
        const ba = await createAuth(env).api.hasPermission({ headers: headersFor(memberCookie), body: { permissions: need as Record<string, string[]> } });
        expect(allows(grants, need), `${resource}:${action}`).toBe(ba.success);
      }
    }
  });
});

describe("roles service", () => {
  async function setup(slug: string) {
    const { cookie, workspaceId } = await ownerWorkspace(`${slug}-owner@example.com`, slug);
    const headers = headersFor(cookie);
    return { headers, workspaceId, p: await requireActor(env, headers) };
  }

  it("lists built-ins then custom roles, hiding x- roles", async () => {
    const { headers, workspaceId, p } = await setup("roles-list");
    await createRole(env, p, headers, { name: "support", statements: { campaign: ["read"] } });
    await db.insert(organizationRole).values({ organizationId: workspaceId, role: hiddenRole("mbr_X"), permission: "{}" });
    const names = (await listRoles(env, p)).map((r) => r.name);
    expect(names).toEqual(["owner", "admin", "member", "billing", "support"]);
  });

  it("refuses a built-in or reserved name", () => {
    for (const name of ["Admin", "x-foo", "a,b", ""]) {
      expect(roleInput.safeParse({ name, statements: { campaign: ["read"] } }).success, name).toBe(false);
    }
    expect(roleInput.safeParse({ name: "Support", statements: { campaign: ["read"] } }).data?.name).toBe("support");
    expect(roleInput.safeParse({ name: "support", statements: { campaign: ["fly"] } }).success).toBe(false);
  });

  it("cannot grant beyond own permissions", async () => {
    const { workspaceId } = await setup("roles-grant");
    const adminCookie = await addMember(workspaceId, "roles-grant-admin@example.com", "admin");
    const headers = headersFor(adminCookie);
    const p = await requireActor(env, headers);
    await expect(createRole(env, p, headers, { name: "boss", statements: { organization: ["delete"] } })).rejects.toThrow("forbidden");
  });

  it("refuses deleting a role in use, then allows it once unassigned", async () => {
    const { headers, workspaceId, p } = await setup("roles-del");
    const { id } = await createRole(env, p, headers, { name: "support", statements: { campaign: ["read"] } });
    await addMember(workspaceId, "roles-del-m@example.com", "member");
    const mid = await memberIdOf(workspaceId, "roles-del-m@example.com");
    await db.update(member).set({ role: "support" }).where(eq(member.id, mid));
    await expect(deleteRole(env, p, headers, id)).rejects.toThrow("role in use");
    expect((await listRoles(env, p)).find((r) => r.name === "support")?.members).toBe(1);
    await db.update(member).set({ role: "member" }).where(eq(member.id, mid));
    await deleteRole(env, p, headers, id);
    expect((await listRoles(env, p)).some((r) => r.name === "support")).toBe(false);
  });
});

describe("member access", () => {
  async function team(slug: string) {
    const { cookie, workspaceId } = await ownerWorkspace(`${slug}-owner@example.com`, slug);
    const headers = headersFor(cookie);
    const p = await requireActor(env, headers);
    const aCookie = await addMember(workspaceId, `${slug}-a@example.com`, "member");
    await addMember(workspaceId, `${slug}-b@example.com`, "member");
    const a = await memberIdOf(workspaceId, `${slug}-a@example.com`);
    return { headers, workspaceId, p, a, aCookie, bCookie: await signInAgain(`${slug}-b@example.com`, workspaceId) };
  }
  const signInAgain = async (email: string, workspaceId: string) => {
    const cookie = await signIn(email);
    await setActive(cookie, workspaceId);
    return cookie;
  };
  const hidden = (workspaceId: string, memberId: string) =>
    db.select().from(organizationRole).where(and(eq(organizationRole.organizationId, workspaceId), eq(organizationRole.role, hiddenRole(memberId))));
  const SEND = { permission: { campaign: ["send"] } } as const;

  it("extras apply to one member only", async () => {
    const { headers, p, a, aCookie, bCookie } = await team("acc-one");
    await setMemberAccess(env, p, headers, { memberId: a, role: "member", extras: { campaign: ["send"] } });
    await expect(requireActor(env, headersFor(aCookie), SEND)).resolves.toBeTruthy();
    await expect(requireActor(env, headersFor(bCookie), SEND)).rejects.toThrow("forbidden");
  });

  it("keeps extras when the main role changes", async () => {
    const { headers, workspaceId, p, a } = await team("acc-keep");
    await createRole(env, p, headers, { name: "support", statements: { segment: ["read"] } });
    await setMemberAccess(env, p, headers, { memberId: a, role: "member", extras: { campaign: ["send"] } });
    await setMemberAccess(env, p, headers, { memberId: a, role: "support", extras: { campaign: ["send"] } });
    const [m] = await db.select({ role: member.role }).from(member).where(eq(member.id, a));
    expect(m.role).toBe(`support,${hiddenRole(a)}`);
    const people = await listPeople(env, p);
    expect(people.members.find((x) => x.id === a)).toMatchObject({ role: "support", roleLabel: "support", extras: { campaign: ["send"] } });
    expect(await hidden(workspaceId, a)).toHaveLength(1);
  });

  it("clearing extras deletes the hidden role", async () => {
    const { headers, workspaceId, p, a } = await team("acc-clear");
    await setMemberAccess(env, p, headers, { memberId: a, role: "member", extras: { campaign: ["send"] } });
    await setMemberAccess(env, p, headers, { memberId: a, role: "member", extras: {} });
    const [m] = await db.select({ role: member.role }).from(member).where(eq(member.id, a));
    expect(m.role).toBe("member");
    expect(await hidden(workspaceId, a)).toHaveLength(0);
  });

  it("removing a member deletes their hidden role", async () => {
    const { headers, workspaceId, p, a } = await team("acc-remove");
    await setMemberAccess(env, p, headers, { memberId: a, role: "member", extras: { campaign: ["send"] } });
    await removeMember(env, p, headers, a);
    expect(await hidden(workspaceId, a)).toHaveLength(0);
  });

  it("better-auth endpoints honour extras", async () => {
    const { headers, p, a, aCookie } = await team("acc-ba");
    await setMemberAccess(env, p, headers, { memberId: a, role: "member", extras: { invitation: ["create"] } });
    const res = await createAuth(env).api.createInvitation({ headers: headersFor(aCookie), body: { email: "acc-ba-new@example.com", role: "member" } });
    expect(res.email).toBe("acc-ba-new@example.com");
  });

  it("cannot assign a custom role holding more than the actor", async () => {
    const { headers: ownerHeaders, workspaceId, p: owner, a } = await team("acc-esc");
    await createRole(env, owner, ownerHeaders, { name: "boss", statements: { organization: ["delete"] } });
    const adminCookie = await addMember(workspaceId, "acc-esc-admin@example.com", "admin");
    const headers = headersFor(adminCookie);
    const p = await requireActor(env, headers);
    await expect(setMemberAccess(env, p, headers, { memberId: a, role: "boss", extras: {} })).rejects.toThrow("forbidden");
    await expect(inviteMember(env, p, headers, { email: "acc-esc-new@example.com", role: "boss" })).rejects.toThrow("forbidden");
    const res = await post(adminCookie, "/organization/update-member-role", { memberId: a, role: "boss" });
    expect(res.status).toBe(400);
  });

  it("cannot grant beyond own permissions", async () => {
    const { workspaceId, a } = await team("acc-limit");
    const adminCookie = await addMember(workspaceId, "acc-limit-admin@example.com", "admin");
    const headers = headersFor(adminCookie);
    const p = await requireActor(env, headers);
    await expect(setMemberAccess(env, p, headers, { memberId: a, role: "member", extras: { organization: ["delete"] } })).rejects.toThrow("forbidden");
  });
});

describe("no access wider than your own", () => {
  async function delegate(slug: string, extras: Record<string, string[]>) {
    const { cookie, workspaceId } = await ownerWorkspace(`${slug}-owner@example.com`, slug);
    const owner = await requireActor(env, headersFor(cookie));
    const dCookie = await addMember(workspaceId, `${slug}-d@example.com`, "member");
    const d = await memberIdOf(workspaceId, `${slug}-d@example.com`);
    await setMemberAccess(env, owner, headersFor(cookie), { memberId: d, role: "member", extras });
    const adminCookie = await addMember(workspaceId, `${slug}-admin@example.com`, "admin");
    const admin = await memberIdOf(workspaceId, `${slug}-admin@example.com`);
    return { workspaceId, d, dCookie, admin, adminCookie, dp: await requireActor(env, headersFor(dCookie)) };
  }

  it("member:update alone cannot make anyone admin, over HTTP or the console", async () => {
    const { d, dCookie, dp } = await delegate("esc-self", { member: ["update"] });
    expect((await post(dCookie, "/organization/update-member-role", { memberId: d, role: "admin" })).status).toBe(403);
    await expect(setMemberAccess(env, dp, headersFor(dCookie), { memberId: d, role: "admin", extras: {} })).rejects.toThrow("forbidden");
  });

  it("invitation:create alone cannot invite an admin", async () => {
    const { dCookie, dp } = await delegate("esc-inv", { invitation: ["create"] });
    expect((await post(dCookie, "/organization/invite-member", { email: "esc-inv-alt@example.com", role: "admin" })).status).toBe(403);
    await expect(inviteMember(env, dp, headersFor(dCookie), { email: "esc-inv-alt2@example.com", role: "admin" })).rejects.toThrow("forbidden");
  });

  it("refuses remove-member over HTTP", async () => {
    const { admin, adminCookie, d } = await delegate("esc-rm", { member: ["delete"] });
    expect((await post(adminCookie, "/organization/remove-member", { memberIdOrEmail: d })).status).toBe(400);
    expect(admin).toBeTruthy();
  });

  it("cannot demote or remove someone holding more", async () => {
    const { admin, dCookie, dp } = await delegate("esc-demote", { member: ["update", "delete"] });
    await expect(setMemberAccess(env, dp, headersFor(dCookie), { memberId: admin, role: "member", extras: {} })).rejects.toThrow("forbidden");
    expect((await post(dCookie, "/organization/update-member-role", { memberId: admin, role: "member" })).status).toBe(403);
    await expect(removeMember(env, dp, headersFor(dCookie), admin)).rejects.toThrow("forbidden");
  });

  it("caps custom roles without counting hidden ones, and audits role changes", async () => {
    const { cookie, workspaceId } = await ownerWorkspace("cap-owner@example.com", "roles-cap");
    const p = await requireActor(env, headersFor(cookie));
    for (let i = 0; i < 99; i += 10) {
      await db.insert(organizationRole).values(
        Array.from({ length: Math.min(10, 99 - i) }, (_, k) => ({ organizationId: workspaceId, role: `r${i + k}`, permission: '{"campaign":["read"]}' })),
      );
    }
    await db.insert(organizationRole).values({ organizationId: workspaceId, role: hiddenRole("mbr_cap"), permission: "{}" });
    const { id } = await createRole(env, p, headersFor(cookie), { name: "last", statements: { campaign: ["read"] } });
    await expect(createRole(env, p, headersFor(cookie), { name: "over", statements: { campaign: ["read"] } })).rejects.toThrow("role limit reached");
    const rows = await db.select().from(securityAudit).where(and(eq(securityAudit.action, "role.create"), eq(securityAudit.target, id)));
    expect(rows).toHaveLength(1);
  });
});

describe("review follow-ups", () => {
  it("a bad permission row does not break the members list, and every role is named", async () => {
    const { cookie, workspaceId } = await ownerWorkspace("fu-bad-owner@example.com", "fu-bad");
    const p = await requireActor(env, headersFor(cookie));
    await addMember(workspaceId, "fu-bad-m@example.com", "member");
    const m = await memberIdOf(workspaceId, "fu-bad-m@example.com");
    await db.insert(organizationRole).values({ organizationId: workspaceId, role: hiddenRole(m), permission: "{bad" });
    await db.update(member).set({ role: `member,billing,${hiddenRole(m)}` }).where(eq(member.id, m));
    const row = (await listPeople(env, p)).members.find((x) => x.id === m);
    expect(row).toMatchObject({ extras: {}, roleLabel: "Member, Billing", canEdit: true });
  });

  it("refuses deleting a role a pending invite uses", async () => {
    const { cookie } = await ownerWorkspace("fu-inv-owner@example.com", "fu-inv");
    const headers = headersFor(cookie);
    const p = await requireActor(env, headers);
    const { id } = await createRole(env, p, headers, { name: "support", statements: { campaign: ["read"] } });
    await inviteMember(env, p, headers, { email: "fu-inv-new@example.com", role: "support" });
    await expect(deleteRole(env, p, headers, id)).rejects.toThrow("role in use");
  });

  it("marks members the actor cannot edit", async () => {
    const { cookie, workspaceId } = await ownerWorkspace("fu-edit-owner@example.com", "fu-edit");
    const owner = await requireActor(env, headersFor(cookie));
    const dCookie = await addMember(workspaceId, "fu-edit-d@example.com", "member");
    const d = await memberIdOf(workspaceId, "fu-edit-d@example.com");
    await setMemberAccess(env, owner, headersFor(cookie), { memberId: d, role: "member", extras: { member: ["update"] } });
    await addMember(workspaceId, "fu-edit-admin@example.com", "admin");
    const admin = await memberIdOf(workspaceId, "fu-edit-admin@example.com");
    const people = await listPeople(env, await requireActor(env, headersFor(dCookie)));
    expect(people.members.find((x) => x.id === admin)?.canEdit).toBe(false);
  });
});
