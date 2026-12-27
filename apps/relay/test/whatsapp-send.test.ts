import { env, runInDurableObject } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { coreDb } from "../src/db/core/client";
import { whatsappNumber } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, workspace } from "../src/db/security/schema";
import * as schema from "../src/do/client-schema";
import { clientFor } from "../src/do/client";
import { handleWhatsAppSendBatch } from "../src/jobs/whatsapp-send-consumer";
import type { WhatsAppSendJob } from "../src/core/jobs";
import type { KeyPrincipal } from "../src/services/principal";
import { setSendingPaused, setWorkspaceStatus } from "../src/services/admin";
import { sendWhatsAppMessage } from "../src/services/whatsapp-messages";
import { addWhatsAppNumber } from "../src/services/whatsapp-numbers";
import { applyMigrations } from "./migrate";
import { storeTemplates, orderShipped } from "./whatsapp-template-fixture";

const PLATFORM = { userId: "usr_platform" };
const HOUR = 60 * 60 * 1000;
const TOKEN = "EAAG-send-token";
const CUSTOMER = "+6581234567";
const template = { type: "template" as const, template: { name: "order_shipped", language: "en", variables: ["1042"] } };
const text = (body: string) => ({ type: "text" as const, text: { body } });

beforeAll(applyMigrations, 120_000);

let enqueue: MockInstance<typeof env.WHATSAPP_SEND.send>;
beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
  enqueue = vi.spyOn(env.WHATSAPP_SEND, "send").mockResolvedValue(undefined as never);
});

let seq = 0;
async function setup() {
  const n = ++seq;
  const workspaceId = `wsp_wa_send_${n}`;
  const from = `+659000${String(n).padStart(4, "0")}`;
  await securityDb(env).insert(workspace).values({ id: workspaceId, name: workspaceId, slug: `wa-send-${n}` });
  const apps = await securityDb(env)
    .insert(app)
    .values([{ workspaceId, name: "Web", slug: "web" }, { workspaceId, name: "Other", slug: "other" }])
    .returning({ id: app.id });
  const key = (appId: string) => ({ workspaceId, appId, keyId: "key_1", userId: null }) as KeyPrincipal;
  const admin = { workspaceId, appId: null, keyId: null, userId: null, platformAdmin: true };
  const { id: numberId } = await addWhatsAppNumber(env, admin, {
    appId: apps[0].id, wabaId: `waba-s-${n}`, phoneNumberId: `pn-s-${n}`, phone: from, accessToken: TOKEN,
  });
  await storeTemplates(`pn-s-${n}`, orderShipped);
  const p = key(apps[0].id);
  const stub = clientFor(env, workspaceId);
  const send = (input: object) => sendWhatsAppMessage(env, p, { from, to: CUSTOMER, ...input } as never);
  const inDo = <T>(fn: (db: import("../src/do/client-do").ClientDO["db"]) => T) => runInDurableObject(stub, (o) => fn(o.db));
  const messages = () => inDo((db) => db.select().from(schema.waMessage).all());
  // Moves the customer's last message, which decides the 24-hour window.
  const lastInbound = (at: number | null) => inDo((db) => void db.update(schema.waConversation).set({ lastInboundAt: at }).run());
  const jobs = () => enqueue.mock.calls.map(([job]) => job as WhatsAppSendJob);
  return { workspaceId, numberId, from, p, other: key(apps[1].id), send, inDo, messages, lastInbound, jobs };
}

type Outcome = { kind: "none" } | { kind: "ack" } | { kind: "retry"; delaySeconds?: number };

async function deliver(job: WhatsAppSendJob, meta: typeof fetch) {
  let outcome: Outcome = { kind: "none" };
  const message = {
    id: "job", timestamp: new Date(), body: job, attempts: 1,
    ack: () => void (outcome = { kind: "ack" }),
    retry: (o?: { delaySeconds?: number }) => void (outcome = { kind: "retry", delaySeconds: o?.delaySeconds }),
  };
  await handleWhatsAppSendBatch({ queue: "relay-whatsapp-send", messages: [message] } as never, env, meta);
  return outcome as Outcome;
}

// A fake Meta that answers in turn and records what it was asked to send.
function fakeMeta(...answers: (() => Response)[]) {
  const sent: Record<string, any>[] = [];
  const impl = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    const answer = answers[Math.min(sent.length, answers.length) - 1] ?? accepted;
    return answer();
  }) as unknown as typeof fetch;
  return { impl, sent };
}
let metaId = 0;
const accepted = () => Response.json({ messages: [{ id: `wamid.${++metaId}` }] });
const refused = (code: number, status = 400) => () => Response.json({ error: { code, message: "no" } }, { status });
const timeout = () => { throw new DOMException("timed out", "TimeoutError"); };

describe("accepting a WhatsApp message", () => {
  it("queues a template to a new customer in a solved conversation, with only IDs in the job", async () => {
    const t = await setup();
    const res = await t.send(template);
    expect(res).toMatchObject({ status: "queued", duplicate: false });
    const [conversation] = await t.inDo((db) => db.select().from(schema.waConversation).all());
    expect(conversation).toMatchObject({ status: "solved", numberId: t.numberId, lastInboundAt: null });
    expect(t.jobs()).toEqual([{ workspaceId: t.workspaceId, numberId: t.numberId, conversationId: conversation.id }]);
  });

  it("never reopens a solved conversation, and keeps one conversation per customer", async () => {
    const t = await setup();
    await t.send(template);
    await t.send(template);
    const rows = await t.inDo((db) => db.select().from(schema.waConversation).all());
    expect(rows.map((r) => r.status)).toEqual(["solved"]);
  });

  it("stores one message when two sends race with one idempotency key", async () => {
    const t = await setup();
    const [a, b] = await Promise.all([t.send({ ...template, idempotencyKey: "k1" }), t.send({ ...template, idempotencyKey: "k1" })]);
    expect(a.messageId).toBe(b.messageId);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    expect(await t.messages()).toHaveLength(1);
  });

  it("refuses free text without an open 24-hour window, and allows it inside one", async () => {
    const t = await setup();
    await expect(t.send(text("Hi"))).rejects.toThrow("whatsapp_window_closed");
    expect(await t.messages()).toHaveLength(0);
    await t.send(template);
    await t.lastInbound(Date.now() - 25 * HOUR);
    await expect(t.send(text("Hi"))).rejects.toThrow("whatsapp_window_closed");
    await t.lastInbound(Date.now() - 23 * HOUR);
    await expect(t.send(text("Hi"))).resolves.toMatchObject({ status: "queued" });
  });

  it("refuses another app's number, a disabled number, a suspended workspace and bad input", async () => {
    const t = await setup();
    const input = { from: t.from, to: CUSTOMER, ...template };
    await expect(sendWhatsAppMessage(env, t.other, input)).rejects.toThrow("whatsapp_number_not_found");
    await expect(t.send({ ...template, recipient: "SG.1" })).rejects.toThrow();
    await expect(t.send({ ...template, to: undefined })).rejects.toThrow();
    await expect(t.send({ ...template, to: "81234567" })).rejects.toThrow();
    await expect(t.send(text("x".repeat(4097)))).rejects.toThrow();
    await coreDb(env).update(whatsappNumber).set({ status: "disabled" }).where(eq(whatsappNumber.id, t.numberId));
    await expect(t.send(template)).rejects.toThrow("whatsapp_number_not_found");
    await coreDb(env).update(whatsappNumber).set({ status: "active" }).where(eq(whatsappNumber.id, t.numberId));
    await setWorkspaceStatus(env, PLATFORM, t.workspaceId, "suspended");
    await expect(t.send(template)).rejects.toThrow("workspace_suspended");
  });

  it("sends nothing while an admin has paused sending", async () => {
    const t = await setup();
    await t.send(template);
    await setSendingPaused(env, PLATFORM, t.workspaceId, true);
    await expect(t.send(template)).rejects.toThrow("sending_paused");
    const meta = fakeMeta(accepted);
    await deliver(t.jobs()[0], meta.impl);
    expect(meta.sent).toHaveLength(0);
    expect((await t.messages())[0]).toMatchObject({ status: "failed", error: "sending_paused" });
  });

  it("keeps nothing when the queue refuses the job, so the same key can be sent again", async () => {
    const t = await setup();
    enqueue.mockRejectedValueOnce(new Error("queue down"));
    await expect(t.send({ ...template, idempotencyKey: "k" })).rejects.toThrow("queue_failed");
    expect(await t.messages()).toHaveLength(0);
    expect(await t.inDo((db) => db.select().from(schema.waConversation).all())).toHaveLength(0);
    await expect(t.send({ ...template, idempotencyKey: "k" })).resolves.toMatchObject({ duplicate: false });
  });
});

describe("sending a WhatsApp message", () => {
  it("sends to a customer known only by BSUID", async () => {
    const t = await setup();
    await t.send({ ...template, to: undefined, recipient: "SG.13491208655302741918" });
    const meta = fakeMeta(accepted);
    expect(await deliver(t.jobs()[0], meta.impl)).toEqual({ kind: "ack" });
    expect(meta.sent[0]).toMatchObject({ recipient: "SG.13491208655302741918", type: "template" });
    expect(meta.sent[0]).not.toHaveProperty("to");
    const [row] = await t.messages();
    expect(row).toMatchObject({ status: "sent", metaMessageId: expect.stringMatching(/^wamid\./), claimedUntil: null, error: null });
    expect(meta.sent[0].biz_opaque_callback_data).toBe(row.id);
  });

  it("sends a conversation in the order accepted, from whichever job runs first", async () => {
    const t = await setup();
    for (const v of ["1", "2", "3"]) await t.send({ ...template, template: { ...template.template, variables: [v] } });
    const meta = fakeMeta(accepted);
    const [first, , last] = t.jobs();
    expect(await deliver(last, meta.impl)).toEqual({ kind: "ack" });
    expect(meta.sent.map((m) => m.template.components[0].parameters[0].text)).toEqual(["1", "2", "3"]);
    expect(await deliver(first, meta.impl)).toEqual({ kind: "ack" });
    expect(meta.sent).toHaveLength(3);
  });

  it("marks a timeout unknown, never sends it again, and carries on with the next message", async () => {
    const t = await setup();
    await t.send(template);
    await t.send(template);
    const meta = fakeMeta(timeout as never, accepted);
    expect(await deliver(t.jobs()[0], meta.impl)).toEqual({ kind: "ack" });
    expect((await t.messages()).map((m) => m.status)).toEqual(["unknown", "sent"]);
    await deliver(t.jobs()[1], meta.impl);
    expect(meta.sent).toHaveLength(2);
  });

  it("marks a claim that expired after a crash unknown instead of sending it", async () => {
    const t = await setup();
    await t.send(template);
    await t.inDo((db) => void db.update(schema.waMessage).set({ claimedUntil: Date.now() - 1, attempts: 1 }).run());
    const meta = fakeMeta(accepted);
    expect(await deliver(t.jobs()[0], meta.impl)).toEqual({ kind: "ack" });
    expect(meta.sent).toHaveLength(0);
    expect((await t.messages())[0].status).toBe("unknown");
  });

  it("waits while another job holds the conversation", async () => {
    const t = await setup();
    await t.send(template);
    await t.inDo((db) => void db.update(schema.waMessage).set({ claimedUntil: Date.now() + 30_000, attempts: 1 }).run());
    const meta = fakeMeta(accepted);
    const outcome = await deliver(t.jobs()[0], meta.impl);
    expect(outcome.kind).toBe("retry");
    expect((outcome as { delaySeconds: number }).delaySeconds).toBeGreaterThan(25);
    expect(meta.sent).toHaveLength(0);
  });

  it("retries a rate limit later, holding the next message, then fails it after 2 minutes and carries on", async () => {
    const t = await setup();
    await t.send(template);
    await t.send(template);
    const limited = fakeMeta(refused(130429));
    const outcome = await deliver(t.jobs()[0], limited.impl);
    expect(outcome.kind).toBe("retry");
    expect(limited.sent).toHaveLength(1);
    expect((await t.messages()).map((m) => m.status)).toEqual(["queued", "queued"]);
    // Another job arriving early does not overtake or hurry the held message.
    expect((await deliver(t.jobs()[1], limited.impl)).kind).toBe("retry");
    expect(limited.sent).toHaveLength(1);

    await t.inDo((db) => void db.update(schema.waMessage).set({ retryUntil: Date.now() - 1, notBefore: null }).where(eq(schema.waMessage.attempts, 1)).run());
    const meta = fakeMeta(accepted);
    expect(await deliver(t.jobs()[0], meta.impl)).toEqual({ kind: "ack" });
    const rows = await t.messages();
    expect(rows.map((m) => m.status)).toEqual(["failed", "sent"]);
    expect(rows[0].error).toContain("130429");
  });

  it("fails a permanent refusal with its reason and carries on", async () => {
    const t = await setup();
    await t.send(template);
    await t.send(template);
    const meta = fakeMeta(refused(131026), accepted);
    expect(await deliver(t.jobs()[0], meta.impl)).toEqual({ kind: "ack" });
    const rows = await t.messages();
    expect(rows.map((m) => m.status)).toEqual(["failed", "sent"]);
    expect(rows[0].error).toContain("131026");
  });

  it("refuses text whose window closed while it was queued", async () => {
    const t = await setup();
    await t.send(template);
    await deliver(t.jobs()[0], fakeMeta(accepted).impl);
    await t.lastInbound(Date.now() - 23 * HOUR);
    await t.send(text("Hi"));
    await t.lastInbound(Date.now() - 25 * HOUR);
    const meta = fakeMeta(accepted);
    expect(await deliver(t.jobs()[1], meta.impl)).toEqual({ kind: "ack" });
    expect(meta.sent).toHaveLength(0);
    expect((await t.messages())[1]).toMatchObject({ status: "failed", error: "whatsapp_window_closed" });
  });

  it("fails queued messages of a number disabled meanwhile, and of a suspended workspace", async () => {
    const [a, b] = [await setup(), await setup()];
    await a.send(template);
    await b.send(template);
    const [jobA, jobB] = a.jobs();
    await coreDb(env).update(whatsappNumber).set({ status: "disabled" }).where(eq(whatsappNumber.id, a.numberId));
    await setWorkspaceStatus(env, PLATFORM, b.workspaceId, "suspended");
    const meta = fakeMeta(accepted);
    await deliver(jobA, meta.impl);
    await deliver(jobB, meta.impl);
    expect(meta.sent).toHaveLength(0);
    expect((await a.messages())[0]).toMatchObject({ status: "failed", error: "whatsapp_number_not_found" });
    expect((await b.messages())[0]).toMatchObject({ status: "failed", error: "workspace_suspended" });
  });
});
