import type { WhatsAppEventJob, WhatsAppMediaJob, WhatsAppTemplatesJob } from "../core/jobs";
import { describeError } from "../core/log";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { storeWhatsAppMedia } from "../services/whatsapp-media";
import { findWhatsAppNumber } from "../services/whatsapp-numbers";
import { syncWhatsAppTemplates } from "../services/whatsapp-templates";

// With the waits below this spans about a day, well inside the 7 days Meta keeps a file.
const MEDIA_ATTEMPTS = 30;
const waitSeconds = (attempts: number) => Math.min(30 * 2 ** (attempts - 1), 3600);

async function fetchFile(message: Message<unknown>, job: WhatsAppMediaJob, env: Env): Promise<void> {
  try {
    if (await storeWhatsAppMedia(env, job, message.attempts >= MEDIA_ATTEMPTS)) return message.ack();
  } catch (err) {
    console.error("whatsapp-media: could not store the file, retrying", job.messageId, describeError(err));
  }
  message.retry({ delaySeconds: waitSeconds(message.attempts) });
}

const TEMPLATE_ATTEMPTS = 6;

async function syncTemplates(message: Message<unknown>, job: WhatsAppTemplatesJob, env: Env): Promise<void> {
  try {
    if (await syncWhatsAppTemplates(env, job.wabaId)) return message.ack();
  } catch (err) {
    console.error("whatsapp-templates: sync failed", job.wabaId, describeError(err));
  }
  // The daily job asks again anyway.
  if (message.attempts >= TEMPLATE_ATTEMPTS) return message.ack();
  message.retry({ delaySeconds: waitSeconds(message.attempts) });
}

export async function handleWhatsAppEventBatch(batch: MessageBatch<WhatsAppEventJob | WhatsAppMediaJob | WhatsAppTemplatesJob>, env: Env): Promise<void> {
  await Promise.all(
    batch.messages.map(async (message) => {
      if ("kind" in message.body) return message.body.kind === "media" ? fetchFile(message, message.body, env) : syncTemplates(message, message.body, env);
      const { phoneNumberId, events } = message.body;
      try {
        const number = await findWhatsAppNumber(env, phoneNumberId);
        if (number) await clientFor(env, number.workspaceId).applyWhatsAppEvents(number.workspaceId, number, events);
        else console.warn("whatsapp-events: no such number, dropped", phoneNumberId, events.length);
        message.ack();
      } catch (err) {
        console.error("whatsapp-events: apply failed, retrying", phoneNumberId, describeError(err));
        // Meta was told 200 and will not send these again, so the retries span days before the dead-letter queue.
        message.retry({ delaySeconds: waitSeconds(message.attempts) });
      }
    }),
  );
}
