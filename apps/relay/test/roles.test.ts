import { env, SELF } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../src/auth";
import { securityDb } from "../src/db/security/client";
import { member, organizationRole, user } from "../src/db/security/schema";
import { addMember, BASE, cookieFor, createWorkspace, headersFor, json, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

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
    const res = await post(cookie, "/organization/update-member-role", { memberId: a, role: ["member", `x-${b}`] });
    expect(res.status).toBe(400);
  });
});
