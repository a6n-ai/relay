import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { memorySesTransport } from "../src/core/ses";
import type { SesEventJob } from "../src/core/ses-events";
import { coreDb } from "../src/db/core/client";
import { address, sendingDomain } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { workspace } from "../src/db/security/schema";
import { handleSendBatch } from "../src/jobs/send-consumer";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations);

const base = { appId: "app_1", stream: "transactional" as const, from: "orders@shop.test", to: "guest@x.com", subject: "Order", html: "<p>Hi {{unsubscribe_url}}</p>", text: "Hi {{unsubscribe_url}}" };

async function setup(workspaceId: string) {
  await securityDb(env).insert(workspace).values({ id: workspaceId, name: workspaceId, slug: workspaceId });
  const domain = `${workspaceId.replaceAll("_", "-")}.test`;
  const from = `orders@${domain}`;
  await coreDb(env).insert(sendingDomain).values({ workspaceId, domain, sesRegion: "us-east-1", status: "verified" });
  await coreDb(env).insert(address).values({ workspaceId, appId: "app_1", email: from, kind: "sender", canSend: true });
  const stub = env.CLIENT.get(env.CLIENT.idFromName(workspaceId));
  const send = async (over: Partial<typeof base> = {}) => {
    const { messageId } = await stub.send(workspaceId, { ...base, ...over, from });
    await handleSendBatch({ messages: [{ body: { workspaceId, messageId }, ack() {}, retry() {} }] } as never, env, memorySesTransport);
    return messageId;
  };
  return { stub, send };
}

let seq = 0;
const bounce = (workspaceId: string, messageId: string, sesMessageId: string, over: Partial<SesEventJob> = {}): SesEventJob => ({
  workspaceId,
  messageId,
  sesMessageId,
  snsMessageId: `rw-${++seq}`,
  type: "Bounce",
  bounceType: "Permanent",
  occurredAt: Date.now(),
  recipients: ["guest@x.com"],
  ...over,
});

describe("API sender hold", () => {
  it("refuses marketing sends once bounces pass the campaign limit, and keeps transactional flowing", async () => {
    const id = "ws_rep";
    const { stub, send } = await setup(id);
    const messageId = await send();
    // 200 sent with 11 bounced is over the 5% limit.
    await runInDurableObject(stub, (_i, state) => {
      for (let i = 0; i < 199; i++) {
        state.storage.sql.exec(
          "INSERT INTO message (id, app_id, stream, direction, status, created_at, updated_at) VALUES (?, 'app_1', 'marketing', 'out', 'sent', ?, ?)",
          `seed_${i}`, Date.now(), Date.now(),
        );
      }
      for (let i = 0; i < 11; i++) {
        state.storage.sql.exec(
          "INSERT INTO message_event (id, message_id, type, sns_message_id, occurred_at, created_at) VALUES (?, ?, 'Bounce', ?, 0, 0)",
          `ev_${i}`, `seed_${i}`, `seed_sns_${i}`,
        );
      }
    });
    await expect(send({ stream: "marketing" as never, to: "other@x.com" })).rejects.toThrow("bounce_rate_high");
    await expect(send({ to: "other@x.com" })).resolves.toBeTruthy();
    expect(messageId).toBeTruthy();
  });
});

describe("bounce and complaint webhooks", () => {
  it("queues one signed delivery per event for the sending app's webhooks, once", async () => {
    const id = "ws_hook";
    const { stub, send } = await setup(id);
    await stub.createWebhook(id, "app_1", { url: "https://hooks.example.com/r", events: ["message.bounced", "message.complained"], enabled: true });
    await stub.createWebhook(id, "app_2", { url: "https://hooks.example.com/other", events: ["message.bounced"], enabled: true });
    const messageId = await send();
    const ses = (await stub.getMessage(id, messageId))!.sesMessageId!;
    const queued = vi.spyOn(env.WEBHOOKS, "sendBatch").mockResolvedValue(undefined as never);
    const event = bounce(id, messageId, ses);
    await stub.applySesEvents(id, [event]);
    await stub.applySesEvents(id, [event, bounce(id, messageId, ses)]);
    await stub.applySesEvents(id, [bounce(id, messageId, ses, { type: "Complaint", bounceType: undefined })]);
    const rows = await runInDurableObject(stub, (_i, state) =>
      state.storage.sql.exec("SELECT app_id, event, payload_key FROM webhook_delivery ORDER BY event").toArray(),
    );
    expect(rows.map((r) => [r.app_id, r.event])).toEqual([["app_1", "message.bounced"], ["app_1", "message.complained"]]);
    const payload = await (await env.MAIL.get(rows[0].payload_key as string))!.json();
    expect(payload).toMatchObject({ messageId, to: "guest@x.com", bounceType: "Permanent", recipients: ["guest@x.com"] });
    queued.mockRestore();
  });
});
