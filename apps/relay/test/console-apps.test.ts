import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { uniqueViolation } from "../src/auth/session";
import { eq } from "drizzle-orm";
import { addApp, appStanding, archiveApp, createKey, deleteApp, deleteKey, getApp, listApps, listKeys, renameApp, renameKey, restoreApp, revokeKey } from "../src/services/apps";
import { createSegment } from "../src/services/segments";
import { createCampaign } from "../src/services/campaigns";
import { createTemplate } from "../src/services/templates";
import { addAddress, addDomain } from "../src/services/domains";
import { coreDb } from "../src/db/core/client";
import { address, sendingDomain } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { apiKey, embedSession } from "../src/db/security/schema";
import { LIMITS_KEY, type WorkspaceLimits } from "../src/core/limits";
import { deleteAudienceHook, setAudienceHook } from "../src/services/audience-hook";
import { createApp } from "../src/core/apps";
import { createPersonalAddress } from "../src/core/addresses";
import { clientFor } from "../src/do/client";
import { resolveApiKey } from "../src/services/api-keys";
import { addMember, cookieFor, createWorkspace, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const headersFor = (cookie: string) => new Headers({ cookie });
const READ = { permission: { tenant: ["read"] } } as const;
const WRITE = { permission: { tenant: ["write"] }, write: true } as const;

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

async function workspaceFor(email: string, name: string) {
  const cookie = await cookieFor(email, "admin");
  const workspaceId = await createWorkspace(cookie, name);
  await setActive(cookie, workspaceId);
  return { cookie, workspaceId };
}

describe("console apps and API keys", { timeout: 60_000 }, () => {
  it("puts the new app form in one fieldset", async () => {
    const { cookie } = await workspaceFor("apps-fieldset@example.com", "Apps Fieldset");
    const html = await (await SELF.fetch(`${ORIGIN}/apps/new`, { headers: { cookie } })).text();
    expect(html.match(/data-slot="card"/g)).toHaveLength(1);
    const footer = html.split('data-slot="card-footer"')[1] ?? "";
    expect(footer).toContain(">Create app<");
  });

  it("counts an app's addresses without its members' personal mailboxes", async () => {
    const { cookie, workspaceId } = await workspaceFor("apps-addr-count@example.com", "Apps Addr Count Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await addDomain(env, actor, { domain: "apps-count.test" });
    await addAddress(env, actor, { appId, email: "hi@apps-count.test", kind: "sender" });
    await createPersonalAddress(env, { workspaceId, appId, email: "sam@apps-count.test", ownerUserId: actor.userId!, displayName: "Sam" });

    expect((await listApps(env, actor)).map((a) => a.addressCount)).toEqual([1]);
  });

  it("shows apps as a grid until the table is chosen", async () => {
    const { cookie } = await workspaceFor("apps-grid@example.com", "Apps Grid Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    await addApp(env, actor, { name: "Gridded", slug: "gridded" });
    const html = await (await SELF.fetch(`${ORIGIN}/apps`, { headers: { cookie } })).text();
    expect(html).toContain("Gridded");
    expect(html).toContain('data-slot="card"');
    expect(html).not.toContain("<table");
  });

  it("shows a created key once: it resolves to its workspace and app", async () => {
    const { cookie, workspaceId } = await workspaceFor("apps-owner@example.com", "Apps Owner Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });

    const { id, secret } = await createKey(env, actor, { appId, name: "web key" });
    expect(secret).toMatch(/^rk_/);
    expect(await resolveApiKey(env, secret)).toMatchObject({ workspaceId, appId, keyId: id });
  });

  it("refuses a key name the key store cannot hold", async () => {
    const { cookie } = await workspaceFor("apps-longkey@example.com", "Apps Long Key Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const long = "k".repeat(33);
    await expect(createKey(env, actor, { appId, name: long })).rejects.toMatchObject({ code: "invalid key name", status: 400 });
    const { id } = await createKey(env, actor, { appId, name: "k".repeat(32) });
    await expect(renameKey(env, actor, id, long)).rejects.toMatchObject({ code: "invalid key name", status: 400 });
  });

  it("lists keys without the key or the secret", async () => {
    const { cookie } = await workspaceFor("apps-list@example.com", "Apps List Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const { id, secret } = await createKey(env, actor, { appId, name: "web key" });

    const rows = await listKeys(env, actor, appId);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0])).not.toContain("key");
    expect(Object.keys(rows[0])).not.toContain("secret");
    expect(JSON.stringify(rows)).not.toContain(secret);
    expect(rows[0]).toMatchObject({ id, name: "web key", enabled: true });
    await expect(listApps(env, actor)).resolves.toEqual([expect.objectContaining({ id: appId, keyCount: 1 })]);

    await revokeKey(env, actor, id);
    await expect(listApps(env, actor)).resolves.toEqual([expect.objectContaining({ id: appId, keyCount: 0 })]);
  });

  it("refuses a member key creation, and lets a member list apps", async () => {
    const { cookie, workspaceId } = await workspaceFor("apps-perm@example.com", "Apps Perm Co");
    const owner = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    const memberCookie = await addMember(workspaceId, "apps-member@example.com", "member");

    await expect(requireActor(env, headersFor(memberCookie), WRITE)).rejects.toMatchObject({ status: 403 });
    const memberActor = await requireActor(env, headersFor(memberCookie), READ);
    await expect(listApps(env, memberActor)).resolves.toEqual([
      expect.objectContaining({ id: appId, slug: "web", keyCount: 0 }),
    ]);
  });

  it("answers 404 for another workspace's key and leaves it working", async () => {
    const a = await workspaceFor("apps-a@example.com", "Apps A Co");
    const b = await workspaceFor("apps-b@example.com", "Apps B Co");
    const actorA = await requireActor(env, headersFor(a.cookie), WRITE);
    const actorB = await requireActor(env, headersFor(b.cookie), WRITE);
    const { id: appB } = await addApp(env, actorB, { name: "Web", slug: "web" });
    const bKey = await createKey(env, actorB, { appId: appB, name: "b" });

    await expect(revokeKey(env, actorA, bKey.id)).rejects.toMatchObject({ status: 404 });
    await expect(getApp(env, actorA, appB)).rejects.toMatchObject({ status: 404 });
    await expect(createKey(env, actorA, { appId: appB, name: "stolen" })).rejects.toMatchObject({ status: 404 });
    expect(await resolveApiKey(env, bKey.secret)).not.toBeNull();
  });

  it("fails a revoked key on the next resolve", async () => {
    const { cookie } = await workspaceFor("apps-revoke@example.com", "Apps Revoke Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const key = await createKey(env, actor, { appId, name: "web" });
    expect(await resolveApiKey(env, key.secret)).not.toBeNull();

    await revokeKey(env, actor, key.id);
    expect(await resolveApiKey(env, key.secret)).toBeNull();
  });

  it("deletes a live or revoked key, only in its own workspace", async () => {
    const { cookie } = await workspaceFor("apps-delete-key@example.com", "Apps Delete Key Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const key = await createKey(env, actor, { appId, name: "web" });

    const live = await createKey(env, actor, { appId, name: "live" });
    await deleteKey(env, actor, live.id);
    expect(await resolveApiKey(env, live.secret)).toBeNull();
    const { cookie: otherCookie } = await workspaceFor("apps-delete-other@example.com", "Apps Delete Other Co");
    const other = await requireActor(env, headersFor(otherCookie), WRITE);
    await revokeKey(env, actor, key.id);
    await expect(deleteKey(env, other, key.id)).rejects.toMatchObject({ status: 404 });

    await deleteKey(env, actor, key.id);
    expect(await listKeys(env, actor, appId)).toEqual([]);
    await expect(deleteKey(env, actor, key.id)).rejects.toMatchObject({ status: 404 });
  });

  it("answers 409 for a duplicate slug and 400 for a bad slug", async () => {
    const { cookie } = await workspaceFor("apps-slug@example.com", "Apps Slug Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    await addApp(env, actor, { name: "Web", slug: "web" });

    await expect(addApp(env, actor, { name: "Again", slug: "web" })).rejects.toMatchObject({
      status: 409,
      message: "slug taken",
    });
    await expect(addApp(env, actor, { name: "Bad", slug: "Bad Slug" })).rejects.toMatchObject({ status: 400 });
  });

  it("renders the app page with the key name and never the secret", async () => {
    const { cookie } = await workspaceFor("apps-page@example.com", "Apps Page Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const key = await createKey(env, actor, { appId, name: "Checkout key" });

    const res = await SELF.fetch(`${ORIGIN}/apps/${appId}`, { redirect: "manual", headers: { cookie } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Checkout key");
    expect(html).not.toContain(key.secret);
  });
});

describe("console app pages", { timeout: 60_000 }, () => {
  it("shows facts and keys on Overview, forms on Settings, and nothing editable once archived", async () => {
    const { cookie, workspaceId } = await workspaceFor("apps-split@example.com", "Apps Split Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    await createKey(env, actor, { appId, name: "Checkout key" });
    const page = async (path: string) => (await SELF.fetch(`${ORIGIN}/apps/${appId}${path}`, { headers: { cookie } })).text();

    const overview = await page("");
    expect(overview).toContain('data-slot="description-list"');
    expect(overview).toContain('data-slot="entity-list"');
    for (const text of ["Short name", "App ID", "Checkout key", ">Create key<"]) expect(overview).toContain(text);
    expect(overview.indexOf(">Create key<")).toBeLessThan(overview.indexOf(">API keys<"));
    expect(overview).not.toContain("Allowed websites");

    // Settings are grouped in tabs, one group on screen at a time.
    const tab = (name: string) => page(`/settings?tab=${name}`);
    expect(await tab("general")).toContain("Allowed websites");
    expect(await tab("senders")).toContain("Default senders");
    expect(await tab("audience")).toContain("Customer source");
    expect(await tab("general")).not.toContain("Default senders");

    const member = await addMember(workspaceId, "apps-split-member@example.com", "member");
    const read = await (await SELF.fetch(`${ORIGIN}/apps/${appId}/settings?tab=audience`, { headers: { cookie: member } })).text();
    expect(read).toContain("Customer source");
    expect(read).not.toContain('data-slot="fieldset-footer-actions"');

    await archiveApp(env, actor, appId);
    expect(await tab("advanced")).toContain("Restore app");
    const archived = (await Promise.all(["general", "senders", "audience"].map(tab))).join("");
    for (const text of ["Allowed websites", "Default senders", "Customer source"]) expect(archived).toContain(text);
    for (const label of ["Save app", "Add website", "Save senders", "Save audience", "Rotate secret", "Remove audience"]) expect(archived).not.toContain(`>${label}<`);
    expect((archived.match(/<input[^>]*>/g) ?? []).filter((tag) => !tag.includes("disabled"))).toEqual([]);
  });
});

describe("console app slug index", { timeout: 60_000 }, () => {
  it("names the workspace and slug index in the violation addApp maps to 409", async () => {
    const { workspaceId } = await workspaceFor("apps-unique@example.com", "Apps Unique Co");
    await createApp(env, { workspaceId, name: "Web", slug: "web" });
    const err = await createApp(env, { workspaceId, name: "Again", slug: "web" }).catch((e: unknown) => e);
    expect(uniqueViolation(err, "app.workspace_id, app.slug")).toBe(true);
  });
});

describe("app audience hook", () => {
  it("refuses a private or non-https hook URL with 400, and a member with 403", async () => {
    const { cookie, workspaceId } = await workspaceFor("hook-url@example.com", "Hook Url Co");
    const owner = await requireActor(env, headersFor(cookie));
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    for (const url of ["https://169.254.169.254/x", "https://[::ffff:10.0.0.1]/", "http://x.com"]) {
      await expect(setAudienceHook(env, owner, appId, { url })).rejects.toMatchObject({ status: 400 });
    }
    const memberCookie = await addMember(workspaceId, "hook-member@example.com", "member");
    await expect(requireActor(env, headersFor(memberCookie), WRITE)).rejects.toMatchObject({ status: 403 });
  });

  it("keeps a super-admin binding hook from a tenant owner's save or delete", async () => {
    const { cookie, workspaceId } = await workspaceFor("hook-binding@example.com", "Hook Binding Co");
    const owner = await requireActor(env, headersFor(cookie));
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    await clientFor(env, workspaceId).setAudienceHook(workspaceId, appId, { kind: "binding", binding: "TIFFIN_AUDIENCE" });
    const tenantOwner = { ...owner, platformAdmin: false };
    await expect(setAudienceHook(env, tenantOwner, appId, { url: "https://hooks.example.com/a" })).rejects.toMatchObject({
      status: 403,
      message: "hook managed by platform admin",
    });
    await expect(deleteAudienceHook(env, tenantOwner, appId)).rejects.toMatchObject({ status: 403 });
    expect(await clientFor(env, workspaceId).getAudienceHook(workspaceId, appId)).toMatchObject({ kind: "binding" });
  });

  it("renames an app and a key for a writer, keeps the slug, and refuses a member with 403", async () => {
    const { cookie, workspaceId } = await workspaceFor("apps-rename@example.com", "Apps Rename Co");
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    const { id: keyId } = await createKey(env, actor, { appId, name: "old" });
    await renameApp(env, actor, appId, "Storefront");
    await renameKey(env, actor, keyId, "new");
    await expect(getApp(env, actor, appId)).resolves.toMatchObject({ name: "Storefront", slug: "web" });
    expect((await listKeys(env, actor, appId))[0]).toMatchObject({ id: keyId, name: "new" });
    const memberCookie = await addMember(workspaceId, "apps-rename-member@example.com", "member");
    await expect(requireActor(env, headersFor(memberCookie), WRITE)).rejects.toMatchObject({ status: 403 });
  });

  it("answers 404 when renaming another workspace's app or key", async () => {
    const a = await workspaceFor("apps-rename-a@example.com", "Apps Rename A Co");
    const b = await workspaceFor("apps-rename-b@example.com", "Apps Rename B Co");
    const actorA = await requireActor(env, headersFor(a.cookie), WRITE);
    const actorB = await requireActor(env, headersFor(b.cookie), WRITE);
    const { id: appB } = await addApp(env, actorB, { name: "Web", slug: "web" });
    const { id: keyB } = await createKey(env, actorB, { appId: appB, name: "b key" });
    await expect(renameApp(env, actorA, appB, "x")).rejects.toMatchObject({ status: 404 });
    await expect(renameKey(env, actorA, keyB, "x")).rejects.toMatchObject({ status: 404 });
    await expect(getApp(env, actorB, appB)).resolves.toMatchObject({ name: "Web" });
  });
});

describe("archive, restore and delete an app", { timeout: 60_000 }, () => {
  const stubFor = (workspaceId: string) => clientFor(env, workspaceId);
  const sendersOf = (workspaceId: string) =>
    runInDurableObject(stubFor(workspaceId), (_i, state) => Object.keys(state.storage.kv.get<WorkspaceLimits>(LIMITS_KEY)!.senders));

  async function setup(email: string, name: string) {
    const { cookie, workspaceId } = await workspaceFor(email, name);
    const actor = await requireActor(env, headersFor(cookie), WRITE);
    const { id: appId } = await addApp(env, actor, { name: "Web", slug: "web" });
    return { actor, workspaceId, appId };
  }
  const keyRows = (workspaceId: string) => securityDb(env).select().from(apiKey).where(eq(apiKey.referenceId, workspaceId));

  it("deletes an empty app and its keys", async () => {
    const { actor, workspaceId, appId } = await setup("life-empty@example.com", "Life Empty Co");
    const key = await createKey(env, actor, { appId, name: "k" });
    expect(await appStanding(env, actor, appId)).toMatchObject({ canDelete: true, history: { messages: 0, campaigns: 0, members: 0 }, addresses: [], archivedAt: null });

    await securityDb(env).insert(embedSession).values({
      tokenHash: "h-life-empty", keyId: key.id, workspaceId, appId, subjectId: "s", grants: "{}", origin: "https://x.test", expiresAt: 1, createdAt: 1,
    });
    await deleteApp(env, actor, appId);
    await expect(getApp(env, actor, appId)).rejects.toMatchObject({ status: 404 });
    expect(await keyRows(workspaceId)).toEqual([]);
    expect(await resolveApiKey(env, key.secret)).toBeNull();
    expect(await securityDb(env).select().from(embedSession).where(eq(embedSession.keyId, key.id))).toEqual([]);
  });

  it("refuses to delete an app with a sent message, and archives it instead", async () => {
    const { actor, workspaceId, appId } = await setup("life-hist@example.com", "Life Hist Co");
    await runInDurableObject(stubFor(workspaceId), (_i, state) => {
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, created_at, updated_at) VALUES ('msg_life', ?, 'out', 'transactional', 'sent', 'a@b.test', 'c@d.test', 'Hi', 1, 1)",
        appId,
      );
    });
    const standing = await appStanding(env, actor, appId);
    expect(standing.canDelete).toBe(false);
    expect(standing.history.messages).toBe(1);
    await expect(deleteApp(env, actor, appId)).rejects.toMatchObject({ status: 409, message: "app has history" });
    await expect(getApp(env, actor, appId)).resolves.toMatchObject({ id: appId });

    await archiveApp(env, actor, appId);
    expect(await getApp(env, actor, appId)).toMatchObject({ archivedAt: expect.any(Date) });
  });

  it("refuses to delete an app with a sent campaign or a list member", async () => {
    const { actor, workspaceId, appId } = await setup("life-camp@example.com", "Life Camp Co");
    const stub = stubFor(workspaceId);
    const { id: campaignId } = (await createCampaign(env, actor, appId, { name: "Sent one" })) as { id: string };
    await runInDurableObject(stub, (_i, state) => state.storage.sql.exec("UPDATE campaign SET status = 'sent' WHERE id = ?", campaignId));
    await expect(deleteApp(env, actor, appId)).rejects.toMatchObject({ message: "app has history" });
    expect((await appStanding(env, actor, appId)).history).toMatchObject({ campaigns: 1 });
    await runInDurableObject(stub, (_i, state) => state.storage.sql.exec("DELETE FROM campaign"));

    const list = await createSegment(env, actor, appId, { name: "L", consentSource: "express_optin" });
    await stub.addMember(workspaceId, list.id, { email: "m@x.test" });
    expect((await appStanding(env, actor, appId)).history).toMatchObject({ members: 1 });
    await expect(deleteApp(env, actor, appId)).rejects.toMatchObject({ message: "app has history" });
  });

  it("deletes an app with a draft campaign, an empty list, a template and a webhook, leaving a clean slate and the sibling app intact", async () => {
    const { actor, workspaceId, appId } = await setup("life-draft@example.com", "Life Draft Co");
    const { id: otherId } = await addApp(env, actor, { name: "Other", slug: "other" });
    const tables = ["campaign", "segment", "template", "automation", "webhook", "webhook_delivery", "audience_hook"];
    const seed = async (id: string, tag: string) => {
      await createCampaign(env, actor, id, { name: `Draft ${tag}` });
      const list = await createSegment(env, actor, id, { name: `Empty ${tag}`, consentSource: "express_optin" });
      const tpl = await createTemplate(env, actor, id, { name: `T ${tag}`, subject: "s", html: "<p>x</p>", text: "x" });
      await runInDurableObject(stubFor(workspaceId), (_i, state) => {
        const sql = state.storage.sql;
        sql.exec("INSERT INTO webhook (id, app_id, url, secret_enc, events, enabled, created_at, updated_at) VALUES (?, ?, 'https://x.test', 'e', '[]', 1, 1, 1)", `whk_${tag}`, id);
        sql.exec(
          "INSERT INTO webhook_delivery (id, webhook_id, app_id, message_id, event, payload_key, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, 'm', 'sent', 'k', 1, 1, 1)",
          `whd_${tag}`, `whk_${tag}`, id,
        );
        sql.exec(
          "INSERT INTO automation (id, app_id, name, segment_id, template_id, from_email, delay_hours, created_at, updated_at) VALUES (?, ?, 'A', ?, ?, 'a@b.test', 1, 1, 1)",
          `aut_${tag}`, id, list.id, tpl.id,
        );
        sql.exec("INSERT INTO automation_run (automation_id, email, due_at, created_at) VALUES (?, 'r@x.test', 1, 1)", `aut_${tag}`);
        sql.exec("INSERT INTO audience_hook (app_id, kind, url, enabled, created_at, updated_at) VALUES (?, 'https', 'https://x.test', 1, 1, 1)", id);
      });
    };
    await seed(appId, "one");
    await seed(otherId, "two");
    expect((await appStanding(env, actor, appId)).canDelete).toBe(true);

    await deleteApp(env, actor, appId);
    const count = (id: string) =>
      runInDurableObject(stubFor(workspaceId), (_i, state) => [
        ...tables.map((t) => state.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE app_id = ?`, id).one().n),
        state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM automation_run WHERE automation_id = ?", `aut_${id === appId ? "one" : "two"}`).one().n,
      ]);
    expect(await count(appId)).toEqual([...tables, "automation_run"].map(() => 0));
    expect(await count(otherId)).toEqual([...tables, "automation_run"].map(() => 1));
    expect(await stubFor(workspaceId).appHistory(workspaceId, appId)).toEqual({ messages: 0, campaigns: 0, members: 0 });
    await expect(getApp(env, actor, otherId)).resolves.toMatchObject({ id: otherId });
  });

  it("keeps team mailboxes out of the address list, counts them, and refuses delete with a plain reason", async () => {
    const { actor, workspaceId, appId } = await setup("life-box@example.com", "Life Box Co");
    const boxId = await createPersonalAddress(env, { workspaceId, appId, email: "ravi@life-box.test", ownerUserId: "usr_life_box", displayName: "Ravi" });
    await coreDb(env).update(address).set({ closedAt: new Date() }).where(eq(address.id, boxId));
    await createPersonalAddress(env, { workspaceId, appId, email: "asha@life-box.test", ownerUserId: "usr_life_box2", displayName: "Asha" });

    const standing = await appStanding(env, actor, appId);
    expect(standing).toMatchObject({ canDelete: false, addresses: [], mailboxes: 2 });
    await expect(deleteApp(env, actor, appId)).rejects.toMatchObject({ status: 409, message: "app has mailboxes" });
    await expect(getApp(env, actor, appId)).resolves.toMatchObject({ id: appId });
  });

  it("refuses to delete an app with an address and segments it", async () => {
    const { actor, workspaceId, appId } = await setup("life-addr@example.com", "Life Addr Co");
    await coreDb(env).insert(sendingDomain).values({ workspaceId, domain: "life-addr.test", sesRegion: "us-east-1", status: "verified" });
    await addAddress(env, actor, { appId, email: "hi@life-addr.test", kind: "sender" });
    const standing = await appStanding(env, actor, appId);
    expect(standing).toMatchObject({ canDelete: false, addresses: [{ email: "hi@life-addr.test" }] });
    await expect(deleteApp(env, actor, appId)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("hi@life-addr.test") });
    await expect(getApp(env, actor, appId)).resolves.toMatchObject({ id: appId });
  });

  it("answers not found for an app of another workspace and leaves it untouched", async () => {
    const a = await setup("life-x-a@example.com", "Life X A Co");
    const b = await setup("life-x-b@example.com", "Life X B Co");
    const key = await createKey(env, b.actor, { appId: b.appId, name: "b" });
    for (const fn of [archiveApp, restoreApp, deleteApp, appStanding]) await expect(fn(env, a.actor, b.appId)).rejects.toMatchObject({ status: 404 });
    await expect(getApp(env, b.actor, b.appId)).resolves.toMatchObject({ archivedAt: null });
    expect(await resolveApiKey(env, key.secret)).not.toBeNull();
  });

  it("archives: keys stop working, the app hides from the list, and restore brings it back with keys still off", async () => {
    const { actor, appId } = await setup("life-arch@example.com", "Life Arch Co");
    const key = await createKey(env, actor, { appId, name: "k" });
    expect(await resolveApiKey(env, key.secret)).not.toBeNull();

    await archiveApp(env, actor, appId);
    expect(await resolveApiKey(env, key.secret)).toBeNull();
    expect(await listApps(env, actor)).toEqual([]);
    expect(await listApps(env, actor, { includeArchived: true })).toEqual([expect.objectContaining({ id: appId, keyCount: 0, archivedAt: expect.any(Date) })]);

    await restoreApp(env, actor, appId);
    expect(await resolveApiKey(env, key.secret)).toBeNull();
    expect(await listApps(env, actor)).toEqual([expect.objectContaining({ id: appId, archivedAt: null })]);
  });

  it("drops the app's addresses from the sending limits while archived, and restores them", async () => {
    const { actor, workspaceId, appId } = await setup("life-lim@example.com", "Life Lim Co");
    await coreDb(env).insert(sendingDomain).values({ workspaceId, domain: "life-lim.test", sesRegion: "us-east-1", status: "verified" });
    await addAddress(env, actor, { appId, email: "hi@life-lim.test", kind: "sender" });
    expect(await sendersOf(workspaceId)).toContain("hi@life-lim.test");

    await archiveApp(env, actor, appId);
    expect(await sendersOf(workspaceId)).not.toContain("hi@life-lim.test");
    await restoreApp(env, actor, appId);
    expect(await sendersOf(workspaceId)).toContain("hi@life-lim.test");
  });

  it("refuses new work under an archived app", async () => {
    const { actor, workspaceId, appId } = await setup("life-ro@example.com", "Life RO Co");
    await coreDb(env).insert(sendingDomain).values({ workspaceId, domain: "life-ro.test", sesRegion: "us-east-1", status: "verified" });
    await archiveApp(env, actor, appId);
    const refused = { status: 409, message: "app archived" };
    await expect(createCampaign(env, actor, appId, { name: "n" })).rejects.toMatchObject(refused);
    await expect(createSegment(env, actor, appId, { name: "n", consentSource: "express_optin" })).rejects.toMatchObject(refused);
    await expect(createTemplate(env, actor, appId, { name: "n", subject: "s", html: "x", text: "x" })).rejects.toMatchObject(refused);
    await expect(addAddress(env, actor, { appId, email: "a@life-ro.test", kind: "sender" })).rejects.toMatchObject(refused);
    await expect(createKey(env, actor, { appId, name: "n" })).rejects.toMatchObject(refused);
    expect(await coreDb(env).select().from(address).where(eq(address.appId, appId))).toEqual([]);
    await restoreApp(env, actor, appId);
    await expect(createSegment(env, actor, appId, { name: "n", consentSource: "express_optin" })).resolves.toMatchObject({ name: "n" });
  });
});
