import { type WebhookEvent } from "../../shared/mail";

// Typed against WebhookEvent, so a new server event fails the build here until it has copy.
export const WEBHOOK_EVENT_LABELS: Record<WebhookEvent, string> = {
  "mailbox.received": "New letter received",
  "message.bounced": "Email bounced",
  "message.complained": "Email marked as spam",
  "whatsapp.received": "WhatsApp message received",
  "whatsapp.status": "WhatsApp message status changed",
};

export const WEBHOOK_EVENT_LIST = Object.keys(WEBHOOK_EVENT_LABELS) as WebhookEvent[];
