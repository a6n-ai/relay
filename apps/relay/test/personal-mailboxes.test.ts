import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import domainsFns from "../src/console/domains.fns.ts?raw";
import { createAddress, createPersonalAddress, inboxForRecipient } from "../src/core/addresses";
import { updateWorkspaceProfile } from "../src/core/workspace-profile";
import { coreDb } from "../src/db/core/client";
import { address, sendingDomain } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, member, user } from "../src/db/security/schema";
import { closePersonalMailbox, giveMailbox, listPersonalMailboxes, removePersonalMailbox, renamePersonalMailbox, reopenPersonalMailbox } from "../src/services/personal-mailboxes";
import { addMember, cookieFor, createWorkspace, headersFor, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

const db = securityDb(env);

async function setup(slug: string) {
  const cookie = await cookieFor(`${slug}-owner@example.com`, "user");
  const workspaceId = await createWorkspace(cookie, slug);
  await setActive(cookie, workspaceId);
  const [a] = await db.insert(app).values({ workspaceId, name: slug, slug }).returning();
  const owner = await requireActor(env, headersFor(cookie));
  const memberEmail = `${slug}-ravi@example.com`;
  const memberCookie = await addMember(workspaceId, memberEmail, "member");
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, memberEmail));
  await db.update(user).set({ recoveryEmail: "ravi.home@gmail.com" }).where(eq(user.id, u.id));
  const email = `ravi@${slug}.test`;
  const id = await createPersonalAddress(env, { workspaceId, appId: a.id, email, ownerUserId: u.id, displayName: "Ravi" });
  return { workspaceId, owner, memberActor: await requireActor(env, headersFor(memberCookie)), id, email, userId: u.id };
}

describe("personal mailboxes service", () => {
  it("lists own-workspace personal rows with masked recovery email", async () => {
    const t = await setup("pm-list");
    const other = await setup("pm-list-other");
    const rows = await listPersonalMailboxes(env, t.owner);
    expect(rows.map((r) => r.id)).toEqual([t.id]);
    expect(rows[0]).toMatchObject({ email: t.email, recoveryEmail: "r***@gmail.com", closed: false, canRead: true });
    expect(rows.map((r) => r.id)).not.toContain(other.id);
  });

  it("stops at 100 mailboxes, and does not count send-only addresses", async () => {
    const t = await setup("pm-limit");
    const [a] = await db.select({ id: app.id }).from(app).where(eq(app.workspaceId, t.workspaceId));
    const add = (name: string, kind: "inbox" | "sender") => createAddress(env, { workspaceId: t.workspaceId, appId: a.id, email: `${name}@pm-limit.test`, kind });
    await add("news", "sender");
    for (let i = 2; i <= 100; i++) await add(`box${i}`, "inbox");
    await expect(add("box101", "inbox")).rejects.toMatchObject({ status: 409, message: "mailbox limit reached" });
    await expect(
      createPersonalAddress(env, { workspaceId: t.workspaceId, appId: a.id, email: "mia@pm-limit.test", ownerUserId: "usr_other", displayName: "Mia" }),
    ).rejects.toMatchObject({ message: "mailbox limit reached" });
    await add("alerts", "sender");
  });

  it("refuses a member", async () => {
    const t = await setup("pm-member");
    await expect(listPersonalMailboxes(env, t.memberActor)).rejects.toMatchObject({ status: 403 });
    await expect(closePersonalMailbox(env, t.memberActor, t.id)).rejects.toMatchObject({ status: 403 });
  });

  it("gives a member who joined without one a mailbox, and they keep their sign-in email", async () => {
    const t = await setup("pm-give");
    const other = await setup("pm-give-other");
    const [a] = await db.select({ id: app.id }).from(app).where(eq(app.workspaceId, t.workspaceId));
    await coreDb(env).insert(sendingDomain).values({ workspaceId: t.workspaceId, domain: "pm-give.test", sesRegion: "ap-south-1", status: "verified" });
    const memberEmail = "asha@elsewhere.test";
    await addMember(t.workspaceId, memberEmail, "member");
    const [asha] = await db.select({ memberId: member.id, userId: user.id }).from(member).innerJoin(user, eq(user.id, member.userId)).where(eq(user.email, memberEmail));
    // Already has a mailbox in another workspace, which does not stop one here.
    const [b] = await db.select({ id: app.id }).from(app).where(eq(app.workspaceId, other.workspaceId));
    await createPersonalAddress(env, { workspaceId: other.workspaceId, appId: b.id, email: "asha@pm-give-other.test", ownerUserId: asha.userId, displayName: "Asha" });
    const give = (email: string, over = {}) => giveMailbox(env, t.owner, { memberId: asha.memberId, email, appId: a.id, ...over });

    await expect(giveMailbox(env, t.memberActor, { memberId: asha.memberId, email: "asha@pm-give.test", appId: a.id })).rejects.toMatchObject({ status: 403 });
    await expect(give("asha@pm-give-other.test")).rejects.toMatchObject({ message: "invalid input" });
    await expect(give("asha@pm-give.test", { memberId: "mem_nope" })).rejects.toMatchObject({ status: 404 });
    await expect(give(t.email)).rejects.toMatchObject({ message: "mailbox taken" });

    const { id } = await give("Asha@pm-give.test");
    expect(await inboxForRecipient(env, "asha@pm-give.test")).toMatchObject({ addressId: id });
    expect((await listPersonalMailboxes(env, t.owner)).find((m) => m.id === id)).toMatchObject({ ownerUserId: asha.userId, closed: false });
    const [still] = await db.select({ email: user.email }).from(user).where(eq(user.id, asha.userId));
    expect(still.email).toBe(memberEmail);
    await expect(give("asha2@pm-give.test")).rejects.toMatchObject({ message: "mailbox taken" });
  });

  it("refuses another workspace's address", async () => {
    const t = await setup("pm-ws");
    const other = await setup("pm-ws-other");
    await expect(closePersonalMailbox(env, t.owner, other.id)).rejects.toMatchObject({ status: 404 });
  });

  it("close stops delivery, reopen restores it while a member", async () => {
    const t = await setup("pm-close");
    await closePersonalMailbox(env, t.owner, t.id);
    expect(await inboxForRecipient(env, t.email)).toBeNull();
    expect((await listPersonalMailboxes(env, t.owner))[0].closed).toBe(true);
    await reopenPersonalMailbox(env, t.owner, t.id);
    expect(await inboxForRecipient(env, t.email)).toMatchObject({ addressId: t.id });
    const [row] = await coreDb(env).select().from(address).where(eq(address.id, t.id));
    expect(row).toMatchObject({ canSend: true, closedAt: null });
  });

  it("reopen is refused once the owner is no longer a member", async () => {
    const t = await setup("pm-gone");
    await closePersonalMailbox(env, t.owner, t.id);
    await db.delete(member).where(eq(member.userId, t.userId));
    await expect(reopenPersonalMailbox(env, t.owner, t.id)).rejects.toMatchObject({ message: "invalid input" });
    expect(await inboxForRecipient(env, t.email)).toBeNull();
  });
});

describe("Domains server functions", () => {
  it("need sending:write, which a member lacks", async () => {
    const t = await setup("pm-fns");
    expect(domainsFns).not.toContain('READ("sending", "read")');
    expect(domainsFns).toContain('READ("sending", "write")');
    await expect(
      requireActor(env, headersFor(await addMember(t.workspaceId, "pm-fns-m2@example.com", "member")), { permission: { sending: ["write"] } }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rename changes the sender name and remove deletes the mailbox but keeps the member", async () => {
    const t = await setup("pm-edit");
    await renamePersonalMailbox(env, t.owner, t.id, "Ravi Kumar");
    expect((await listPersonalMailboxes(env, t.owner))[0]).toMatchObject({ displayName: "Ravi Kumar", appId: expect.any(String) });
    await expect(renamePersonalMailbox(env, t.memberActor, t.id, "X")).rejects.toMatchObject({ status: 403 });

    await removePersonalMailbox(env, t.owner, t.id);
    expect(await listPersonalMailboxes(env, t.owner)).toEqual([]);
    const [still] = await securityDb(env).select({ id: member.id }).from(member).where(eq(member.userId, t.userId));
    expect(still).toBeDefined();
    expect(await inboxForRecipient(env, t.email)).toBeNull();
  });

  it("refuses to remove a mailbox while the workspace keeps personal mail private", async () => {
    const t = await setup("pm-private");
    await updateWorkspaceProfile(env, t.workspaceId, { adminsReadPersonal: false });
    await expect(removePersonalMailbox(env, t.owner, t.id)).rejects.toMatchObject({ code: "personal mailbox" });
    expect((await listPersonalMailboxes(env, t.owner))[0]).toMatchObject({ removable: false });
  });
});
