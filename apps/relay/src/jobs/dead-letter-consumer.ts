import { lt } from "drizzle-orm";
import type { Env } from "../env";
import type { WhatsAppEventJob } from "../core/jobs";
import { describeError } from "../core/log";
import { coreDb } from "../db/core/client";
import { deadLetter } from "../db/core/schema";

const MAX_BODY_CHARS = 4_000;
// A stored body can hold recipient addresses, so rows do not outlive this.
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export async function pruneDeadLetters(env: Env, now = Date.now()): Promise<void> {
  await coreDb(env).delete(deadLetter).where(lt(deadLetter.createdAt, new Date(now - RETENTION_MS)));
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

// WhatsApp events carry customers' names, numbers and words; Meta's message IDs are enough to say what was lost.
function storable(queue: string, body: unknown): unknown {
  if (queue !== "relay-whatsapp-events") return body;
  // A file job holds only IDs.
  if (body && typeof body === "object" && "kind" in body) return body;
  const job = body as Partial<WhatsAppEventJob> | null;
  return { phoneNumberId: job?.phoneNumberId, metaMessageIds: job?.events?.map((e) => e.metaMessageId) };
}

// The body is stored as sent so the owner can see what was lost; only its identifiers are logged.
export async function handleDeadLetterBatch(batch: MessageBatch<unknown>, env: Env): Promise<void> {
  const queue = batch.queue.replace(/-dlq$/, "");
  await Promise.all(
    batch.messages.map(async (message) => {
      const job = (message.body ?? {}) as Record<string, unknown>;
      const workspaceId = text(job.workspaceId);
      const reference = text(job.messageId) ?? text(job.deliveryId) ?? text(job.rawKey);
      console.error(`dead letter: ${queue} gave up`, message.id, workspaceId, reference);
      try {
        await coreDb(env)
          .insert(deadLetter)
          .values({ queueMessageId: message.id, queue, workspaceId, reference, body: (JSON.stringify(storable(queue, message.body)) ?? "").slice(0, MAX_BODY_CHARS) })
          .onConflictDoNothing();
        message.ack();
      } catch (err) {
        console.error("dead letter: record failed, retrying", message.id, describeError(err));
        message.retry({ delaySeconds: 60 });
      }
    }),
  );
}
