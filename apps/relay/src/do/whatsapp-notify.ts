import { and, eq } from "drizzle-orm";
import { WHATSAPP_RECEIVED, WHATSAPP_STATUS } from "../shared/mail";
import * as schema from "./client-schema";
import type { Db } from "./whatsapp";
import { listWebhookRows } from "./webhooks";

const { waContact, waConversation, waMessage, waMessageEvent, webhookDelivery } = schema;

// Must run in the transaction that made the change, so a client never misses one. The body is built from the stored rows when
// it is sent: payload_key names the row instead of an R2 object, and keeps one delivery per message and status.
export function notifyClient(db: Pick<Db, "select" | "insert">, messageId: string, status: string, now: number): void {
  const event = status === "received" ? WHATSAPP_RECEIVED : WHATSAPP_STATUS;
  const message = db.select({ appId: waMessage.appId }).from(waMessage).where(eq(waMessage.id, messageId)).get();
  if (!message) return;
  for (const hook of listWebhookRows(db as Db, message.appId)) {
    if (hook.enabled !== 1 || !(JSON.parse(hook.events) as string[]).includes(event)) continue;
    db.insert(webhookDelivery)
      .values({ webhookId: hook.id, appId: message.appId, messageId, event, payloadKey: status, nextAttemptAt: now, createdAt: now, updatedAt: now })
      .onConflictDoNothing()
      .run();
  }
}

// Null when the message has been deleted.
export function whatsappPayload(db: Db, delivery: { messageId: string; event: string; payloadKey: string }): { numberId: string; data: object } | null {
  const row = db
    .select({ message: waMessage, contact: waContact })
    .from(waMessage)
    .innerJoin(waConversation, eq(waConversation.id, waMessage.conversationId))
    .innerJoin(waContact, eq(waContact.id, waConversation.contactId))
    .where(eq(waMessage.id, delivery.messageId))
    .get();
  if (!row) return null;
  const { message, contact } = row;
  const { numberId } = message;
  const customer = { phone: contact.phone, userId: contact.bsuid, username: contact.username, name: contact.profileName };
  const base = { messageId: message.id, conversationId: message.conversationId, customer };
  if (delivery.event === WHATSAPP_RECEIVED) {
    // `message` is Meta's own object, so a client can read types Relay does not describe yet.
    return { numberId, data: { ...base, type: message.type, text: message.preview, message: JSON.parse(message.payload), occurredAt: message.occurredAt } };
  }
  const event = db
    .select()
    .from(waMessageEvent)
    .where(and(eq(waMessageEvent.messageId, message.id), eq(waMessageEvent.status, delivery.payloadKey)))
    .get();
  if (!event) return null;
  return {
    numberId,
    data: { ...base, idempotencyKey: message.idempotencyKey, status: event.status, error: event.error, occurredAt: event.occurredAt },
  };
}
