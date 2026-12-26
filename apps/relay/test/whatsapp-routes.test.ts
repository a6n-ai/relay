import { env, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { hmacSha256, toHex } from "../src/core/crypto";
import { coreDb } from "../src/db/core/client";
import { whatsappAccount } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, workspace } from "../src/db/security/schema";
import { applyMigrations } from "./migrate";

const TOKEN = "EAAG-route-token-1234567890";
const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  SELF.fetch(`https://relay.test${path}`, { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

beforeAll(applyMigrations, 120_000);

it("connects a number only with the internal secret, and never returns the token", async () => {
  await securityDb(env).insert(workspace).values({ id: "wsp_wa_route", name: "Route", slug: "wa-route" });
  const [{ id: appId }] = await securityDb(env).insert(app).values({ workspaceId: "wsp_wa_route", name: "Web", slug: "web" }).returning({ id: app.id });
  const input = { workspaceId: "wsp_wa_route", appId, wabaId: "7700112233", phoneNumberId: "7700445566", phone: "+15550001111", accessToken: TOKEN };
  const path = "/api/internal/whatsapp-number";
  const auth = { authorization: `Bearer ${env.SEED_SECRET}` };

  expect((await post(path, JSON.stringify(input))).status).toBe(401);
  const bad = await post(path, JSON.stringify({ ...input, phone: "123" }), auth);
  expect([bad.status, await bad.json()]).toEqual([400, { error: "invalid input", fields: ["phone"] }]);
  expect((await post(path, JSON.stringify({ ...input, appId: "app_other" }), auth)).status).toBe(404);

  const added = await post(path, JSON.stringify(input), auth);
  expect(added.status).toBe(201);
  expect(await added.text()).not.toContain(TOKEN);
  const [account] = await coreDb(env).select().from(whatsappAccount).where(eq(whatsappAccount.wabaId, input.wabaId));
  expect(account.tokenEnc).not.toContain(TOKEN);
});

it("serves Meta's challenge and checks signatures over HTTP", async () => {
  const path = "/api/webhooks/whatsapp";
  const res = await SELF.fetch(`https://relay.test${path}?hub.mode=subscribe&hub.verify_token=${env.WHATSAPP_VERIFY_TOKEN}&hub.challenge=99`);
  expect([res.status, await res.text()]).toEqual([200, "99"]);
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  expect((await post(path, body)).status).toBe(403);
  const signature = `sha256=${toHex(await hmacSha256(env.WHATSAPP_APP_SECRET!, body))}`;
  expect((await post(path, body, { "x-hub-signature-256": signature })).status).toBe(200);
});

it("refuses the send API without a key", async () => {
  expect((await post("/api/v1/whatsapp/messages", "{}")).status).toBe(401);
});
