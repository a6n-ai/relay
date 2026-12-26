import type { WhatsAppEventJob } from "../core/jobs";
import { describeError } from "../core/log";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { findWhatsAppNumber } from "../services/whatsapp-numbers";

export async function handleWhatsAppEventBatch(batch: MessageBatch<WhatsAppEventJob>, env: Env): Promise<void> {
  await Promise.all(
    batch.messages.map(async (message) => {
      const { phoneNumberId, events } = message.body;
      try {
        const number = await findWhatsAppNumber(env, phoneNumberId);
        if (number) await clientFor(env, number.workspaceId).applyWhatsAppEvents(number.workspaceId, number, events);
        else console.warn("whatsapp-events: no such number, dropped", phoneNumberId, events.length);
        message.ack();
      } catch (err) {
        console.error("whatsapp-events: apply failed, retrying", phoneNumberId, describeError(err));
        // Meta was told 200 and will not send these again, so the retries span days before the dead-letter queue.
        message.retry({ delaySeconds: Math.min(30 * 2 ** (message.attempts - 1), 3600) });
      }
    }),
  );
}
