import type { WhatsAppEvent } from "./whatsapp/events";

// finalize: the SES send already happened; the job only records the SES id and never calls SES.
export type SendJob =
  | { kind?: "send"; workspaceId: string; messageId: string }
  | { kind: "finalize"; workspaceId: string; messageId: string; sesMessageId: string };

export type WebhookJob = { workspaceId: string; deliveryId: string };
export type InboundJob = {
  workspaceId: string;
  appId: string;
  addressId: string;
  personal?: boolean;
  rawKey: string;
  envelopeFrom: string;
  envelopeTo: string;
  authResults: string | null;
  receivedAt: number;
};
// IDs only: a dead-lettered job is stored, and must not hold a customer's number or words.
export type WhatsAppSendJob = { workspaceId: string; numberId: string; conversationId: string };
export type WhatsAppEventJob = { phoneNumberId: string; events: WhatsAppEvent[] };
export type WhatsAppTemplatesJob = { kind: "templates"; wabaId: string };
export type WhatsAppMediaJob = { kind: "media"; workspaceId: string; messageId: string };
