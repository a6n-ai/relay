import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { requireUser } from "../src/console/actor";
import { startWorkspace } from "../src/console/new-workspace";
import { securityDb } from "../src/db/security/client";
import { invitation, member } from "../src/db/security/schema";
import { cookieFor, createWorkspace, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const db = securityDb(env);

beforeAll(async () => {
  await applyMigrations();
});

async function sessionFor(email: string) {
  const cookie = await cookieFor(email, "admin");
  // Already working in another workspace, which must not receive the invite.
  const current = await createWorkspace(cookie, `${email.split("@")[0]}-current`);
  await setActive(cookie, current);
  return { current, session: await requireUser(env, new Headers({ cookie, origin: ORIGIN }), { write: true }) };
}

describe("startWorkspace", { timeout: 60_000 }, () => {
  it("makes the creator the only member when no one else is named", async () => {
    const { session } = await sessionFor("start-me@example.com");
    const { id } = await startWorkspace(env, session, { name: "Mine", slug: "start-mine" });
    const members = await db.select({ userId: member.userId, role: member.role }).from(member).where(eq(member.organizationId, id));
    expect(members).toEqual([{ userId: session.userId, role: "owner" }]);
    expect(await db.select().from(invitation).where(eq(invitation.organizationId, id))).toEqual([]);
  });

  it("invites the first member as an owner of the new workspace, not the current one", async () => {
    const { session, current } = await sessionFor("start-other@example.com");
    const made = await startWorkspace(env, session, { name: "Theirs", slug: "start-theirs", ownerEmail: "asha@theirs.test" });
    expect(made).not.toHaveProperty("inviteFailed");
    const [invite] = await db.select({ email: invitation.email, role: invitation.role }).from(invitation).where(eq(invitation.organizationId, made.id));
    expect(invite).toEqual({ email: "asha@theirs.test", role: "owner" });
    expect(await db.select().from(invitation).where(eq(invitation.organizationId, current))).toEqual([]);
  });

  it("keeps the workspace when the invite is refused", async () => {
    const { session } = await sessionFor("start-fail@example.com");
    const made = await startWorkspace(env, session, { name: "Kept", slug: "start-kept", ownerEmail: "start-fail@example.com" });
    expect(made.inviteFailed).toBe(true);
    expect(await db.select().from(member).where(eq(member.organizationId, made.id))).toHaveLength(1);
  });
});
