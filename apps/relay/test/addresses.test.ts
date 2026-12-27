import { env, runInDurableObject } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createAddress, createAddressGrant, createPersonalAddress, inboxForRecipient, moveAddress as moveAddressRow } from "../src/core/addresses";
import { coreDb } from "../src/db/core/client";
import { LIMITS_KEY } from "../src/core/limits";
import { address, sendingDomain } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { addressGrant, app, member, team, user, workspace } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import { moveAddress } from "../src/services/domains";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

async function tenant(slug: string) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: slug, slug: "main" }).returning();
  return { workspaceId: ws.id, appId: a.id };
}

describe("cross-database checks", () => {
  it("refuses an address whose app belongs to another workspace", async () => {
    const a = await tenant("addr-a");
    const b = await tenant("addr-b");
    await expect(
      createAddress(env, { workspaceId: a.workspaceId, appId: b.appId, email: "x@a.test", kind: "sender" }),
    ).rejects.toThrow("app does not belong to workspace");
    expect(await coreDb(env).select().from(address)).toHaveLength(0);
  });

  it("creates an address for the app's workspace with a normalised email", async () => {
    const a = await tenant("addr-ok");
    const { id } = await createAddress(env, {
      workspaceId: a.workspaceId,
      appId: a.appId,
      email: " Hello@Addr-Ok.test ",
      kind: "inbox",
    });
    const [row] = await coreDb(env).select().from(address).where(eq(address.id, id));
    expect(row).toMatchObject({ workspaceId: a.workspaceId, appId: a.appId, email: "hello@addr-ok.test" });
  });

  it("refuses a grant for an address that is missing or in another workspace", async () => {
    const a = await tenant("grant-a");
    const b = await tenant("grant-b");
    const { id } = await createAddress(env, { workspaceId: a.workspaceId, appId: a.appId, email: "g@grant-a.test", kind: "both" });
    const [m] = await securityDb(env)
      .insert(user)
      .values({ id: "usr_grant", name: "g", email: "grant-member@grant-a.test" })
      .returning();
    const [mem] = await securityDb(env)
      .insert(member)
      .values({ organizationId: a.workspaceId, userId: m.id, role: "member" })
      .returning();

    await expect(
      createAddressGrant(env, { workspaceId: b.workspaceId, addressId: id, memberId: mem.id }),
    ).rejects.toThrow("address does not belong to workspace");
    await expect(
      createAddressGrant(env, { workspaceId: a.workspaceId, addressId: "adr_missing", memberId: mem.id }),
    ).rejects.toThrow("address does not belong to workspace");

    await createAddressGrant(env, { workspaceId: a.workspaceId, addressId: id, memberId: mem.id });
    expect(await securityDb(env).select().from(addressGrant)).toHaveLength(1);
  });

  it("refuses a grant whose member belongs to another workspace, and inserts nothing", async () => {
    const a = await tenant("ggrant-a");
    const b = await tenant("ggrant-b");
    const { id } = await createAddress(env, { workspaceId: a.workspaceId, appId: a.appId, email: "w1@ggrant-a.test", kind: "both" });
    const [u] = await securityDb(env)
      .insert(user)
      .values({ id: "usr_w2", name: "w2", email: "w2-member@ggrant-b.test" })
      .returning();
    const [mem] = await securityDb(env)
      .insert(member)
      .values({ organizationId: b.workspaceId, userId: u.id, role: "member" })
      .returning();

    await expect(
      createAddressGrant(env, { workspaceId: a.workspaceId, addressId: id, memberId: mem.id }),
    ).rejects.toThrow("grantee does not belong to workspace");
    expect(await securityDb(env).select().from(addressGrant).where(eq(addressGrant.addressId, id))).toHaveLength(0);
  });

  it("requires exactly one grantee and inserts only the chosen target", async () => {
    const a = await tenant("one-grantee");
    const { id } = await createAddress(env, { workspaceId: a.workspaceId, appId: a.appId, email: "one@one-grantee.test", kind: "both" });
    const [u] = await securityDb(env)
      .insert(user)
      .values({ id: "usr_one", name: "one", email: "one-member@one-grantee.test" })
      .returning();
    const [mem] = await securityDb(env)
      .insert(member)
      .values({ organizationId: a.workspaceId, userId: u.id, role: "member" })
      .returning();
    const [t] = await securityDb(env).insert(team).values({ organizationId: a.workspaceId, name: "Ops" }).returning();

    await expect(
      createAddressGrant(env, { workspaceId: a.workspaceId, addressId: id, memberId: mem.id, teamId: t.id }),
    ).rejects.toThrow("exactly one grantee required");
    await expect(createAddressGrant(env, { workspaceId: a.workspaceId, addressId: id })).rejects.toThrow(
      "exactly one grantee required",
    );
    expect(await securityDb(env).select().from(addressGrant).where(eq(addressGrant.addressId, id))).toHaveLength(0);

    await createAddressGrant(env, { workspaceId: a.workspaceId, addressId: id, teamId: t.id });
    const [row] = await securityDb(env).select().from(addressGrant).where(eq(addressGrant.addressId, id));
    expect(row).toMatchObject({ teamId: t.id, memberId: null });
  });
});

describe("moving an address to another app", () => {
  async function twoApps(slug: string) {
    const a = await tenant(slug);
    const [second] = await securityDb(env).insert(app).values({ workspaceId: a.workspaceId, name: "second", slug: "second" }).returning();
    return { ...a, secondId: second.id };
  }
  const appOf = async (id: string) => (await coreDb(env).select().from(address).where(eq(address.id, id)))[0].appId;

  it("moves a sender to another app of the workspace", async () => {
    const t = await twoApps("mv-ok");
    const { id } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "s@mv-ok.test", kind: "sender" });
    expect(await moveAddressRow(env, t.workspaceId, id, t.secondId)).toBe("moved");
    expect(await appOf(id)).toBe(t.secondId);
  });

  it("refuses an app of another workspace, a missing address, a personal mailbox and the same app", async () => {
    const t = await twoApps("mv-bad");
    const other = await tenant("mv-bad-other");
    const { id } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "s@mv-bad.test", kind: "sender" });
    expect(await moveAddressRow(env, t.workspaceId, id, other.appId)).toBe("bad_app");
    expect(await moveAddressRow(env, other.workspaceId, id, other.appId)).toBe("not_found");
    expect(await moveAddressRow(env, t.workspaceId, id, t.appId)).toBe("same_app");
    expect(await appOf(id)).toBe(t.appId);

    await securityDb(env).insert(user).values({ id: "usr_mv", name: "mv", email: "mv-owner@mv-bad.test" });
    const personal = await createPersonalAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "p@mv-bad.test", ownerUserId: "usr_mv", displayName: "P" });
    expect(await moveAddressRow(env, t.workspaceId, personal, t.secondId)).toBe("personal");
    expect(await appOf(personal)).toBe(t.appId);
  });

  it("unsets the old app default and routes inbound mail to the new app", async () => {
    const t = await twoApps("mv-def");
    const { id } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "d@mv-def.test", kind: "both" });
    await securityDb(env).update(app).set({ defaultMarketingAddressId: id, defaultTransactionalAddressId: id }).where(eq(app.id, t.appId));
    expect((await inboxForRecipient(env, "d@mv-def.test"))?.appId).toBe(t.appId);
    expect(await moveAddressRow(env, t.workspaceId, id, t.secondId)).toBe("moved");
    const [old] = await securityDb(env).select().from(app).where(eq(app.id, t.appId));
    expect(old.defaultMarketingAddressId).toBeNull();
    expect(old.defaultTransactionalAddressId).toBeNull();
    expect((await inboxForRecipient(env, "d@mv-def.test"))?.appId).toBe(t.secondId);
  });

  it("answers no inbox for an archived app's address and refuses to move an address into it", async () => {
    const t = await twoApps("mv-arch");
    const { id } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "in@mv-arch.test", kind: "both" });
    expect(await inboxForRecipient(env, "in@mv-arch.test")).not.toBeNull();
    await securityDb(env).update(app).set({ archivedAt: new Date() }).where(eq(app.id, t.appId));
    expect(await inboxForRecipient(env, "in@mv-arch.test")).toBeNull();
    await securityDb(env).update(app).set({ archivedAt: new Date() }).where(eq(app.id, t.secondId));
    expect(await moveAddressRow(env, t.workspaceId, id, t.secondId)).toBe("bad_app");
  });

  it("keeps a member's personal mailbox receiving while its app is archived", async () => {
    const t = await twoApps("mv-box");
    await createPersonalAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "box@mv-box.test", ownerUserId: "usr_mvbox", displayName: "Box" });
    await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "in@mv-box.test", kind: "both" });
    await securityDb(env).update(app).set({ archivedAt: new Date() }).where(eq(app.id, t.appId));
    expect(await inboxForRecipient(env, "box@mv-box.test")).toMatchObject({ appId: t.appId, kind: "personal" });
    expect(await inboxForRecipient(env, "in@mv-box.test")).toBeNull();
  });

  it("service refuses while a campaign or automation of the app sends from the address, naming them", async () => {
    const t = await twoApps("mv-use");
    const p = { workspaceId: t.workspaceId, appId: null, userId: null, keyId: null };
    const { id } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "Use@mv-use.test", kind: "sender" });
    const stub = clientFor(env, t.workspaceId);
    const { id: campaignId } = (await stub.createCampaign(t.workspaceId, t.appId, "Spring sale")) as { id: string };
    await runInDurableObject(stub, (_i, state) => {
      state.storage.sql.exec("UPDATE campaign SET from_email = ? WHERE id = ?", "use@mv-use.test", campaignId);
      state.storage.sql.exec(
        "INSERT INTO automation (id, app_id, name, segment_id, template_id, from_email, delay_hours, enabled, created_at, updated_at) VALUES ('aut_x', ?, 'Welcome flow', 'l', 't', ?, 1, 0, 0, 0)",
        t.appId,
        "USE@mv-use.test",
      );
    });
    expect(await stub.senderUses(t.workspaceId, t.appId, "use@mv-use.test")).toEqual({ campaigns: ["Spring sale"], automations: ["Welcome flow"] });
    expect(await stub.senderUses(t.workspaceId, t.secondId, "use@mv-use.test")).toEqual({ campaigns: [], automations: [] });
    await expect(moveAddress(env, p, id, t.secondId)).rejects.toThrow(/Spring sale.*Welcome flow/s);
    expect(await appOf(id)).toBe(t.appId);

    await runInDurableObject(stub, (_i, state) => state.storage.sql.exec("DELETE FROM automation; UPDATE campaign SET from_email = NULL"));
    expect(await moveAddress(env, p, id, t.secondId)).toEqual({ clearedDefaults: false });
    expect(await appOf(id)).toBe(t.secondId);
  });

  it("lets an address move once its campaigns are sent or cancelled", async () => {
    const t = await twoApps("mv-done");
    const { id } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "done@mv-done.test", kind: "sender" });
    const stub = clientFor(env, t.workspaceId);
    for (const name of ["Sent one", "Cancelled one", "Live one"]) await stub.createCampaign(t.workspaceId, t.appId, name);
    await runInDurableObject(stub, (_i, state) => {
      state.storage.sql.exec("UPDATE campaign SET from_email = 'done@mv-done.test'");
      state.storage.sql.exec("UPDATE campaign SET status = 'sent' WHERE name = 'Sent one'");
      state.storage.sql.exec("UPDATE campaign SET status = 'cancelled' WHERE name = 'Cancelled one'");
      state.storage.sql.exec("UPDATE campaign SET status = 'paused' WHERE name = 'Live one'");
    });
    expect((await stub.senderUses(t.workspaceId, t.appId, "done@mv-done.test")).campaigns).toEqual(["Live one"]);
    await runInDurableObject(stub, (_i, state) => state.storage.sql.exec("UPDATE campaign SET status = 'sent' WHERE name = 'Live one'"));
    expect((await stub.senderUses(t.workspaceId, t.appId, "done@mv-done.test")).campaigns).toEqual([]);
    const p = { workspaceId: t.workspaceId, appId: null, userId: null, keyId: null };
    expect(await moveAddress(env, p, id, t.secondId)).toEqual({ clearedDefaults: false });
    expect(await appOf(id)).toBe(t.secondId);
  });

  it("refreshes the sending-limits snapshot so the new app owns the address at once", async () => {
    const t = await twoApps("mv-lim");
    const p = { workspaceId: t.workspaceId, appId: null, userId: null, keyId: null };
    await coreDb(env).insert(sendingDomain).values({ workspaceId: t.workspaceId, domain: "mv-lim.test", sesRegion: "us-east-1", status: "verified" });
    const { id } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "s@mv-lim.test", kind: "sender" });
    await coreDb(env).update(address).set({ canSend: true }).where(eq(address.id, id));
    const stub = clientFor(env, t.workspaceId);
    await stub.refreshLimits(t.workspaceId);
    const owner = () =>
      runInDurableObject(stub, (_i, state) => state.storage.kv.get<{ senders: Record<string, { appId: string }> }>(LIMITS_KEY)!.senders["s@mv-lim.test"].appId);
    expect(await owner()).toBe(t.appId);
    await moveAddress(env, p, id, t.secondId);
    expect(await owner()).toBe(t.secondId);
  });
});
