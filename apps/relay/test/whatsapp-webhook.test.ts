import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { WebhookJob, WhatsAppEventJob } from "../src/core/jobs";
import { hmacSha256, toHex } from "../src/core/crypto";
import { coreDb } from "../src/db/core/client";
import { deadLetter } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, workspace } from "../src/db/security/schema";
import * as schema from "../src/do/client-schema";
import { clientFor } from "../src/do/client";
import { handleDeadLetterBatch } from "../src/jobs/dead-letter-consumer";
import { handleWebhookBatch } from "../src/jobs/webhook-consumer";
import { handleWhatsAppEventBatch } from "../src/jobs/whatsapp-event-consumer";
import { handleWhatsAppSendBatch } from "../src/jobs/whatsapp-send-consumer";
import type { KeyPrincipal } from "../src/services/principal";
import { sendWhatsAppMessage } from "../src/services/whatsapp-messages";
import { addWhatsAppNumber } from "../src/services/whatsapp-numbers";
import { receiveWhatsAppWebhook, verifyWhatsAppChallenge } from "../src/services/whatsapp-webhook";
import { applyMigrations } from "./migrate";
import { storeTemplates, orderShipped } from "./whatsapp-template-fixture";

const HOUR = 60 * 60 * 1000;
const PHONE = "6581234567";
const BSUID = "SG.1000200030004000";
const template = { type: "template", template: { name: "order_shipped", language: "en", variables: ["1042"] } };
const text = (body: string) => ({ type: "text", text: { body } });
const secs = (ms: number) => String(Math.floor(ms / 1000));

beforeAll(applyMigrations, 120_000);

let sendQueue: MockInstance<typeof env.WHATSAPP_SEND.send>;
let eventQueue: MockInstance<typeof env.WHATSAPP_EVENTS.send>;
beforeEach(() => {
  vi.restoreAllMocks();
  sendQueue = vi.spyOn(env.WHATSAPP_SEND, "send").mockResolvedValue(undefined as never);
  eventQueue = vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
});

async function post(body: unknown, signature?: string) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const sig = signature ?? `sha256=${toHex(await hmacSha256(env.WHATSAPP_APP_SECRET!, raw))}`;
  return receiveWhatsAppWebhook(
    env,
    new Request("http://localhost/api/webhooks/whatsapp", { method: "POST", body: raw, headers: { "x-hub-signature-256": sig } }),
  );
}

const envelope = (phoneNumberId: string, value: object) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "waba", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: phoneNumberId }, ...value } }] }],
});

let seq = 0;
async function setup() {
  const n = ++seq;
  const workspaceId = `wsp_wa_hook_${n}`;
  const from = `+658000${String(n).padStart(4, "0")}`;
  const phoneNumberId = `pn-h-${n}`;
  await securityDb(env).insert(workspace).values({ id: workspaceId, name: workspaceId, slug: `wa-hook-${n}` });
  const [{ id: appId }] = await securityDb(env).insert(app).values({ workspaceId, name: "Web", slug: "web" }).returning({ id: app.id });
  const admin = { workspaceId, appId: null, keyId: null, userId: null, platformAdmin: true };
  await addWhatsAppNumber(env, admin, { appId, wabaId: `waba-h-${n}`, phoneNumberId, phone: from, accessToken: "EAAG-hook" });
  await storeTemplates(phoneNumberId, orderShipped);
  const p = { workspaceId, appId, keyId: "key_1", userId: null } as KeyPrincipal;
  const inDo = <T>(fn: (db: import("../src/do/client-do").ClientDO["db"]) => T) =>
    runInDurableObject(clientFor(env, workspaceId), (o) => fn(o.db));

  async function hook(value: object) {
    eventQueue.mockClear();
    expect((await post(envelope(phoneNumberId, value))).status).toBe(200);
    expect(eventQueue).toHaveBeenCalled();
    // A copy: applying an event can queue a file download, which these tests leave alone.
    for (const [job] of [...eventQueue.mock.calls]) expect(await consume(job as WhatsAppEventJob)).toBe("ack");
  }
  const receive = (m: { id: string; at?: number; phone?: string | null; bsuid?: string | null; name?: string; content?: object }) => {
    const phone = m.phone === undefined ? PHONE : m.phone;
    const bsuid = m.bsuid === undefined ? BSUID : m.bsuid;
    return hook({
      contacts: [{ profile: { name: m.name ?? "Mei" }, ...(phone && { wa_id: phone }), ...(bsuid && { user_id: bsuid }) }],
      messages: [
        { id: m.id, timestamp: secs(m.at ?? Date.now()), ...(phone && { from: phone }), ...(bsuid && { from_user_id: bsuid }), ...(m.content ?? text("Hello")) },
      ],
    });
  };
  const status = (s: { id: string; status: string; ours?: string; errors?: object[] }) =>
    hook({
      statuses: [
        {
          id: s.id,
          status: s.status,
          timestamp: secs(Date.now()),
          recipient_id: PHONE,
          ...(s.ours && { biz_opaque_callback_data: s.ours }),
          ...(s.errors && { errors: s.errors }),
        },
      ],
    });
  return {
    workspaceId, appId, from, phoneNumberId, hook, receive, status, inDo,
    send: (input: object) => sendWhatsAppMessage(env, p, { from, to: `+${PHONE}`, ...input } as never),
    messages: () => inDo((db) => db.select().from(schema.waMessage).all()),
    contacts: () => inDo((db) => db.select().from(schema.waContact).all()),
    conversations: () => inDo((db) => db.select().from(schema.waConversation).all()),
  };
}

async function consume(job: WhatsAppEventJob, attempts = 1) {
  let outcome = "none";
  const message = { id: "job", timestamp: new Date(), body: job, attempts, ack: () => void (outcome = "ack"), retry: () => void (outcome = "retry") };
  await handleWhatsAppEventBatch({ queue: "relay-whatsapp-events", messages: [message] } as never, env);
  return outcome;
}

// Sends everything queued, with Meta accepting it as metaId.
async function drain(metaId: string) {
  const meta = (async () => Response.json({ messages: [{ id: metaId }] })) as unknown as typeof fetch;
  const job = sendQueue.mock.calls.at(-1)![0];
  const message = { id: "s", body: job, attempts: 1, ack() {}, retry() {} };
  await handleWhatsAppSendBatch({ queue: "relay-whatsapp-send", messages: [message] } as never, env, meta);
}

describe("WhatsApp webhook route", () => {
  const challenge = (token: string, mode = "subscribe") =>
    verifyWhatsAppChallenge(
      env,
      new Request(`http://localhost/api/webhooks/whatsapp?hub.mode=${mode}&hub.verify_token=${token}&hub.challenge=4711`),
    );

  it("answers the challenge only with the right token", async () => {
    const ok = await challenge(env.WHATSAPP_VERIFY_TOKEN!);
    expect([ok.status, await ok.text()]).toEqual([200, "4711"]);
    expect((await challenge("wrong")).status).toBe(403);
    expect((await challenge(env.WHATSAPP_VERIFY_TOKEN!, "other")).status).toBe(403);
  });

  it("refuses missing, malformed and wrong signatures without queueing", async () => {
    for (const sig of ["", "sha256=", "sha256=zz", `sha256=${"0".repeat(64)}`]) {
      expect((await post(envelope("x", {}), sig)).status).toBe(403);
    }
    expect(eventQueue).not.toHaveBeenCalled();
  });

  it("fails when queueing fails, so that Meta retries", async () => {
    eventQueue.mockRejectedValue(new Error("queue down"));
    const res = await post(envelope("x", { messages: [{ id: "wamid.q", timestamp: "1", from: PHONE, ...text("hi") }] }));
    expect(res.status).toBe(503);
  });

  it("splits a large webhook into jobs a queue accepts", async () => {
    const messages = Array.from({ length: 100 }, (_, i) => ({ id: `wamid.big${i}`, timestamp: "1", from: PHONE, ...text("x".repeat(4000)) }));
    expect((await post(envelope("x", { messages }))).status).toBe(200);
    const jobs = eventQueue.mock.calls.map(([j]) => j as WhatsAppEventJob);
    expect(jobs.flatMap((j) => j.events)).toHaveLength(100);
    for (const j of jobs) expect(JSON.stringify(j).length).toBeLessThan(128_000);
  });

  it("accepts signed content it does not understand", async () => {
    expect((await post("not json")).status).toBe(200);
    expect((await post({ object: "page", entry: [{}] })).status).toBe(200);
    expect((await post(envelope("x", { messages: [{ nope: 1 }] }))).status).toBe(200);
    expect(eventQueue).not.toHaveBeenCalled();
  });
});

describe("incoming WhatsApp messages", () => {
  it("stores a message once, opens the conversation and lets free text through", async () => {
    const t = await setup();
    const at = Math.floor((Date.now() - HOUR) / 1000) * 1000;
    await t.receive({ id: "wamid.1", at });
    await t.receive({ id: "wamid.1", at });
    expect(await t.messages()).toMatchObject([
      { direction: "in", type: "text", preview: "Hello", status: "received", occurredAt: at, metaMessageId: "wamid.1" },
    ]);
    expect(await t.contacts()).toMatchObject([{ phone: `+${PHONE}`, bsuid: BSUID, profileName: "Mei" }]);
    expect(await t.conversations()).toMatchObject([{ status: "open", lastInboundAt: at }]);
    await expect(t.send(text("Hi Mei"))).resolves.toMatchObject({ status: "queued" });
  });

  it("does not shorten the window when an older message arrives late", async () => {
    const t = await setup();
    const at = Math.floor(Date.now() / 1000) * 1000;
    await t.receive({ id: "wamid.new", at });
    await t.receive({ id: "wamid.old", at: at - 5 * HOUR });
    expect(await t.conversations()).toMatchObject([{ lastInboundAt: at, lastMessageAt: at }]);
  });

  it("stores types it cannot show yet instead of losing them", async () => {
    const t = await setup();
    await t.receive({ id: "wamid.img", content: { type: "image", image: { id: "media1", mime_type: "image/jpeg", caption: "My order" } } });
    await t.receive({ id: "wamid.uns", content: { type: "unsupported", unsupported: { type: "poll" } } });
    const rows = await t.messages();
    expect(rows.map((r) => [r.type, r.preview])).toEqual([["image", "My order"], ["unsupported", "Unsupported message"]]);
    expect(JSON.parse(rows[0].payload)).toMatchObject({ image: { id: "media1" } });
  });

  it("joins a phone-only and an ID-only contact, and sends what was queued", async () => {
    const t = await setup();
    await t.send(template);
    await t.receive({ id: "wamid.id", phone: null });
    expect(await t.contacts()).toHaveLength(2);
    sendQueue.mockClear();
    await t.receive({ id: "wamid.both" });
    expect(await t.contacts()).toMatchObject([{ phone: `+${PHONE}`, bsuid: BSUID }]);
    const conversations = await t.conversations();
    expect(conversations).toHaveLength(1);
    expect(new Set((await t.messages()).map((m) => m.conversationId))).toEqual(new Set([conversations[0].id]));
    expect(sendQueue.mock.calls.map(([j]) => j.conversationId)).toEqual([conversations[0].id]);
  });

  it("gives a reused phone number to its new owner without mixing histories", async () => {
    const t = await setup();
    await t.receive({ id: "wamid.a" });
    await t.receive({ id: "wamid.b", bsuid: "SG.2", name: "Arun" });
    expect((await t.contacts()).map((c) => [c.bsuid, c.phone])).toEqual([[BSUID, null], ["SG.2", `+${PHONE}`]]);
    expect(await t.conversations()).toHaveLength(2);
  });

  it("follows a customer who changes number", async () => {
    const t = await setup();
    await t.receive({ id: "wamid.a" });
    const before = await t.conversations();
    const system = { type: "user_changed_number", body: "changed", wa_id: "6599999999", user_id: "SG.9", previous_user_id: BSUID };
    await t.hook({ messages: [{ id: "wamid.sys", timestamp: secs(Date.now()), from: PHONE, type: "system", system }] });
    expect(await t.contacts()).toMatchObject([{ phone: "+6599999999", bsuid: "SG.9" }]);
    expect((await t.conversations())[0].lastInboundAt).toBe(before[0].lastInboundAt);
  });

  it("acknowledges events for a number it does not have", async () => {
    expect(await consume({ phoneNumberId: "pn-nobody", events: [] })).toBe("ack");
  });

  it("retries a failed job without storing the message twice", async () => {
    const t = await setup();
    await t.send(template);
    const event = {
      kind: "message" as const, metaMessageId: "wamid.r", at: Date.now(), phone: `+${PHONE}`, bsuid: null,
      username: null, profileName: null, type: "text", preview: "Hi", payload: "{}",
    };
    const job = { phoneNumberId: t.phoneNumberId, events: [event] };
    sendQueue.mockRejectedValue(new Error("down"));
    expect(await consume(job)).toBe("retry");
    sendQueue.mockResolvedValue(undefined as never);
    expect(await consume(job, 2)).toBe("ack");
    expect((await t.messages()).filter((m) => m.direction === "in")).toHaveLength(1);
  });
});

describe("WhatsApp delivery statuses", () => {
  it("never moves a status backwards", async () => {
    const t = await setup();
    const { messageId } = await t.send(template);
    await drain("wamid.out");
    for (const status of ["read", "delivered", "sent", "read"]) await t.status({ id: "wamid.out", status });
    expect(await t.messages()).toMatchObject([{ id: messageId, status: "read" }]);
    const events = await t.inDo((db) => db.select().from(schema.waMessageEvent).all());
    expect(events.map((e) => e.status).sort()).toEqual(["delivered", "read", "sent"]);
  });

  it("resolves an unknown send from its status", async () => {
    const t = await setup();
    const { messageId } = await t.send(template);
    await t.inDo((db) => void db.update(schema.waMessage).set({ status: "unknown", error: "No answer from Meta" }).run());
    await t.status({ id: "wamid.late", status: "delivered", ours: messageId });
    expect(await t.messages()).toMatchObject([{ status: "delivered", metaMessageId: "wamid.late", error: null }]);
  });

  it("records why Meta failed a message, without phone numbers", async () => {
    const t = await setup();
    await t.send(template);
    await drain("wamid.f");
    await t.status({ id: "wamid.f", status: "failed", errors: [{ code: 131026, title: `Undeliverable to ${PHONE}` }] });
    const [row] = await t.messages();
    expect(row.status).toBe("failed");
    expect(row.error).toContain("131026");
    expect(row.error).not.toContain(PHONE);
  });

  it("ignores a status for a message of another workspace", async () => {
    const a = await setup();
    const b = await setup();
    const { messageId } = await a.send(template);
    await b.status({ id: "wamid.x", status: "read", ours: messageId });
    expect(await a.messages()).toMatchObject([{ status: "queued" }]);
    expect(await b.messages()).toEqual([]);
  });
});

describe("STOP and START", () => {
  it("blocks templates after STOP, keeps replies, and START unblocks", async () => {
    const t = await setup();
    await t.receive({ id: "wamid.s1", at: Date.now() - 3000, content: text(" stop ") });
    await expect(t.send(template)).rejects.toThrow("whatsapp_opted_out");
    await expect(t.send(text("Done"))).resolves.toMatchObject({ status: "queued" });
    await t.receive({ id: "wamid.s2", content: text("START") });
    await expect(t.send(template)).resolves.toMatchObject({ status: "queued" });
  });

  it("does not block a sentence that contains stop", async () => {
    const t = await setup();
    await t.receive({ id: "wamid.s", content: text("Please stop by at 5") });
    await expect(t.send(template)).resolves.toMatchObject({ status: "queued" });
  });

  it("follows Meta's time when STOP and START arrive out of order", async () => {
    const t = await setup();
    await t.receive({ id: "wamid.start", content: text("START") });
    await t.receive({ id: "wamid.stop", at: Date.now() - HOUR, content: text("STOP") });
    await expect(t.send(template)).resolves.toMatchObject({ status: "queued" });
  });

  it("stops a template that was already queued", async () => {
    const t = await setup();
    await t.send(template);
    await t.receive({ id: "wamid.s", content: text("STOP") });
    await drain("wamid.never");
    expect((await t.messages())[0]).toMatchObject({ status: "failed", error: "whatsapp_opted_out" });
  });

  it("keeps the block when an ID-only customer's phone becomes known", async () => {
    const t = await setup();
    await t.receive({ id: "wamid.s", phone: null, content: text("STOP") });
    await t.receive({ id: "wamid.t" });
    await expect(t.send(template)).rejects.toThrow("whatsapp_opted_out");
    const rows = await t.inDo((db) => db.select().from(schema.waOptout).all());
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain(PHONE);
  });
});

describe("client webhooks", () => {
  const URL_ = "https://client.example.com/hook";
  async function subscribed(events: string[]) {
    const t = await setup();
    const jobs: WebhookJob[] = [];
    vi.spyOn(env.WEBHOOKS, "sendBatch").mockImplementation((async (batch: Iterable<{ body: WebhookJob }>) => {
      jobs.push(...[...batch].map((m) => m.body));
    }) as never);
    await clientFor(env, t.workspaceId).createWebhook(t.workspaceId, t.appId, { url: URL_, events, secret: "s".repeat(32) } as never);
    const delivered = async () => {
      const bodies: any[] = [];
      const client = (async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 200 });
      }) as unknown as typeof fetch;
      const messages = jobs.splice(0).map((body) => ({ id: "w", body, attempts: 1, ack() {}, retry() {} }));
      await handleWebhookBatch({ queue: "relay-webhooks", messages } as never, env, client);
      return bodies;
    };
    return { ...t, delivered };
  }

  it("tells the app about a received message once", async () => {
    const t = await subscribed(["whatsapp.received"]);
    await t.receive({ id: "wamid.c1" });
    await t.receive({ id: "wamid.c1" });
    const bodies = await t.delivered();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      type: "whatsapp.received",
      data: { number: t.from, customer: { phone: `+${PHONE}`, userId: BSUID, name: "Mei" }, type: "text", text: "Hello", message: { id: "wamid.c1" } },
    });
  });

  it("tells the app about every status once", async () => {
    const t = await subscribed(["whatsapp.status"]);
    const { messageId } = await t.send({ ...template, idempotencyKey: "order-1042" });
    await drain("wamid.c2");
    for (const status of ["sent", "delivered", "read", "read"]) await t.status({ id: "wamid.c2", status });
    const bodies = await t.delivered();
    expect(bodies.map((b) => b.data.status).sort()).toEqual(["delivered", "read", "sent"]);
    for (const b of bodies) expect(b).toMatchObject({ type: "whatsapp.status", data: { messageId, idempotencyKey: "order-1042", number: t.from } });
  });

  it("tells the app when Relay itself fails a message", async () => {
    const t = await subscribed(["whatsapp.status"]);
    await t.send(template);
    await t.receive({ id: "wamid.c3", content: text("STOP") });
    await drain("wamid.never");
    expect(await t.delivered()).toMatchObject([{ data: { status: "failed", error: "whatsapp_opted_out" } }]);
  });

  it("sends nothing the app did not ask for", async () => {
    const t = await subscribed(["mailbox.received"]);
    await t.receive({ id: "wamid.c4" });
    expect(await t.delivered()).toEqual([]);
  });

  it("still sends to Meta when the webhook queue is down", async () => {
    const t = await subscribed(["whatsapp.status"]);
    vi.spyOn(env.WEBHOOKS, "sendBatch").mockRejectedValue(new Error("down"));
    await t.send(template);
    await drain("wamid.c5");
    expect(await t.messages()).toMatchObject([{ status: "sent" }]);
    const rows = await t.inDo((db) => db.select().from(schema.webhookDelivery).all());
    expect(rows).toMatchObject([{ status: "pending" }]);
  });
});

it("keeps customers' words and numbers out of dead letters", async () => {
  const event = {
    kind: "message", metaMessageId: "wamid.dead", at: 1, phone: `+${PHONE}`, bsuid: null,
    username: null, profileName: "Mei", type: "text", preview: "secret words", payload: "{}",
  };
  const message = { id: "q_wa_dead", timestamp: new Date(), body: { phoneNumberId: "pn", events: [event] }, attempts: 1, ack() {}, retry() {} };
  await handleDeadLetterBatch({ queue: "relay-whatsapp-events-dlq", messages: [message] } as never, env);
  const row = (await coreDb(env).select().from(deadLetter)).find((r) => r.queueMessageId === "q_wa_dead")!;
  expect(row.body).toContain("wamid.dead");
  expect(row.body).not.toMatch(/secret words|6581234567|Mei/);
});
