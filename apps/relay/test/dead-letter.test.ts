import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { coreDb } from "../src/db/core/client";
import { deadLetter } from "../src/db/core/schema";
import { handleQueue } from "../src/jobs/queues";
import { sweepAll } from "../src/jobs/sweep-all";
import { listDeadLetters } from "../src/services/admin";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations);

function batch(queue: string, id: string, body: unknown) {
  const message = { id, body, attempts: 11, timestamp: new Date(), ack: vi.fn(), retry: vi.fn() };
  return { message, batch: { queue, messages: [message], ackAll: vi.fn(), retryAll: vi.fn() } as unknown as MessageBatch<unknown> };
}

describe("dead-letter queues", () => {
  it("records each queue's dead letters once, logs them and shows them to the admin", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const jobs = [
      ["relay-send", { workspaceId: "ws_1", messageId: "msg_1" }, "msg_1"],
      ["relay-ses-events", { workspaceId: "ws_1", messageId: "msg_2" }, "msg_2"],
      ["relay-inbound-mail", { workspaceId: "ws_1", rawKey: "raw/1" }, "raw/1"],
      ["relay-webhooks", { workspaceId: "ws_1", deliveryId: "whd_1" }, "whd_1"],
    ] as const;
    for (const [queue, body] of jobs) {
      const { message, batch: b } = batch(`${queue}-dlq`, `q_${queue}`, body);
      await handleQueue(b, env);
      await handleQueue(b, env); // redelivery
      expect(message.ack).toHaveBeenCalledTimes(2);
    }
    const rows = await listDeadLetters(env);
    expect(rows.map((r) => [r.queue, r.reference]).sort()).toEqual(jobs.map(([queue, , ref]) => [queue, ref]).sort());
    expect(await coreDb(env).select().from(deadLetter)).toHaveLength(4);
    expect(log).toHaveBeenCalledWith("dead letter: relay-send gave up", "q_relay-send", "ws_1", "msg_1");
    log.mockRestore();
  });

  it("deletes rows older than 30 days in the sweep and keeps newer ones", async () => {
    const age = (days: number) => ({ queueMessageId: `age_${days}`, queue: "relay-send", body: "{}", createdAt: new Date(Date.now() - days * 86_400_000) });
    await coreDb(env).insert(deadLetter).values([age(31), age(29)]);
    await sweepAll(env);
    const ids = (await coreDb(env).select().from(deadLetter)).map((r) => r.queueMessageId);
    expect(ids).toContain("age_29");
    expect(ids).not.toContain("age_31");
  });

  it("has a consumer for every dead-letter queue in wrangler.jsonc", async () => {
    const config = (await import("../wrangler.jsonc?raw")).default;
    const names = [...config.matchAll(/"dead_letter_queue": "([^"]+)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(4);
    for (const name of names) expect(config).toContain(`"queue": "${name}"`);
  });
});
