import { env, runInDurableObject, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { securityDb } from "../src/db/security/client";
import { oauthClient, oauthConsent, user } from "../src/db/security/schema";
import type { Env } from "../src/env";
import { aiRequest, pruneAiClients } from "../src/services/ai-clients";
import { clientFor } from "../src/do/client";
import { addMember, cookieFor, freshIp, json, ORIGIN, signIn } from "./console-helpers";
import { applyMigrations } from "./migrate";

const MCP = `${ORIGIN}/mcp`;
const REDIRECT = "http://127.0.0.1:33418/callback";
const ALL = "relay:read relay:write relay:send offline_access";
const VERIFIER = "a-verifier-that-is-long-enough-for-pkce-0123456789";

beforeAll(async () => {
  await applyMigrations();
});

const b64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function register(): Promise<string> {
  const res = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { ...json, ...freshIp() },
    body: JSON.stringify({ client_name: "Test AI", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", application_type: "native" }),
  });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
  return ((await res.json()) as { client_id: string }).client_id;
}

// What an AI client does: register, send the person to Relay, get their agreement, swap the code for a token.
async function connect(cookie: string, scope = ALL): Promise<{ token: string; clientId: string }> {
  const clientId = await register();
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(VERIFIER)));
  const query = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope, state: "s1", resource: MCP, code_challenge: challenge, code_challenge_method: "S256",
  });
  const ask = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/authorize?${query}`, { headers: { cookie, ...freshIp() }, redirect: "manual" });
  const consentUrl = new URL(ask.headers.get("location") ?? "", ORIGIN);
  expect(consentUrl.pathname, await ask.clone().text()).toBe("/connect");
  const agreed = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: { ...json, cookie, origin: ORIGIN, ...freshIp() },
    body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
  });
  expect(agreed.status, await agreed.clone().text()).toBe(200);
  const back = new URL(((await agreed.json()) as { url: string }).url);
  expect(back.searchParams.get("state")).toBe("s1");
  const res = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...freshIp() },
    body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code") ?? "", client_id: clientId, redirect_uri: REDIRECT, code_verifier: VERIFIER, resource: MCP }).toString(),
  });
  const body = (await res.json()) as { access_token: string; refresh_token?: string };
  expect(res.status, JSON.stringify(body)).toBe(200);
  expect(body.refresh_token).toBeTruthy();
  return { token: body.access_token, clientId };
}

const rpc = (token: string | null, method: string, params: unknown) =>
  SELF.fetch(MCP, {
    method: "POST",
    headers: { ...json, accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await rpc(token, "tools/call", { name, arguments: args });
  // The protocol allows a plain JSON answer or a one-event stream.
  const raw = await res.text();
  const body = JSON.parse(raw.match(/^data: (.*)$/m)?.[1] ?? raw) as { result?: { content: { text: string }[]; isError?: boolean }; error?: { message: string } };
  const text = body.result?.content[0]?.text ?? body.error?.message ?? "";
  const failed = Boolean(body.error || body.result?.isError);
  return { failed, text, data: failed ? null : JSON.parse(text) };
}

describe("AI clients over MCP", () => {
  it("tells a client without a token where to sign in", async () => {
    const res = await rpc(null, "tools/list", {});
    expect(res.status).toBe(401);
    const where = res.headers.get("www-authenticate")?.match(/resource_metadata="([^"]+)"/)?.[1];
    const resource = (await (await SELF.fetch(where!)).json()) as { resource: string; authorization_servers: string[] };
    expect(resource.resource).toBe(MCP);
    const issuer = new URL(resource.authorization_servers[0]!);
    const meta = (await (await SELF.fetch(`${ORIGIN}/.well-known/oauth-authorization-server${issuer.pathname}`)).json()) as Record<string, unknown>;
    expect(meta.registration_endpoint).toBe(`${ORIGIN}/api/auth/oauth2/register`);
    expect(meta.client_id_metadata_document_supported).toBe(true);
  });

  it("lets a new person's AI set up Relay from nothing", async () => {
    const { token } = await connect(await cookieFor("ai-owner@example.com", "user"));
    expect((await call(token, "list_apps")).text).toContain("create_workspace");
    expect((await call(token, "create_workspace", { name: "Northwind", slug: "ai-northwind" })).failed).toBe(false);
    const app = await call(token, "create_app", { name: "Shop", slug: "shop" });
    expect(app.failed, app.text).toBe(false);
    const domain = await call(token, "add_domain", { domain: "ai-northwind.example" });
    expect(domain.failed, domain.text).toBe(false);
    expect((await call(token, "get_domain_records", { domainId: domain.data.id })).failed).toBe(false);
    const apiKey = await call(token, "create_api_key", { appId: app.data.id, name: "server" });
    expect(apiKey.data.secret).toMatch(/^rk_/);
    const sent = await call(token, "send_email", { appId: app.data.id, stream: "transactional", from: "shop@not-ours.example", to: "a@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi", idempotencyKey: "k1" });
    expect(sent.failed).toBe(true);
    expect((await call(token, "whoami")).data.workspaces).toHaveLength(1);
  });

  it("holds the AI to the person's role and to what they allowed", async () => {
    const owner = await connect(await cookieFor("ai-role-owner@example.com", "user"));
    const ws = await call(owner.token, "create_workspace", { name: "Roles", slug: "ai-roles" });
    const member = await connect(await addMember(ws.data.id, "ai-member@example.com", "member"));
    expect((await call(member.token, "list_apps")).failed).toBe(false);
    expect((await call(member.token, "create_app", { name: "No", slug: "no" })).text).toContain("role");
    const reader = await connect(await signIn("ai-role-owner@example.com"), "relay:read offline_access");
    expect((await call(reader.token, "list_apps")).failed).toBe(false);
    expect((await call(reader.token, "create_app", { name: "No", slug: "no" })).text).toContain("relay:write");
  });

  it("refuses another workspace and an unconfirmed removal", async () => {
    const a = await connect(await cookieFor("ai-a@example.com", "user"));
    const b = await connect(await cookieFor("ai-b@example.com", "user"));
    const wsA = await call(a.token, "create_workspace", { name: "A", slug: "ai-ws-a" });
    await call(b.token, "create_workspace", { name: "B", slug: "ai-ws-b" });
    const app = await call(a.token, "create_app", { name: "Shop", slug: "shop" });
    expect((await call(b.token, "list_apps", { workspace: wsA.data.id })).text).toContain("No workspace");
    expect((await call(b.token, "list_api_keys", { appId: app.data.id })).failed).toBe(true);
    expect((await call(a.token, "archive_app", { appId: app.data.id })).failed).toBe(true);
    expect((await call(a.token, "archive_app", { appId: app.data.id, confirm: true })).failed).toBe(false);
  });

  it("stops at once when the person turns the client off or is banned", async () => {
    const one = await connect(await cookieFor("ai-off@example.com", "user"));
    expect((await call(one.token, "whoami")).failed).toBe(false);
    await securityDb(env as Env).delete(oauthConsent).where(eq(oauthConsent.clientId, one.clientId));
    expect((await rpc(one.token, "tools/list", {})).status).toBe(403);
    const two = await connect(await cookieFor("ai-banned@example.com", "user"));
    await securityDb(env as Env).update(user).set({ banned: true }).where(eq(user.email, "ai-banned@example.com"));
    expect((await rpc(two.token, "tools/list", {})).status).toBe(403);
  });

  it("keeps API keys behind the send permission, and removes only abandoned AI apps", async () => {
    const cookie = await cookieFor("ai-scope@example.com", "user");
    const editor = await connect(cookie, "relay:read relay:write offline_access");
    await call(editor.token, "create_workspace", { name: "Scope", slug: "ai-scope" });
    const app = await call(editor.token, "create_app", { name: "Shop", slug: "shop" });
    expect((await call(editor.token, "create_api_key", { appId: app.data.id, name: "x" })).text).toContain("relay:send");
    const abandoned = await register();
    await pruneAiClients(env as Env, Date.now() + 8 * 24 * 60 * 60 * 1000);
    const left = (await securityDb(env as Env).select({ id: oauthClient.clientId }).from(oauthClient)).map((c) => c.id);
    expect(left).toContain(editor.clientId);
    expect(left).not.toContain(abandoned);
  });

  it("lists every tool with a description, and marks what removes or mass-mails", async () => {
    const { token } = await connect(await cookieFor("ai-tools@example.com", "user"));
    const raw = await (await rpc(token, "tools/list", {})).text();
    const { tools } = JSON.parse(raw.match(/^data: (.*)$/m)?.[1] ?? raw).result as { tools: { name: string; description: string; annotations: { destructiveHint: boolean }; inputSchema: { required?: string[] } }[] };
    expect(tools.length).toBeGreaterThan(60);
    expect(tools.every((t) => t.description.length > 10)).toBe(true);
    for (const t of tools) expect(Boolean(t.inputSchema.required?.includes("confirm")), t.name).toBe(t.annotations.destructiveHint);
    expect(tools.find((t) => t.name === "start_campaign")?.annotations.destructiveHint).toBe(true);
  });

  it("takes an access request from someone with no account", async () => {
    const ask = (body: unknown) => SELF.fetch(`${ORIGIN}/api/v1/access-requests`, { method: "POST", headers: { ...json, ...freshIp() }, body: JSON.stringify(body) });
    const good = { name: "Ada", email: "ada-ai@example.com", company: "Northwind", country: "IN", useCase: "Receipts" };
    expect((await ask(good)).status).toBe(202);
    expect((await ask(good)).status).toBe(202);
    expect((await ask({ ...good, country: "Nowhere" })).status).toBe(400);
  });

  it("needs the send permission and a yes before feeding a running automation", async () => {
    const cookie = await cookieFor("ai-live@example.com", "user");
    const full = await connect(cookie);
    const ws = await call(full.token, "create_workspace", { name: "Live", slug: "ai-live" });
    const app = (await call(full.token, "create_app", { name: "Shop", slug: "shop" })).data.id as string;
    const list = await call(full.token, "create_segment", { appId: app, segment: { name: "New", consentSource: "express_optin" } });
    expect(list.failed, list.text).toBe(false);
    const add = (token: string, email: string, more = {}) => call(token, "add_contact", { segmentId: list.data.id, contact: { email }, ...more });
    const editor = await connect(cookie, "relay:read relay:write offline_access");
    const first = await add(editor.token, "one@example.com");
    expect(first.failed, first.text).toBe(false);
    await runInDurableObject(clientFor(env as Env, ws.data.id), (_do, state) => {
      state.storage.sql.exec(
        "INSERT INTO automation (id, app_id, name, segment_id, template_id, from_email, delay_hours, enabled, created_at, updated_at) VALUES ('aut_live', ?, 'Welcome', ?, 'tpl_x', 'a@example.com', 0, 1, 1, 1)",
        app,
        list.data.id,
      );
    });
    expect((await add(editor.token, "two@example.com")).text).toContain("relay:send");
    expect((await add(full.token, "two@example.com")).text).toContain("running automation");
    const agreed = await add(full.token, "two@example.com", { confirm: true });
    expect(agreed.failed, agreed.text).toBe(false);
    const rename = { automationId: "aut_live", changes: { name: "Hello" } };
    expect((await call(editor.token, "update_automation", rename)).text).toContain("relay:send");
  });

  it("holds an older token to what the person allows now, and asks before a webhook", async () => {
    const one = await connect(await cookieFor("ai-narrow@example.com", "user"));
    await call(one.token, "create_workspace", { name: "Narrow", slug: "ai-narrow" });
    const app = (await call(one.token, "create_app", { name: "Shop", slug: "shop" })).data.id as string;
    const hook = { appId: app, webhook: { url: "https://hooks.example.com/relay", events: ["message.bounced"] } };
    expect((await call(one.token, "create_webhook", hook)).failed).toBe(true);
    const made = await call(one.token, "create_webhook", { ...hook, confirm: true });
    expect(made.failed, made.text).toBe(false);
    await securityDb(env as Env).update(oauthConsent).set({ scopes: JSON.stringify(["relay:read"]) }).where(eq(oauthConsent.clientId, one.clientId));
    expect((await call(one.token, "list_apps")).failed).toBe(false);
    expect((await call(one.token, "create_app", { name: "No", slug: "no" })).text).toContain("relay:write");
  });

  it("does not show a made-up website for a link only an app can open", async () => {
    const [client] = await securityDb(env as Env).select().from(oauthClient).limit(1);
    const [person] = await securityDb(env as Env).select().from(user).limit(1);
    const view = await aiRequest(env as Env, person!.id, { clientId: client!.clientId, redirectUri: "evil://claude.ai/cb", scope: "relay:read" });
    expect(view.returnsTo).not.toContain("claude.ai");
  });
});
