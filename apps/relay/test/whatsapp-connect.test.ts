import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { hmacSha256, toHex } from "../src/core/crypto";
import { coreDb } from "../src/db/core/client";
import { whatsappAccount, whatsappMetaApp, whatsappNumber } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, workspace } from "../src/db/security/schema";
import type { Env } from "../src/env";
import type { Principal } from "../src/services/principal";
import {
  connectOwnApp, connectSignup, disconnectAccount, getWhatsAppAccount, listWhatsAppAccounts, replaceToken, signupConfig,
} from "../src/services/whatsapp-connect";
import { loadWhatsAppSender } from "../src/services/whatsapp-numbers";
import { receiveOwnAppWebhook, verifyOwnAppChallenge } from "../src/services/whatsapp-webhook";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations, 120_000);

let events: MockInstance<typeof env.WHATSAPP_EVENTS.send>;
beforeEach(() => {
  vi.restoreAllMocks();
  events = vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
});

const relayEnv: Env = { ...env, WHATSAPP_APP_ID: "990000000001", WHATSAPP_APP_SECRET: "f".repeat(32), WHATSAPP_SIGNUP_CONFIG_ID: "880000000001" };
const SCOPES = ["whatsapp_business_management", "whatsapp_business_messaging"];
let seq = 0;

async function setup() {
  const n = ++seq;
  const workspaceId = `wsp_connect_${n}`;
  await securityDb(env).insert(workspace).values({ id: workspaceId, name: workspaceId, slug: `wa-connect-${n}` });
  const [{ id: appId }] = await securityDb(env).insert(app).values({ workspaceId, name: "Web", slug: "web" }).returning({ id: app.id });
  const p: Principal = { workspaceId, appId: null, keyId: null, userId: null, grants: [{ whatsapp: ["read", "manage"] }] } as never;
  const base = 100000 + n * 100;
  const input = { appId, metaAppId: String(base), appSecret: toHex(new Uint8Array(16).fill(n)), wabaId: String(base + 1), accessToken: `EAAG-connect-token-${n}` };
  return { n, p, workspaceId, input, phoneId: String(base + 2), phone: `+65800${base}` };
}
type T = Awaited<ReturnType<typeof setup>>;

// Meta, with one account per token. `calls` holds the paths asked for, without the query.
function meta(t: T, over: { appId?: string; scopes?: string[]; expires?: number; phones?: [string, string, string?][]; accounts?: string[]; fail?: string; reason?: string } = {}) {
  const calls: { path: string; method: string; auth: string; body: any }[] = [];
  const impl = (async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/v[\d.]+\//, "");
    const auth = new Headers(init.headers).get("authorization") ?? "";
    calls.push({ path, method: init.method ?? "GET", auth, body: init.body ? JSON.parse(String(init.body)) : null });
    if (over.fail === path) return Response.json({ error: { code: 100, message: over.reason ?? `No access with ${t.input.accessToken}` } }, { status: 400 });
    if (path === "oauth/access_token") return Response.json({ access_token: t.input.accessToken });
    if (path === "debug_token") {
      const data = {
        is_valid: true,
        app_id: over.appId ?? t.input.metaAppId,
        scopes: over.scopes ?? SCOPES,
        expires_at: over.expires ?? 0,
        granular_scopes: [{ scope: SCOPES[0], target_ids: over.accounts ?? [t.input.wabaId] }],
      };
      return Response.json({ data });
    }
    if (path.endsWith("/phone_numbers")) {
      return Response.json({ data: (over.phones ?? [[t.phoneId, t.phone]]).map(([id, phone, status = "CONNECTED"]) => ({ id, display_phone_number: phone, status })) });
    }
    if (path === t.input.wabaId) return Response.json({ id: path, name: "Demo Bakery" });
    return Response.json({ success: true });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("a client's own Meta app", () => {
  it("registers a number that is new at Meta, and names one Meta refuses without saving it", async () => {
    const t = await setup();
    const [fresh, unverified] = [`${t.phoneId}7`, `${t.phoneId}8`];
    const phones: [string, string, string?][] = [[t.phoneId, t.phone], [fresh, "+6580001117", "PENDING"], [unverified, "+6580001118", "PENDING"]];
    const m = meta(t, { phones, fail: `${unverified}/register`, reason: "Verify the number first" });
    const { notAdded } = await connectOwnApp(env, t.p, t.input, m.impl);
    expect(m.calls.filter((c) => c.path.endsWith("/register")).map((c) => [c.path, c.body])).toEqual([
      [`${fresh}/register`, { messaging_product: "whatsapp", pin: expect.stringMatching(/^\d{6}$/) }],
      [`${unverified}/register`, expect.anything()],
    ]);
    expect(notAdded).toEqual([{ phone: "+6580001118", reason: expect.stringContaining("Verify the number first") }]);
    const saved = await coreDb(env).select().from(whatsappNumber).where(eq(whatsappNumber.workspaceId, t.workspaceId));
    expect(saved.map((n) => n.phoneNumberId).sort()).toEqual([t.phoneId, fresh].sort());
  });

  it("connects nothing when Meta refuses the only number", async () => {
    const t = await setup();
    const m = meta(t, { phones: [[t.phoneId, t.phone, "PENDING"]], fail: `${t.phoneId}/register`, reason: "Wrong PIN" });
    await expect(connectOwnApp(env, t.p, t.input, m.impl)).rejects.toThrow("Meta refused: Wrong PIN");
    expect(await coreDb(env).select().from(whatsappNumber).where(eq(whatsappNumber.workspaceId, t.workspaceId))).toEqual([]);
  });

  it("checks the token, saves the account with its numbers, and can send", async () => {
    const t = await setup();
    const m = meta(t, { expires: 1_900_000_000, phones: [[t.phoneId, "+1 555-199-1515"], [`${t.phoneId}9`, t.phone]] });
    const { id } = await connectOwnApp(env, t.p, t.input, m.impl);

    expect(m.calls[0]).toMatchObject({ path: "debug_token", auth: `Bearer ${t.input.metaAppId}|${t.input.appSecret}` });
    expect(m.calls.some((c) => c.path === `${t.input.wabaId}/subscribed_apps` && c.method === "POST")).toBe(true);
    // Their number already works at Meta: registering it again could change its PIN.
    expect(m.calls.some((c) => c.path.endsWith("/register"))).toBe(false);

    const account = await getWhatsAppAccount(env, t.p, id);
    expect(account).toMatchObject({ name: "Demo Bakery", status: "connected", tokenExpiresAt: new Date(1_900_000_000_000) });
    expect(account.numbers.map((n) => n.phone).sort()).toEqual(["+15551991515", t.phone].sort());
    expect(account.webhook).toMatchObject({ metaAppId: t.input.metaAppId, verifiedAt: null });
    expect(await loadWhatsAppSender(env, t.workspaceId, account.numbers[0]!.id)).toMatchObject({ token: t.input.accessToken });

    const [stored] = await coreDb(env).select().from(whatsappMetaApp).where(eq(whatsappMetaApp.metaAppId, t.input.metaAppId));
    expect(JSON.stringify(stored)).not.toContain(t.input.appSecret);
  });

  it("keeps several WhatsApp accounts in one workspace, on one Meta app or more", async () => {
    const [a, b] = [await setup(), await setup()];
    await connectOwnApp(env, a.p, a.input, meta(a).impl);
    // A second account on the same Meta app shares its webhook address.
    const second = { ...b.input, appId: a.input.appId, metaAppId: a.input.metaAppId, appSecret: a.input.appSecret };
    await connectOwnApp(env, a.p, second, meta({ ...b, input: second }).impl);
    const c = await setup();
    await connectOwnApp(env, a.p, { ...c.input, appId: a.input.appId }, meta(c).impl);

    const accounts = await listWhatsAppAccounts(env, a.p);
    expect(accounts.map((x) => x.wabaId)).toEqual([a.input.wabaId, b.input.wabaId, c.input.wabaId]);
    const urls = await Promise.all(accounts.map(async (x) => (await getWhatsAppAccount(env, a.p, x.id)).webhook!.url));
    expect(urls[0]).toBe(urls[1]);
    expect(urls[2]).not.toBe(urls[0]);
  });

  it("refuses a wrong app, a token of another app, missing permissions, and an account Meta will not open", async () => {
    const t = await setup();
    const connect = (over: Parameters<typeof meta>[1]) => connectOwnApp(env, t.p, t.input, meta(t, over).impl);
    await expect(connect({ fail: "debug_token" })).rejects.toThrow("whatsapp_app_details");
    await expect(connect({ appId: "1" })).rejects.toThrow("whatsapp_token_invalid");
    await expect(connect({ scopes: SCOPES.slice(1) })).rejects.toThrow("whatsapp_token_scopes");
    await expect(connect({ phones: [] })).rejects.toThrow("whatsapp_no_numbers");
    // Meta's words reach the person, but never the token.
    await expect(connect({ fail: t.input.wabaId })).rejects.toThrow("Meta refused: No access with [token]");
    await expect(connect({ fail: `${t.input.wabaId}/subscribed_apps` })).rejects.toThrow("Meta refused:");
    expect(await listWhatsAppAccounts(env, t.p)).toEqual([]);
  });

  it("refuses people who cannot manage WhatsApp, another workspace's app, and an account or Meta app connected elsewhere", async () => {
    const [t, other] = [await setup(), await setup()];
    const reader = { ...t.p, grants: [{ whatsapp: ["read"] }] } as never;
    await expect(connectOwnApp(env, reader, t.input, meta(t).impl)).rejects.toThrow("forbidden");
    await expect(connectOwnApp(env, t.p, { ...t.input, appId: other.input.appId }, meta(t).impl)).rejects.toThrow("not found");

    const { id } = await connectOwnApp(env, t.p, t.input, meta(t).impl);
    await expect(connectOwnApp(env, other.p, { ...other.input, wabaId: t.input.wabaId }, meta(other).impl)).rejects.toThrow("whatsapp account in use");
    const taken = { ...other.input, metaAppId: t.input.metaAppId, appSecret: t.input.appSecret };
    await expect(connectOwnApp(env, other.p, taken, meta({ ...other, input: taken }).impl)).rejects.toThrow("whatsapp account in use");
    await expect(getWhatsAppAccount(env, other.p, id)).rejects.toThrow("not found");
    await expect(disconnectAccount(env, other.p, id)).rejects.toThrow("not found");
  });

  it("replaces a token and adds numbers made at Meta since, keeping the known ones", async () => {
    const t = await setup();
    const { id } = await connectOwnApp(env, t.p, t.input, meta(t).impl);
    const before = (await getWhatsAppAccount(env, t.p, id)).numbers;
    const next = { ...t, input: { ...t.input, accessToken: "EAAG-a-newer-token-1" } };
    const phones: [string, string][] = [[t.phoneId, t.phone], [`${t.phoneId}7`, "+6581234567"]];
    await replaceToken(env, t.p, { accountId: id, accessToken: next.input.accessToken }, meta(next, { phones }).impl);
    const { numbers } = await getWhatsAppAccount(env, t.p, id);
    expect(numbers).toHaveLength(2);
    expect(numbers).toContainEqual(before[0]);
    expect(await loadWhatsAppSender(env, t.workspaceId, before[0]!.id)).toMatchObject({ token: "EAAG-a-newer-token-1" });
  });

  it("stops sending and forgets the token on disconnect, and connects again", async () => {
    const t = await setup();
    const { id } = await connectOwnApp(env, t.p, t.input, meta(t).impl);
    const m = meta(t);
    await disconnectAccount(env, t.p, id, m.impl);
    // Their app may serve other tools of theirs.
    expect(m.calls).toEqual([]);
    const [row] = await coreDb(env).select().from(whatsappAccount).where(eq(whatsappAccount.id, id));
    expect(row).toMatchObject({ status: "disconnected", tokenEnc: "" });
    const [{ id: numberId }] = (await getWhatsAppAccount(env, t.p, id)).numbers;
    expect(await loadWhatsAppSender(env, t.workspaceId, numberId)).toBeNull();
    expect(await connectOwnApp(env, t.p, t.input, meta(t).impl)).toMatchObject({ id });
    expect(await loadWhatsAppSender(env, t.workspaceId, numberId)).not.toBeNull();
  });
});

describe("webhooks of a client's own Meta app", () => {
  const envelope = (wabaId: string, phoneNumberId: string, field = "messages") =>
    JSON.stringify({
      object: "whatsapp_business_account",
      entry: [{
        id: wabaId,
        changes: [{
          field,
          value: {
            messaging_product: "whatsapp",
            metadata: { phone_number_id: phoneNumberId },
            messages: [{ id: "wamid.own", timestamp: "1", from: "6580000000", type: "text", text: { body: "hi" } }],
          },
        }],
      }],
    });

  async function connected() {
    const t = await setup();
    const { id } = await connectOwnApp(env, t.p, t.input, meta(t).impl);
    const { webhook } = await getWhatsAppAccount(env, t.p, id);
    const ref = webhook!.url.split("/").at(-1)!;
    events.mockClear();
    const post = async (raw: string, secret = t.input.appSecret) =>
      receiveOwnAppWebhook(env, ref, new Request(webhook!.url, { method: "POST", body: raw, headers: { "x-hub-signature-256": `sha256=${toHex(await hmacSha256(secret, raw))}` } }));
    return { t, id, ref, webhook: webhook!, post };
  }

  it("answers Meta's check with this app's own verify token, and remembers it", async () => {
    const { t, id, ref, webhook } = await connected();
    const check = (token: string, at = ref) => verifyOwnAppChallenge(env, at, new Request(`${webhook.url}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`));
    expect((await check("wrong")).status).toBe(403);
    expect((await getWhatsAppAccount(env, t.p, id)).webhook!.verifiedAt).toBeNull();
    const ok = await check(webhook.verifyToken);
    expect([ok.status, await ok.text()]).toEqual([200, "42"]);
    expect((await getWhatsAppAccount(env, t.p, id)).webhook!.verifiedAt).toBeInstanceOf(Date);
    expect((await check(webhook.verifyToken, "wma_none")).status).toBe(404);
  });

  it("takes only its own secret, and only events of its own accounts", async () => {
    const [mine, theirs] = [await connected(), await connected()];
    const good = envelope(mine.t.input.wabaId, mine.t.phoneId);
    expect((await mine.post(good, theirs.t.input.appSecret)).status).toBe(403);
    expect((await mine.post(good, env.WHATSAPP_APP_SECRET)).status).toBe(403);
    expect(events).not.toHaveBeenCalled();

    // Signed properly, but about another client's number or account.
    expect((await mine.post(envelope(mine.t.input.wabaId, theirs.t.phoneId))).status).toBe(200);
    expect((await mine.post(envelope(theirs.t.input.wabaId, "1", "message_template_status_update"))).status).toBe(200);
    expect(events).not.toHaveBeenCalled();

    expect((await mine.post(good)).status).toBe(200);
    expect(events.mock.calls[0]![0]).toMatchObject({ phoneNumberId: mine.t.phoneId });
    await mine.post(envelope(mine.t.input.wabaId, "1", "message_template_status_update"));
    expect(events.mock.calls[1]![0]).toEqual({ kind: "templates", wabaId: mine.t.input.wabaId });
  });
});

describe("Relay's Meta app", () => {
  const own = (t: T): T => ({ ...t, input: { ...t.input, metaAppId: relayEnv.WHATSAPP_APP_ID! } });

  it("is closed until its ID, secret and sign-up configuration are set", async () => {
    const t = await setup();
    expect(signupConfig({ ...relayEnv, WHATSAPP_SIGNUP_CONFIG_ID: undefined })).toBeNull();
    expect(signupConfig(relayEnv)).toEqual({ metaAppId: "990000000001", configId: "880000000001" });
    await expect(connectSignup({ ...relayEnv, WHATSAPP_APP_ID: undefined }, t.p, { appId: t.input.appId, code: "c" })).rejects.toThrow("whatsapp_signup_unavailable");
  });

  it("exchanges the code, registers the chosen number with a steady PIN, and takes Relay's app off on disconnect", async () => {
    const t = own(await setup());
    const input = { appId: t.input.appId, code: "code-1", wabaId: t.input.wabaId, phoneNumberId: t.phoneId };
    const pins: string[] = [];
    let id = "";
    for (let i = 0; i < 2; i++) {
      const m = meta(t);
      ({ id } = await connectSignup(relayEnv, t.p, input, m.impl));
      const register = m.calls.find((c) => c.path === `${t.phoneId}/register`)!;
      expect(register.body.pin).toMatch(/^\d{6}$/);
      pins.push(register.body.pin);
    }
    expect(pins[0]).toBe(pins[1]);
    expect((await getWhatsAppAccount(relayEnv, t.p, id)).webhook).toBeNull();
    const m = meta(t);
    await disconnectAccount(relayEnv, t.p, id, m.impl);
    expect(m.calls).toMatchObject([{ path: `${t.input.wabaId}/subscribed_apps`, method: "DELETE" }]);
  });

  it("finds the account from the token when Meta's window did not name it, and refuses an unclear one", async () => {
    const t = own(await setup());
    const input = { appId: t.input.appId, code: "code-2" };
    await expect(connectSignup(relayEnv, t.p, input, meta(t, { accounts: [t.input.wabaId, "77777"] }).impl)).rejects.toThrow("whatsapp_signup_failed");
    await expect(connectSignup(relayEnv, t.p, input, meta(t, { fail: "oauth/access_token" }).impl)).rejects.toThrow("whatsapp_signup_failed");
    await connectSignup(relayEnv, t.p, input, meta(t).impl);
    const rows = await coreDb(env).select().from(whatsappNumber).where(eq(whatsappNumber.workspaceId, t.workspaceId));
    expect(rows.map((r) => r.phoneNumberId)).toEqual([t.phoneId]);
  });
});
