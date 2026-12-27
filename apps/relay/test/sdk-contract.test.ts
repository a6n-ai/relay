import { createRelayClient, Relay, RelayError } from "@relay/sdk";
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { coreDb } from "../src/db/core/client";
import { workspaceProfile } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, member, user, workspace } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import { createApiKey } from "../src/services/api-keys";
import { setEmbedOrigins } from "../src/services/embed-origins";
import { newId } from "../src/shared/ids";
import { applyMigrations, seedVerifiedSender } from "./migrate";

const ORIGIN = "https://staff.example.test";
const BASE = "https://relay.test";
const GRANTS = { campaign: ["read", "write", "send"], segment: ["read"], template: ["read"], log: ["read"] };
const TEMPLATE = {
  name: "Welcome",
  subject: "Hi {{contact.first_name}}",
  html: '<p>Hi {{contact.first_name}}</p><p>{{postal_address}}</p><a href="{{unsubscribe_url}}">Stop</a>',
  text: "Hi {{contact.first_name}} {{postal_address}} {{unsubscribe_url}}",
};

beforeAll(async () => {
  await applyMigrations();
});

const viaWorker = ((url: string, init?: RequestInit) => SELF.fetch(url, init)) as unknown as typeof fetch;
const asBrowser = ((url: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  headers.set("origin", ORIGIN);
  return SELF.fetch(url, { ...init, headers });
}) as unknown as typeof fetch;

async function setup(slug: string) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [owner] = await db.insert(user).values({ name: slug, email: `${slug}@owner.test` }).returning();
  await db.insert(member).values({ organizationId: ws.id, userId: owner.id, role: "owner" });
  const admin = { workspaceId: ws.id, appId: null, userId: owner.id, keyId: null };
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  const [b] = await db.insert(app).values({ workspaceId: ws.id, name: "two", slug: "two" }).returning();
  await setEmbedOrigins(env, admin, a.id, [ORIGIN]);
  const key = await createApiKey(env, { workspaceId: ws.id, appId: a.id, name: "ka" });
  const domain = `${slug}.test`;
  await seedVerifiedSender(ws.id, a.id, domain);
  const stub = clientFor(env, ws.id);
  await stub.ping(ws.id);
  await stub.refreshLimits(ws.id);
  await coreDb(env).update(workspaceProfile).set({ physicalAddress: "1 Main St" }).where(eq(workspaceProfile.workspaceId, ws.id));
  await stub.refreshLimits(ws.id);
  const relay = new Relay({ apiKey: key.secret, baseUrl: BASE, fetch: viaWorker });
  return { ws, appA: a.id, appB: b.id, domain, stub, relay };
}

const sessionFor = (relay: Relay, grants: Record<string, string[]>) => relay.sessions.create({ subject: { id: "staff-1", name: "Staff" }, grants, origin: ORIGIN });
const browserWith = (token: string) => createRelayClient({ token, baseUrl: BASE, fetch: asBrowser });
const failure = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as RelayError;

describe("server client", () => {
  it("mints a session and manages suppressions", async () => {
    const { relay } = await setup("sdk-server");
    const session = await sessionFor(relay, GRANTS);
    expect(session.token.startsWith("rs_")).toBe(true);
    expect(session.expiresAt).toBeGreaterThan(Date.now());

    expect(await relay.suppressions.add({ email: "Gone@Example.test" })).toBeUndefined();
    const page = await relay.suppressions.list({ prefix: "gone@" });
    expect(page.nextCursor).toBeNull();
    expect(page.data).toEqual([expect.objectContaining({ email: "gone@example.test", reason: "manual", createdAt: expect.any(Number) })]);
    expect(await relay.suppressions.remove("gone@example.test", "manual")).toBeUndefined();
    expect((await relay.suppressions.list()).data).toEqual([]);
    expect((await failure(relay.suppressions.remove("gone@example.test", "manual"))).status).toBe(404);
  });

  it("refuses an origin the app never registered", async () => {
    const { relay } = await setup("sdk-origin");
    const err = await failure(relay.sessions.create({ subject: { id: "s" }, grants: GRANTS, origin: "https://nope.example.test" }));
    expect(err).toBeInstanceOf(RelayError);
    expect(err.status).toBe(400);
  });
});

describe("browser client", () => {
  it("runs the campaign flow", async () => {
    const t = await setup("sdk-campaigns");
    const list = await t.stub.createSegment(t.ws.id, t.appA, { name: "L", consentSource: "express_optin" });
    await t.stub.addMember(t.ws.id, list.id, { email: "ann@example.test", firstName: "Ann" });
    const b = browserWith((await sessionFor(t.relay, GRANTS)).token);

    const made = await b.campaigns.create({ name: "News" });
    expect(made).toMatchObject({ id: expect.any(String), appId: t.appA, name: "News", status: "draft", segmentIds: [], scheduledAt: null });
    const updated = await b.campaigns.update(made.id, { subject: "Hello", html: TEMPLATE.html, text: TEMPLATE.text, fromEmail: `relay@${t.domain}`, segmentIds: [list.id] });
    expect(updated).toMatchObject({ subject: "Hello", segmentIds: [list.id], fromEmail: `relay@${t.domain}` });
    expect(await b.campaigns.get(made.id)).toMatchObject({ id: made.id, html: TEMPLATE.html, text: TEMPLATE.text });

    const page = await b.campaigns.list();
    expect(page.nextCursor).toBeNull();
    expect(page.data.map((c) => c.id)).toEqual([made.id]);
    expect("html" in page.data[0]!).toBe(false);

    const stats = await b.campaigns.stats(made.id);
    for (const k of ["total", "queued", "sent", "failed", "suppressed", "delivered", "opened", "clicked", "bounced", "complained", "unsubscribed"] as const) {
      expect(typeof stats[k]).toBe("number");
    }

    expect((await failure(b.campaigns.pause(made.id))).status).toBe(409);
    const run = await b.campaigns.schedule(made.id, Date.now() + 3_600_000);
    expect(run).toEqual({ runSeq: expect.any(Number) });
    expect((await b.campaigns.get(made.id)).status).toBe("scheduled");

    await runInDurableObject(clientFor(env, t.ws.id), (_i, state) => {
      state.storage.sql.exec("UPDATE campaign SET status = 'sending' WHERE id = ?", made.id);
    });
    expect(await b.campaigns.pause(made.id)).toBeUndefined();
    expect((await b.campaigns.get(made.id)).status).toBe("paused");
    expect(await b.campaigns.resume(made.id)).toEqual({ runSeq: expect.any(Number) });

    const second = await b.campaigns.create({ name: "Second" });
    await b.campaigns.update(second.id, { subject: "Hello", html: TEMPLATE.html, text: TEMPLATE.text, fromEmail: `relay@${t.domain}`, segmentIds: [list.id] });
    await b.campaigns.schedule(second.id, Date.now() + 3_600_000);
    expect(await b.campaigns.cancel(second.id)).toEqual({ dropped: expect.any(Number) });
    expect((await b.campaigns.get(second.id)).status).toBe("cancelled");

    const doomed = await b.campaigns.create({ name: "Doomed" });
    expect(await b.campaigns.remove(doomed.id)).toBeUndefined();
    const gone = await failure(b.campaigns.get(doomed.id));
    expect(gone).toBeInstanceOf(RelayError);
    expect(gone.status).toBe(404);
  });

  it("runs the automation flow", async () => {
    const t = await setup("sdk-automations");
    const tpl = (await t.stub.createTemplate(t.ws.id, t.appA, TEMPLATE)) as { id: string };
    const list = await t.stub.createSegment(t.ws.id, t.appA, { name: "L", consentSource: "express_optin" });
    const b = browserWith((await sessionFor(t.relay, GRANTS)).token);

    const made = await b.automations.create({ name: "Welcome", segmentId: list.id, templateId: tpl.id, fromEmail: `relay@${t.domain}`, delayHours: 1 });
    expect(made).toMatchObject({ id: expect.any(String), appId: t.appA, enabled: false, delayHours: 1, pending: 0, sent: 0, skipped: 0 });
    expect((await b.automations.list()).map((a) => a.id)).toEqual([made.id]);
    expect((await b.automations.get(made.id)).name).toBe("Welcome");
    expect((await b.automations.update(made.id, { name: "Renamed", delayHours: 2 })).name).toBe("Renamed");
    expect((await b.automations.enable(made.id)).enabled).toBe(true);
    expect((await b.automations.disable(made.id)).enabled).toBe(false);
    expect(await b.automations.remove(made.id)).toBeUndefined();
    expect((await failure(b.automations.get(made.id))).status).toBe(404);
  });

  it("reads messages, segments and templates", async () => {
    const t = await setup("sdk-reads");
    const list = await t.stub.createSegment(t.ws.id, t.appA, { name: "Staff", consentSource: "purchase" });
    await t.stub.createSegment(t.ws.id, t.appB, { name: "Other", consentSource: "purchase" });
    const tpl = (await t.stub.createTemplate(t.ws.id, t.appA, TEMPLATE)) as { id: string };
    const msgId = newId("msg");
    await runInDurableObject(clientFor(env, t.ws.id), (_i, state) => {
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, created_at, updated_at) VALUES (?, ?, 'out', 'transactional', 'sent', 'from@example.com', 'to@example.com', 'Hi', 1000, 1000)",
        msgId,
        t.appA,
      );
    });
    const b = browserWith((await sessionFor(t.relay, GRANTS)).token);

    const messages = await b.messages.list({ status: "sent", email: "to@example.com" });
    expect(messages.nextCursor).toBeNull();
    expect(messages.data).toEqual([expect.objectContaining({ id: msgId, appId: t.appA, direction: "out", status: "sent", toEmail: "to@example.com", sentAt: null })]);
    expect((await b.messages.list({ status: "failed" })).data).toEqual([]);
    expect(await b.messages.get(msgId)).toMatchObject({ id: msgId, subject: "Hi", html: null, attachments: [] });
    expect((await failure(b.messages.get("msg_missing"))).status).toBe(404);

    const segments = await b.segments.list();
    expect(segments.map((l) => [l.id, l.name, typeof l.members])).toEqual([[list.id, "Staff", "number"]]);
    expect(await b.segments.get(list.id)).toMatchObject({ id: list.id, appId: t.appA, consentSource: "purchase", consentNote: null, members: 0 });

    const templates = await b.templates.list();
    expect(templates.nextCursor).toBeNull();
    expect(templates.data.map((x) => x.id)).toEqual([tpl.id]);
    expect(await b.templates.get(tpl.id)).toMatchObject({ id: tpl.id, name: "Welcome", enabled: expect.any(Boolean), html: TEMPLATE.html });
  });

  it("answers 403 outside the grants and never reaches server-only routes", async () => {
    const t = await setup("sdk-grants");
    const read = browserWith((await sessionFor(t.relay, { campaign: ["read"] })).token);
    expect((await failure(read.campaigns.create({ name: "X" }))).status).toBe(403);
    expect((await failure(read.segments.list())).status).toBe(403);
    expect((await failure(read.messages.list())).status).toBe(403);
    expect((await failure(read.request("GET", "/suppressions"))).status).toBe(403);
    expect((await failure(read.request("POST", "/sessions", { body: { subject: { id: "s" }, grants: GRANTS, origin: ORIGIN } }))).status).toBe(403);
    expect("sessions" in read).toBe(false);
    expect("suppressions" in read).toBe(false);
  });

  it("refreshes an unknown token once through getToken", async () => {
    const t = await setup("sdk-refresh");
    let minted = 0;
    const b = createRelayClient({
      token: "rs_stale",
      baseUrl: BASE,
      fetch: asBrowser,
      getToken: async () => {
        minted++;
        return (await sessionFor(t.relay, GRANTS)).token;
      },
    });
    expect((await b.campaigns.list()).data).toEqual([]);
    expect(minted).toBe(1);
    const stale = createRelayClient({ token: "rs_stale", baseUrl: BASE, fetch: asBrowser });
    const err = await failure(stale.campaigns.list());
    expect(err.status).toBe(401);
    expect(JSON.stringify(err)).not.toContain("rs_stale");
  });
});
