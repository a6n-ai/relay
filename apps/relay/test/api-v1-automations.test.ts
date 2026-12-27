import { eq } from "drizzle-orm";
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { securityDb } from "../src/db/security/client";
import { app, member, user, workspace } from "../src/db/security/schema";
import { createApiKey } from "../src/services/api-keys";
import { setEmbedOrigins } from "../src/services/embed-origins";
import { mintSession } from "../src/services/embed-sessions";
import type { KeyPrincipal } from "../src/services/principal";
import { clientFor } from "../src/do/client";
import { coreDb } from "../src/db/core/client";
import { workspaceProfile } from "../src/db/core/schema";
import { applyMigrations, seedVerifiedSender } from "./migrate";

const ORIGIN = "https://staff.example.test";

beforeAll(async () => {
  await applyMigrations();
});

async function seed(slug: string) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [owner] = await db.insert(user).values({ name: slug, email: `${slug}@owner.test` }).returning();
  await db.insert(member).values({ organizationId: ws.id, userId: owner.id, role: "owner" });
  const admin = { workspaceId: ws.id, appId: null, userId: owner.id, keyId: null };
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  const [b] = await db.insert(app).values({ workspaceId: ws.id, name: "two", slug: "two" }).returning();
  await setEmbedOrigins(env, admin, a.id, [ORIGIN]);
  const keyA = await createApiKey(env, { workspaceId: ws.id, appId: a.id, name: "ka" });
  const principal: KeyPrincipal = { workspaceId: ws.id, appId: a.id, userId: null, keyId: keyA.id };
  const mint = async (grants: Record<string, string[]>) =>
    (await mintSession(env, principal, { subject: { id: "s" }, grants: grants as never, origin: ORIGIN })).token;
  return { ws, appA: a.id, appB: b.id, keyA: keyA.secret, mint };
}


const call = (method: string, path: string, bearer: string, origin?: string, body?: unknown) =>
  SELF.fetch(`https://relay.test/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${bearer}`,
      ...(origin ? { origin } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });


const TEMPLATE = {
  name: "Welcome",
  subject: "Hi {{contact.first_name}}",
  html: '<p>Hi {{contact.first_name}}</p><p>{{postal_address}}</p><a href="{{unsubscribe_url}}">Stop</a>',
  text: "Hi {{contact.first_name}} {{postal_address}} {{unsubscribe_url}}",
};

async function setup(slug: string) {
  const t = await seed(slug);
  const domain = `${slug}.test`;
  await seedVerifiedSender(t.ws.id, t.appA, domain);
  const client = clientFor(env, t.ws.id);
  await client.ping(t.ws.id);
  await client.refreshLimits(t.ws.id);
  await coreDb(env).update(workspaceProfile).set({ physicalAddress: "1 Main St" }).where(eq(workspaceProfile.workspaceId, t.ws.id));
  await client.refreshLimits(t.ws.id);
  const tpl = (await client.createTemplate(t.ws.id, t.appA, TEMPLATE)) as { id: string };
  const list = await client.createSegment(t.ws.id, t.appA, { name: "L", consentSource: "express_optin" });
  const input = { name: "Welcome", segmentId: list.id, templateId: tpl.id, fromEmail: `relay@${domain}`, delayHours: 0 };
  const tplB = (await client.createTemplate(t.ws.id, t.appB, { ...TEMPLATE, name: "B" })) as { id: string };
  const listB = await client.createSegment(t.ws.id, t.appB, { name: "LB", consentSource: "express_optin" });
  const other = await client.createAutomation(t.ws.id, t.appB, { ...input, segmentId: listB.id, templateId: tplB.id });
  return { ...t, input, otherId: other.id };
}

type One = { data: { id: string; name: string; enabled: boolean; appId: string } };
const created = async (token: string, input: unknown) => ((await (await call("POST", "/automations", token, ORIGIN, input)).json()) as One).data;

describe("automation routes", () => {
  it("creates, segments, gets, patches, enables, disables and deletes with a write token", async () => {
    const t = await setup("aut-flow");
    const token = await t.mint({ campaign: ["read", "send"] });
    const res = await call("POST", "/automations", token, ORIGIN, t.input);
    expect(res.status).toBe(201);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const { id, appId } = ((await res.json()) as One).data;
    expect(appId).toBe(t.appA);
    const listed = (await (await call("GET", "/automations", token, ORIGIN)).json()) as { data: { id: string }[] };
    expect(listed.data.map((a) => a.id)).toEqual([id]);
    expect(((await (await call("GET", `/automations/${id}`, token, ORIGIN)).json()) as One).data.name).toBe("Welcome");
    const patched = await call("PATCH", `/automations/${id}`, token, ORIGIN, { name: "Renamed" });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as One).data.name).toBe("Renamed");
    const on = await call("POST", `/automations/${id}/enable`, token, ORIGIN);
    expect(on.status).toBe(200);
    expect(((await on.json()) as One).data.enabled).toBe(true);
    const off = await call("POST", `/automations/${id}/disable`, token, ORIGIN);
    expect(((await off.json()) as One).data.enabled).toBe(false);
    expect((await call("DELETE", `/automations/${id}`, token, ORIGIN)).status).toBe(204);
    expect((await call("GET", `/automations/${id}`, token, ORIGIN)).status).toBe(404);
  });

  it("lets a read token read and refuses every write", async () => {
    const t = await setup("aut-read");
    const id = (await created(await t.mint({ campaign: ["send"] }), t.input)).id;
    const read = await t.mint({ campaign: ["read"] });
    expect((await call("GET", "/automations", read, ORIGIN)).status).toBe(200);
    expect((await call("GET", `/automations/${id}`, read, ORIGIN)).status).toBe(200);
    expect((await call("POST", "/automations", read, ORIGIN, t.input)).status).toBe(403);
    expect((await call("PATCH", `/automations/${id}`, read, ORIGIN, { name: "X" })).status).toBe(403);
    expect((await call("POST", `/automations/${id}/enable`, read, ORIGIN)).status).toBe(403);
    expect((await call("DELETE", `/automations/${id}`, read, ORIGIN)).status).toBe(403);
    expect((await call("GET", "/automations", await t.mint({ log: ["read"] }), ORIGIN)).status).toBe(403);
  });

  it("treats another app's automation as not found for every verb", async () => {
    const t = await setup("aut-cross");
    const token = await t.mint({ campaign: ["read", "send"] });
    expect((await call("GET", `/automations/${t.otherId}`, token, ORIGIN)).status).toBe(404);
    expect((await call("PATCH", `/automations/${t.otherId}`, token, ORIGIN, { name: "X" })).status).toBe(404);
    expect((await call("POST", `/automations/${t.otherId}/enable`, token, ORIGIN)).status).toBe(404);
    expect((await call("DELETE", `/automations/${t.otherId}`, token, ORIGIN)).status).toBe(404);
    const listed = (await (await call("GET", "/automations", token, ORIGIN)).json()) as { data: unknown[] };
    expect(listed.data).toEqual([]);
    const after = await clientFor(env, t.ws.id).listAutomations(t.ws.id, t.appB);
    expect(after.map((a) => [a.id, a.name, a.enabled])).toEqual([[t.otherId, "Welcome", false]]);
  });

  it("answers 404 for an unknown action and 400 for a bad body or sender", async () => {
    const t = await setup("aut-bad");
    const token = await t.mint({ campaign: ["read", "send"] });
    const id = (await created(token, t.input)).id;
    expect((await call("POST", `/automations/${id}/explode`, token, ORIGIN)).status).toBe(404);
    expect((await call("POST", "/automations", token, ORIGIN, { name: "" })).status).toBe(400);
    expect((await call("POST", "/automations", token, ORIGIN, { ...t.input, fromEmail: "nobody@elsewhere.test" })).status).toBe(400);
    expect((await call("PATCH", `/automations/${id}`, token, ORIGIN, { delayHours: -1 })).status).toBe(400);
  });

  it("answers preflight for each path", async () => {
    await seed("aut-pre");
    const cases = [["/automations", "GET, POST, OPTIONS"], ["/automations/aut_x", "GET, PATCH, DELETE, OPTIONS"], ["/automations/aut_x/enable", "POST, OPTIONS"]] as const;
    for (const [path, methods] of cases) {
      const res = await SELF.fetch(`https://relay.test/api/v1${path}`, { method: "OPTIONS", headers: { origin: ORIGIN } });
      expect(res.headers.get("access-control-allow-methods")).toBe(methods);
    }
  });
});
